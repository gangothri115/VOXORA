"""Pure-stdlib RFC 6238 TOTP and single-use recovery code helpers."""
import base64
import hashlib
import hmac
import json
import secrets
import struct
import time
import urllib.parse


def generate_secret() -> str:
    """Return a 160-bit base32 secret without padding."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def provisioning_uri(secret: str, account_email: str, issuer: str = "VOXORA") -> str:
    label = urllib.parse.quote(f"{issuer}:{account_email}")
    params = urllib.parse.urlencode({
        "secret": secret,
        "issuer": issuer,
        "algorithm": "SHA1",
        "digits": "6",
        "period": "30",
    })
    return f"otpauth://totp/{label}?{params}"


def _hotp(secret: str, counter: int) -> str:
    padded = secret.upper() + "=" * ((8 - len(secret) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{code_int % 1000000:06d}"


def verify_totp(secret: str | None, code: str | None, window: int = 1) -> bool:
    if not secret or not code:
        return False
    cleaned = "".join(ch for ch in code.strip() if ch.isdigit())
    if len(cleaned) != 6:
        return False
    step = int(time.time() // 30)
    matched = False
    for offset in range(-window, window + 1):
        if hmac.compare_digest(_hotp(secret, step + offset), cleaned):
            matched = True
    return matched


def _hash_recovery_code(salt: str, normalized_code: str) -> str:
    return hashlib.sha256(f"{salt}:{normalized_code}".encode("utf-8")).hexdigest()


def generate_recovery_codes(count: int = 8) -> tuple[list[str], str]:
    """Return (plaintext_codes, json_encoded_salted_hashes)."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    codes: list[str] = []
    entries: list[dict[str, str]] = []
    for _ in range(count):
        raw = "".join(secrets.choice(alphabet) for _ in range(8))
        formatted = f"{raw[:4]}-{raw[4:]}"
        salt = secrets.token_hex(8)
        codes.append(formatted)
        entries.append({"salt": salt, "hash": _hash_recovery_code(salt, raw)})
    return codes, json.dumps(entries)


def consume_recovery_code(stored_json: str | None, code: str | None) -> tuple[bool, str | None]:
    """Verify and remove a single-use recovery code if valid."""
    if not stored_json or not code:
        return False, stored_json
    normalized = "".join(ch for ch in code.upper() if ch.isalnum())
    if len(normalized) != 8:
        return False, stored_json
    try:
        entries = json.loads(stored_json)
    except ValueError:
        return False, stored_json
    if not isinstance(entries, list):
        return False, stored_json

    for idx, entry in enumerate(entries):
        salt = entry.get("salt", "")
        expected = entry.get("hash", "")
        if hmac.compare_digest(_hash_recovery_code(salt, normalized), expected):
            remaining = entries[:idx] + entries[idx + 1:]
            return True, json.dumps(remaining)
    return False, stored_json
