"""Short-lived, single-use WebSocket connection tickets.

Avoids placing long-lived bearer JWTs in WebSocket query strings.
"""
import secrets
import threading
import time

TICKET_TTL_SECONDS = 30.0
_MAX_TICKETS = 10000
_lock = threading.Lock()
_tickets: dict[str, tuple[int, str, float]] = {}


def _prune(now: float) -> None:
    expired = [k for k, (_, _, exp) in _tickets.items() if exp <= now]
    for k in expired:
        _tickets.pop(k, None)
    if len(_tickets) > _MAX_TICKETS:
        oldest = sorted(_tickets.items(), key=lambda item: item[1][2])[: len(_tickets) - _MAX_TICKETS]
        for k, _ in oldest:
            _tickets.pop(k, None)


def issue_ticket(user_id: int, session_id: str) -> str:
    now = time.monotonic()
    token = secrets.token_urlsafe(32)
    with _lock:
        _prune(now)
        _tickets[token] = (user_id, session_id, now + TICKET_TTL_SECONDS)
    return token


def consume_ticket(ticket: str) -> tuple[int, str] | None:
    if not ticket:
        return None
    now = time.monotonic()
    with _lock:
        entry = _tickets.pop(ticket, None)
        _prune(now)
    if not entry:
        return None
    user_id, session_id, exp = entry
    if exp <= now:
        return None
    return user_id, session_id


def clear_tickets() -> None:
    with _lock:
        _tickets.clear()
