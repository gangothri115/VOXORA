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
      style={{
        position: 'fixed',
        right: 14,
        bottom: isCalling ? 14 : 74,
        zIndex: 99999,
        padding: '6px 12px',
        borderRadius: 9999,
        fontSize: 12,
        fontWeight: 600,
        letterSpacing: '0.01em',
        color: '#fff',
        border: '1px solid rgba(255,255,255,0.14)',
        boxShadow: '0 6px 18px rgba(0,0,0,0.28)',
        pointerEvents: 'none',
        background: online ? '#087f5b' : '#b45309',
      }}
    >
      {online ? '● Online' : '● Offline — calls unavailable'}
    </div>
  );
}

function Frame() {
  const loc = useLocation();
  const navigate = useNavigate();
  const [sessionValid, setSessionValid] = useState(() => hasValidLocalToken());
  const file = loc.pathname.split('/').filter(Boolean)[0] || (sessionValid ? 'dashboard' : 'authentication');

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
      if (localStorage.getItem('voxora_access_token')) {
        clearSessionStorage();
      }
      return;
    }

    let cancelled = false;
    const token = localStorage.getItem('voxora_access_token');
    fetch(`${getApiBase()}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(res => {
        if (cancelled) return;
        if (res.status === 401) {
          clearSessionStorage();
          setSessionValid(false);
          if (!publicScreens.has(file)) {
            navigate('/authentication', { replace: true });
          }
        }
      })
      .catch(() => {
        // Offline or unreachable backend: preserve local session state until online.
      });

    return () => {
      cancelled = true;
    };
  }, [loc.pathname, file, navigate]);

  const params = new URLSearchParams(loc.search);
  const authFlowQuery = params.has('token') || params.has('tab') || params.has('oauth_code') || params.has('oauth_2fa');

  if (!publicScreens.has(file) && !sessionValid) {
    return <Navigate to="/authentication" replace />;
  }

  if (file === 'authentication' && sessionValid && !authFlowQuery) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <iframe
      key={file}
      title={`VOXORA ${file} screen`}
      src={`/screens/${file}.html${loc.search}${loc.hash}`}
      style={{ width: '100%', height: '100vh', border: 0, display: 'block' }}
    />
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
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        {screens.map(slug => (
          <Route key={slug} path={`/${slug}`} element={<Frame />} />
        ))}
        <Route path="*" element={<RootRedirect />} />
      </Routes>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
);
