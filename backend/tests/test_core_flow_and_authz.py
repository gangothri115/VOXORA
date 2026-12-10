import pytest
from starlette.websockets import WebSocketDisconnect

from conftest import register, ws_path


def _login(client, email, password="password123"):
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_register_login_contacts_history_logout_flow(client):
    ua, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, _, _ = register(client, "Bob Ray", "bob@example.com")

    h = _login(client, "ann@example.com")
    assert client.get("/api/auth/me", headers=h).json()["email"] == "ann@example.com"

    c = client.post("/api/contacts", headers=h, json={"name": "Bob", "voxora_id": ub["voxora_id"]})
    assert c.status_code == 201
    assert [x["user_id"] for x in client.get("/api/contacts", headers=h).json()] == [ub["id"]]

    rec = client.post("/api/call-history", headers=h, json={"peer_id": ub["id"], "direction": "outgoing"})
    assert rec.status_code == 201
    done = client.patch(f"/api/call-history/{rec.json()['id']}", headers=h, json={
        "status": "completed", "duration_seconds": 12, "bytes_sent": 100, "bytes_received": 200})
    assert done.status_code == 200
    hist = client.get("/api/call-history", headers=h).json()
    assert len(hist) == 1 and hist[0]["status"] == "completed" and hist[0]["peer_id"] == ub["id"]
    assert hist[0]["bytes_sent"] == 100 and hist[0]["bytes_received"] == 200
    assert hist[0]["data_mb"] == round(300 / 1048576, 4)

    assert client.post("/api/auth/logout", headers=h).status_code == 200
    assert client.get("/api/auth/me", headers=h).status_code == 401      # token revoked immediately
    assert client.get("/api/contacts", headers=h).status_code == 401


def test_wrong_password_rejected(client):
    register(client, "Ann Lee", "ann@example.com")
    r = client.post("/api/auth/login", json={"email": "ann@example.com", "password": "nope-nope"})
    assert r.status_code == 401


def test_call_profile_only_for_related_users(client):
    ua, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, hb, _ = register(client, "Bob Ray", "bob@example.com")
    uc, hc, _ = register(client, "Cy Fox", "cy@example.com")
    assert client.get(f"/api/call-profile/{ub['id']}", headers=ha).status_code == 404   # stranger
    client.post("/api/contacts", headers=ha, json={"name": "Bob", "voxora_id": ub["voxora_id"]})
    assert client.get(f"/api/call-profile/{ub['id']}", headers=ha).json()["name"] == "Bob Ray"
    assert client.get(f"/api/call-profile/{ua['id']}", headers=hb).status_code == 200   # contact in either direction
    assert client.get(f"/api/call-profile/{ub['id']}", headers=hc).status_code == 404   # unrelated third party
    assert client.get(f"/api/call-profile/99999", headers=ha).status_code == 404         # same answer as stranger


def test_history_cannot_be_created_for_strangers(client):
    ua, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, _, _ = register(client, "Bob Ray", "bob@example.com")
    r = client.post("/api/call-history", headers=ha, json={"peer_id": ub["id"], "direction": "outgoing"})
    assert r.status_code == 404           # would otherwise leak Bob's name into Ann's history


def test_cannot_read_other_users_history_or_contacts(client):
    ua, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, hb, _ = register(client, "Bob Ray", "bob@example.com")
    client.post("/api/contacts", headers=ha, json={"name": "Bob", "voxora_id": ub["voxora_id"]})
    rec = client.post("/api/call-history", headers=ha, json={"peer_id": ub["id"], "direction": "outgoing"}).json()
    assert client.get("/api/contacts", headers=hb).json() == []
    assert client.get("/api/call-history", headers=hb).json() == []
    assert client.patch(f"/api/call-history/{rec['id']}", headers=hb, json={"status": "completed"}).status_code == 404


def test_ws_ticket_is_single_use_and_requires_auth(client):
    assert client.post("/api/auth/ws-ticket").status_code == 401
    _, _, t = register(client, "Ann Lee", "ann@example.com")
    path = ws_path(client, t)
    with client.websocket_connect(path) as ws:
        assert ws.receive_json()["type"] == "connected"
    with pytest.raises(WebSocketDisconnect) as e:
        with client.websocket_connect(path) as ws:      # same ticket again
            ws.receive_json()
    assert e.value.code == 4401


def test_ws_call_requires_contact_and_state_gates_signalling(client):
    ua, _, ta = register(client, "Ann Lee", "ann@example.com")
    ub, _, tb = register(client, "Bob Ray", "bob@example.com")
    with client.websocket_connect(ws_path(client, tb)) as wsb, client.websocket_connect(ws_path(client, ta)) as wsa:
        wsb.receive_json(); wsa.receive_json()
        wsa.send_json({"type": "call", "to": ub["id"]})            # Bob is not Ann's contact
        assert wsa.receive_json()["type"] == "error"
        wsa.send_json({"type": "offer", "to": ub["id"], "payload": {}})   # no call exists
        assert wsa.receive_json()["type"] == "error"
        wsa.send_json({"type": "ice", "to": 99999, "payload": {}})        # unknown user
        assert wsa.receive_json()["type"] == "error"


def test_delete_account_removes_access_and_data(client):
    ua, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, hb, _ = register(client, "Bob Ray", "bob@example.com")
    client.post("/api/contacts", headers=hb, json={"name": "Ann", "voxora_id": ua["voxora_id"]})
    r = client.request("DELETE", "/api/auth/me", headers=ha,
                       json={"confirmation": "DELETE", "password": "password123"})
    assert r.status_code == 200, r.text
    assert client.get("/api/auth/me", headers=ha).status_code == 401
    assert client.get("/api/contacts", headers=hb).json() == []
    assert client.post("/api/auth/login", json={"email": "ann@example.com", "password": "password123"}).status_code == 401

def test_unexpected_connected_call_keeps_measured_usage_in_history(client):
    ua, ha, _ = register(client, "Ann Lee", "ann-usage@example.com")
    ub, _, _ = register(client, "Bob Ray", "bob-usage@example.com")
    client.post("/api/contacts", headers=ha, json={"name": "Bob", "voxora_id": ub["voxora_id"]})
    rec = client.post("/api/call-history", headers=ha, json={"peer_id": ub["id"], "direction": "incoming"}).json()
    done = client.patch(f"/api/call-history/{rec['id']}", headers=ha, json={
        "status": "failed", "duration_seconds": 9, "bytes_sent": 4096,
        "bytes_received": 8192, "packet_loss": 1.5, "jitter_ms": 8, "rtt_ms": 45,
    })
    assert done.status_code == 200
    assert done.json()["data_mb"] == round(12288 / 1048576, 4)
    assert done.json()["duration_seconds"] == 9
    # The saved amount is returned by the normal history endpoint after reload.
    saved = client.get("/api/call-history", headers=ha).json()[0]
    assert saved["bytes_sent"] == 4096
    assert saved["bytes_received"] == 8192
    assert saved["data_mb"] == done.json()["data_mb"]
