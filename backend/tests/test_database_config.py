"""Database configuration + migration tests.

Everything here runs without a PostgreSQL server (SQLite temp files, dialect compilation).
The final test class talks to a real PostgreSQL only when TEST_POSTGRES_URL is set; it is
skipped otherwise, so these tests never claim PostgreSQL connectivity on their own.
"""
import os
import uuid

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.dialects import mysql, postgresql, sqlite
from sqlalchemy.schema import CreateIndex, CreateTable

import migrate
from app.database import Base, build_engine_kwargs, normalize_database_url
import app.models.user, app.models.contact, app.models.call_record  # noqa: F401,E401
import app.models.user_preferences, app.models.user_session, app.models.auth_token  # noqa: F401,E401


# ---------- URL normalisation ----------

@pytest.mark.parametrize("raw,expected", [
    ("postgres://u:p@ep-x.neon.tech/db?sslmode=require",
     "postgresql+psycopg://u:p@ep-x.neon.tech/db?sslmode=require"),
    ("postgresql://u:p@ep-x.neon.tech/db?sslmode=require&channel_binding=require",
     "postgresql+psycopg://u:p@ep-x.neon.tech/db?sslmode=require&channel_binding=require"),
    ("  postgresql://u:p@h/db  ", "postgresql+psycopg://u:p@h/db"),
    # explicit drivers are respected untouched
    ("postgresql+psycopg2://u:p@h/db", "postgresql+psycopg2://u:p@h/db"),
    ("postgresql+psycopg://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
    ("mysql+pymysql://u:p@h/voxora", "mysql+pymysql://u:p@h/voxora"),
    ("sqlite:///./dev.db", "sqlite:///./dev.db"),
])
def test_normalize_database_url(raw, expected):
    assert normalize_database_url(raw) == expected


@pytest.mark.parametrize("bad", ["", "   ", "not-a-url", "://nohost"])
def test_invalid_url_rejected_without_leaking(bad):
    with pytest.raises(RuntimeError) as exc:
        normalize_database_url(bad)
    assert bad.strip() == "" or bad not in str(exc.value)


def test_unparseable_url_error_never_contains_password():
    with pytest.raises(RuntimeError) as exc:
        normalize_database_url("postgresql://user:SuperSecretPw@host:notaport/db")
    assert "SuperSecretPw" not in str(exc.value)


def test_postgres_url_builds_engine_with_psycopg3_without_connecting():
    url = normalize_database_url("postgres://u:p@ep-x.neon.tech/db?sslmode=require")
    eng = create_engine(url, **build_engine_kwargs(url))  # lazy: no connection is made
    assert eng.dialect.name == "postgresql"
    assert eng.dialect.driver == "psycopg"
    eng.dispose()


# ---------- engine options ----------

def test_postgres_engine_kwargs(monkeypatch):
    monkeypatch.delenv("DB_POOL_RECYCLE", raising=False)
    kw = build_engine_kwargs("postgresql+psycopg://u:p@h/db")
    assert kw == {"pool_pre_ping": True, "pool_recycle": 300}


def test_postgres_pool_recycle_override_and_bad_value(monkeypatch):
    monkeypatch.setenv("DB_POOL_RECYCLE", "120")
    assert build_engine_kwargs("postgresql+psycopg://u:p@h/db")["pool_recycle"] == 120
    monkeypatch.setenv("DB_POOL_RECYCLE", "abc")
    assert build_engine_kwargs("postgresql+psycopg://u:p@h/db")["pool_recycle"] == 300


@pytest.mark.parametrize("url", ["sqlite:///x.db", "mysql+pymysql://u:p@h/db"])
def test_sqlite_and_mysql_engine_kwargs_unchanged(url):
    assert build_engine_kwargs(url) == {"pool_pre_ping": True}


# ---------- schema compiles for every supported dialect ----------

@pytest.mark.parametrize("dialect", [postgresql.dialect(), mysql.dialect(), sqlite.dialect()],
                         ids=["postgresql", "mysql", "sqlite"])
def test_every_table_compiles(dialect):
    for table in Base.metadata.sorted_tables:
        str(CreateTable(table).compile(dialect=dialect))
        for idx in table.indexes:
            str(CreateIndex(idx).compile(dialect=dialect))


def test_boolean_server_defaults_are_portable():
    ddl = str(CreateTable(Base.metadata.tables["users"]).compile(dialect=postgresql.dialect()))
    assert "DEFAULT false" in ddl
    assert "DEFAULT '0'" not in ddl and "DEFAULT 0" not in ddl
    ddl = str(CreateTable(Base.metadata.tables["users"]).compile(dialect=sqlite.dialect()))
    assert "DEFAULT (0)" in ddl  # SQLite renders the numeric Boolean default with parentheses


def test_migration_ddl_uses_boolean_literal_on_postgres_only():
    pg = dict(migrate.user_column_ddl("postgresql"))
    assert pg["email_verified"] == "email_verified BOOLEAN NOT NULL DEFAULT false"
    assert pg["totp_enabled"] == "totp_enabled BOOLEAN NOT NULL DEFAULT false"
    for dialect in ("sqlite", "mysql"):
        d = dict(migrate.user_column_ddl(dialect))
        assert d["email_verified"] == "email_verified BOOLEAN NOT NULL DEFAULT 0"
    assert migrate.false_literal("postgresql") == "false"
    assert migrate.false_literal("mysql") == "0"


# ---------- migration behaviour (SQLite temp DBs) ----------

LEGACY_SCHEMA = [
    """CREATE TABLE users (
        id INTEGER PRIMARY KEY, name VARCHAR(100) NOT NULL, email VARCHAR(255) NOT NULL UNIQUE,
        voxora_id VARCHAR(32) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT 1, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)""",
    """CREATE TABLE contacts (
        id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, contact_user_id INTEGER NOT NULL,
        name VARCHAR(100) NOT NULL, category VARCHAR(20) NOT NULL, favorite BOOLEAN NOT NULL,
        priority BOOLEAN NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_owner_contact_user UNIQUE (owner_id, contact_user_id))""",
]


@pytest.fixture()
def sqlite_engine(tmp_path):
    eng = create_engine(f"sqlite:///{tmp_path / 'mig.db'}")
    yield eng
    eng.dispose()


def test_migration_upgrades_legacy_schema_without_losing_rows(sqlite_engine):
    with sqlite_engine.begin() as c:
        for stmt in LEGACY_SCHEMA:
            c.execute(text(stmt))
        c.execute(text("INSERT INTO users (id,name,email,voxora_id,password_hash) "
                       "VALUES (1,'Ann','ann@example.test','@ann_1','hash')"))
        c.execute(text("INSERT INTO contacts (id,owner_id,contact_user_id,name,category,favorite,priority) "
                       "VALUES (1,1,2,'Bob','Other',0,0)"))

    migrate.run_migration(sqlite_engine)

    insp = inspect(sqlite_engine)
    ucols = {c["name"] for c in insp.get_columns("users")}
    assert {"email_verified", "totp_enabled", "totp_secret", "totp_pending_secret",
            "recovery_codes_hash", "auth_provider", "google_sub"} <= ucols
    assert "emergency" in {c["name"] for c in insp.get_columns("contacts")}
    with sqlite_engine.connect() as c:
        row = c.execute(text("SELECT email, email_verified, totp_enabled, auth_provider FROM users")).one()
        assert tuple(row) == ("ann@example.test", 0, 0, "local")
        assert c.execute(text("SELECT emergency FROM contacts")).scalar() == 0
        assert c.execute(text("SELECT count(*) FROM users")).scalar() == 1
    assert migrate.unique_covers(sqlite_engine.connect(), "users", ["google_sub"])


def test_migration_is_idempotent(sqlite_engine):
    with sqlite_engine.begin() as c:
        for stmt in LEGACY_SCHEMA:
            c.execute(text(stmt))
    migrate.run_migration(sqlite_engine)
    def shape():
        insp = inspect(sqlite_engine)
        return {t: [(c["name"], str(c["type"]), c["nullable"], c["default"])
                    for c in insp.get_columns(t)] for t in ("users", "contacts")}
    before = shape()
    migrate.run_migration(sqlite_engine)  # second run must be a no-op, not an error
    assert shape() == before


def test_fresh_database_does_not_get_duplicate_google_sub_unique_index(sqlite_engine):
    migrate.run_migration(sqlite_engine)  # create_all builds everything incl. unique google_sub
    insp = inspect(sqlite_engine)
    uniques = [i for i in insp.get_indexes("users")
               if i.get("unique") and i["column_names"] == ["google_sub"]]
    uniques += [u for u in insp.get_unique_constraints("users") if u["column_names"] == ["google_sub"]]
    assert len(uniques) == 1
    assert "ix_users_google_sub" not in {i["name"] for i in insp.get_indexes("users")}


# ---------- optional: real PostgreSQL (skipped unless TEST_POSTGRES_URL is set) ----------

@pytest.mark.skipif(not os.getenv("TEST_POSTGRES_URL"),
                    reason="set TEST_POSTGRES_URL to a DISPOSABLE PostgreSQL database to run")
class TestRealPostgres:
    """Runs inside a throwaway schema that is dropped afterwards, never touching public tables."""

    @pytest.fixture()
    def pg_engine(self):
        url = normalize_database_url(os.environ["TEST_POSTGRES_URL"])
        schema = f"voxora_test_{uuid.uuid4().hex[:10]}"
        admin = create_engine(url, **build_engine_kwargs(url))
        with admin.begin() as c:
            c.execute(text(f'CREATE SCHEMA "{schema}"'))
        eng = create_engine(url, connect_args={"options": f"-csearch_path={schema}"},
                            **build_engine_kwargs(url))
        try:
            yield eng
        finally:
            eng.dispose()
            with admin.begin() as c:
                c.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
            admin.dispose()

    def test_fresh_create_and_migrate_twice(self, pg_engine):
        migrate.run_migration(pg_engine)
        migrate.run_migration(pg_engine)
        with pg_engine.connect() as c:
            assert c.execute(text("SELECT count(*) FROM users")).scalar() == 0
        insp = inspect(pg_engine)
        uniques = [i for i in insp.get_indexes("users")
                   if i.get("unique") and i["column_names"] == ["google_sub"]]
        uniques += [u for u in insp.get_unique_constraints("users") if u["column_names"] == ["google_sub"]]
        # PostgreSQL reports a unique constraint's backing index too, so allow that pair.
        assert 1 <= len(uniques) <= 2
        assert "ix_users_google_sub" not in {i["name"] for i in insp.get_indexes("users")}

    def test_legacy_schema_upgrade_preserves_rows(self, pg_engine):
        with pg_engine.begin() as c:
            c.execute(text("""CREATE TABLE users (
                id SERIAL PRIMARY KEY, name VARCHAR(100) NOT NULL, email VARCHAR(255) NOT NULL UNIQUE,
                voxora_id VARCHAR(32) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
                is_active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ DEFAULT now())"""))
            c.execute(text("""CREATE TABLE contacts (
                id SERIAL PRIMARY KEY, owner_id INTEGER NOT NULL, contact_user_id INTEGER NOT NULL,
                name VARCHAR(100) NOT NULL, category VARCHAR(20) NOT NULL, favorite BOOLEAN NOT NULL,
                priority BOOLEAN NOT NULL, created_at TIMESTAMPTZ DEFAULT now(),
                CONSTRAINT uq_owner_contact_user UNIQUE (owner_id, contact_user_id))"""))
            c.execute(text("INSERT INTO users (name,email,voxora_id,password_hash) "
                           "VALUES ('Ann','ann@example.test','@ann_1','hash')"))
        migrate.run_migration(pg_engine)
        migrate.run_migration(pg_engine)
        with pg_engine.connect() as c:
            row = c.execute(text("SELECT email, email_verified, totp_enabled, auth_provider FROM users")).one()
            assert tuple(row) == ("ann@example.test", False, False, "local")

def test_call_history_migration_adds_usage_columns_and_preserves_rows(sqlite_engine):
    with sqlite_engine.begin() as c:
        c.execute(text("""CREATE TABLE users (
            id INTEGER PRIMARY KEY, name VARCHAR(100) NOT NULL, email VARCHAR(255) NOT NULL UNIQUE,
            voxora_id VARCHAR(32) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
            is_active BOOLEAN NOT NULL DEFAULT 1, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)"""))
        c.execute(text("""CREATE TABLE call_records (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, peer_id INTEGER NOT NULL,
            peer_name VARCHAR(100) NOT NULL, direction VARCHAR(10) NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'completed', started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            ended_at DATETIME NULL)"""))
        c.execute(text("INSERT INTO users (id,name,email,voxora_id,password_hash) VALUES (1,'Ann','ann-mig@example.test','@ann_mig','hash')"))
        c.execute(text("INSERT INTO call_records (id,owner_id,peer_id,peer_name,direction,status) VALUES (1,1,2,'Bob','outgoing','completed')"))

    migrate.run_migration(sqlite_engine)
    cols = {c["name"] for c in inspect(sqlite_engine).get_columns("call_records")}
    assert {"duration_seconds", "bytes_sent", "bytes_received", "packet_loss", "jitter_ms", "rtt_ms"} <= cols
    with sqlite_engine.connect() as c:
        row = c.execute(text("SELECT id, bytes_sent, bytes_received, duration_seconds FROM call_records WHERE id=1")).one()
        assert tuple(row) == (1, 0, 0, 0)
