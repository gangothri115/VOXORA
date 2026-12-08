"""SMTP email delivery helper. Requires explicit SMTP configuration in environment."""
from email.message import EmailMessage
import logging
import os
import smtplib


def is_smtp_configured() -> bool:
    host = (os.getenv("SMTP_HOST") or "").strip()
    sender = (os.getenv("SMTP_FROM") or os.getenv("SMTP_USER") or "").strip()
    return bool(host and sender and "CHANGE_ME" not in host)


def send_email(to_email: str, subject: str, body_text: str) -> bool:
    """Send a plain-text email via SMTP. Raises RuntimeError if SMTP is unconfigured."""
    if not is_smtp_configured():
        raise RuntimeError("SMTP is not configured")

    host = os.getenv("SMTP_HOST", "").strip()
    port = int(os.getenv("SMTP_PORT", "587"))
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    sender = (os.getenv("SMTP_FROM") or user).strip()
    use_tls = os.getenv("SMTP_USE_TLS", "true").strip().lower() not in ("0", "false", "no")
    use_ssl = os.getenv("SMTP_USE_SSL", "false").strip().lower() in ("1", "true", "yes")

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(body_text)

    try:
        if use_ssl:
            with smtplib.SMTP_SSL(host, port, timeout=10) as client:
                if user and password:
                    client.login(user, password)
                client.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=10) as client:
                if use_tls:
                    client.starttls()
                if user and password:
                    client.login(user, password)
                client.send_message(msg)
        return True
    except Exception:
        logging.exception("VOXORA SMTP send failed")
        return False
