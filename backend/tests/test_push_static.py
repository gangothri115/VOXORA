from pathlib import Path

PUBLIC = Path(__file__).resolve().parents[2] / "frontend" / "public"


def test_push_notification_is_generic_and_click_never_auto_answers():
    sw = (PUBLIC / "sw.js").read_text(encoding="utf-8")
    assert "Incoming call. Open VOXORA to respond." in sw
    assert "notificationclick" in sw
    assert "clients.openWindow(target)" in sw
    assert "accepted" not in sw
    assert "voxora-incoming-call" in sw


def test_push_ui_requires_explicit_user_action():
    js = (PUBLIC / "screens" / "push.js").read_text(encoding="utf-8")
    assert "enable.addEventListener('click'" in js
    assert "Notification.requestPermission()" in js
    assert "sub.unsubscribe()" in js
