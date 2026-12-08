"""Safe, idempotent schema updates for existing VOXORA databases.

Run from backend/ after pulling updates:   python migrate.py
- Only ADDS missing tables/columns/indexes. It never drops, renames or rewrites data.
- Safe to run repeatedly.
"""
from sqlalchemy import inspect, text

from app.database import Base, engine
import app.models.user  # noqa: F401
import app.models.contact  # noqa: F401
import app.models.call_record  # noqa: F401
import app.models.user_preferences  # noqa: F401
import app.models.user_session  # noqa: F401
import app.models.auth_token  # noqa: F401


def column_exists(table: str, column: str) -> bool:
    return any(c["name"] == column for c in inspect(engine).get_columns(table))


def index_exists(table: str, index_name: str) -> bool:
    return any(idx.get("name") == index_name for idx in inspect(engine).get_indexes(table))


def _add_column_if_missing(conn, table: str, column: str, ddl: str) -> bool:
    if column_exists(table, column):
        return False
    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {ddl}"))
    return True


def main():
    Base.metadata.create_all(bind=engine)

    user_columns = [
        ("email_verified", "email_verified BOOLEAN NOT NULL DEFAULT 0"),
        ("totp_enabled", "totp_enabled BOOLEAN NOT NULL DEFAULT 0"),
        ("totp_secret", "totp_secret VARCHAR(64) NULL"),
        ("totp_pending_secret", "totp_pending_secret VARCHAR(64) NULL"),
        ("recovery_codes_hash", "recovery_codes_hash VARCHAR(2000) NULL"),
        ("auth_provider", "auth_provider VARCHAR(20) NOT NULL DEFAULT 'local'"),
        ("google_sub", "google_sub VARCHAR(128) NULL"),
    ]

    with engine.begin() as conn:
        if _add_column_if_missing(conn, "contacts", "emergency", "emergency BOOLEAN NOT NULL DEFAULT 0"):
            print("Added contacts.emergency (existing contacts default to FALSE).")
        else:
            print("contacts.emergency already present.")

        for col_name, ddl in user_columns:
            if _add_column_if_missing(conn, "users", col_name, ddl):
                print(f"Added users.{col_name}.")
            else:
                print(f"users.{col_name} already present.")

        if not index_exists("users", "ix_users_google_sub"):
            conn.execute(text("CREATE UNIQUE INDEX ix_users_google_sub ON users (google_sub)"))
            print("Added unique index ix_users_google_sub.")

    print("Migration complete.")


if __name__ == "__main__":
    main()
