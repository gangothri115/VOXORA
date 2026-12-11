import os

from conftest import register, ws_path
from app.models.push_subscription import PushSubscription
from app.database import SessionLocal


def test_push_subscription_requires_authenticated_user_and_https(client):
    assert client.post("/api/push/subscribe", json={}).status_code == 401
    _, headers, _ = register(client, "Push User", "push@example.com")
    invalid = {
        "endpoint": "http://push.example/subscription",
        "keys": {"p256dh": "abcdefghijklmnop", "auth": "abcdefgh"},
    }
    assert client.post("/api/push/subscribe", headers=headers, json=invalid).status_code == 400


def test_push_subscription_opt_in_and_unsubscribe_are_user_scoped(client, monkeypatch):
    from app.routes import push
    monkeypatch.setattr(push.socket, "getaddrinfo", lambda *a, **k: [
        (push.socket.AF_INET, push.socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443))
    ])
    user, headers, _ = register(client, "Push User", "push@example.com")
    data = {
        "endpoint": "https://push.example/subscription/abc",
        "keys": {"p256dh": "abcdefghijklmnop", "auth": "abcdefgh"},
    }
    assert client.post("/api/push/subscribe", headers=headers, json=data).status_code == 201
    db = SessionLocal()
    try:
        row = db.query(PushSubscription).filter_by(user_id=user["id"]).one()
        assert row.endpoint == data["endpoint"]
        assert row.p256dh == data["keys"]["p256dh"]
    finally:
        db.close()

    other, other_headers, _ = register(client, "Other User", "other@example.com")
    assert client.request("DELETE", "/api/push/subscribe", headers=other_headers,
                          json={"endpoint": data["endpoint"]}).json() == {"enabled": False}
    db = SessionLocal()
    try:
        assert db.query(PushSubscription).filter_by(user_id=user["id"]).count() == 1
    finally:
        db.close()

    assert client.request("DELETE", "/api/push/subscribe", headers=headers,
                          json={"endpoint": data["endpoint"]}).json() == {"enabled": False}
    db = SessionLocal()
    try:
        assert db.query(PushSubscription).filter_by(user_id=user["id"]).count() == 0
    finally:
        db.close()


def test_push_public_key_is_not_available_without_server_configuration(client, monkeypatch):
    _, headers, _ = register(client, "Push User", "push@example.com")
    monkeypatch.delenv("VAPID_PUBLIC_KEY", raising=False)
    assert client.get("/api/push/public-key", headers=headers).status_code == 503


def test_offline_call_can_be_delivered_after_push_open_reconnect(client, monkeypatch):
    from app.routes import calls
    monkeypatch.setattr(calls, "send_incoming_call_push", lambda user_id: True)
    caller, _, caller_token = register(client, "Caller", "caller@example.com")
    callee, _, callee_token = register(client, "Callee", "callee@example.com")
    # Calling remains contact-authorized; no contact list is uploaded or searched.
    from app.database import SessionLocal
    from app.models.contact import Contact
    db = SessionLocal()
    try:
        db.add(Contact(owner_id=caller["id"], contact_user_id=callee["id"], name="Callee"))
        db.commit()
    finally:
        db.close()

    with client.websocket_connect(ws_path(client, caller_token)) as caller_ws:
        assert caller_ws.receive_json()["type"] == "connected"
        caller_ws.send_json({"type": "call", "to": callee["id"]})
        assert caller_ws.receive_json()["type"] == "ringing"
        # The callee opens the PWA after tapping the generic push notification.
        with client.websocket_connect(ws_path(client, callee_token)) as callee_ws:
            assert callee_ws.receive_json()["type"] == "connected"
            incoming = callee_ws.receive_json()
            assert incoming["type"] == "incoming_call"
            assert incoming["from"] == caller["id"]
            assert incoming["from_name"] == "Caller"
