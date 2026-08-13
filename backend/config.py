import os
import secrets

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_DATA = os.path.join(_ROOT, "data")
os.makedirs(_DATA, exist_ok=True)


def _stable_secret(filename: str, env_key: str, generator) -> str:
    """Prefer env; otherwise reuse a file so restarts don't invalidate all sessions."""
    env = (os.environ.get(env_key) or "").strip()
    if env:
        return env
    path = os.path.join(_DATA, filename)
    try:
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as f:
                val = f.read().strip()
                if val:
                    return val
    except Exception:
        pass
    val = generator()
    try:
        with open(path, "w", encoding="utf-8") as f:
            f.write(val)
        # Session-signing material — keep it off other local accounts.
        # (No-op on Windows, meaningful on the Linux VPS this deploys to.)
        os.chmod(path, 0o600)
    except Exception:
        pass
    return val


# Stable across restarts unless JWT_SECRET / SERVER_BOOT_ID env is set
JWT_SECRET = _stable_secret(".jwt_secret", "JWT_SECRET", lambda: secrets.token_hex(32))
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD") or "admin@12"

# Stable boot id — changing this intentionally logs everyone out
SERVER_BOOT_ID = _stable_secret(".server_boot_id", "SERVER_BOOT_ID", lambda: secrets.token_hex(16))

HTTP_PORT = int(os.environ.get("PORT") or 8000)
SMTP_PORT = int(os.environ.get("SMTP_PORT") or 2525)
IMAP_PORT = int(os.environ.get("IMAP_PORT") or 1143)
# SSL/TLS IMAP (IMAPS) — clients that enable SSL should use this port, not 1143
IMAPS_PORT = int(os.environ.get("IMAPS_PORT") or 993)

JWT_EXPIRES_IN_DAYS = 7

# Optional extra public domains (comma-separated env). Default: none — use Admin → Domains (public + verified).
_env_public = os.environ.get("PUBLIC_DOMAINS", "").strip()
PUBLIC_DOMAINS = [d.strip().lower() for d in _env_public.split(",") if d.strip()] if _env_public else []

# Shared MX hostname (SmoothyMail-style): customer MX → this host; A record on this host → VPS IP
MX_HOST = (os.environ.get("MX_HOST") or "").strip().lower().rstrip(".")
SERVER_IP = (os.environ.get("SERVER_IP") or "").strip()


# CORS allow-list. Default "*" keeps split web/api hosts working out of the box.
# Production: CORS_ORIGINS=https://mail.example.com,https://example.com
_env_cors = (os.environ.get("CORS_ORIGINS") or "").strip()
CORS_ORIGINS = [o.strip().rstrip("/") for o in _env_cors.split(",") if o.strip()] if _env_cors else ["*"]


# Send mode: 'dry-run' (simulates outgoing mails and logs them) or 'relay' (uses external SMTP relay)
SEND_MODE = os.environ.get("SEND_MODE", "dry-run")

# Outgoing SMTP relay settings (if SEND_MODE is 'relay')
RELAY_CONFIG = {
    "host": os.environ.get("SMTP_RELAY_HOST", "smtp.mailgun.org"),
    "port": int(os.environ.get("SMTP_RELAY_PORT") or 587),
    "user": os.environ.get("SMTP_RELAY_USER", ""),
    "pass": os.environ.get("SMTP_RELAY_PASS", "")
}
