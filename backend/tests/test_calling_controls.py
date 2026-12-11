"""In-call control bar checks (calling.html).

The bar must contain exactly three controls: Mute, Speaker and the red End Call button.
Nothing in it may navigate away, because leaving the calling page hangs up the call.

- Static tests use only the standard library and always run.
- Browser tests need `playwright` + Chromium and are skipped when they are not installed.
"""
import functools
import http.server
import pathlib
import threading
from html.parser import HTMLParser

import pytest

PUBLIC = pathlib.Path(__file__).resolve().parents[2] / "frontend" / "public"
CALLING = PUBLIC / "screens" / "calling.html"


class _FooterParser(HTMLParser):
    """Collects interactive elements (button / a / input / select) inside the bottom <footer>."""

    def __init__(self):
        super().__init__()
        self.in_footer = False
        self.controls = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "footer":
            self.in_footer = True
        elif self.in_footer and (tag in ("button", "select", "input", "textarea") or (tag == "a" and "href" in a)):
            self.controls.append((tag, a))

    def handle_endtag(self, tag):
        if tag == "footer":
            self.in_footer = False


def _controls():
    p = _FooterParser()
    p.feed(CALLING.read_text(encoding="utf-8"))
    return p.controls


def test_exactly_three_controls_in_call_bar():
    ids = [a.get("id") for _, a in _controls()]
    assert ids == ["speaker-btn", "mute-btn", "end-call-btn"]


def test_no_control_navigates_away_from_the_call():
    for tag, a in _controls():
        assert tag == "button", f"{tag} would be a link/field, not a call button"
        assert a.get("type") == "button"
    assert "/audio-settings" not in "".join(str(a) for _, a in _controls())


def test_accessible_names_and_initial_toggle_states():
    by_id = {a["id"]: a for _, a in _controls()}
    assert by_id["mute-btn"]["aria-label"] == "Mute microphone"
    assert by_id["mute-btn"]["aria-pressed"] == "false"      # not muted yet
    assert by_id["speaker-btn"]["aria-label"] == "Speaker"
    assert by_id["speaker-btn"]["aria-pressed"] == "true"    # speaker starts on
    assert by_id["end-call-btn"]["aria-label"] == "End call"
    assert "aria-pressed" not in by_id["end-call-btn"]       # End is an action, not a toggle


def test_icons_are_hidden_from_screen_readers_and_end_button_stays_wired():
    html = CALLING.read_text(encoding="utf-8")
    for icon in ("mute-icon", "speaker-icon"):
        assert f'id="{icon}"' in html
    assert "getElementById('end-call-btn')?.addEventListener('click', () => { void stopCall(true); })" in html


# ---------------- browser behaviour (optional) ----------------

@pytest.fixture(scope="module")
def page_url():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(PUBLIC))
    handler.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    sync_api = pytest.importorskip("playwright.sync_api")
    with sync_api.sync_playwright() as pw:
        try:
            b = pw.chromium.launch()
        except Exception as exc:  # Chromium not installed
            pytest.skip(f"Chromium unavailable: {exc}")
        yield b
        b.close()


@pytest.fixture()
def frame(browser, page_url):
    """Load calling.html inside an iframe, the way the React shell does (prefs.js requires it)."""
    ctx = browser.new_context()
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(page_url) else r.abort())
    page = ctx.new_page()
    page.route(f"{page_url}/__shell", lambda r: r.fulfill(
        content_type="text/html",
        body='<iframe id="f" src="/screens/calling.html" style="width:600px;height:900px"></iframe>'))
    page.goto(f"{page_url}/__shell")
    fr = page.frame_locator("#f")
    fr.locator("#mute-btn").wait_for()
    yield page, fr
    ctx.close()


def test_browser_three_visible_controls_with_names(frame):
    _, fr = frame
    assert fr.locator("footer button, footer a").count() == 3
    assert fr.get_by_role("button", name="Mute microphone").count() == 1
    assert fr.get_by_role("button", name="Speaker").count() == 1
    assert fr.get_by_role("button", name="End call").count() == 1
    assert fr.get_by_role("link", name="Audio settings").count() == 0


def test_browser_mute_and_speaker_toggle_state(frame):
    _, fr = frame
    mute, spk = fr.locator("#mute-btn"), fr.locator("#speaker-btn")
    assert mute.get_attribute("aria-pressed") == "false"
    mute.click()
    assert mute.get_attribute("aria-pressed") == "true"
    assert fr.locator("#mute-icon").inner_text() == "mic_off"
    assert mute.get_attribute("aria-label") == "Mute microphone"   # stable name
    mute.click()
    assert mute.get_attribute("aria-pressed") == "false"

    assert spk.get_attribute("aria-pressed") == "true"
    spk.click()
    assert spk.get_attribute("aria-pressed") == "false"
    assert fr.locator("#speaker-icon").inner_text() == "volume_off"
    assert fr.locator("#remote-audio").evaluate("a => a.muted") is True
    spk.click()
    assert spk.get_attribute("aria-pressed") == "true"
    assert fr.locator("#remote-audio").evaluate("a => a.muted") is False


def test_browser_pressing_mute_or_speaker_never_navigates_or_reloads(frame):
    page, fr = frame
    fr.locator("#mute-btn").evaluate("el => { window.__marker = 'same-page'; }")
    fr.locator("#mute-btn").click()
    fr.locator("#speaker-btn").click()
    assert fr.locator("#mute-btn").evaluate("() => window.__marker") == "same-page"

def test_shell_keeps_calling_iframe_mounted_across_routes():
    shell = (PUBLIC.parents[0] / "src" / "main.jsx").read_text(encoding="utf-8")
    assert "loadedScreens" in shell
    assert "data-voxora-screen={slug}" in shell
    assert "the persistent calling iframe keeps WebRTC alive" in CALLING.read_text(encoding="utf-8")
    assert "voxora:screen-active" in shell


def test_presence_socket_only_runs_on_visible_screen():
    presence = (PUBLIC / "screens" / "call-presence.js").read_text(encoding="utf-8")
    assert "let isActiveScreen = false" in presence
    assert "voxora_call_active" in presence
    assert "voxora:screen-active" in presence

def test_call_owns_the_single_signalling_socket_during_navigation():
    html = CALLING.read_text(encoding="utf-8")
    presence = (PUBLIC / "screens" / "call-presence.js").read_text(encoding="utf-8")
    assert "sessionStorage.setItem('voxora_call_active', '1')" in html
    assert "sessionStorage.removeItem('voxora_call_active')" in html
    assert "sessionStorage.getItem('voxora_call_active') === '1'" in presence


def test_live_network_stats_are_visible_and_persisted():
    html = CALLING.read_text(encoding="utf-8")
    assert 'getStats()' in html
    assert 'setInterval(sampleStatsOnce, 1000)' in html
    assert 'id="technical-stats"' in html
    assert 'id="stats-panel"' in html
    for label in ("Download Bitrate", "Upload Bitrate", "Jitter", "Packet Loss", "RTT", "Data Used"):
        assert f">{label}</dt>" in html
    for removed in ("Developer diagnostics", "Media profile", "Observed bitrate", "toggleStats"):
        assert removed not in html
    payload_start = html.index("const payload = {", html.index("async function saveCallRecord"))
    payload_end = html.index("};", payload_start)
    payload = html[payload_start:payload_end]
    for field in ("bytes_sent", "bytes_received", "packet_loss", "jitter_ms", "rtt_ms"):
        assert field in payload
    assert 'await sampleStatsOnce();' in html


def test_speaker_device_selection_is_disabled_without_set_sink_id():
    audio = (PUBLIC / "screens" / "audio.js").read_text(encoding="utf-8")
    assert "if (!('setSinkId' in HTMLMediaElement.prototype))" in audio
    assert "spk.disabled = true" in audio
    assert "Output selection is not supported by this browser" in audio


def test_call_cleanup_is_idempotent_and_resets_transient_state():
    html = CALLING.read_text(encoding="utf-8")
    assert "if (callEnded) {" in html
    assert "navigateToDashboard();" in html
    assert "sessionStorage.removeItem('voxora_call_active')" in html
    assert "setText('call-duration', '00:00')" in html
    assert "callSeconds = 0" in html
    assert "callConnectedAt = null" in html
    assert "socket = null" in html
    assert "pc = null" in html
    assert "setTimeout(navigateToDashboard, 700)" in html


def test_each_new_call_route_gets_a_fresh_call_document():
    shell = (PUBLIC.parents[0] / "src" / "main.jsx").read_text(encoding="utf-8")
    assert "_voxora_call_instance" in shell
    assert "loc.key" in shell


def test_settings_keeps_incoming_call_presence_listener():
    settings = (PUBLIC / "screens" / "settings.html").read_text(encoding="utf-8")
    assert '<script src="/screens/call-presence.js"></script>' in settings

def test_call_stats_helpers_are_loaded_and_usage_uses_all_media():
    html = CALLING.read_text(encoding="utf-8")
    helper = PUBLIC / "screens" / "call-stats.js"
    assert helper.exists()
    assert 'src="/screens/call-stats.js"' in html
    assert "report.type === 'outbound-rtp'" in html
    assert "report.type === 'inbound-rtp'" in html
    assert "kind === 'video'" in html
    assert "N/A" in html


def test_dashboard_recent_calls_displays_saved_usage_amount():
    dashboard = (PUBLIC / "screens" / "dashboard.js").read_text(encoding="utf-8")
    assert "Number(call.data_mb || 0).toFixed(3)" in dashboard


def test_call_controls_are_pinned_and_screens_refresh_after_calls():
    html = CALLING.read_text(encoding="utf-8")
    assert 'id="call-controls"' in html
    assert "#call-controls { position: sticky; bottom: 0;" in html
    refresh = (PUBLIC / "screens" / "screen-refresh.js").read_text(encoding="utf-8")
    assert "voxora:screen-active" in refresh and "location.reload()" in refresh
    for page in ("dashboard", "analytics", "ai-assistant"):
        assert '/screens/screen-refresh.js' in (PUBLIC / "screens" / f"{page}.html").read_text(encoding="utf-8")


def test_final_stats_are_saved_before_leaving_the_call_screen():
    html = CALLING.read_text(encoding="utf-8")
    stop = html[html.index("async function stopCall"):]
    assert stop.index("await flushStatsBeforeEnd();") < stop.index("const savePromise = saveCallRecord(")
    assert stop.index("await Promise.race([savePromise") < stop.index("setTimeout(navigateToDashboard, 700)")
