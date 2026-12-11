# VOXORA update — deployment and verification notes

This update preserves the existing frontend API configuration and Vercel routing. It does not change the live database or deploy anything.

## Backend environment variables

Keep the existing production values for:
- `DATABASE_URL` — the current Neon/PostgreSQL connection string
- `JWT_SECRET` — keep the existing production secret; do not rotate it as part of this update unless separately planned
- `CORS_ORIGINS` — the exact deployed frontend origin

Optional call relay settings:
- `TURN_URL`
- `TURN_USERNAME`
- `TURN_CREDENTIAL`

Optional Web Push settings:
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY` — secret; backend only
- `VAPID_SUBJECT` — for example `mailto:admin@example.com`

Generate a matching VAPID pair in a trusted terminal with `npx web-push generate-vapid-keys`. Do not commit the private key or put it in frontend config. If these three VAPID values are absent, the rest of VOXORA continues to work and the Settings page reports that Push is not configured.

## Safe database migration

1. Back up the Neon database first.
2. Confirm that `DATABASE_URL` in the migration environment is the existing intended Neon database.
3. Install backend dependencies, including the added `pywebpush` dependency: `pip install -r requirements.txt`.
4. From the `backend/` directory run `python migrate.py` once.
5. The migration uses SQLAlchemy `create_all` and the existing additive migration logic. It creates the new `push_subscriptions` table if missing; it does not drop tables or rewrite existing user/contact/call data.
6. Do not switch database providers or change the existing relationship/auth schema for this update.

## Local verification

Backend:
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest tests -v
```

Frontend:
```bash
cd frontend
npm ci
npm run build
```

Manual two-user checks:
1. Sign in as two users in separate browsers/devices and confirm both are contacts as required by the existing policy.
2. Place and accept a call. Navigate away from Calling, use browser Back/Forward, and return to Calling. Confirm audio and the same call continue.
3. Use Speaker, Mute, and End Call. Confirm only End Call ends the call.
4. Test a temporary network interruption and confirm reconnect grace before the peer-disconnected message.
5. On each authenticated screen, test an incoming call banner, Accept, and Reject.
6. Enable Web Push in Settings on a supported HTTPS browser, background the app, send a call, tap the generic notification, then accept inside VOXORA. Confirm notification click never auto-answers.
7. Turn Push off and confirm the subscription is removed.
8. Test browser/device differences separately, especially iOS installed PWAs.

## Important limits

- WebRTC audio cannot survive browser close, tab close, force-stop, or OS suspension that terminates the page.
- Push is best-effort and cannot keep WebRTC alive. The in-memory pending-call state is lost if the backend restarts or sleeps before the user reconnects.
- The call connection table, active calls, WebSocket tickets and rate limiters are in-memory. Use one backend worker/instance. Multi-worker or multi-instance production needs shared storage/pub-sub and a distributed rate limiter.
- Render Free may sleep. A sleeping backend cannot guarantee call setup or push-triggered reconnect until it wakes.
- A real two-device call and real provider push delivery must be tested on your deployed browser/device combination before calling the update production-ready.
