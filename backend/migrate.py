"""Safe, idempotent schema updates for existing VOXORA databases.

Run from backend/ after pulling updates:   python migrate.py
- Only ADDS missing tables/columns/indexes. It never drops, renames or rewrites data.
- Safe to run repeatedly.
- Works on PostgreSQL (e.g. Neon), MySQL and SQLite. DDL runs in one transaction on
  PostgreSQL and SQLite, so a failure part-way leaves the schema unchanged.
"""
from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection, Engine

from app.database import Base, engine
import app.models.user  # noqa: F401
import app.models.contact  # noqa: F401
import app.models.call_record  # noqa: F401
import app.models.user_preferences  # noqa: F401
import app.models.user_session  # noqa: F401
import app.models.auth_token  # noqa: F401
import app.models.push_subscription  # noqa: F401


def false_literal(dialect_name: str) -> str:
    """PostgreSQL rejects `BOOLEAN DEFAULT 0`; it needs a real boolean literal."""
    return "false" if dialect_name == "postgresql" else "0"


def user_column_ddl(dialect_name: str) -> list[tuple[str, str]]:
    f = false_literal(dialect_name)
    return [
        ("email_verified", f"email_verified BOOLEAN NOT NULL DEFAULT {f}"),
        ("totp_enabled", f"totp_enabled BOOLEAN NOT NULL DEFAULT {f}"),
        ("totp_secret", "totp_secret VARCHAR(64) NULL"),
        ("totp_pending_secret", "totp_pending_secret VARCHAR(64) NULL"),
        ("recovery_codes_hash", "recovery_codes_hash VARCHAR(2000) NULL"),
        ("auth_provider", "auth_provider VARCHAR(20) NOT NULL DEFAULT 'local'"),
        ("google_sub", "google_sub VARCHAR(128) NULL"),
    ]


def call_record_column_ddl() -> list[tuple[str, str]]:
    """Add telemetry columns to older call-history tables."""
    return [
        ("duration_seconds", "duration_seconds INTEGER NOT NULL DEFAULT 0"),
        ("bytes_sent", "bytes_sent BIGINT NOT NULL DEFAULT 0"),
        ("bytes_received", "bytes_received BIGINT NOT NULL DEFAULT 0"),
        ("packet_loss", "packet_loss FLOAT NOT NULL DEFAULT 0"),
        ("jitter_ms", "jitter_ms FLOAT NOT NULL DEFAULT 0"),
        ("rtt_ms", "rtt_ms FLOAT NOT NULL DEFAULT 0"),
    ]


def column_exists(conn: Connection, table: str, column: str) -> bool:
    return any(c["name"] == column for c in inspect(conn).get_columns(table))


def unique_covers(conn: Connection, table: str, columns: list[str]) -> bool:
    """True if a unique index OR unique constraint already covers exactly `columns`.

    Fresh databases built by create_all already have this (from the model's unique=True,
    under a dialect-specific name), so we must not add a second, redundant unique index.
    """
    insp = inspect(conn)
    for idx in insp.get_indexes(table):
        if idx.get("unique") and list(idx.get("column_names") or []) == columns:
            return True
    for uc in insp.get_unique_constraints(table):
        if list(uc.get("column_names") or []) == columns:
            return True
    return False


def index_exists(conn: Connection, table: str, index_name: str) -> bool:
    return any(idx.get("name") == index_name for idx in inspect(conn).get_indexes(table))


def _add_column_if_missing(conn: Connection, table: str, column: str, ddl: str) -> bool:
    if column_exists(conn, table, column):
        return False
    # Only the checked, hard-coded names above reach this f-string (no user input).
    if_not_exists = "IF NOT EXISTS " if conn.dialect.name == "postgresql" else ""
    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {if_not_exists}{ddl}"))
    return True


def run_migration(eng: Engine) -> None:
    Base.metadata.create_all(bind=eng)

    with eng.begin() as conn:
        dialect = conn.dialect.name

        if _add_column_if_missing(
            conn, "contacts", "emergency",
            f"emergency BOOLEAN NOT NULL DEFAULT {false_literal(dialect)}",
        ):
            print("Added contacts.emergency (existing contacts default to FALSE).")
        else:
            print("contacts.emergency already present.")

        for col_name, ddl in user_column_ddl(dialect):
            if _add_column_if_missing(conn, "users", col_name, ddl):
                print(f"Added users.{col_name}.")
            else:
                print(f"users.{col_name} already present.")

        for col_name, ddl in call_record_column_ddl():
            if _add_column_if_missing(conn, "call_records", col_name, ddl):
                print(f"Added call_records.{col_name}.")
            else:
                print(f"call_records.{col_name} already present.")

        if unique_covers(conn, "users", ["google_sub"]):
            print("Unique index on users.google_sub already present.")
        else:
            if_not_exists = "IF NOT EXISTS " if dialect in ("postgresql", "sqlite") else ""
            conn.execute(text(
                f"CREATE UNIQUE INDEX {if_not_exists}ix_users_google_sub ON users (google_sub)"
            ))
            print("Added unique index ix_users_google_sub.")

    print("Migration complete.")


def main():
    run_migration(engine)


if __name__ == "__main__":
    main()
