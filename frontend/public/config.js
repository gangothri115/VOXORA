/* VOXORA runtime configuration (loaded before every screen).
 * Default behaviour:
 *   - Vite dev server (port 5173) or localhost  -> API on the same host, port 8000
 *   - Anything else (production)                -> same origin (reverse proxy serves /api and /ws)
 * To point at a different API host in production, set window.VOXORA_API_BASE here,
 * e.g.  window.VOXORA_API_BASE = 'https://api.example.com';
 * Use https:// so the WebSocket automatically becomes wss://.
 */
(() => {
  if (window.VOXORA_API_BASE) return;
  const dev = ['localhost', '127.0.0.1'].includes(location.hostname) || location.port === '5173';
  window.VOXORA_API_BASE = dev ? `${location.protocol}//${location.hostname}:8000` : 'https://voxora-api-cvm8.onrender.com';
})();
