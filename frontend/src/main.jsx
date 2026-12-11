import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import './style.css';

const screens = [
  'landing',
  'dashboard',
  'calling',
  'network-mode',
  'privacy',
  'analytics',
  'ai-assistant',
  'authentication',
  'contacts',
  'audio-settings',
  'settings',
];

const publicScreens = new Set(['landing', 'authentication']);

function getApiBase() {
  if (window.VOXORA_API_BASE) return window.VOXORA_API_BASE;
  const dev = ['localhost', '127.0.0.1'].includes(window.location.hostname) || window.location.port === '5173';
  return dev ? `${window.location.protocol}//${window.location.hostname}:8000` : window.location.origin;
}

function hasValidLocalToken() {
  const token = localStorage.getItem('voxora_access_token');
  if (!token) return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    if (payload.scope && payload.scope !== 'access') return false;
    if (!payload.exp) return true;
    return payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

function clearSessionStorage() {
  localStorage.removeItem('voxora_access_token');
  localStorage.removeItem('voxora_user');
}

function ConnectivityStatus() {
  const [online, setOnline] = useState(navigator.onLine);
  const loc = useLocation();
  const isCalling = loc.pathname.startsWith('/calling');

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .catch(error => console.error('VOXORA offline setup failed:', error));
    }

    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`voxora-conn ${online ? 'is-online' : 'is-offline'}${isCalling ? ' is-calling' : ''}`}
    >
      <span aria-hidden="true">●</span>
      <span className="voxora-conn-text">{online ? ' Online' : ' Offline — calls unavailable'}</span>
    </div>
  );
}

function ScreenHost() {
  const loc = useLocation();
  const navigate = useNavigate();
  const [sessionValid, setSessionValid] = useState(() => hasValidLocalToken());
  const [loadedScreens, setLoadedScreens] = useState(() => new Set());
  const [screenSources, setScreenSources] = useState({});
  const file = loc.pathname.split('/').filter(Boolean)[0] || (sessionValid ? 'dashboard' : 'authentication');

  useEffect(() => {
    setLoadedScreens(previous => {
      const next = new Set(previous);
      next.add(file);
      return next;
    });
    // A call screen is loaded only when entering a call. Once loaded, its iframe
    // remains mounted while other screens are shown, preserving WebRTC and signalling.
    if (file === 'calling') {
      // Keep the calling iframe alive while navigating away during a call, but
      // give every new /calling history entry a fresh document and fresh call
      // state. This prevents a completed call's flags/timers/socket being reused.
      const callParams = new URLSearchParams(loc.search);
      callParams.set('_voxora_call_instance', loc.key || 'initial');
      setScreenSources(previous => ({
        ...previous,
        calling: `/screens/calling.html?${callParams.toString()}${loc.hash}`,
      }));
    } else if (file === 'authentication') {
      setScreenSources(previous => ({
        ...previous,
        authentication: `/screens/authentication.html${loc.search}${loc.hash}`,
      }));
    } else {
      setScreenSources(previous => previous[file] ? previous : ({
        ...previous, [file]: `/screens/${file}.html`,
      }));
    }
  }, [file, loc.search, loc.hash, loc.key]);

  useEffect(() => {
    const handleMessage = event => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (data && data.type === 'voxora:navigate' && typeof data.to === 'string') {
        navigate(data.to);
      } else if (data && data.type === 'voxora:auth-changed') {
        setSessionValid(hasValidLocalToken());
      }
    };
    const handleStorage = event => {
      if (event.key === 'voxora_access_token') {
        setSessionValid(hasValidLocalToken());
      }
    };
    window.addEventListener('message', handleMessage);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('storage', handleStorage);
    };
  }, [navigate]);

  useEffect(() => {
    const localValid = hasValidLocalToken();
    setSessionValid(localValid);
    if (!localValid) {
      if (localStorage.getItem('voxora_access_token')) clearSessionStorage();
      return;
    }

    let cancelled = false;
    const token = localStorage.getItem('voxora_access_token');
    fetch(`${getApiBase()}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(res => {
      if (cancelled) return;
      if (res.status === 401) {
        clearSessionStorage();
        setSessionValid(false);
        if (!publicScreens.has(file)) navigate('/authentication', { replace: true });
      }
    }).catch(() => {
      // Offline or unreachable backend: preserve local session state until online.
    });
    return () => { cancelled = true; };
  }, [loc.pathname, file, navigate]);

  const params = new URLSearchParams(loc.search);
  const authFlowQuery = params.has('token') || params.has('tab') || params.has('oauth_code') || params.has('oauth_2fa');

  useEffect(() => {
    // Only the visible screen owns the lightweight incoming-call presence socket.
    // The calling screen owns its dedicated call-signalling socket.
    const active = file;
    document.querySelectorAll('iframe[data-voxora-screen]').forEach(frame => {
      try {
        frame.contentWindow?.postMessage({
          type: 'voxora:screen-active',
          active: frame.dataset.voxoraScreen === active,
        }, window.location.origin);
      } catch {}
    });
  }, [file, loadedScreens]);

  if (!publicScreens.has(file) && !sessionValid) {
    return <Navigate to="/authentication" replace />;
  }
  if (file === 'authentication' && sessionValid && !authFlowQuery) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="voxora-screen-host">
      {screens.filter(slug => loadedScreens.has(slug)).map(slug => (
        <iframe
          key={slug}
          data-voxora-screen={slug}
          title={`VOXORA ${slug} screen`}
          src={screenSources[slug] || `/screens/${slug}.html`}
          className="voxora-frame"
          style={{ display: slug === file ? 'block' : 'none' }}
          aria-hidden={slug !== file}
          tabIndex={slug === file ? 0 : -1}
          onLoad={event => {
            event.currentTarget.contentWindow?.postMessage({
              type: 'voxora:screen-active',
              active: slug === file,
            }, window.location.origin);
          }}
        />
      ))}
    </div>
  );
}

function RootRedirect() {
  const valid = hasValidLocalToken();
  return <Navigate to={valid ? '/dashboard' : '/authentication'} replace />;
}

function App() {
  return (
    <BrowserRouter>
      <ConnectivityStatus />
      <ScreenHost />
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        {screens.map(slug => (
          <Route key={slug} path={`/${slug}`} element={null} />
        ))}
        <Route path="*" element={<RootRedirect />} />
      </Routes>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
);
