"""Opt-in Web Push subscriptions. Notification payloads never include caller identity."""
import json
import os
import ipaddress
import socket
import hashlib
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.push_subscription import PushSubscription
from app.routes.auth import get_current_user
from app.models.user import User
from app.services.rate_limit import RateLimiter

router = APIRouter(prefix="/api/push", tags=["Push Notifications"])
_limiter = RateLimiter(limit=10, window_seconds=60)


class SubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=16, max_length=255)
    auth: str = Field(min_length=8, max_length=255)


class SubscriptionInput(BaseModel):
    endpoint: str = Field(min_length=20, max_length=2048)
    keys: SubscriptionKeys


class UnsubscribeInput(BaseModel):
    endpoint: str = Field(min_length=20, max_length=2048)


def _valid_endpoint(endpoint: str) -> bool:
    parsed = urlparse(endpoint)
    if (parsed.scheme != "https" or not parsed.hostname or len(endpoint) > 2048
            or parsed.username is not None or parsed.password is not None):
        return False
    host = parsed.hostname.rstrip(".").lower()
    if host in {"localhost", "localhost.localdomain"} or host.endswith((".localhost", ".local", ".internal")):
        return False
    try:
        port = parsed.port or 443
        try:
            addresses = [ipaddress.ip_address(host)]
        except ValueError:
            addresses = [ipaddress.ip_address(item[4][0]) for item in socket.getaddrinfo(
                host, port, type=socket.SOCK_STREAM
            )]
    except (OSError, ValueError):
        return False
    return bool(addresses) and all(
        address.is_global and not address.is_private and not address.is_loopback
        and not address.is_link_local and not address.is_reserved
        for address in addresses
    )


@router.get("/public-key")
def get_public_key(user: User = Depends(get_current_user)):
    public_key = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    if not public_key:
        raise HTTPException(status_code=503, detail="Push notifications are not configured")
    return {"public_key": public_key}


@router.post("/subscribe", status_code=201)
def subscribe(
    data: SubscriptionInput,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not _limiter.allow(f"subscribe:{user.id}"):
        raise HTTPException(status_code=429, detail="Too many requests")
    if not _valid_endpoint(data.endpoint):
        raise HTTPException(status_code=400, detail="Invalid push subscription")
    endpoint_hash = hashlib.sha256(data.endpoint.encode("utf-8")).hexdigest()
    row = db.query(PushSubscription).filter(PushSubscription.endpoint_hash == endpoint_hash).first()
    if row and row.user_id != user.id:
        # Do not disclose which account owns an endpoint.
        raise HTTPException(status_code=409, detail="Push subscription could not be saved")
    if row is None:
        existing_count = db.query(PushSubscription).filter(
            PushSubscription.user_id == user.id
        ).count()
        if existing_count >= 10:
            raise HTTPException(status_code=429, detail="Too many registered devices")
        row = PushSubscription(user_id=user.id, endpoint=data.endpoint, endpoint_hash=endpoint_hash,
                               p256dh=data.keys.p256dh, auth=data.keys.auth)
        db.add(row)
    else:
        row.p256dh = data.keys.p256dh
        row.auth = data.keys.auth
    db.commit()
    return {"enabled": True}


@router.delete("/subscribe")
def unsubscribe(
    data: UnsubscribeInput,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not _limiter.allow(f"unsubscribe:{user.id}"):
        raise HTTPException(status_code=429, detail="Too many requests")
    endpoint_hash = hashlib.sha256(data.endpoint.encode("utf-8")).hexdigest()
    row = db.query(PushSubscription).filter(
        PushSubscription.endpoint_hash == endpoint_hash,
        PushSubscription.user_id == user.id,
    ).first()
    if row:
        db.delete(row)
        db.commit()
    return {"enabled": False}


def send_incoming_call_push(user_id: int) -> bool:
    """Send a generic, short-lived push; returns False when unconfigured/unavailable."""
    public_key = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    private_key = os.getenv("VAPID_PRIVATE_KEY", "").strip()
    subject = os.getenv("VAPID_SUBJECT", "").strip()
    if not (public_key and private_key and subject):
        return False
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        return False

    from app.database import SessionLocal
    db = SessionLocal()
    try:
        rows = db.query(PushSubscription).filter(PushSubscription.user_id == user_id).all()
        sent = False
        for row in list(rows):
            subscription_info = {
                "endpoint": row.endpoint,
                "keys": {"p256dh": row.p256dh, "auth": row.auth},
            }
            try:
                webpush(
                    subscription_info=subscription_info,
                    data=json.dumps({
                        "title": "VOXORA",
                        "body": "Incoming call. Open VOXORA to respond.",
                        "url": "/dashboard",
                        "tag": "voxora-incoming-call",
                    }),
                    vapid_private_key=private_key,
                    vapid_claims={"sub": subject},
                    ttl=40,
                )
                sent = True
            except WebPushException as exc:
                status = getattr(getattr(exc, "response", None), "status_code", None)
                if status in (404, 410):
                    db.delete(row)
                # Other provider failures are intentionally not exposed to callers.
            except Exception:
                # Push is best-effort and must never break call signalling.
                continue
        db.commit()
        return sent
    finally:
        db.close()
