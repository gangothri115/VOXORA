import asyncio
from datetime import datetime, timezone
import json
import logging
import os

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal
from app.models.call_record import CallRecord
from app.models.contact import Contact
from app.models.user import User
from app.models.user_preferences import UserPreferences
from app.models.user_session import UserSession
from app.routes.auth import get_current_user
from app.services.privacy_policy import Decision, decide_incoming
from app.services.rate_limit import RateLimiter
from app.services.relations import has_contact, users_related
from app.services.ws_tickets import consume_ticket
from app.routes.push import send_incoming_call_push

router = APIRouter(tags=["Voice Calls"])
connections: dict[int, WebSocket] = {}
connection_sessions: dict[int, str] = {}   # user_id -> session id of the live socket
MAX_WS_MESSAGE_BYTES = 65536   # SDP/ICE messages are far smaller
# Active/pending calls keyed by ordered pair (min(a, b), max(a, b))
active_calls: dict[tuple[int, int], dict] = {}
_call_request_limiter = RateLimiter(limit=20, window_seconds=60)
_profile_lookup_limiter = RateLimiter(limit=60, window_seconds=60)


def _pair(a: int, b: int) -> tuple[int, int]:
    return (a, b) if a < b else (b, a)


def _user_busy_with_other(user_id: int, other_id: int) -> bool:
    for pair, call in active_calls.items():
        if user_id in pair and other_id not in pair:
            if call.get("state") in ("ringing", "accepted", "active"):
                return True
    return False


def _clear_calls_for(user_id: int) -> list[int]:
    """Remove all call entries involving user_id and return counterpart IDs."""
    peers: list[int] = []
    for pair in list(active_calls.keys()):
        if user_id in pair:
            call = active_calls.pop(pair, None)
            if call:
                other = pair[1] if pair[0] == user_id else pair[0]
                peers.append(other)
    return peers


def _lookup_policy_and_target(receiver_id: int, caller_id: int) -> tuple[bool, Decision, bool]:
    """Return (target_exists_and_active, incoming_decision, hide_busy_status)."""
    db = SessionLocal()
    try:
        target = db.get(User, receiver_id)
        if not target or not target.is_active:
            return False, Decision(silent=False, suppressed=False, reason="not_found"), True
        prefs = db.get(UserPreferences, receiver_id)
        contact = db.query(Contact).filter(
            Contact.owner_id == receiver_id,
            Contact.contact_user_id == caller_id,
        ).first()
        decision = decide_incoming(
            prefs.availability_mode if prefs else "allow_all",
            bool(prefs.silent_mode) if prefs else False,
            bool(contact and contact.priority),
            bool(contact and contact.emergency),
        )
        hide_busy = bool(prefs.hide_busy_status) if prefs else True
        return True, decision, hide_busy
    except Exception:
        logging.exception("VOXORA privacy lookup failed; falling back to normal ringing")
        return True, Decision(silent=False, suppressed=False, reason="policy_error"), True
    finally:
        db.close()


async def close_user_socket(user_id: int, only_session: str | None = None, except_session: str | None = None,
                            reason: str = "Signed out") -> None:
    """Close a user's live signalling socket (logout / revoke / account deletion)."""
    ws = connections.get(user_id)
    if not ws:
        return
    sid = connection_sessions.get(user_id)
    if only_session is not None and sid != only_session:
        return
    if except_session is not None and sid == except_session:
        return
    connections.pop(user_id, None)
    connection_sessions.pop(user_id, None)
    try:
        await ws.close(code=4401, reason=reason)
    except Exception:
        pass


def _caller_has_contact(caller_id: int, target_id: int) -> bool:
    db = SessionLocal()
    try:
        return has_contact(db, caller_id, target_id)
    finally:
        db.close()


def _validate_ws_ticket(ticket: str | None) -> tuple[int, str, str] | None:
    consumed = consume_ticket(ticket or "")
    if not consumed:
        return None
    user_id, session_id = consumed
    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        session = db.get(UserSession, session_id)
        if not user or not user.is_active or not session or session.revoked:
            return None
        exp = session.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp <= datetime.now(timezone.utc):
            return None
        return user.id, user.name, session.id
    finally:
        db.close()


async def send_to(user_id: int, message: dict) -> bool:
    ws = connections.get(user_id)
    if not ws:
        return False

    try:
        await ws.send_json(message)
        return True
    except Exception:
        logging.exception("VOXORA signalling delivery failed for user %s", user_id)
        if connections.get(user_id) is ws:
            connections.pop(user_id, None)
        return False


@router.websocket("/ws/calls")
async def call_socket(websocket: WebSocket):
    # Accept first so authentication failures can return close code 4401
    # instead of appearing as an unexplained HTTP 403 handshake failure.
    await websocket.accept()

    ticket = websocket.query_params.get("ticket")
    if not ticket:
        await websocket.close(code=4401, reason="WebSocket ticket required")
        return

    auth_info = await run_in_threadpool(_validate_ws_ticket, ticket)
    if not auth_info:
        await websocket.close(code=4401, reason="Invalid or expired WebSocket ticket")
        return

    user_id, user_name, session_id = auth_info

    previous = connections.get(user_id)
    connections[user_id] = websocket
    connection_sessions[user_id] = session_id

    if previous and previous is not websocket:
        try:
            await previous.close(code=4001, reason="Connection replaced")
        except Exception:
            pass

    try:
        await websocket.send_json({
            "type": "connected",
            "user_id": user_id,
        })

        # A user may have opened the PWA after tapping a Web Push notification.
        # Deliver the still-ringing call only after the authenticated socket exists.
        for pair, pending in list(active_calls.items()):
            if pending.get("callee") == user_id and pending.get("state") == "ringing" and pending.get("pending_delivery"):
                delivered = await send_to(user_id, {
                    "type": "incoming_call",
                    "from": pending["caller"],
                    "from_name": pending.get("from_name", "VOXORA user"),
                    "silent": pending.get("silent", False),
                    "suppressed": pending.get("suppressed", False),
                    "reason": pending.get("reason", "normal"),
                })
                if delivered:
                    pending["pending_delivery"] = False

        limiter = RateLimiter(limit=300, window_seconds=10)

        while True:
            raw = await websocket.receive_text()
            if len(raw) > MAX_WS_MESSAGE_BYTES:
                await websocket.close(code=1009, reason="Message too large")
                return
            if not limiter.allow("ws"):
                await websocket.close(code=4408, reason="Rate limit exceeded")
                return
            try:
                data = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(data, dict):
                continue

            kind = data.get("type")
            target = data.get("to")

            try:
                target = int(target) if target is not None else None
            except (ValueError, TypeError):
                target = None

            if target is None or target == user_id:
                await websocket.send_json({
                    "type": "error",
                    "message": "Invalid recipient",
                })
                continue

            pair = _pair(user_id, target)

            if kind == "call":
                if not _call_request_limiter.allow(str(user_id)):
                    await websocket.send_json({
                        "type": "error",
                        "message": "Unable to place a call right now. Please try again shortly.",
                    })
                    continue
                exists, decision, hide_busy = await run_in_threadpool(
                    _lookup_policy_and_target, target, user_id
                )
                if not exists:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Unable to place a call to this VOXORA ID.",
                    })
                    continue

                # Authorization: you can only call people in your own contacts.
                if not await run_in_threadpool(_caller_has_contact, user_id, target):
                    await websocket.send_json({
                        "type": "error",
                        "message": "Unable to place a call to this VOXORA ID.",
                    })
                    continue

                # A call the OTHER user already started towards you must be answered, not overwritten.
                existing = active_calls.get(pair)
                if existing and existing["caller"] != user_id:
                    await websocket.send_json({
                        "type": "error",
                        "message": "This user is already calling you. Accept their call instead.",
                    })
                    continue

                if _user_busy_with_other(target, user_id):
                    if not hide_busy:
                        await websocket.send_json({
                            "type": "busy",
                            "to": target,
                        })
                        continue
                    # hide_busy_status is enabled: never leak busy state to caller.
                    # Deliver silently if receiver is reachable on dashboard; caller sees ringing.
                    delivered = await send_to(target, {
                        "type": "incoming_call",
                        "from": user_id,
                        "from_name": user_name,
                        "silent": True,
                        "suppressed": True,
                        "reason": "busy_hidden",
                    })
                    if delivered:
                        active_calls[pair] = {
                            "caller": user_id,
                            "callee": target,
                            "state": "ringing",
                            "from_name": user_name,
                            "silent": True,
                            "suppressed": True,
                            "reason": "busy_hidden",
                        }
                    await websocket.send_json({
                        "type": "ringing" if delivered else "offline",
                        "to": target,
                    })
                    continue

                delivered = await send_to(target, {
                    "type": "incoming_call",
                    "from": user_id,
                    "from_name": user_name,
                    "silent": decision.silent,
                    "suppressed": decision.suppressed,
                    "reason": decision.reason,
                })
                # Push is sent for opted-in users even when the socket write succeeds;
                # the service worker suppresses the notification while an app window is visible.
                push_sent = await run_in_threadpool(send_incoming_call_push, target)
                if delivered or push_sent:
                    active_calls[pair] = {
                        "caller": user_id,
                        "callee": target,
                        "state": "ringing",
                        "pending_delivery": not delivered,
                        "from_name": user_name,
                        "silent": decision.silent,
                        "suppressed": decision.suppressed,
                        "reason": decision.reason,
                    }
                if not delivered and push_sent:
                    # The generic notification opens the app; it never answers.
                    # The pending call is delivered after authenticated WS reconnect.
                    delivered = True

                await websocket.send_json({
                    "type": "ringing" if delivered else "offline",
                    "to": target,
                })

            elif kind == "accepted":
                call = active_calls.get(pair)
                if not call or call["callee"] != user_id or call["state"] != "ringing":
                    await websocket.send_json({
                        "type": "error",
                        "message": "No pending incoming call to accept",
                    })
                    continue
                call["state"] = "accepted"
                await send_to(target, {
                    "type": "accepted",
                    "from": user_id,
                    "payload": data.get("payload"),
                })

            elif kind == "rejected":
                call = active_calls.get(pair)
                if not call or call["callee"] != user_id or call["state"] != "ringing":
                    await websocket.send_json({
                        "type": "error",
                        "message": "No pending incoming call to reject",
                    })
                    continue
                active_calls.pop(pair, None)
                await send_to(target, {
                    "type": "rejected",
                    "from": user_id,
                    "payload": data.get("payload"),
                })

            elif kind in ("ready", "offer", "answer", "ice"):
                call = active_calls.get(pair)
                if not call or user_id not in (call["caller"], call["callee"]):
                    await websocket.send_json({
                        "type": "error",
                        "message": "No active call with this recipient",
                    })
                    continue
                if call["state"] not in ("accepted", "active"):
                    await websocket.send_json({
                        "type": "error",
                        "message": "Call has not been accepted yet",
                    })
                    continue
                if kind in ("ready", "offer"):
                    call["state"] = "active"
                await send_to(target, {
                    "type": kind,
                    "from": user_id,
                    "payload": data.get("payload"),
                })

            elif kind == "hangup":
                call = active_calls.get(pair)
                if not call or user_id not in (call["caller"], call["callee"]):
                    await websocket.send_json({
                        "type": "error",
                        "message": "No active call to end",
                    })
                    continue
                active_calls.pop(pair, None)
                await send_to(target, {
                    "type": "hangup",
                    "from": user_id,
                    "payload": data.get("payload"),
                })

            else:
                await websocket.send_json({
                    "type": "error",
                    "message": "Unsupported signalling message type",
                })

    except WebSocketDisconnect:
        pass
    except Exception:
        logging.exception("VOXORA WebSocket handler failed for user %s", user_id)
    finally:
        if connections.get(user_id) is websocket:
            connections.pop(user_id, None)
            connection_sessions.pop(user_id, None)

            # Grace period for a transient network drop or page-to-page socket handoff.
            # The client retries signalling with bounded backoff for up to ~10 seconds.
            await asyncio.sleep(12)

            # Notify active peers only if the user did not reconnect.
            if user_id not in connections:
                for other_id in _clear_calls_for(user_id):
                    await send_to(other_id, {
                        "type": "peer_disconnected",
                        "from": user_id,
                    })


@router.get("/api/call-profile/{user_id}")
def get_call_profile(user_id: int, current_user: User = Depends(get_current_user)):
    if not _profile_lookup_limiter.allow(str(current_user.id)):
        raise HTTPException(status_code=429, detail="Please wait before looking up another call profile")
    db = SessionLocal()
    try:
        target = db.get(User, user_id)
        if not target or not target.is_active:
            raise HTTPException(status_code=404, detail="VOXORA user not found")

        authorized = user_id == current_user.id or (_pair(current_user.id, user_id) in active_calls)
        if not authorized:
            authorized = users_related(db, current_user.id, user_id)

        if not authorized:
            raise HTTPException(status_code=404, detail="VOXORA user not found")

        return {"id": target.id, "name": target.name, "voxora_id": target.voxora_id}
    finally:
        db.close()


@router.get("/api/call-config")
def get_call_config(current_user: User = Depends(get_current_user)):
    stun_urls = [
        x.strip() for x in os.getenv(
            "STUN_URL", "stun:stun.l.google.com:19302"
        ).split(",") if x.strip()
    ]
    ice_servers = [{"urls": stun_urls}]
    turn_urls = [
        x.strip() for x in os.getenv("TURN_URL", "").split(",") if x.strip()
    ]
    turn_user = os.getenv("TURN_USERNAME", "")
    turn_credential = os.getenv("TURN_CREDENTIAL", "")
    turn_configured = bool(turn_urls and turn_user and turn_credential)
    if turn_configured:
        ice_servers.append({
            "urls": turn_urls,
            "username": turn_user,
            "credential": turn_credential,
        })
    return {"ice_servers": ice_servers, "turn_configured": turn_configured}
