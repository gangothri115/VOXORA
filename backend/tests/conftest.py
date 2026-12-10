import os, tempfile, pathlib

# Must be set before app modules are imported.
_db = pathlib.Path(tempfile.mkdtemp()) / "test.db"
os.environ["DATABASE_URL"] = f"sqlite:///{_db}"
os.environ["JWT_SECRET"] = "test-secret-not-for-production-0123456789abcdef"

import pytest
from fastapi.testclient import TestClient
from app.database import Base, engine
from app.main import app
from app.services import ws_tickets
from app.routes import calls


@pytest.fixture()
def client():
    from app.routes import auth
    auth._login_limiter.hits.clear(); auth._register_limiter.hits.clear()
    ws_tickets.clear_tickets()
    calls.connections.clear(); calls.connection_sessions.clear(); calls.active_calls.clear()
    calls._call_request_limiter.hits.clear(); calls._profile_lookup_limiter.hits.clear()
    from app.routes import push
    push._limiter.hits.clear()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as c:
        yield c


def register(client, name, email):
    r = client.post("/api/auth/register",
                    json={"name": name, "email": email, "password": "password123"})
    assert r.status_code == 201, r.text
    body = r.json()
    return body["user"], {"Authorization": f"Bearer {body['access_token']}"}, body["access_token"]


def ws_path(client, token):
    """WebSocket auth uses a short-lived single-use ticket, never the JWT in the URL."""
    r = client.post("/api/auth/ws-ticket", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200, r.text
    return f"/ws/calls?ticket={r.json()['ticket']}"
