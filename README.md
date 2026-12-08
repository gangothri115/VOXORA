# VOXORA
**Clear Voice. Less Data. More Privacy.**

Privacy-focused, low-bandwidth, browser-based voice calling (WebRTC audio, WebSocket signalling, FastAPI backend on PostgreSQL in production, SQLite for local dev/tests, MySQL still supported, React/Vite shell hosting individual HTML screens).

## Features
- Registration, login (Argon2 password hashing, JWT), profile
- Contacts with category, favourite, **priority** and **emergency** flags
- Real-time voice calls (WebRTC/Opus, STUN/TURN) with WebSocket signalling
- Call history and analytics from real recorded call data (RTT/jitter/loss where the browser reports them)
- **Account preferences stored in the database**: theme, language, privacy settings (restored on any browser after login)
- **Smart Call Privacy enforced by the backend** for VOXORA calls: availability mode, silent mode, priority/emergency contacts
- Audio settings: real microphone/speaker listing, live microphone level test, speaker test tone, echo/noise/gain options
- Rule-based diagnostics assistant (no AI model connected)
- Installable PWA (network-first service worker)

## Architecture
`frontend/` Vite+React shell → loads `frontend/public/screens/*.html` in an iframe. Shared scripts: `config.js` (API URL), `prefs.js` (preferences/theme), `call-presence.js` (incoming-call banner, one WebSocket per page), `privacy.js`, `contacts.js`, `audio.js`.
`backend/app/` FastAPI: `routes/` (auth, contacts, calls WebSocket, history, preferences), `services/` (auth, privacy policy, rate limiter), `models/`, `schemas/`.

## Setup
Requirements: Python 3.10+, Node 18+ (20 recommended), a database: PostgreSQL 14+ (recommended for production, e.g. Neon), SQLite (zero-setup local dev) or MySQL 8.

### 1. Database
Pick one. The backend chooses the driver from `DATABASE_URL`.

**PostgreSQL / Neon (production).** Create a database and role (or copy the connection string from the Neon dashboard), then:
```bash
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require
```
`postgres://` and `postgresql://` URLs are used with the bundled `psycopg` 3 driver automatically. Keep `sslmode=require` for hosted databases. Optional: `DB_POOL_RECYCLE` (seconds, default 300) controls how long pooled connections live before being replaced, which suits providers that close idle connections. Run `python migrate.py` once against the new database (see below).

**SQLite (local dev):** `DATABASE_URL=sqlite:///./voxora-dev.db`

**MySQL 8:**
```sql
CREATE DATABASE voxora CHARACTER SET utf8mb4;
CREATE USER 'voxora_user'@'localhost' IDENTIFIED BY 'choose-a-password';
GRANT ALL ON voxora.* TO 'voxora_user'@'localhost';
```

### 2. Backend
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp ../.env.example .env        # then edit .env (see below)
python migrate.py              # creates missing tables + adds contacts.emergency (idempotent, additive only)
uvicorn app.main:app --host 0.0.0.0 --port 8000
```
API docs: http://localhost:8000/docs · Health check: `/health`

### 3. Frontend
```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in frontend/dist
```

## Environment variables (`backend/.env`)
See `.env.example` if present. Required: `DATABASE_URL`, `JWT_SECRET` (32+ chars). Recommended: `CORS_ORIGINS`, `TURN_URL`/`TURN_USERNAME`/`TURN_CREDENTIAL`.

## Database migrations
`python migrate.py` after every update (and once on a fresh PostgreSQL database). It only creates missing tables/columns/indexes; it never drops or rewrites data. It is idempotent, PostgreSQL-aware (real boolean defaults, `IF NOT EXISTS`, single transaction) and does not move data between databases: to switch an existing deployment from MySQL to PostgreSQL you must export/import the data separately. `create_all()` alone does **not** alter existing tables.

## Testing
```bash
cd backend && source .venv/bin/activate
python -m pytest tests -v                        # API, authorization, privacy enforcement, WebSocket tests (temporary SQLite DB)
```
Optional real-PostgreSQL checks: point `TEST_POSTGRES_URL` at a **disposable** PostgreSQL database; `tests/test_database_config.py` then also runs migration tests inside a throwaway schema it creates and drops. They are skipped when the variable is unset.
```bash
python -m unittest tests.test_privacy_policy     # dependency-free policy tests
```
Manual tests still required (need two browsers/devices): calls in both directions, TURN relay-only, incoming call while on each screen, WebSocket drop/reconnect, microphone permission denial, mobile layout, PWA install.

## WebSocket signalling (`/ws/calls?ticket=<single-use ticket>`)
Obtain a 30-second single-use ticket with `POST /api/auth/ws-ticket` (Bearer JWT). The JWT itself is never put in the URL.
Client→server: `call`, `accepted`, `rejected`, `offer`, `answer`, `ice`, `hangup`, `ready` (with `to` = user id). Server→client: `connected`, `incoming_call` (adds `silent`, `suppressed`, `reason`), `ringing`/`offline` (to caller), forwarded messages with `from`, `peer_disconnected` (only to users you signalled with), `error`. Close codes: 4401 auth failed, 4001 replaced by newer connection, 4408 rate limited, 1009 message too large.
One connection per user is kept (a new connection replaces the old one).

## Privacy rules (backend-enforced)
Evaluated when a call is initiated, using the **receiver's** settings and how they classified the caller:
- *Allow All* (default): normal ring.
- *Priority & Emergency Only*: others arrive silently (`suppressed`).
- *Emergency Bypass Only*: only contacts flagged **Emergency** ring; priority alone does not.
- *Silent mode*: non-priority callers arrive without ringtone.
Calls are never dropped and the caller is never told "offline" because of these rules; the receiver can always accept or reject. Callers who are not in the receiver's contacts keep the previous behaviour (normal ring in Allow All).
**Limitation:** these rules govern VOXORA browser calls only. They cannot affect SIM/cellular calls or other apps.

## WebRTC / STUN / TURN
`/api/call-config` (authenticated) returns ICE servers from `.env`. For production configure a TURN server (e.g. coturn, with TLS on 443/5349). Test relay-only via `?turnTest=1`. Browsers require HTTPS (or localhost) for microphone access.

## PWA
Manifest + icons + service worker (`sw.js`, network-first; API/WebSocket traffic is never cached). Browser PWAs cannot receive calls while the browser is closed or run in the background reliably.

## Production deployment
- Serve the built `frontend/dist` and proxy `/api` and `/ws` to uvicorn on the **same origin** over HTTPS (WSS automatic). Otherwise set `window.VOXORA_API_BASE` in `frontend/public/config.js`.
- Run uvicorn with **one worker**: the WebSocket connection table and rate limiters are in-memory. Multi-process/multi-host needs a shared store (e.g. Redis pub/sub) — not implemented.
- Set `CORS_ORIGINS` to your real origin, a strong `JWT_SECRET`, and run behind a process manager (systemd) with HTTPS termination (nginx/Caddy). Forward `Upgrade`/`Connection` headers for WebSockets.

## Security notes
Argon2 hashes; JWT with expiry; all data routes scoped to the authenticated user (never a client-supplied owner id); login/register rate limiting; WebSocket message size and rate limits; CORS restricted to configured origins/methods. WebSocket connections use short-lived single-use tickets; access tokens are tied to server-side sessions and are revoked immediately on logout, password change, revoke-others and account deletion. Calls require the callee to be in the caller's contacts.

## Known limitations / not implemented
- Two-factor authentication, session revocation, account deletion, weekly digest emails and automatic adaptive bitrate: **not implemented** (controls are disabled and labelled).
- Interface translation: language is saved to the account but the UI is English-only.
- Only completed calls are recorded in history; missed/rejected/failed calls are not.
- ICE restart is initiated by the caller side only; signalling reconnect is bounded (4 tries).
- Ticket store, connection table and rate limiters are in-memory: run a single uvicorn worker.
- No AI model is connected; the assistant is rule-based.
- Audio device choices are stored per browser, not per account.
- `network-mode.html` remains routable but is not linked from the sidebar.
