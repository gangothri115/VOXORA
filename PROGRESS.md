# VOXORA progress

## Completed
**Settings/privacy:** `user_preferences` table + `GET/PATCH /api/preferences`; `contacts.emergency`; additive idempotent `backend/migrate.py`; backend privacy enforcement in the WebSocket `call` handler (`services/privacy_policy.py`); shared `prefs.js` (theme with no-flash cache, language, settings, rollback on save failure); `privacy.js` (availability, silent mode, real priority/emergency contact management); emergency badge + toggle in Contacts.
**Disabled honestly:** 2FA, Revoke Others, Delete Account, weekly digest, weak-network alert toggle, automatic bitrate checkbox.
**Calling (targeted, WebRTC code untouched):** non-blocking accessible incoming banner; ringtone only when not silent; 40 s incoming timeout; banner closes when caller cancels; single presence socket per page; bounded exponential reconnect (8 tries); bounded signalling reconnect during a call (4 tries); 45 s no-answer timeout; selected microphone + processing options applied; clear permission errors; disconnect notices sent only to counterparts.
**Audio settings:** real device list, live level meter (measured), speaker test tone, output selection where supported, persisted per browser. Fake devices/random meter removed.
**AI assistant:** relabelled rule-based; real-data answers + general troubleshooting; removed GOOD/FAIR/WEAK badge.
**Security/production:** login/register rate limits, WS size/rate limits, JWT secret validation, CORS tightened, shared `config.js` API base (removed hardcoded 127.0.0.1), network-first service worker, PNG icons + manifest, a11y/responsive baseline CSS, fixed literal `\n` script bugs and duplicate script loads, fixed broken Audio Settings link.
**Tests added:** `backend/tests/` (privacy policy, preferences, emergency, cross-user access, WebSocket auth/enforcement/signalling, rate limits, history isolation).

## Tests actually executed in the build environment
- Python compile of backend + tests: passed
- `tests/test_privacy_policy.py`: 6/6 passed
- `node --check` on every shared JS file and every inline script in all HTML screens: passed
- Static check of script references / duplicates: passed
## NOT executed (environment had no network: could not install FastAPI, SQLAlchemy, npm packages)
- `pytest` API/WebSocket tests, `python migrate.py` against MySQL, `npm run build`, any browser or two-user call test. **Run them on your machine** (see README) and report failures.

## Known limitations
See README "Known limitations".


## Essential-fix pass (latest)
- Authorization: `call` over WebSocket now requires the callee to be in the caller's contacts; `/api/call-profile/{id}` and `POST /api/call-history` only work for users related by a contact (either direction) and return the same 404 otherwise (no name enumeration); a user cannot overwrite a call the other party already started.
- Logout, revoke-other-sessions and account deletion now also close the user's live signalling socket; account deletion explicitly removes the user's contacts, call records, preferences, tokens and sessions.
- Removed hard-coded "Maya Lin"/"Auto Mode Active" profile cards and an external image from 5 screens.
- Tests: updated stale WebSocket tests (they used `?token=`, the server requires a single-use ticket) and added `tests/test_core_flow_and_authz.py`.

### Checks run in this pass (no network: FastAPI/pytest/npm could not be installed)
- Python `compileall` of backend + tests: passed. `unittest tests.test_privacy_policy`: 6/6 passed.
- `node --check` on every shared JS file and every inline script: passed. Script-reference/duplicate check: passed.
### NOT run: `pytest` (API + WebSocket tests), `npm run build`, browser/two-user call test. Run them locally (see README).


## One-chat implementation pass (source changes)
- Increased server-side disconnect grace to 12 seconds to cover the client's bounded signalling reconnect backoff.
- Added a persistent iframe screen host in the React shell. Visited screens remain mounted while hidden, so navigating away from Calling no longer unloads its WebRTC document. Only the visible screen owns the incoming-call presence socket.
- Incoming-call presence scripts now respond to the shell's active-screen message. Added presence script to authenticated screens that did not previously include it.
- Removed the Calling screen's Back-link hangup behavior; explicit End Call remains the hangup action. Call bar order is now Speaker, Mute, End Call.
- Added opt-in/out Web Push endpoints, persisted browser subscriptions, generic push notifications, service-worker click-to-open behavior, and best-effort delivery of pending ringing calls after an authenticated reconnect. Push never auto-answers and does not include caller identity.
- Added push subscription cleanup on account deletion and documented VAPID environment variables, migration and platform limitations. Detailed WebRTC stats are local-only developer diagnostics (`debug=1`), and call history now persists outcome/duration without uploading media byte/loss/jitter/RTT counters.
- Added static/API/WebSocket tests for persistent calling screens and push opt-in/pending delivery.

## Validation status for this pass
- Source-level changes have been made; full backend test suite and frontend production build still require dependency installation and execution in a project environment. The current analysis environment is missing `python-jose` and `frontend/node_modules`, so these checks cannot yet be reported as passed.
- Browser/device tests, real Web Push delivery, and two-device WebRTC calls remain unverified. Do not deploy until the local verification checklist in README is completed.
