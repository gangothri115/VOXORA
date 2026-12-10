from datetime import datetime, timedelta, timezone
import hmac
import json
import logging
import os
import secrets
import urllib.error
import urllib.parse
import urllib.request

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.auth_token import AuthToken
from app.models.user import User
from app.models.user_session import UserSession
from app.schemas.user import (
    AccountDeleteRequest,
    EmailVerifyConfirmRequest,
    ForgotPasswordRequest,
    GoogleAuthRequest,
    LoginChallengeResponse,
    LoginRequest,
    PasswordChangeRequest,
    ProfileUpdate,
    RegisterRequest,
    ResetPasswordConfirmRequest,
    SessionResponse,
    TokenResponse,
    TwoFactorConfirmRequest,
    TwoFactorDisableRequest,
    TwoFactorVerifyLoginRequest,
    UserResponse,
)
from app.services.auth_service import (
    create_access_token,
    generate_voxora_id,
    get_access_token_minutes,
    get_jwt_secret,
    hash_auth_token,
    hash_password,
    hash_verify_code,
    verify_password,
)
from app.services.email_service import is_smtp_configured, send_email
from app.services.rate_limit import RateLimiter
from app.services.totp import (
    consume_recovery_code,
    generate_recovery_codes,
    generate_secret,
    provisioning_uri,
    verify_totp,
)
from app.services.ws_tickets import issue_ticket

router = APIRouter(prefix="/api/auth", tags=["Authentication"])
_login_limiter = RateLimiter(limit=10, window_seconds=60)
_register_limiter = RateLimiter(limit=10, window_seconds=3600)
_reset_limiter = RateLimiter(limit=5, window_seconds=900)
_verify_limiter = RateLimiter(limit=8, window_seconds=900)
_twofa_limiter = RateLimiter(limit=10, window_seconds=300)

bearer = HTTPBearer(auto_error=False)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _google_client_id() -> str:
    val = (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    return "" if "CHANGE_ME" in val else val


def _google_client_secret() -> str:
    val = (os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
    return "" if "CHANGE_ME" in val else val


def _app_base_url(request: Request) -> str:
    configured = (os.getenv("APP_BASE_URL") or "").strip().rstrip("/")
    if configured:
        return configured
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if origin:
        return origin
    return "http://localhost:5173"


def _create_session_response(db: Session, user: User, request: Request) -> TokenResponse:
    now = datetime.now(timezone.utc)
    jti = secrets.token_urlsafe(24)
    expires_at = now + timedelta(minutes=get_access_token_minutes())
    session = UserSession(
        id=jti,
        user_id=user.id,
        user_agent=(request.headers.get("user-agent") or "")[:255],
        ip_address=_client_ip(request)[:64],
        created_at=now,
        expires_at=expires_at,
        last_seen_at=now,
        revoked=False,
    )
    db.add(session)
    db.commit()
    db.refresh(user)
    return TokenResponse(
        access_token=create_access_token(user.id, jti=jti, scope="access"),
        user=user,
    )


def _verify_2fa_code(db: Session, user: User, code: str) -> bool:
    if verify_totp(user.totp_secret, code):
        return True
    ok, updated_json = consume_recovery_code(user.recovery_codes_hash, code)
    if ok:
        user.recovery_codes_hash = updated_json
        db.commit()
        return True
    return False


def get_current_auth(
    credentials: HTTPAuthorizationCredentials = Depends(bearer),
    db: Session = Depends(get_db),
) -> tuple[User, UserSession]:
    if not credentials:
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        payload = jwt.decode(
            credentials.credentials,
            get_jwt_secret(),
            algorithms=[os.getenv("JWT_ALGORITHM", "HS256")],
        )
        if payload.get("scope", "access") != "access":
            raise ValueError("Invalid token scope")
        user_id = int(payload["sub"])
        jti = payload.get("jti")
        if not jti or not isinstance(jti, str):
            raise ValueError("Missing session id")
    except (JWTError, ValueError, KeyError, TypeError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    session = db.get(UserSession, jti)
    now = datetime.now(timezone.utc)
    if (
        not session
        or session.user_id != user_id
        or session.revoked
        or _as_utc(session.expires_at) <= now
    ):
        raise HTTPException(status_code=401, detail="Session expired or revoked")

    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive")

    if (now - _as_utc(session.last_seen_at)).total_seconds() >= 60:
        session.last_seen_at = now
        db.commit()

    return user, session


def get_current_user(auth: tuple[User, UserSession] = Depends(get_current_auth)) -> User:
    return auth[0]


def _revoke_all_user_sessions(db: Session, user_id: int, keep_jti: str | None = None) -> int:
    q = db.query(UserSession).filter(
        UserSession.user_id == user_id,
        UserSession.revoked.is_(False),
    )
    if keep_jti:
        q = q.filter(UserSession.id != keep_jti)
    count = q.update({"revoked": True}, synchronize_session=False)
    return int(count or 0)


@router.get("/capabilities")
def auth_capabilities():
    client_id = _google_client_id()
    turn_urls = [x.strip() for x in os.getenv("TURN_URL", "").split(",") if x.strip()]
    turn_configured = bool(
        turn_urls and os.getenv("TURN_USERNAME", "").strip() and os.getenv("TURN_CREDENTIAL", "").strip()
    )
    return {
        "smtp_configured": is_smtp_configured(),
        "google_oauth_configured": bool(client_id),
        "google_oauth_redirect_configured": bool(client_id and _google_client_secret()),
        "google_client_id": client_id or None,
        "turn_configured": turn_configured,
    }


@router.post("/register", response_model=TokenResponse, status_code=201)
def register(data: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    if not _register_limiter.allow(_client_ip(request)):
        raise HTTPException(status_code=429, detail="Too many registrations. Try again later.")
    email = str(data.email).lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="Email is already registered")

    voxora_id = generate_voxora_id(
        data.name,
        lambda candidate: db.query(User).filter(User.voxora_id == candidate).first() is not None,
    )

    user = User(
        name=data.name.strip(),
        email=email,
        voxora_id=voxora_id,
        password_hash=hash_password(data.password),
        auth_provider="local",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return _create_session_response(db, user, request)


@router.post("/login", response_model=TokenResponse | LoginChallengeResponse)
def login(data: LoginRequest, request: Request, db: Session = Depends(get_db)):
    email = str(data.email).lower().strip()
    if not _login_limiter.allow(f"{_client_ip(request)}|{email}"):
        raise HTTPException(
            status_code=429,
            detail="Too many login attempts. Please wait a minute and try again.",
        )
    user = db.query(User).filter(User.email == email).first()

    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is inactive")

    if user.totp_enabled:
        if data.totp_code:
            if not _verify_2fa_code(db, user, data.totp_code):
                raise HTTPException(status_code=401, detail="Invalid two-factor authentication code")
        else:
            challenge = create_access_token(user.id, scope="2fa_challenge", expires_minutes=5)
            return LoginChallengeResponse(requires_2fa=True, challenge_token=challenge)

    return _create_session_response(db, user, request)


@router.post("/2fa/verify-login", response_model=TokenResponse)
def verify_2fa_login(
    data: TwoFactorVerifyLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    if not _twofa_limiter.allow(_client_ip(request)):
        raise HTTPException(status_code=429, detail="Too many verification attempts. Try again shortly.")
    try:
        payload = jwt.decode(
            data.challenge_token,
            get_jwt_secret(),
            algorithms=[os.getenv("JWT_ALGORITHM", "HS256")],
        )
        if payload.get("scope") != "2fa_challenge":
            raise ValueError("Not a 2FA challenge token")
        user_id = int(payload["sub"])
    except (JWTError, ValueError, KeyError, TypeError):
        raise HTTPException(status_code=401, detail="Invalid or expired two-factor challenge")

    user = db.get(User, user_id)
    if not user or not user.is_active or not user.totp_enabled:
        raise HTTPException(status_code=401, detail="Invalid two-factor challenge")

    if not _verify_2fa_code(db, user, data.code):
        raise HTTPException(status_code=401, detail="Invalid authentication or recovery code")

    return _create_session_response(db, user, request)


@router.post("/logout")
async def logout(
    auth: tuple[User, UserSession] = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    user, session = auth
    session.revoked = True
    db.commit()
    from app.routes.calls import close_user_socket   # lazy: calls imports this module
    await close_user_socket(user.id, only_session=session.id)
    return {"status": "logged_out"}


@router.get("/sessions", response_model=list[SessionResponse])
def list_sessions(
    auth: tuple[User, UserSession] = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    user, current = auth
    now = datetime.now(timezone.utc)
    rows = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == user.id,
            UserSession.revoked.is_(False),
        )
        .order_by(UserSession.last_seen_at.desc())
        .all()
    )
    active = [s for s in rows if _as_utc(s.expires_at) > now]
    return [
        SessionResponse(
            id=s.id,
            user_agent=s.user_agent or "Browser session",
            ip_address=s.ip_address or "unknown",
            created_at=s.created_at,
            last_seen_at=s.last_seen_at,
            current=(s.id == current.id),
        )
        for s in active
    ]


@router.post("/sessions/revoke-others")
async def revoke_other_sessions(
    auth: tuple[User, UserSession] = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    user, current = auth
    revoked_count = _revoke_all_user_sessions(db, user.id, keep_jti=current.id)
    db.commit()
    from app.routes.calls import close_user_socket
    await close_user_socket(user.id, except_session=current.id, reason="Session revoked")
    return {"revoked_count": revoked_count}


@router.post("/ws-ticket")
def create_ws_ticket(auth: tuple[User, UserSession] = Depends(get_current_auth)):
    user, session = auth
    ticket = issue_ticket(user.id, session.id)
    return {"ticket": ticket, "expires_in": 30}


@router.get("/me", response_model=UserResponse)
def get_profile(user: User = Depends(get_current_user)):
    return user


@router.patch("/me", response_model=UserResponse)
def update_profile(
    data: ProfileUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    user.name = data.name.strip()
    db.commit()
    db.refresh(user)
    return user


@router.post("/change-password")
def change_password(
    data: PasswordChangeRequest,
    auth: tuple[User, UserSession] = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    user, current = auth
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status_code=401, detail="Current password is incorrect")
    if data.current_password == data.new_password:
        raise HTTPException(status_code=400, detail="New password must differ from current password")

    user.password_hash = hash_password(data.new_password)
    revoked_count = _revoke_all_user_sessions(db, user.id, keep_jti=current.id)
    db.commit()
    return {"status": "password_updated", "revoked_other_sessions": revoked_count}


@router.delete("/me")
async def delete_account(
    data: AccountDeleteRequest,
    auth: tuple[User, UserSession] = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    user, _ = auth
    if data.confirmation.strip().upper() != "DELETE":
        raise HTTPException(status_code=422, detail="Type DELETE to confirm account deletion")
    if user.auth_provider == "local":
        if not data.password or not verify_password(data.password, user.password_hash):
            raise HTTPException(status_code=401, detail="Incorrect password")

    uid = user.id
    # Delete dependent rows explicitly so deletion does not depend on DB-level cascades.
    from app.models.call_record import CallRecord
    from app.models.contact import Contact
    from app.models.user_preferences import UserPreferences
    from app.models.push_subscription import PushSubscription
    db.query(PushSubscription).filter(PushSubscription.user_id == uid).delete(synchronize_session=False)
    db.query(CallRecord).filter((CallRecord.owner_id == uid) | (CallRecord.peer_id == uid)).delete(synchronize_session=False)
    db.query(Contact).filter((Contact.owner_id == uid) | (Contact.contact_user_id == uid)).delete(synchronize_session=False)
    db.query(UserPreferences).filter(UserPreferences.user_id == uid).delete(synchronize_session=False)
    db.query(AuthToken).filter(AuthToken.user_id == uid).delete(synchronize_session=False)
    db.query(UserSession).filter(UserSession.user_id == uid).delete(synchronize_session=False)
    db.delete(user)
    db.commit()
    from app.routes.calls import close_user_socket
    await close_user_socket(uid, reason="Account deleted")
    return {"status": "account_deleted"}


@router.post("/2fa/setup")
def setup_2fa(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    secret = generate_secret()
    user.totp_pending_secret = secret
    db.commit()
    return {
        "secret": secret,
        "otpauth_uri": provisioning_uri(secret, user.email),
        "already_enabled": user.totp_enabled,
    }


@router.post("/2fa/enable")
def enable_2fa(
    data: TwoFactorConfirmRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not user.totp_pending_secret:
        raise HTTPException(status_code=400, detail="Start two-factor setup before enabling")
    if not verify_totp(user.totp_pending_secret, data.code):
        raise HTTPException(status_code=400, detail="Invalid 6-digit authenticator code")

    codes, hashed_json = generate_recovery_codes()
    user.totp_secret = user.totp_pending_secret
    user.totp_pending_secret = None
    user.totp_enabled = True
    user.recovery_codes_hash = hashed_json
    db.commit()
    return {"totp_enabled": True, "recovery_codes": codes}


@router.post("/2fa/disable")
def disable_2fa(
    data: TwoFactorDisableRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not user.totp_enabled:
        raise HTTPException(status_code=400, detail="Two-factor authentication is not enabled")
    if user.auth_provider == "local":
        if not data.password or not verify_password(data.password, user.password_hash):
            raise HTTPException(status_code=401, detail="Incorrect password")
    if not _verify_2fa_code(db, user, data.code):
        raise HTTPException(status_code=401, detail="Invalid authenticator or recovery code")

    user.totp_enabled = False
    user.totp_secret = None
    user.totp_pending_secret = None
    user.recovery_codes_hash = None
    db.commit()
    return {"totp_enabled": False}


@router.post("/forgot-password")
def forgot_password(
    data: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    if not _reset_limiter.allow(_client_ip(request)):
        raise HTTPException(status_code=429, detail="Too many password reset requests. Try again later.")
    if not is_smtp_configured():
        raise HTTPException(
            status_code=503,
            detail="Email delivery is not configured on this server (SMTP_HOST and SMTP_FROM required).",
        )

    email = str(data.email).lower().strip()
    user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if user and user.auth_provider == "local":
        now = datetime.now(timezone.utc)
        db.query(AuthToken).filter(
            AuthToken.user_id == user.id,
            AuthToken.purpose == "password_reset",
            AuthToken.used_at.is_(None),
        ).update({"used_at": now}, synchronize_session=False)

        raw_token = secrets.token_urlsafe(32)
        db.add(
            AuthToken(
                user_id=user.id,
                purpose="password_reset",
                token_hash=hash_auth_token(raw_token),
                expires_at=now + timedelta(minutes=30),
            )
        )
        db.commit()

        reset_url = f"{_app_base_url(request)}/authentication?tab=reset&token={urllib.parse.quote(raw_token)}"
        sent = send_email(
            user.email,
            "VOXORA Password Reset",
            (
                f"Hello {user.name},\n\n"
                "A password reset was requested for your VOXORA account.\n"
                f"Open this link within 30 minutes to choose a new password:\n{reset_url}\n\n"
                f"Or paste this reset token in the Reset tab:\n{raw_token}\n\n"
                "If you did not request this, you can ignore this email.\n"
            ),
        )
        if not sent:
            raise HTTPException(status_code=502, detail="Could not send password reset email.")

    return {
        "status": "ok",
        "message": "If an account exists for that email, password reset instructions have been sent.",
    }


@router.post("/reset-password")
def reset_password(
    data: ResetPasswordConfirmRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    if not _reset_limiter.allow(_client_ip(request)):
        raise HTTPException(status_code=429, detail="Too many attempts. Try again later.")

    token_digest = hash_auth_token(data.token.strip())
    record = (
        db.query(AuthToken)
        .filter(
            AuthToken.purpose == "password_reset",
            AuthToken.token_hash == token_digest,
            AuthToken.used_at.is_(None),
        )
        .first()
    )
    now = datetime.now(timezone.utc)
    if not record or _as_utc(record.expires_at) <= now:
        raise HTTPException(status_code=400, detail="Invalid or expired password reset token")

    user = db.get(User, record.user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=400, detail="Invalid or expired password reset token")

    user.password_hash = hash_password(data.new_password)
    record.used_at = now
    _revoke_all_user_sessions(db, user.id)
    db.commit()
    return {"status": "password_reset"}


@router.post("/verify-email/request")
def request_email_verification(
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if user.email_verified:
        return {"status": "already_verified", "email_verified": True}
    if not _verify_limiter.allow(f"req:{user.id}:{_client_ip(request)}"):
        raise HTTPException(status_code=429, detail="Too many verification code requests. Try again later.")
    if not is_smtp_configured():
        raise HTTPException(
            status_code=503,
            detail="Email verification delivery is not configured on this server (SMTP_HOST and SMTP_FROM required).",
        )

    now = datetime.now(timezone.utc)
    db.query(AuthToken).filter(
        AuthToken.user_id == user.id,
        AuthToken.purpose == "email_verify",
        AuthToken.used_at.is_(None),
    ).update({"used_at": now}, synchronize_session=False)

    code = f"{secrets.randbelow(1000000):06d}"
    db.add(
        AuthToken(
            user_id=user.id,
            purpose="email_verify",
            token_hash=hash_verify_code(user.id, code),
            expires_at=now + timedelta(minutes=15),
        )
    )
    db.commit()

    sent = send_email(
        user.email,
        "VOXORA Email Verification Code",
        f"Hello {user.name},\n\nYour 6-digit VOXORA verification code is: {code}\n\nThis code expires in 15 minutes.\n",
    )
    if not sent:
        raise HTTPException(status_code=502, detail="Could not send verification email.")
    return {"status": "sent", "message": f"Verification code sent to {user.email}."}


@router.post("/verify-email/confirm")
def confirm_email_verification(
    data: EmailVerifyConfirmRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not _verify_limiter.allow(f"confirm:{user.id}:{_client_ip(request)}"):
        raise HTTPException(status_code=429, detail="Too many verification attempts. Try again later.")
    if user.email_verified:
        return {"status": "already_verified", "email_verified": True}

    now = datetime.now(timezone.utc)
    expected_hash = hash_verify_code(user.id, data.code)
    record = (
        db.query(AuthToken)
        .filter(
            AuthToken.user_id == user.id,
            AuthToken.purpose == "email_verify",
            AuthToken.used_at.is_(None),
        )
        .order_by(AuthToken.id.desc())
        .first()
    )
    if (
        not record
        or _as_utc(record.expires_at) <= now
        or not hmac.compare_digest(record.token_hash, expected_hash)
    ):
        raise HTTPException(status_code=400, detail="Invalid or expired verification code")

    record.used_at = now
    user.email_verified = True
    db.commit()
    return {"status": "verified", "email_verified": True}


def _verify_google_id_token(id_token: str, expected_client_id: str) -> dict:
    url = "https://oauth2.googleapis.com/tokeninfo?" + urllib.parse.urlencode({"id_token": id_token})
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            info = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, urllib.error.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=401, detail="Could not verify Google sign-in token") from exc

    if info.get("aud") != expected_client_id:
        raise HTTPException(status_code=401, detail="Google token audience mismatch")
    if info.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        raise HTTPException(status_code=401, detail="Google token issuer invalid")
    if str(info.get("email_verified")).lower() != "true":
        raise HTTPException(status_code=401, detail="Google account email is not verified")
    if not info.get("sub") or not info.get("email"):
        raise HTTPException(status_code=401, detail="Incomplete Google identity profile")
    return info


def _find_or_create_google_user(db: Session, info: dict) -> User:
    sub = str(info["sub"])
    email = str(info["email"]).lower().strip()
    name = (info.get("name") or email.split("@")[0] or "VOXORA User")[:100]

    user = db.query(User).filter(User.google_sub == sub).first()
    if not user:
        user = db.query(User).filter(User.email == email).first()
        if user:
            user.google_sub = sub
            user.email_verified = True
            db.commit()
        else:
            voxora_id = generate_voxora_id(
                name,
                lambda candidate: db.query(User).filter(User.voxora_id == candidate).first() is not None,
            )
            user = User(
                name=name,
                email=email,
                voxora_id=voxora_id,
                password_hash=hash_password(secrets.token_urlsafe(32)),
                email_verified=True,
                auth_provider="google",
                google_sub=sub,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is inactive")
    return user


@router.post("/google", response_model=TokenResponse | LoginChallengeResponse)
def google_signin(
    data: GoogleAuthRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    client_id = _google_client_id()
    if not client_id:
        raise HTTPException(
            status_code=503,
            detail="Google Sign-In is not configured on this server (GOOGLE_CLIENT_ID required).",
        )
    info = _verify_google_id_token(data.credential, client_id)
    user = _find_or_create_google_user(db, info)
    if user.totp_enabled:
        challenge = create_access_token(user.id, scope="2fa_challenge", expires_minutes=5)
        return LoginChallengeResponse(requires_2fa=True, challenge_token=challenge)
    return _create_session_response(db, user, request)


@router.get("/google/start")
def google_oauth_start(request: Request):
    client_id = _google_client_id()
    client_secret = _google_client_secret()
    if not client_id or not client_secret:
        raise HTTPException(
            status_code=503,
            detail="Google OAuth redirect flow is not configured (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET required).",
        )
    state = jwt.encode(
        {
            "nonce": secrets.token_urlsafe(16),
            "scope": "google_oauth_state",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
        },
        get_jwt_secret(),
        algorithm=os.getenv("JWT_ALGORITHM", "HS256"),
    )
    redirect_uri = str(request.url_for("google_oauth_callback"))
    params = urllib.parse.urlencode({
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "prompt": "select_account",
    })
    resp = RedirectResponse(url=f"https://accounts.google.com/o/oauth2/v2/auth?{params}")
    resp.set_cookie(
        "voxora_oauth_state",
        state,
        max_age=600,
        httponly=True,
        samesite="lax",
    )
    return resp


@router.get("/google/callback", name="google_oauth_callback")
def google_oauth_callback(
    request: Request,
    code: str = Query(...),
    state: str = Query(...),
    db: Session = Depends(get_db),
):
    client_id = _google_client_id()
    client_secret = _google_client_secret()
    if not client_id or not client_secret:
        raise HTTPException(status_code=503, detail="Google OAuth is not configured")

    cookie_state = request.cookies.get("voxora_oauth_state")
    if not cookie_state or not hmac.compare_digest(cookie_state, state):
        raise HTTPException(status_code=400, detail="Invalid OAuth state parameter")
    try:
        payload = jwt.decode(state, get_jwt_secret(), algorithms=[os.getenv("JWT_ALGORITHM", "HS256")])
        if payload.get("scope") != "google_oauth_state":
            raise ValueError("Invalid OAuth state scope")
    except (JWTError, ValueError):
        raise HTTPException(status_code=400, detail="Expired or invalid OAuth state")

    body = urllib.parse.urlencode({
        "code": code,
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": str(request.url_for("google_oauth_callback")),
        "grant_type": "authorization_code",
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://oauth2.googleapis.com/token",
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            token_data = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, urllib.error.HTTPError, ValueError) as exc:
        logging.exception("Google OAuth token exchange failed")
        raise HTTPException(status_code=401, detail="Google OAuth token exchange failed") from exc

    id_token = token_data.get("id_token")
    if not id_token:
        raise HTTPException(status_code=401, detail="Google response missing id_token")

    info = _verify_google_id_token(id_token, client_id)
    user = _find_or_create_google_user(db, info)

    app_base = _app_base_url(request)
    if user.totp_enabled:
        challenge = create_access_token(user.id, scope="2fa_challenge", expires_minutes=5)
        target = f"{app_base}/authentication?oauth_2fa={urllib.parse.quote(challenge)}"
    else:
        exchange_code = create_access_token(user.id, scope="oauth_exchange", expires_minutes=2)
        target = f"{app_base}/authentication?oauth_code={urllib.parse.quote(exchange_code)}"

    resp = RedirectResponse(url=target)
    resp.delete_cookie("voxora_oauth_state")
    return resp


@router.post("/google/exchange", response_model=TokenResponse)
def google_oauth_exchange(
    data: GoogleAuthRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    try:
        payload = jwt.decode(
            data.credential,
            get_jwt_secret(),
            algorithms=[os.getenv("JWT_ALGORITHM", "HS256")],
        )
        if payload.get("scope") != "oauth_exchange":
            raise ValueError("Invalid exchange scope")
        user_id = int(payload["sub"])
    except (JWTError, ValueError, KeyError, TypeError):
        raise HTTPException(status_code=401, detail="Invalid or expired OAuth exchange code")

    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive")
    return _create_session_response(db, user, request)
