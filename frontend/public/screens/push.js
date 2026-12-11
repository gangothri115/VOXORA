/* Explicit opt-in/out for Web Push. No subscription is created until the user clicks Enable. */
(() => {
  'use strict';
  const enable = document.getElementById('push-enable-btn');
  const disable = document.getElementById('push-disable-btn');
  const status = document.getElementById('push-status');
  if (!enable || !disable || !status) return;

  const api = window.VOXORA_API_BASE ||
    (['localhost', '127.0.0.1'].includes(location.hostname)
      ? `${location.protocol}//${location.hostname}:8000`
      : location.origin);
  const token = () => localStorage.getItem('voxora_access_token') || '';
  const say = text => { status.textContent = text; };
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  function decodeKey(value) {
    const padding = '='.repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }

  async function currentSubscription() {
    const reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
  }

  async function refresh() {
    if (!supported) {
      enable.disabled = true;
      say('Push notifications are not supported in this browser.');
      return;
    }
    try {
      const sub = await currentSubscription();
      enable.classList.toggle('hidden', !!sub);
      disable.classList.toggle('hidden', !sub);
      if (sub) say('Enabled in this browser.');
      else say(Notification.permission === 'denied'
        ? 'Notifications are blocked in browser settings.'
        : 'Off — enable only if you want incoming-call notifications.');
    } catch {
      say('Could not check notification status.');
    }
  }

  enable.addEventListener('click', async () => {
    enable.disabled = true;
    try {
      if (!supported) throw new Error('This browser does not support Web Push.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Notification permission was not granted.');
      const auth = { Authorization: `Bearer ${token()}` };
      const keyResponse = await fetch(`${api}/api/push/public-key`, { headers: auth });
      if (!keyResponse.ok) throw new Error(keyResponse.status === 503
        ? 'Push notifications are not configured on the server yet.'
        : 'Could not load notification settings.');
      const { public_key } = await keyResponse.json();
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeKey(public_key),
        });
      }
      const response = await fetch(`${api}/api/push/subscribe`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!response.ok) {
        await sub.unsubscribe();
        throw new Error('Could not save this notification subscription.');
      }
      say('Enabled. You can turn it off here at any time.');
    } catch (error) {
      say(error.message || 'Could not enable notifications.');
    } finally {
      enable.disabled = false;
      await refresh();
    }
  });

  disable.addEventListener('click', async () => {
    disable.disabled = true;
    try {
      const sub = await currentSubscription();
      if (sub) {
        const response = await fetch(`${api}/api/push/subscribe`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        if (!response.ok) throw new Error('Could not remove the server subscription.');
        await sub.unsubscribe();
      }
      say('Disabled for this browser.');
    } catch (error) {
      say(error.message || 'Could not disable notifications.');
    } finally {
      disable.disabled = false;
      await refresh();
    }
  });

  refresh();
})();
