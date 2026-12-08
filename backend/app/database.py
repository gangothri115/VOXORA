import os
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, sessionmaker

load_dotenv()


def normalize_database_url(raw_url: str) -> str:
    """Return a SQLAlchemy-ready URL without ever echoing the (secret) URL in errors.

    Managed PostgreSQL providers (Neon, Render, Heroku-style) hand out ``postgres://`` or
    ``postgresql://`` URLs, which SQLAlchemy would route to the legacy psycopg2 driver.
    VOXORA ships psycopg 3, so those two bare schemes are mapped to ``postgresql+psycopg``.
    An explicit driver (``postgresql+psycopg2://``, ``mysql+pymysql://``, ``sqlite:///``)
    is left exactly as written.
    """
    url = (raw_url or "").strip()
    scheme, sep, rest = url.partition("://")
    if not sep or not scheme:
        raise RuntimeError("DATABASE_URL is not a valid database URL")
    if scheme in ("postgres", "postgresql"):
        url = f"postgresql+psycopg://{rest}"
    try:
        make_url(url)
    except Exception:
        # Deliberately no URL in the message: it may contain the database password.
        raise RuntimeError("DATABASE_URL could not be parsed") from None
    return url


def build_engine_kwargs(url: str) -> dict:
    """Per-backend engine options. SQLite and MySQL keep the original behaviour."""
    kwargs: dict = {"pool_pre_ping": True}
    if make_url(url).get_backend_name() == "postgresql":
        # Managed Postgres (e.g. Neon) closes idle connections and may suspend compute;
        # recycle before that so pooled connections are not handed out stale.
        try:
            kwargs["pool_recycle"] = int(os.getenv("DB_POOL_RECYCLE", "300"))
        except ValueError:
            kwargs["pool_recycle"] = 300
    return kwargs


_raw_url = os.getenv("DATABASE_URL")
if not _raw_url:
    raise RuntimeError("DATABASE_URL is not set (define it in the environment or backend/.env)")

DATABASE_URL = normalize_database_url(_raw_url)

engine = create_engine(DATABASE_URL, **build_engine_kwargs(DATABASE_URL))
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

class Base(DeclarativeBase):
    pass

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
