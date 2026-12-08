from conftest import register, ws_path


def test_preferences_require_auth(client):
    assert client.get("/api/preferences").status_code == 401
    assert client.patch("/api/preferences", json={"theme": "light"}).status_code == 401


def test_defaults_do_not_write_and_preserve_existing_behaviour(client):
    _, h, _ = register(client, "Ann Lee", "ann@example.com")
    r = client.get("/api/preferences", headers=h).json()
    assert r["availability_mode"] == "allow_all" and r["silent_mode"] is False
    assert r["theme"] == "dark" and r["language"] == "en"


def test_patch_persists_and_is_per_user(client):
    _, ha, _ = register(client, "Ann Lee", "ann@example.com")
    _, hb, _ = register(client, "Bob Ray", "bob@example.com")
    r = client.patch("/api/preferences", headers=ha,
                     json={"theme": "light", "language": "fr", "silent_mode": True})
    assert r.status_code == 200 and r.json()["theme"] == "light"
    assert client.get("/api/preferences", headers=ha).json()["language"] == "fr"
    assert client.get("/api/preferences", headers=hb).json()["theme"] == "dark"  # isolated


def test_validation_rejects_bad_and_unknown_values(client):
    _, h, _ = register(client, "Ann Lee", "ann@example.com")
    assert client.patch("/api/preferences", headers=h, json={"theme": "purple"}).status_code == 422
    assert client.patch("/api/preferences", headers=h, json={"availability_mode": "x"}).status_code == 422
    assert client.patch("/api/preferences", headers=h, json={"user_id": 99}).status_code == 422


def test_emergency_flag_roundtrip_and_old_clients_do_not_reset_it(client):
    _, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, _, _ = register(client, "Bob Ray", "bob@example.com")
    c = client.post("/api/contacts", headers=ha, json={
        "name": "Bob", "voxora_id": ub["voxora_id"], "emergency": True}).json()
    assert c["emergency"] is True
    # Older frontend PUT without "emergency" must leave it unchanged.
    r = client.put(f"/api/contacts/{c['id']}", headers=ha, json={
        "name": "Bobby", "category": "Friends", "favorite": False, "priority": True}).json()
    assert r["emergency"] is True and r["name"] == "Bobby"


def test_cross_user_contact_access_blocked(client):
    _, ha, _ = register(client, "Ann Lee", "ann@example.com")
    ub, hb, _ = register(client, "Bob Ray", "bob@example.com")
    uc, _, _ = register(client, "Cy Fox", "cy@example.com")
    c = client.post("/api/contacts", headers=ha, json={"name": "C", "voxora_id": uc["voxora_id"]}).json()
    assert client.put(f"/api/contacts/{c['id']}", headers=hb, json={
        "name": "x", "category": "Other", "favorite": False, "priority": False}).status_code == 404


def _ws(client, token):
    return client.websocket_connect(ws_path(client, token))


def test_ws_requires_valid_token(client):
    import pytest
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect) as e:
        with client.websocket_connect("/ws/calls?ticket=bad") as ws:
            ws.receive_json()
    assert e.value.code == 4401


def test_backend_enforces_availability_and_never_reports_offline(client):
    ua, ha, ta = register(client, "Ann Lee", "ann@example.com")   # caller
    ub, hb, tb = register(client, "Bob Ray", "bob@example.com")   # receiver
    client.post("/api/contacts", headers=ha, json={"name": "Bob", "voxora_id": ub["voxora_id"]})  # callers must have the callee as a contact
    client.patch("/api/preferences", headers=hb, json={"availability_mode": "emergency_only"})
    client.post("/api/contacts", headers=hb, json={
        "name": "Ann", "voxora_id": ua["voxora_id"], "priority": True})  # priority, NOT emergency

    with _ws(client, tb) as wsb, _ws(client, ta) as wsa:
        assert wsb.receive_json()["type"] == "connected"
        assert wsa.receive_json()["type"] == "connected"
        wsa.send_json({"type": "call", "to": ub["id"]})
        msg = wsb.receive_json()
        assert msg["type"] == "incoming_call" and msg["silent"] and msg["suppressed"]
        assert wsa.receive_json()["type"] == "ringing"      # not "offline"

    # Promote to emergency -> breaks through with a normal ring.
    cid = client.get("/api/contacts", headers=hb).json()[0]["id"]
    client.put(f"/api/contacts/{cid}", headers=hb, json={
        "name": "Ann", "category": "Other", "favorite": False, "priority": True, "emergency": True})
    with _ws(client, tb) as wsb, _ws(client, ta) as wsa:
        wsb.receive_json(); wsa.receive_json()
        wsa.send_json({"type": "call", "to": ub["id"]})
        msg = wsb.receive_json()
        assert msg["silent"] is False and msg["suppressed"] is False


def test_signalling_follows_call_lifecycle(client):
    ua, ha, ta = register(client, "Ann Lee", "ann@example.com")
    ub, _, tb = register(client, "Bob Ray", "bob@example.com")
    client.post("/api/contacts", headers=ha, json={"name": "Bob", "voxora_id": ub["voxora_id"]})
    with _ws(client, tb) as wsb, _ws(client, ta) as wsa:
        wsb.receive_json(); wsa.receive_json()
        wsa.send_json({"type": "call", "to": ub["id"]})
        assert wsb.receive_json()["type"] == "incoming_call"
        assert wsa.receive_json()["type"] == "ringing"
        wsb.send_json({"type": "accepted", "to": ua["id"]})
        assert wsa.receive_json()["type"] == "accepted"
        wsb.send_json({"type": "ready", "to": ua["id"]})
        assert wsa.receive_json()["type"] == "ready"
        for kind, src, dst, who in (("offer", wsa, wsb, ua), ("answer", wsb, wsa, ub), ("ice", wsa, wsb, ua)):
            src.send_json({"type": kind, "to": (ub if src is wsa else ua)["id"], "payload": {"k": kind}})
            got = dst.receive_json()
            assert got["type"] == kind and got["from"] == who["id"] and got["payload"] == {"k": kind}
        wsa.send_json({"type": "hangup", "to": ub["id"]})
        assert wsb.receive_json()["type"] == "hangup"
