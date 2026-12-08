from conftest import register, ws_path
from app.services.rate_limit import RateLimiter


def test_rate_limiter_window():
    rl = RateLimiter(limit=2, window_seconds=60)
    assert rl.allow("a") and rl.allow("a") and not rl.allow("a")
    assert rl.allow("b")


def test_login_is_rate_limited(client):
    register(client, "Ann Lee", "ann@example.com")
    codes = [client.post("/api/auth/login", json={"email": "ann@example.com", "password": "wrongwrong"}).status_code
             for _ in range(12)]
    assert codes[0] == 401 and codes[-1] == 429


def test_profile_isolated_and_requires_token(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer junk"}).status_code == 401
    ua, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, hb, _ = register(client, "Bob Ray", "bob@example.com")
    assert client.get("/api/auth/me", headers=ha).json()["email"] == "ann@example.com"
    assert client.get("/api/auth/me", headers=hb).json()["email"] == "bob@example.com"


def test_history_and_analytics_are_per_user(client):
    ua, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, hb, _ = register(client, "Bob Ray", "bob@example.com")
    client.post("/api/contacts", headers=ha, json={"name": "Bob", "voxora_id": ub["voxora_id"]})
    rec = client.post("/api/call-history", headers=ha, json={"peer_id": ub["id"], "direction": "outgoing"}).json()
    client.patch(f"/api/call-history/{rec['id']}", headers=ha, json={
        "duration_seconds": 30, "bytes_sent": 1000, "bytes_received": 2000,
        "packet_loss": 0.5, "jitter_ms": 4, "rtt_ms": 60})
    assert client.get("/api/call-analytics", headers=ha).json()["total_calls"] == 1
    assert client.get("/api/call-analytics", headers=hb).json()["total_calls"] == 0
    assert client.patch(f"/api/call-history/{rec['id']}", headers=hb, json={
        "duration_seconds": 1, "bytes_sent": 0, "bytes_received": 0,
        "packet_loss": 0, "jitter_ms": 0, "rtt_ms": 0}).status_code == 404


def test_ws_oversized_message_closes_connection(client):
    import pytest
    from starlette.websockets import WebSocketDisconnect
    _, _, t = register(client, "Ann Lee", "ann@example.com")
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(ws_path(client, t)) as ws:
            ws.receive_json()
            ws.send_text("x" * 70000)
            ws.receive_json()
