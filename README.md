# VOXORA

**Clear Voice. Less Data. More Privacy.**

VOXORA is a privacy-focused, low-bandwidth, browser-based voice-calling application. It uses WebRTC for real-time audio communication, WebSocket for call signalling, and a FastAPI backend for authentication, contacts, call management and analytics.

The application is designed to provide secure voice communication with low-bandwidth options, call privacy controls, real-time network monitoring and usage analytics.

## Features

- User registration and login with Argon2 password hashing and JWT authentication.
- User profiles and account management.
- Contact management with categories, favourites, priority and emergency contact flags.
- Real-time, audio-only voice calling using WebRTC and Opus.
- WebSocket-based call signalling.
- STUN/TURN support for network connectivity.
- Call history and call analytics.
- Live network monitoring during calls.
- Network statistics including upload/download data, packet loss, jitter and round-trip time (RTT).
- Call data usage tracking and database persistence.
- Account preferences stored in the database, including theme, language and privacy settings.
- Smart Call Privacy with availability modes, silent mode and priority/emergency contact rules.
- Audio settings with microphone and speaker selection, microphone level testing and speaker testing.
- Echo, noise and microphone gain options.
- Rule-based diagnostics assistant.
- Installable Progressive Web Application (PWA).
- Optional Web Push notifications for incoming calls.
- Responsive interface for desktop and mobile devices.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React.js, Vite, JavaScript |
| UI and Styling | HTML5, CSS3, Tailwind CSS |
| Backend | Python, FastAPI |
| Database | PostgreSQL, SQLite, MySQL |
| ORM | SQLAlchemy |
| Real-Time Communication | WebRTC, WebSocket |
| Audio Communication | WebRTC Audio, Opus |
| Authentication | JWT, Argon2 |
| Push Notifications | Web Push API, VAPID |
| Progressive Web App | PWA, Service Worker |
| Deployment | Vercel (Frontend), Render (Backend) |

**Note:** Tailwind CSS is currently loaded through its CDN. The frontend uses a React/Vite application shell that loads individual HTML screens.

## Architecture

VOXORA follows a frontend-backend architecture.

### Frontend

The `frontend/` directory contains the Vite and React application shell.

Individual application screens are located in:

`frontend/public/screens/`

The screens are loaded through the frontend application.

Shared frontend scripts include:

- `config.js` – Backend API configuration.
- `prefs.js` – Theme and user preferences.
- `call-presence.js` – Incoming-call presence and WebSocket handling.
- `privacy.js` – Call privacy functionality.
- `contacts.js` – Contact-related functionality.
- `audio.js` – Audio device and settings functionality.

### Backend

The `backend/app/` directory contains the FastAPI application.

Main components include:

- `routes/` – Authentication, contacts, calls, WebSocket signalling, history and preferences.
- `services/` – Authentication, privacy policies and rate limiting.
- `models/` – SQLAlchemy database models.
- `schemas/` – Request and response validation.

## Project Structure

```text
VOXORA/
│
├── backend/
│   ├── app/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── database.py
│   │   └── main.py
│   │
│   ├── tests/
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   └── migrate.py
│
├── frontend/
│   ├── public/
│   │   ├── screens/
│   │   ├── config.js
│   │   ├── sw.js
│   │   └── manifest.json
│   │
│   ├── src/
│   ├── package.json
│   └── vite.config.js
│
├── .env.example
└── README.md
```

## Setup and Installation

### Requirements

Install the following before running the project:

- Python 3.10 or later.
- Node.js 18 or later (Node.js 20 recommended).
- npm.
- PostgreSQL, SQLite or MySQL.
- A modern browser with WebRTC support.

### 1. Clone the Repository

```bash
git clone https://github.com/gangothri115/voxora.git

cd voxora
```

### 2. Database Configuration

VOXORA supports PostgreSQL, SQLite and MySQL.

The backend selects the database driver using the `DATABASE_URL` environment variable.

#### PostgreSQL

PostgreSQL is recommended for production deployments.

Example:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require
```

For hosted PostgreSQL databases, keep `sslmode=require` when required by the provider.

The application uses the Psycopg 3 driver.

#### SQLite

For local development:

```env
DATABASE_URL=sqlite:///./voxora-dev.db
```

#### MySQL

Create a database:

```sql
CREATE DATABASE voxora CHARACTER SET utf8mb4;

CREATE USER 'voxora_user'@'localhost'
IDENTIFIED BY 'choose-a-password';

GRANT ALL ON voxora.* TO 'voxora_user'@'localhost';
```

Configure the appropriate MySQL connection string in the backend environment.

### 3. Backend Setup

Open a terminal:

```bash
cd backend
```

Create a Python virtual environment:

```bash
python3 -m venv .venv
```

Activate it:

```bash
source .venv/bin/activate
```

Install dependencies:

```bash
pip install -r requirements-dev.txt
```

Create the environment file:

```bash
cp ../.env.example .env
```

Configure the required environment variables inside `backend/.env`.

Run database migrations:

```bash
python migrate.py
```

Start the FastAPI server:

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Backend API:

`http://localhost:8000`

API documentation:

`http://localhost:8000/docs`

Health check:

`http://localhost:8000/health`

### 4. Frontend Setup

Open another terminal:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Frontend:

`http://localhost:5173`

To create a production build:

```bash
npm run build
```

The production build is generated inside:

`frontend/dist/`

## Environment Variables

Configure the following variables in `backend/.env`.

| Variable | Description |
|---|---|
| `DATABASE_URL` | Database connection string |
| `JWT_SECRET` | Secret key used for JWT authentication |
| `CORS_ORIGINS` | Allowed frontend origins |
| `TURN_URL` | TURN server URL |
| `TURN_USERNAME` | TURN server username |
| `TURN_CREDENTIAL` | TURN server credential |
| `VAPID_PUBLIC_KEY` | Public Web Push key |
| `VAPID_PRIVATE_KEY` | Private Web Push key |
| `VAPID_SUBJECT` | Web Push contact URI |

Required variables:

- `DATABASE_URL`
- `JWT_SECRET` (use a strong secret of at least 32 characters)

Recommended:

- `CORS_ORIGINS`
- TURN server configuration for production calling.

Web Push variables are optional and required only when push notifications are enabled.

Never commit passwords, JWT secrets, TURN credentials or private VAPID keys to GitHub.

## Database Migrations

VOXORA uses a migration script to create missing database tables and columns.

Run:

```bash
cd backend

python migrate.py
```

Run migrations:

- When setting up a fresh database.
- After backend updates that introduce database changes.
- When deploying an updated backend.

The migration process is designed to be idempotent and additive. It creates missing tables, columns and indexes without intentionally dropping existing data.

Switching an existing deployment between database engines requires a separate data export/import process.

## Real-Time Voice Communication

VOXORA uses WebRTC for real-time, audio-only communication between users.

WebSocket signalling coordinates:

- Call initiation.
- Incoming-call notifications.
- Call acceptance and rejection.
- WebRTC offer and answer exchange.
- ICE candidate exchange.
- Call termination.
- Peer disconnection handling.

### WebRTC Network Configuration

The authenticated `/api/call-config` endpoint returns the configured ICE servers.

STUN and TURN servers help establish connections between users across different networks.

For production deployments, configure a TURN server such as coturn.

The application also supports a relay-only connection test using:

```text
?turnTest=1
```

Browsers generally require HTTPS or localhost for microphone access.

### Audio Optimization

VOXORA uses audio bitrate profiles to support different network conditions.

Available bitrate profiles:

| Profile | Target Bitrate |
|---|---:|
| Ultra Low | 12 kbps |
| Balanced | 20 kbps |
| Enhanced | 32 kbps |

The application applies bitrate settings using `RTCRtpSender.setParameters()` where supported by the browser.

VOXORA uses the browser's negotiated audio codec and does not force a specific codec or rewrite SDP to force DTX.

## Live Network Monitoring and Usage Analytics

VOXORA includes live network monitoring during voice calls.

The frontend collects WebRTC statistics through the browser's:

`RTCPeerConnection.getStats()`

The application tracks available network information, including:

- Bytes sent.
- Bytes received.
- Upload bitrate.
- Download bitrate.
- Packet loss.
- Jitter.
- Round-trip time (RTT).
- Total data usage.

### Backend Persistence

Call statistics are submitted to the FastAPI backend when a call is finalized.

The backend saves the collected information in the call-history database.

The `call_records` database model includes:

- `bytes_sent`
- `bytes_received`
- `packet_loss`
- `jitter_ms`
- `rtt_ms`
- `duration_seconds`

### Analytics

The backend provides call analytics using saved call records.

Analytics include:

- Total calls.
- Total call duration.
- Total data consumed.
- Average packet loss.
- Average jitter.
- Average RTT.
- Daily data usage.
- Call outcome counts.

Network values depend on browser support and the statistics reported by the WebRTC connection.

## WebSocket Signalling

VOXORA uses the following WebSocket endpoint:

```text
/ws/calls?ticket=<single-use-ticket>
```

The client first obtains a short-lived, single-use WebSocket ticket through:

```text
POST /api/auth/ws-ticket
```

The request requires an authenticated JWT.

The JWT itself is not placed in the WebSocket URL.

Supported signalling messages include:

- `call`
- `accepted`
- `rejected`
- `offer`
- `answer`
- `ice`
- `hangup`
- `ready`

The server handles incoming-call notifications, connection status, forwarded signalling messages and peer-disconnection events.

Only one active WebSocket connection per user is maintained. A newer connection replaces the previous one.

## Smart Call Privacy

VOXORA implements call privacy rules on the backend.

Privacy settings are evaluated when a call is initiated, based on the receiver's preferences and contact classification.

Available modes include:

### Allow All

All incoming calls follow the normal ringing behaviour.

### Priority & Emergency Only

Calls from other contacts arrive silently.

### Emergency Bypass Only

Only contacts marked as Emergency receive normal ringing.

Priority status alone does not bypass this mode.

### Silent Mode

Non-priority callers arrive without a ringtone.

These rules apply to VOXORA browser calls only. They cannot control SIM or cellular calls or calls from other applications.

## PWA and Web Push Notifications

VOXORA supports installation as a Progressive Web Application.

The PWA includes:

- Web app manifest.
- Application icons.
- Service worker.
- Network-first service-worker strategy.

API and WebSocket traffic is not cached by the service worker.

### Optional Web Push

Users can enable or disable incoming-call push notifications in Settings.

Web Push uses VAPID application-server keys.

Required configuration:

```env
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:admin@example.com
```

The private VAPID key must remain secret.

Push notifications are generic and do not expose the caller's identity.

Tapping a notification opens the application. It does not automatically accept a call.

Push delivery is best-effort and depends on browser, operating system and network support. It cannot keep a WebRTC connection alive in the background.

## Testing

### Backend Tests

Activate the backend virtual environment:

```bash
cd backend

source .venv/bin/activate
```

Run the test suite:

```bash
python -m pytest tests -v
```

The tests cover areas such as:

- API functionality.
- Authorization.
- Privacy enforcement.
- WebSocket behaviour.
- Push notification functionality.
- Database-related functionality.

The standard test suite uses a temporary SQLite database.

### Optional PostgreSQL Tests

For PostgreSQL-specific migration checks, configure `TEST_POSTGRES_URL` with a disposable PostgreSQL database.

The PostgreSQL tests are skipped when the variable is not configured.

### Frontend Call Statistics Test

From the frontend directory:

```bash
npm run test:call-stats
```

### Manual Testing

Test the following using two browsers or devices:

- Outgoing and incoming calls.
- Accepting and rejecting calls.
- Microphone permission handling.
- TURN relay-only connectivity.
- WebSocket reconnection.
- Incoming calls while navigating between screens.
- Mobile responsiveness.
- PWA installation.
- Push notification permissions and opt-out.
- Network statistics and call usage recording.

## Production Deployment

VOXORA can be deployed with the frontend hosted on Vercel and the backend hosted on Render.

### Frontend

Build the frontend:

```bash
cd frontend

npm run build
```

Deploy the generated `frontend/dist/` directory.

### Backend

Deploy the FastAPI application using the backend dependencies and configure the production environment variables.

Use a production PostgreSQL database.

Configure:

- `DATABASE_URL`
- `JWT_SECRET`
- `CORS_ORIGINS`
- TURN server credentials, if required.
- VAPID keys, if Web Push is enabled.

### Important Deployment Considerations

- Serve the application over HTTPS.
- Configure the correct frontend origin in `CORS_ORIGINS`.
- Ensure WebSocket connections are supported by the hosting platform.
- Configure a TURN server for reliable connectivity across restrictive networks.
- Run database migrations before using an updated backend.
- Keep the backend API URL correctly configured in `frontend/public/config.js`.

The current WebSocket connection table and rate limiters are stored in memory. Run the backend with one worker. Multi-worker or multi-instance deployments require shared storage and coordination, such as Redis pub/sub.

## Security

VOXORA includes several security measures:

- Argon2 password hashing.
- JWT-based authentication with expiration.
- Server-side session validation.
- User-specific data access restrictions.
- Authentication and registration rate limiting.
- WebSocket message-size and rate limits.
- Short-lived, single-use WebSocket tickets.
- Configurable CORS restrictions.
- Backend-enforced call privacy rules.
- Protected environment variables and credentials.

Access tokens are tied to server-side sessions and can be revoked through supported account and session operations.

## Known Limitations

- Two-factor authentication, weekly digest emails and automatic adaptive bitrate are not implemented.
- Language preferences can be saved, but the interface is currently English-only.
- Only completed calls are recorded in the call-history interface.
- ICE restart is initiated from the caller side only.
- WebSocket reconnection attempts are bounded.
- WebSocket connections, active calls, pending-call state and rate limiters use in-memory storage.
- In-memory state resets when the backend restarts.
- Multi-instance deployments require shared storage and pub/sub.
- Push notifications are best-effort and cannot keep WebRTC calls active in the background.
- Browser and operating-system support for PWA and Web Push varies.
- No AI model is connected; the diagnostics assistant is rule-based.
- Audio device choices are stored per browser, not per account.
- `network-mode.html` remains routable but is not linked from the sidebar.

## Future Improvements

Potential future improvements include:

- Shared Redis storage for scalable WebSocket connections.
- More reliable background incoming-call handling.
- Improved network adaptation.
- Additional accessibility improvements.
- Multi-language interface support.
- Further call-quality analytics.
- Enhanced automated testing.

## Safe Deployment Checklist

Before deploying backend or database changes:

1. Back up the database.
2. Verify that `DATABASE_URL` points to the intended database.
3. Install updated backend dependencies.
4. Configure VAPID keys if Web Push is required.
5. Run `python migrate.py` from the backend directory.
6. Deploy the backend and frontend with the correct API configuration.
7. Test with two accounts and two browsers or devices.
8. Verify incoming calls, outgoing calls, call history and network statistics.
9. Test push notification behaviour and opt-out.
10. Verify HTTPS, CORS and WebSocket connectivity.

Do not assume that receiving a push notification means a WebRTC call is already running.

For additional deployment instructions, refer to:

`DEPLOYMENT_NOTES.md`

---

**VOXORA — Clear Voice. Less Data. More Privacy.**