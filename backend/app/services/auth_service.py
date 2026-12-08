import hashlib
import hmac
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from jose import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from dotenv import load_dotenv

load_dotenv()
_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, Exception):
        return False


def generate_voxora_id(name: str, exists) -> str:
    base = re.sub(r"[^a-z0-9_]", "", name.lower().replace(" ", "_"))[:16] or "user"
    for _ in range(20):
        candidate = f"@{base}{secrets.randbelow(9000) + 1000}"
        if not exists(candidate):
            return candidate
    raise RuntimeError("Could not generate a unique VOXORA ID")


def get_jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET", "")
    if not secret:
        raise RuntimeError("JWT_SECRET is missing")
    return secret


def get_access_token_minutes() -> int:
    return int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))


def create_access_token(
    user_id: int,
    jti: str | None = None,
    scope: str = "access",
    expires_minutes: int | None = None,
) -> str:
    secret = get_jwt_secret()
    minutes = expires_minutes if expires_minutes is not None else get_access_token_minutes()
    expiry = datetime.now(timezone.utc) + timedelta(minutes=minutes)
    payload: dict = {
        "sub": str(user_id),
        "scope": scope,
        "exp": expiry,
    }
    if jti:
        payload["jti"] = jti
    return jwt.encode(payload, secret, algorithm=os.getenv("JWT_ALGORITHM", "HS256"))


def hash_auth_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def hash_verify_code(user_id: int, code: str) -> str:
    secret = get_jwt_secret()
    return hmac.new(
        secret.encode("utf-8"),
        f"verify:{user_id}:{code.strip()}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
