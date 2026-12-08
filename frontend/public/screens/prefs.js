/* VOXORA shared preferences, navigation, theme persistence, and auth helpers.
 * Source of truth for account prefs = backend (/api/preferences).
 * localStorage holds a theme cache so the right theme paints before first render.
 */
(() => {
  'use strict';
  const THEME_CACHE = 'voxora_theme_cache';
  const root = document.documentElement;

  const applyTheme = theme => {
    if (theme !== 'light' && theme !== 'dark') return;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    try { localStorage.setItem(THEME_CACHE, theme); } catch {}
  };

  // Synchronous theme paint before first render.
  try { applyTheme(localStorage.getItem(THEME_CACHE) || 'dark'); } catch {}

  // Ensure direct hits to /screens/*.html outside the React shell redirect to canonical routes.
  if (window === window.top && location.pathname.startsWith('/screens/') && location.pathname.endsWith('.html')) {
    const slug = location.pathname.slice('/screens/'.length, -'.html'.length) || 'authentication';
    location.replace(`/${slug}${location.search}${location.hash}`);
    return;
  }

  // Inject shared VOXORA design-system polish stylesheet once.
  if (!document.querySelector('link[href="/screens/voxora-ui.css"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/screens/voxora-ui.css';
    (document.head || root).appendChild(link);
  }

  const API = window.VOXORA_API_BASE ||
    (['localhost', '127.0.0.1'].includes(location.hostname)
      ? `${location.protocol}//${location.hostname}:8000`
      : location.origin);
  const token = () => localStorage.getItem('voxora_access_token');

  window.voxoraNavigate = to => {
    if (!to) return;
    const normalized = to.replace(/^\/screens\/([a-z0-9-]+)\.html/i, '/$1');
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'voxora:navigate', to: normalized }, window.location.origin);
    } else {
      window.location.href = normalized;
    }
  };

  window.voxoraClearSession = () => {
    localStorage.removeItem('voxora_access_token');
    localStorage.removeItem('voxora_user');
    sessionStorage.removeItem('voxora_incoming_call');
    sessionStorage.removeItem('voxora_call_target_id');
    sessionStorage.removeItem('voxora_call_target_name');
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'voxora:auth-changed' }, window.location.origin);
    }
  };

  window.voxoraLogout = async () => {
    const t = token();
    if (t) {
      try {
        await fetch(`${API}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${t}` },
        });
      } catch {
        // Clear local session even if backend is unreachable.
      }
    }
    window.voxoraClearSession();
    window.voxoraNavigate('/authentication');
  };

  window.voxoraGetWsUrl = async () => {
    const t = token();
    if (!t) throw new Error('Authentication required');
    const resp = await fetch(`${API}/api/auth/ws-ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t}` },
    });
    if (resp.status === 401) {
      window.voxoraClearSession();
      window.voxoraNavigate('/authentication');
      throw new Error('Session expired');
    }
    if (!resp.ok) throw new Error(`Could not obtain WebSocket ticket (${resp.status})`);
    const data = await resp.json();
    const wsBase = API.replace(/^http/, 'ws');
    return `${wsBase}/ws/calls?ticket=${encodeURIComponent(data.ticket)}`;
  };

  // Intercept internal route & legacy /screens/*.html links so navigation always updates the top URL.
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const anchor = event.target.closest('a[href]');
    if (!anchor) return;
    const rawHref = anchor.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) return;
    if (anchor.target && anchor.target !== '_self' && anchor.target !== '_top') return;

    let parsed;
    try {
      parsed = new URL(anchor.href, location.origin);
    } catch {
      return;
    }
    if (parsed.origin !== location.origin) return;

    const screenMatch = parsed.pathname.match(/^\/screens\/([a-z0-9-]+)\.html$/i);
    const routeMatch = parsed.pathname.match(/^\/(landing|dashboard|calling|network-mode|privacy|analytics|ai-assistant|authentication|contacts|audio-settings|settings)$/);
    if (screenMatch || routeMatch) {
      event.preventDefault();
      const targetPath = screenMatch ? `/${screenMatch[1]}` : parsed.pathname;
      window.voxoraNavigate(`${targetPath}${parsed.search}${parsed.hash}`);
    }
  });

  let current = null;
  const listeners = [];

  async function api(method, body) {
    const t = token();
    if (!t) throw new Error('Not signed in');
    const r = await fetch(`${API}/api/preferences`, {
      method,
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 401) {
      window.voxoraClearSession();
      window.voxoraNavigate('/authentication');
      throw new Error('Session expired. Please sign in again.');
    }
    if (!r.ok) throw new Error(`Could not save preferences (${r.status})`);
    return r.json();
  }

  const toast = (message, isError) => {
    if (typeof window.showToast === 'function' && document.getElementById('settings-toast-text')) {
      window.showToast(message, isError);
      return;
    }
    let el = document.getElementById('voxora-pref-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'voxora-pref-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;top:20px;right:20px;z-index:9999;padding:12px 18px;border-radius:12px;color:#fff;font-size:14px;box-shadow:0 8px 24px rgba(0,0,0,.3);max-width:360px';
      document.body.appendChild(el);
    }
    el.style.background = isError ? '#b91c1c' : '#1c50d4';
    el.textContent = message;
    el.style.display = 'block';
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { el.style.display = 'none'; }, 3200);
  };

  const prefs = {
    get: () => current,
    onChange: fn => listeners.push(fn),
    toast,
    applyTheme,
    async load() {
      if (!token()) return null;
      try {
        current = await api('GET');
        applyTheme(current.theme);
        listeners.forEach(fn => fn(current));
      } catch (e) {
        console.error('VOXORA preferences:', e);
      }
      return current;
    },
    async save(patch, successMessage) {
      try {
        current = await api('PATCH', patch);
        applyTheme(current.theme);
        listeners.forEach(fn => fn(current));
        if (successMessage) toast(successMessage);
        return true;
      } catch (e) {
        console.error('VOXORA preferences:', e);
        toast(e.message || 'Could not save preference.', true);
        return false;
      }
    },
  };
  window.VoxoraPrefs = prefs;

  function bindGlobalThemeButtons() {
    document
      .querySelectorAll('button[aria-label="Toggle theme"], button[aria-label="Toggle light and dark theme"]')
      .forEach(btn => {
        if (btn.dataset.voxoraThemeBound) return;
        btn.dataset.voxoraThemeBound = '1';
        btn.removeAttribute('onclick');
        btn.setAttribute('aria-pressed', String(root.classList.contains('dark')));
        btn.addEventListener('click', async () => {
          const previous = root.classList.contains('dark') ? 'dark' : 'light';
          const next = previous === 'dark' ? 'light' : 'dark';
          applyTheme(next);
          btn.setAttribute('aria-pressed', String(next === 'dark'));
          if (token()) {
            const ok = await prefs.save({ theme: next });
            if (!ok) {
              applyTheme(previous);
              btn.setAttribute('aria-pressed', String(previous === 'dark'));
            }
          }
        });
      });

    prefs.onChange(p => {
      document
        .querySelectorAll('button[aria-label="Toggle theme"], button[aria-label="Toggle light and dark theme"]')
        .forEach(btn => btn.setAttribute('aria-pressed', String(p.theme === 'dark')));
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    bindGlobalThemeButtons();
    await prefs.load();
    if (!current) return;
    if (location.pathname.endsWith('/settings.html') || location.pathname === '/settings') {
      setupSettings();
    }
  });

  // ---- Settings screen (preferences + appearance) ----
  const LANGS = { 'English (US)': 'en', Spanish: 'es', French: 'fr', German: 'de', Arabic: 'ar', Japanese: 'ja' };

  function disable(el, note) {
    el.disabled = true;
    el.setAttribute('aria-disabled', 'true');
    el.title = note;
    el.classList.add('opacity-50', 'cursor-not-allowed');
    el.removeAttribute('onclick');
  }

  function setupSettings() {
    const lang = document.getElementById('lang-select');
    if (lang) {
      lang.removeAttribute('onchange');
      [...lang.options].forEach(o => { o.value = LANGS[o.textContent.trim()] || 'en'; });
      lang.value = current.language;
      lang.addEventListener('change', async () => {
        const previous = current.language;
        const ok = await prefs.save(
          { language: lang.value },
          'Language saved to your account. Interface translation is not available yet — VOXORA currently displays in English.'
        );
        if (!ok) lang.value = previous;
      });
    }

    const paintThemeButtons = theme => {
      document.querySelectorAll('button[data-theme-choice]').forEach(btn => {
        const active = btn.dataset.themeChoice === theme;
        btn.setAttribute('aria-pressed', String(active));
        btn.classList.toggle('border-light-primary', active);
        btn.classList.toggle('dark:border-dark-primary', active);
        btn.classList.toggle('border-2', active);
      });
    };

    document.querySelectorAll('button[onclick*="classList.add(\'dark\')"], button[onclick*="classList.remove(\'dark\')"]')
      .forEach(btn => {
        const theme = btn.getAttribute('onclick').includes('.add(') ? 'dark' : 'light';
        btn.dataset.themeChoice = theme;
        btn.removeAttribute('onclick');
        btn.addEventListener('click', async () => {
          const previous = current.theme;
          applyTheme(theme);
          paintThemeButtons(theme);
          if (!(await prefs.save({ theme }, `${theme === 'dark' ? 'Dark' : 'Light'} theme saved to your account.`))) {
            applyTheme(previous);
            paintThemeButtons(previous);
          }
        });
      });
    paintThemeButtons(current.theme);
    prefs.onChange(p => paintThemeButtons(p.theme));

    const byLabel = {
      'Hide ongoing-call status': 'hide_busy_status',
      'Weak-network optimization alerts': 'notify_weak_network',
    };
    document.querySelectorAll('main label').forEach(label => {
      const text = label.textContent.replace(/\s+/g, ' ').trim();
      const box = label.querySelector('input[type="checkbox"]');
      if (!box) return;
      const key = Object.keys(byLabel).find(k => text.startsWith(k));
      if (key) {
        box.checked = Boolean(current[byLabel[key]]);
        box.addEventListener('change', async () => {
          const want = box.checked;
          if (!(await prefs.save({ [byLabel[key]]: want }, 'Preference saved to your account.'))) {
            box.checked = !want;
          }
        });
      } else if (text.startsWith('Weekly data consumption digest')) {
        box.checked = false;
        disable(box, 'Weekly email digest requires SMTP mail delivery configuration.');
        const span = label.querySelector('span');
        if (span && !span.textContent.includes('(SMTP required)')) {
          span.textContent = `${span.textContent.trim()} (requires SMTP)`;
        }
      }
    });
  }
})();
