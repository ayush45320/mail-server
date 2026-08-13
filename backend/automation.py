"""
Automation API helpers — smoothymail-style inbox + OTP/verification extraction.
"""
from __future__ import annotations

import html
import json
import re
import ssl
import time
import secrets
import datetime
import urllib.request
from typing import Any

from backend.config import PUBLIC_DOMAINS
from backend.db import db

# ── Plan limits (requests/sec, bulk max, active API inboxes) ──────────────
PLAN_LIMITS: dict[str, dict[str, int]] = {
    "free":    {"rps": 2,  "bulk_max": 10,   "max_inboxes": 25},
    "shadow":  {"rps": 20, "bulk_max": 100,  "max_inboxes": 100},
    "pulse":   {"rps": 50, "bulk_max": 500,  "max_inboxes": 500},
    "phantom": {"rps": 999, "bulk_max": 1000, "max_inboxes": 99999},
    "admin":   {"rps": 99999, "bulk_max": 5000, "max_inboxes": 999999},
}

# Sliding-window rate limits (per minute)
API_KEY_INBOX_CREATE_PER_MIN = 10
IP_REQUESTS_PER_MIN = 30

_rate_buckets: dict[str, list[float]] = {}
_settings_cache: dict[str, Any] | None = None
_settings_cache_at = 0.0
_SETTINGS_CACHE_TTL = 30.0
_rate_bucket_last_cleanup = 0.0

OTP_PATTERNS = [
    re.compile(r"(?:code|otp|pin|verification)[:\s#-]*(\d{4,8})", re.I),
    re.compile(r"\b(\d{6})\b"),
    re.compile(r"\b(\d{4})\b"),
]

DISCORD_LINK_PATTERNS = [
    re.compile(r"https://click\.discord\.com/[^\s\"'<>]+", re.I),
    re.compile(r"https://links\.discord\.com/[^\s\"'<>]+", re.I),
    re.compile(r"https://discord\.com/verify[^\s\"'<>]*", re.I),
    re.compile(r"https://discordapp\.com/verify[^\s\"'<>]*", re.I),
]

_DISCORD_VERIFY_TOKEN_RE = re.compile(
    r"https://discord(?:app)?\.com/verify\?token=[^\"\s'<>]+",
    re.I,
)
_DISCORD_TRACKING_HOST_RE = re.compile(r"click\.discord\.com|links\.discord\.com", re.I)

LINK_PATTERNS = [
    re.compile(r"https?://[^\s\"'<>]+", re.I),
]

# Delete API/web inboxes that never received mail after this many hours.
EMPTY_INBOX_TTL_HOURS = 24


def _parse_utc(ts: str) -> datetime.datetime | None:
    if not ts:
        return None
    try:
        dt = datetime.datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt
    except Exception:
        return None


def mailbox_has_emails(mailbox_id: str) -> bool:
    return db.mailbox_has_emails(mailbox_id)


def is_disposable_mailbox(mailbox: dict[str, Any]) -> bool:
    """True only for throwaway inboxes the automatic cleanup may delete.

    A mailbox a user deliberately set up — one on a custom (non-public) domain,
    or one protected by a password, or one they configured in an IMAP client —
    is NOT disposable. The hourly sweep used to delete those too, so a business
    mailbox that simply had not received mail in its first 24h vanished.
    """
    if mailbox.get("password_hash"):
        return False
    if mailbox.get("domain_id") not in ("public", None, ""):
        return False
    return True


def find_empty_mailboxes(
    *,
    min_age_hours: float | None = None,
    disposable_only: bool = True,
) -> list[dict[str, Any]]:
    """Return active mailboxes with zero stored messages."""
    now = datetime.datetime.now(datetime.timezone.utc)
    results: list[dict[str, Any]] = []
    for mailbox in db.mailboxes.find({"is_active": True}):
        if disposable_only and not is_disposable_mailbox(mailbox):
            continue
        if mailbox_has_emails(mailbox["id"]):
            continue
        if min_age_hours is not None:
            created = _parse_utc(mailbox.get("created_at", ""))
            if not created:
                continue
            age_hours = (now - created).total_seconds() / 3600.0
            if age_hours < min_age_hours:
                continue
        results.append(mailbox)
    return results


def get_settings() -> dict[str, Any]:
    global _settings_cache, _settings_cache_at
    now = time.time()
    if _settings_cache is not None and (now - _settings_cache_at) < _SETTINGS_CACHE_TTL:
        return _settings_cache
    row = db.settings.find_one({"id": "global"})
    if not row:
        row = {
            "id": "global",
            "public_base_url": "",
            "rate_limit_enabled": True,
            "mx_host": "",
            "server_ip": "",
            "platform_name": "SHOPAYMAIL",
        }
    _settings_cache = row
    _settings_cache_at = now
    return row


def save_settings(updates: dict[str, Any]) -> dict[str, Any]:
    global _settings_cache, _settings_cache_at
    current = get_settings()
    merged = {**current, **updates, "id": "global"}
    if db.settings.find_one({"id": "global"}):
        db.settings.update({"id": "global"}, merged)
    else:
        db.settings.insert(merged)
    _settings_cache = None
    _settings_cache_at = 0.0
    return get_settings()


def get_plan_limits(plan_tier: str) -> dict[str, int]:
    return PLAN_LIMITS.get(plan_tier or "free", PLAN_LIMITS["free"])


def _cleanup_rate_buckets(now: float) -> None:
    global _rate_bucket_last_cleanup
    if now - _rate_bucket_last_cleanup < 60:
        return
    _rate_bucket_last_cleanup = now
    dead = [k for k, v in _rate_buckets.items() if not v or now - v[-1] > 120]
    for k in dead:
        _rate_buckets.pop(k, None)


def check_rate_limit(bucket_key: str, rps: int, window_seconds: float = 1.0) -> tuple[bool, int]:
    """Return (allowed, retry_after_seconds). Counts hits inside window_seconds."""
    settings = get_settings()
    if not settings.get("rate_limit_enabled", True):
        return True, 0

    now = time.time()
    _cleanup_rate_buckets(now)
    window = _rate_buckets.setdefault(bucket_key, [])
    window[:] = [t for t in window if now - t < window_seconds]
    limit = max(1, int(rps))
    if len(window) >= limit:
        oldest = window[0] if window else now
        retry = max(1, int(window_seconds - (now - oldest)) + 1)
        return False, retry
    window.append(now)
    return True, 0


def check_ip_rate_limit(ip: str) -> tuple[bool, int]:
    """Global IP cap: 30 requests / minute."""
    if not ip or ip in ("unknown", "127.0.0.1", "::1"):
        return True, 0
    return check_rate_limit(f"ipmin:{ip}", IP_REQUESTS_PER_MIN, window_seconds=60.0)


def check_api_key_inbox_create_limit(api_key: str) -> tuple[bool, int]:
    """Per API key: max 10 inbox creates / minute."""
    if not api_key:
        return True, 0
    key_id = api_key.strip()[:32]
    return check_rate_limit(f"inboxcreate:{key_id}", API_KEY_INBOX_CREATE_PER_MIN, window_seconds=60.0)


def lookup_ip_geo(ip: str) -> dict[str, str]:
    """Best-effort geo lookup (country + region/state). Never raises."""
    result = {"country": "", "region": "", "city": ""}
    if not ip or ip in ("unknown", "127.0.0.1", "::1", "localhost"):
        return result
    # Skip private ranges
    if ip.startswith(("10.", "192.168.", "172.")) or ip.startswith("fc") or ip.startswith("fe80"):
        return result
    try:
        url = f"http://ip-api.com/json/{ip}?fields=status,country,regionName,city"
        req = urllib.request.Request(url, headers={"User-Agent": "ShopayMail/1.0"})
        with urllib.request.urlopen(req, timeout=3) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
        if data.get("status") == "success":
            result["country"] = str(data.get("country") or "")
            result["region"] = str(data.get("regionName") or "")
            result["city"] = str(data.get("city") or "")
    except Exception:
        pass
    return result


def client_ip(request) -> str:
    """Resolve client IP from proxy headers or direct connection."""
    try:
        forwarded = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
        if request.client and request.client.host:
            return request.client.host
    except Exception:
        pass
    return "unknown"


def random_local_part(prefix: str = "") -> str:
    base = (prefix or "inbox").lower().strip()[:12]
    base = re.sub(r"[^a-z0-9._-]", "", base) or "inbox"
    suffix = secrets.token_hex(3)
    return f"{base}{suffix}"[:25]


def is_mailbox_expired(mailbox: dict) -> bool:
    exp = mailbox.get("expires_at")
    if not exp:
        return False
    try:
        dt = datetime.datetime.fromisoformat(str(exp).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return datetime.datetime.now(datetime.timezone.utc) > dt
    except Exception:
        return False


def extract_otp(text: str) -> str | None:
    if not text:
        return None
    for pat in OTP_PATTERNS:
        m = pat.search(text)
        if m:
            return m.group(1)
    return None


def resolve_discord_verify_link(link: str, timeout: float = 15.0) -> str | None:
    """Follow Discord tracking links (click.discord.com) to the final verify URL."""
    if not link:
        return None

    link = html.unescape(link.strip())
    direct = _DISCORD_VERIFY_TOKEN_RE.search(link)
    if direct:
        return direct.group(0)

    if not _DISCORD_TRACKING_HOST_RE.search(link):
        return link if "token=" in link else None

    try:
        req = urllib.request.Request(
            link,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
                ),
                "Accept": "text/html,application/xhtml+xml",
            },
        )
        ctx = ssl.create_default_context()
        https = urllib.request.HTTPSHandler(context=ctx)
        opener = urllib.request.build_opener(urllib.request.HTTPRedirectHandler(), https)
        with opener.open(req, timeout=timeout) as resp:
            final = resp.geturl()
            match = _DISCORD_VERIFY_TOKEN_RE.search(final)
            if match:
                return match.group(0)
            body = resp.read().decode("utf-8", errors="ignore")
            match = _DISCORD_VERIFY_TOKEN_RE.search(body)
            if match:
                return match.group(0)
    except Exception:
        pass
    return None


def extract_links(text: str, provider: str = "any") -> list[str]:
    if not text:
        return []
    text = html.unescape(text)
    if provider == "discord":
        patterns = DISCORD_LINK_PATTERNS
    else:
        patterns = LINK_PATTERNS
    links: list[str] = []
    for pat in patterns:
        links.extend(pat.findall(text))
    # de-dupe preserve order
    seen: set[str] = set()
    out: list[str] = []
    for link in links:
        if link not in seen:
            seen.add(link)
            out.append(link)
    return out


def searchable_text(email_doc: dict) -> str:
    """Subject + text + HTML, for OTP/link extraction.

    The subject was previously excluded, so a message like
    "Your verification code is 123456" with the code only in the subject
    reported no OTP at all.
    """
    return "\n".join([
        str(email_doc.get("subject") or ""),
        str(email_doc.get("body_text") or ""),
        str(email_doc.get("body_html") or ""),
    ])


def format_message(email_doc: dict) -> dict[str, Any]:
    body = email_doc.get("body_text") or ""
    # Not named `html` — that would shadow the `html` module for this scope.
    body_html = email_doc.get("body_html") or ""
    otp = extract_otp(searchable_text(email_doc))
    ts = email_doc.get("created_at", "")
    try:
        ts_unix = int(
            datetime.datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
        )
    except Exception:
        ts_unix = 0
    return {
        "id": email_doc["id"],
        "subject": email_doc.get("subject", ""),
        "from": email_doc.get("from_address", ""),
        "to": email_doc.get("to_address", ""),
        "otp": otp,
        "timestamp": ts_unix,
        "body": body,
        "html": body_html,
        "attachments": email_doc.get("attachments", []),
        "is_read": email_doc.get("is_read", 0),
    }


def count_api_inboxes(user_id: str) -> int:
    return len(db.mailboxes.find({"owner_id": user_id, "source": "api"}))


def get_available_domains(host_base: str = "") -> list[str]:
    """Public mailbox domains: env PUBLIC_DOMAINS + Admin domains marked public+verified.
    Never auto-add API/mail hostnames (api.shopay.lol, etc.).
    """
    verified_public = [
        d["domain_name"]
        for d in db.domains.find({"is_verified": 1, "is_public": True})
    ]
    # host_base intentionally ignored — request Host must not become a mail domain
    return list(dict.fromkeys(list(PUBLIC_DOMAINS) + verified_public))


def is_public_mail_domain(domain_name: str, host_base: str | None = None) -> bool:
    """True if domain accepts anonymous temp mail (env list or DB public+verified)."""
    name = domain_name.lower().strip()
    if name in PUBLIC_DOMAINS or any(name.endswith("." + d) for d in PUBLIC_DOMAINS):
        return True
    rec = db.domains.find_one({"domain_name": name, "is_verified": 1, "is_public": True})
    return rec is not None
