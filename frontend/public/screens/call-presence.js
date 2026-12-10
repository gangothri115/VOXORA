// VOXORA_RELAY_TEST_PERSISTENCE
if (new URLSearchParams(window.location.search).get('turnTest') === '1') {
  sessionStorage.setItem('voxora_turn_test', '1');
}


// Built-in incoming-call ringtone (Web Audio, no audio files). Shared by the incoming-call
// banner below and the preview control in Settings. Preference is local to this browser.
(() => {
  if (window.voxoraRingtone) return;
  const PREF_KEY = 'voxora_ringtone_enabled';
  const active = new Set();

  const isEnabled = () => {
    try { return localStorage.getItem(PREF_KEY) !== '0'; } catch { return true; }
  };
  const setEnabled = on => {
    try { localStorage.setItem(PREF_KEY, on ? '1' : '0'); } catch {}
  };

  // Starts a repeating two-note ring. Returns { stop() } or null if audio is unavailable.
  function start() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const note = (freq, at, dur) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(0.08, at + 0.03);
        g.gain.linearRampToValueAtTime(0, at + dur);
        o.connect(g);
        g.connect(ctx.destination);
        o.start(at);
        o.stop(at + dur + 0.02);
      };
      const ring = () => {
        const t0 = ctx.currentTime;
        note(480, t0, 0.35);
        note(620, t0 + 0.45, 0.35);
      };
      ring();
      const timer = setInterval(ring, 2500);
      const handle = {
        stop() {
          if (!active.delete(handle)) return;
          clearInterval(timer);
          ctx.close().catch(() => {});
        },
      };
      active.add(handle);
      return handle;
    } catch {
      return null;
    }
  }

  window.voxoraRingtone = { isEnabled, setEnabled, start };
  // Never keep ringing after the page is left.
  window.addEventListener('pagehide', () => [...active].forEach(h => h.stop()));
})();

(() => {
  if (!('WebSocket' in window)) return;
  if (window.__voxoraPresence) return;
  window.__voxoraPresence = true;

  let socket = null;
  let ticketRequestInFlight = false;
  let isActiveScreen = false;
  let reconnectTimer = null;
  let activePrompt = false;
  let stoppedForAuthentication = false;
  let attempts = 0;
  const MAX_ATTEMPTS = 8;
  let dismissBanner = null;
  let activeCaller = null;

  function showIncomingBanner(message, done) {
    const caller = message.from_name || 'VOXORA user';
    const box = document.createElement('div');
    box.className = 'voxora-incoming-banner';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-label', `Incoming call from ${caller}`);
    box.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:100000;' +
      'background:#101827;color:#fff;border:1px solid #527BFF;border-radius:14px;padding:14px 18px;' +
      'box-shadow:0 12px 32px rgba(0,0,0,.45);display:flex;gap:12px;align-items:center;flex-wrap:wrap;' +
      'max-width:calc(100vw - 24px);font:14px system-ui,sans-serif';

    const text = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${caller} is calling`;
    const sub = document.createElement('div');
    sub.style.cssText = 'font-size:12px;opacity:.75';
    const ringtoneOn = !message.silent && window.voxoraRingtone && window.voxoraRingtone.isEnabled();
    sub.textContent = message.silent
      ? 'Silent — ringtone muted by your privacy settings'
      : (ringtoneOn ? 'VOXORA voice call' : 'VOXORA voice call · ringtone is off in this browser');
    text.append(title, sub);

    let tone = null;
    let expiry = null;
    const finish = accepted => {
      clearTimeout(expiry);
      tone?.stop();
      box.remove();
      dismissBanner = null;
      activeCaller = null;
      done(accepted);
    };
    dismissBanner = () => finish(null);
    activeCaller = message.from;
    expiry = setTimeout(() => finish(null), 40000);

    const btn = (label, bg, accepted) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = `background:${bg};color:#fff;border:0;border-radius:10px;padding:10px 16px;min-height:44px;font-weight:600;cursor:pointer`;
      b.addEventListener('click', () => finish(accepted));
      return b;
    };
    const accept = btn('Accept', '#087f5b', true);
    box.append(text, accept, btn('Reject', '#b91c1c', false));
    document.body.appendChild(box);
    accept.focus();

    if (ringtoneOn) tone = window.voxoraRingtone.start();
  }

  async function getWsUrl() {
    if (typeof window.voxoraGetWsUrl === 'function') {
      return window.voxoraGetWsUrl();
    }
    const token = localStorage.getItem('voxora_access_token');
    const apiBase = window.VOXORA_API_BASE ||
      (['localhost', '127.0.0.1'].includes(location.hostname)
        ? `${location.protocol}//${location.hostname}:8000`
        : location.origin);
    const resp = await fetch(`${apiBase}/api/auth/ws-ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) throw new Error(`Ticket error ${resp.status}`);
    const { ticket } = await resp.json();
    const wsBase = apiBase.replace(/^http/, 'ws');
    return `${wsBase}/ws/calls?ticket=${encodeURIComponent(ticket)}`;
  }

  async function connect() {
    clearTimeout(reconnectTimer);

    if (!isActiveScreen || !navigator.onLine || stoppedForAuthentication || sessionStorage.getItem('voxora_call_active') === '1') return;

    const token = localStorage.getItem('voxora_access_token');
    if (!token) return;

    if (
      socket &&
      (socket.readyState === WebSocket.OPEN ||
       socket.readyState === WebSocket.CONNECTING)
    ) return;

    if (ticketRequestInFlight) return;
    ticketRequestInFlight = true;
    let wsUrl;
    try {
      wsUrl = await getWsUrl();
    } catch (err) {
      ticketRequestInFlight = false;
      if (String(err?.message || '').includes('Session expired')) {
        stoppedForAuthentication = true;
        return;
      }
      if (attempts < MAX_ATTEMPTS) {
        attempts += 1;
        reconnectTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempts));
      }
      return;
    }
    ticketRequestInFlight = false;
    if (!isActiveScreen || sessionStorage.getItem('voxora_call_active') === '1' ||
        stoppedForAuthentication || !navigator.onLine) return;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;

    socket = new WebSocket(wsUrl);

    socket.onopen = () => { attempts = 0; };

    socket.onmessage = event => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      if (message.type === 'hangup' && dismissBanner && message.from === activeCaller) {
        dismissBanner();
        return;
      }

      if (message.type === 'incoming_call' && !activePrompt) {
        activePrompt = true;
        showIncomingBanner(message, accepted => {
          activePrompt = false;
          if (accepted) {
            sessionStorage.setItem('voxora_incoming_call', JSON.stringify({
              from: message.from,
              name: message.from_name || 'VOXORA user',
            }));
            const target = `/calling?incoming=1&from=${encodeURIComponent(message.from)}`;
            if (typeof window.voxoraNavigate === 'function') {
              window.voxoraNavigate(target);
            } else {
              window.top.location.href = target;
            }
          } else if (accepted === false && socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'rejected', to: message.from }));
          }
        });
      }
    };

    socket.onclose = event => {
      socket = null;

      if (event.code === 4401) {
        stoppedForAuthentication = true;
        console.warn('VOXORA call presence: sign in again to reconnect.');
        return;
      }

      if (event.code === 4001 || !isActiveScreen) return;

      if (attempts >= MAX_ATTEMPTS) {
        console.warn('VOXORA call presence: gave up reconnecting; reload or come back online to retry.');
        return;
      }
      attempts += 1;
      reconnectTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempts));
    };

    socket.onerror = () => {};
  }


  // The React shell keeps visited screens mounted so an active WebRTC call survives
  // route changes. Only the visible authenticated screen owns the incoming-call
  // presence socket; inactive iframes must not replace that user's live socket.
  window.addEventListener('message', event => {
    if (event.origin !== window.location.origin || event.data?.type !== 'voxora:screen-active') return;
    const nextActive = event.data.active === true;
    if (nextActive === isActiveScreen) return;
    isActiveScreen = nextActive;
    if (isActiveScreen) {
      attempts = 0;
      connect();
    } else {
      clearTimeout(reconnectTimer);
      if (dismissBanner) dismissBanner();
      if (socket && socket.readyState < WebSocket.CLOSING) {
        const old = socket;
        socket = null;
        try { old.close(1000, 'Screen inactive'); } catch {}
      }
    }
  });

  window.addEventListener('online', () => { attempts = 0; connect(); });

  // Leaving the page: drop any pending incoming-call prompt (stops its ringtone, no reject is sent).
  window.addEventListener('pagehide', () => { if (dismissBanner) dismissBanner(); });

  window.addEventListener('storage', event => {
    if (event.key === 'voxora_access_token') {
      stoppedForAuthentication = false;
      connect();
    }
  });
})();
