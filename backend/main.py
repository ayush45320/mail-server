import sys
import os
import re
import time
import datetime
import jwt
import bcrypt
import smtplib
import asyncio
import uuid
import json
import html
import hashlib
import threading
import secrets

# Ensure parent directory is in sys.path to allow running from any folder
backend_dir = os.path.dirname(os.path.abspath(__file__))
parent_dir = os.path.dirname(backend_dir)
if parent_dir not in sys.path:
    sys.path.insert(0, parent_dir)

from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request, HTTPException, status, Header, Query
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

from backend.config import (
    HTTP_PORT, SMTP_PORT, IMAP_PORT, IMAPS_PORT, JWT_SECRET, JWT_EXPIRES_IN_DAYS,
    SEND_MODE, RELAY_CONFIG, SERVER_BOOT_ID, MX_HOST, SERVER_IP, CORS_ORIGINS,
)
from backend.db import db
from backend.dns_resolver import verify_domain_dns, check_txt_verification, txt_token_matches, mx_points_to_server
from backend.smtp_server import start_smtp_server, active_ws_clients
from backend.imap_server import start_imap_server
from backend import automation as auto

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BACKEND_DIR)
DIST_DIR = os.path.join(ROOT_DIR, "out")

_mailbox_create_lock = threading.Lock()

# Address shapes we are willing to route. Anything else can never be matched by
# the SMTP recipient lookup, so it must not become a mailbox in the first place.
_VALID_LOCAL_PART = re.compile(r"[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?")
_VALID_DOMAIN = re.compile(r"[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+")
_VALID_EMAIL = re.compile(r"[^@\s]{1,64}@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+")

app = FastAPI(
    title="Custom Domain Mail Server",
    description="Sleek, fully self-hosted mail platform with SMTP, IMAP, and Webmail in Python FastAPI",
    version="1.0.0"
)

# CORS. Defaults to open so a split web/api host setup works out of the box;
# set CORS_ORIGINS=https://mail.example.com,https://example.com to lock it down.
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,  # Bearer tokens; * + credentials breaks browser CORS
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def cache_control_headers(request: Request, call_next):
    """Set correct caching per asset class.

    The HTML names the content-hashed JS/CSS files. Served without any
    Cache-Control it only carried Last-Modified, so browsers fell back to
    *heuristic* caching and reused stale HTML — which then pointed at hashed
    assets deleted by the newest deploy, and the site rendered with no CSS at
    all until the visitor hard-refreshed.

    HTML therefore must always revalidate (cheap: it 304s), while the hashed
    assets under /_next/static/ can be cached forever because a change to
    their content changes their filename.
    """
    response = await call_next(request)
    path = request.url.path

    if path.startswith("/_next/static/"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif response.headers.get("content-type", "").startswith("text/html"):
        response.headers["Cache-Control"] = "no-cache, must-revalidate"

    return response


async def read_json_body(request: Request) -> dict:
    """Parse a JSON body into a dict, answering 400 instead of crashing with 500."""
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail={"error": "invalid_json", "detail": "Request body must be valid JSON"})
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail={"error": "invalid_json", "detail": "Request body must be a JSON object"})
    return body

# --- JWT Token Helpers ---
def create_token(user_id: str) -> str:
    payload = {
        "userId": user_id,
        "bootId": SERVER_BOOT_ID,
        "exp": datetime.datetime.utcnow() + datetime.timedelta(days=JWT_EXPIRES_IN_DAYS)
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")

def verify_token(token: str) -> str:
    try:
        decoded = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        if decoded.get("bootId") != SERVER_BOOT_ID:
            return None
        return decoded.get("userId")
    except Exception:
        return None

# --- Clean Base Domain Helper ---
def get_clean_base_domain(hostname: str) -> str:
    if not hostname or hostname == "localhost" or re.match(r"^(?:\d{1,3}\.){3}\d{1,3}$", hostname):
        return hostname or "localhost"
    parts = hostname.split(".")
    if len(parts) > 2:
        # Strip infra subdomains — never treat api/mail/mx as a public mailbox domain
        if parts[0] in ["mail", "webmail", "www", "smtp", "imap", "app", "srv", "ns", "api", "mx", "admin"]:
            return ".".join(parts[1:])
    return hostname

# --- API key hashing ---
def _api_key_lookup(raw: str) -> str:
    return hashlib.sha256(raw.strip().encode("utf-8")).hexdigest()


def _hash_api_key(raw: str) -> str:
    salt = bcrypt.gensalt(12)
    return bcrypt.hashpw(raw.encode("utf-8"), salt).decode("utf-8")


def _mask_api_key(record: dict) -> str:
    suffix = record.get("key_suffix") or "****"
    return f"sm-****{suffix}"


def _purge_email_attachments(email_doc: dict) -> None:
    for att in email_doc.get("attachments", []):
        file_path = att.get("file_path")
        if file_path and os.path.exists(file_path):
            try:
                os.remove(file_path)
            except Exception as e:
                print(f"Failed to clean attachment file {file_path}: {e}")


def _insert_mailbox_locked(
    *,
    full_email: str,
    username: str,
    domain_id: str,
    owner_id: str | None,
    password: str | None,
    extra: dict | None = None,
) -> dict | None:
    """Claim an address atomically. Returns None if it was already taken.

    The check and the insert must share one lock — two concurrent requests for
    the same address used to both pass the check and create duplicate rows,
    leaving one of them unreachable (the address index keeps only one).
    """
    pass_hash = ""
    if password:
        # Hash outside the lock — bcrypt takes ~100ms and would serialise creates.
        salt = bcrypt.gensalt(10)
        pass_hash = bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")

    doc = {
        "email_address": full_email,
        "mailbox_name": username,
        "domain_id": domain_id,
        "owner_id": owner_id,
        "is_active": True,
        "password_hash": pass_hash,
        "expires_at": None,
        **(extra or {}),
    }

    with _mailbox_create_lock:
        if db.mailboxes.find_one({"email_address": full_email}):
            return None
        return db.mailboxes.insert(doc)


def _delete_mailbox_cascade(mailbox_id: str) -> int:
    mailbox = db.mailboxes.find_one({"id": mailbox_id})
    if not mailbox:
        return 0
    for em in db.emails.find({"mailbox_id": mailbox_id}):
        _purge_email_attachments(em)
    db.emails.delete({"mailbox_id": mailbox_id})
    _invalidate_mailbox_pw_cache(mailbox_id)
    return db.mailboxes.delete({"id": mailbox_id})


def _cleanup_stale_empty_mailboxes(
    *,
    min_age_hours: float | None = auto.EMPTY_INBOX_TTL_HOURS,
    delete_all_empty: bool = False,
    disposable_only: bool = True,
) -> dict:
    """Remove mailboxes that never received any email (optional age gate).

    The automatic sweep only touches disposable public inboxes. The admin
    "delete empty" button may target everything, because that is an explicit
    human action rather than a background job.
    """
    targets = auto.find_empty_mailboxes(
        min_age_hours=None if delete_all_empty else min_age_hours,
        disposable_only=disposable_only,
    )
    deleted: list[str] = []
    for mailbox in targets:
        email_addr = mailbox.get("email_address", mailbox.get("id", ""))
        if _delete_mailbox_cascade(mailbox["id"]):
            deleted.append(email_addr)

    if deleted:
        db.logs.insert({
            "action": "CLEANUP_EMPTY_INBOXES",
            "details": f"Deleted {len(deleted)} empty mailbox(es)",
            "addresses": deleted[:50],
        })

    return {"deleted_count": len(deleted), "deleted": deleted}


async def _empty_inbox_cleanup_loop() -> None:
    """Hourly: delete inboxes older than 24h that still have zero messages."""
    await asyncio.sleep(30)
    while True:
        try:
            result = _cleanup_stale_empty_mailboxes()
            if result["deleted_count"]:
                print(
                    f"[cleanup] removed {result['deleted_count']} empty inbox(es) "
                    f"(>{auto.EMPTY_INBOX_TTL_HOURS}h, no mail received)"
                )
        except Exception as exc:
            print(f"[cleanup] empty inbox task error: {exc}")
        await asyncio.sleep(3600)


def _delete_domain_cascade(domain_id: str, owner_id: str | None = None) -> int:
    query = {"id": domain_id}
    if owner_id:
        query["owner_id"] = owner_id
    domain = db.domains.find_one(query)
    if not domain:
        return 0
    for mb in db.mailboxes.find({"domain_id": domain_id}):
        _delete_mailbox_cascade(mb["id"])
    return db.domains.delete({"id": domain_id})


def _delete_user_cascade(user_id: str) -> bool:
    """Remove a user plus every mailbox, email, attachment file, domain and key."""
    user = db.users.find_one({"id": user_id})
    if not user:
        return False
    for mb in db.mailboxes.find({"owner_id": user_id}):
        _delete_mailbox_cascade(mb["id"])
    for dom in db.domains.find({"owner_id": user_id}):
        _delete_domain_cascade(dom["id"])
    for key in db.apiKeys.find({"user_id": user_id}):
        _invalidate_api_key_cache(key["id"])
    db.apiKeys.delete({"user_id": user_id})
    db.users.delete({"id": user_id})
    return True

# --- Authentication Getter ---
_api_key_auth_cache: dict[str, tuple[float, dict]] = {}
_API_KEY_CACHE_TTL = 120.0
_mbox_pw_cache: dict[str, tuple[float, bool]] = {}
_MBOX_PW_CACHE_TTL = 300.0


def _resolve_api_key(raw: str) -> dict | None:
    if not raw:
        return None
    raw = raw.strip()
    lookup = _api_key_lookup(raw)
    now = time.time()
    cached = _api_key_auth_cache.get(lookup)
    if cached and cached[0] > now:
        return cached[1]

    record = db.apiKeys.find_one({"key_lookup": lookup})
    if record:
        stored = record.get("key_hash", "")
        try:
            if bcrypt.checkpw(raw.encode("utf-8"), stored.encode("utf-8")):
                _api_key_auth_cache[lookup] = (now + _API_KEY_CACHE_TTL, record)
                return record
        except Exception:
            return None
    # Legacy plaintext keys — migrate on successful use
    legacy = db.apiKeys.find_one({"key_hash": raw})
    if legacy and legacy.get("key_hash", "").startswith("sm-"):
        db.apiKeys.update(
            {"id": legacy["id"]},
            {
                "key_hash": _hash_api_key(raw),
                "key_lookup": lookup,
                "key_suffix": raw[-4:],
            },
        )
        record = db.apiKeys.find_one({"id": legacy["id"]})
        if record:
            _api_key_auth_cache[lookup] = (now + _API_KEY_CACHE_TTL, record)
        return record
    return None


def _invalidate_api_key_cache(key_id: str | None = None) -> None:
    """Drop cached auth so a revoked/renamed key stops working immediately."""
    if key_id is None:
        _api_key_auth_cache.clear()
        return
    for lookup, (_, record) in list(_api_key_auth_cache.items()):
        if record.get("id") == key_id:
            _api_key_auth_cache.pop(lookup, None)


def _invalidate_mailbox_pw_cache(mailbox_id: str | None = None) -> None:
    """Drop cached password checks so a reset password takes effect immediately."""
    if mailbox_id is None:
        _mbox_pw_cache.clear()
        return
    prefix = f"{mailbox_id}:"
    for cache_key in [k for k in _mbox_pw_cache if k.startswith(prefix)]:
        _mbox_pw_cache.pop(cache_key, None)


def _bearer_token(request: Request) -> str | None:
    """Extract a Bearer token. A bare 'Bearer' header used to raise IndexError -> 500."""
    auth_header = request.headers.get("authorization") or ""
    if not auth_header.lower().startswith("bearer "):
        return None
    token = auth_header[7:].strip()
    return token or None


def _mailbox_password_from(request: Request) -> str | None:
    """Header only, plus a legacy query fallback.

    Query passwords end up in access logs, proxy logs, browser history and
    Referer headers, so the header is always preferred.
    """
    pwd = request.headers.get("x-mailbox-password")
    if pwd:
        return pwd
    return request.query_params.get("password")


def _check_mailbox_password(mailbox: dict, password: str) -> bool:
    if not mailbox or not password or not mailbox.get("password_hash"):
        return False
    cache_key = f"{mailbox.get('id')}:{hashlib.sha256(password.encode()).hexdigest()[:16]}"
    now = time.time()
    cached = _mbox_pw_cache.get(cache_key)
    if cached and cached[0] > now:
        return cached[1]
    try:
        ok = bcrypt.checkpw(password.encode("utf-8"), mailbox["password_hash"].encode("utf-8"))
    except Exception:
        ok = False
    _mbox_pw_cache[cache_key] = (now + _MBOX_PW_CACHE_TTL, ok)
    return ok


def authenticate_user(request: Request, *, require: bool = True) -> str | None:
    api_key = request.headers.get("x-api-key")
    if not api_key:
        bearer_val = _bearer_token(request)
        if bearer_val and bearer_val.startswith(("shopaymail_key_", "sm-")):
            api_key = bearer_val

    if api_key:
        key_record = _resolve_api_key(api_key)
        if key_record:
            db.bump_api_key_usage(key_record["id"])
            request.state.api_key_id = key_record["id"]
            request.state.api_key_raw = api_key
            request.state.api_key_unlimited = bool(
                key_record.get("unlimited") or key_record.get("is_admin_key")
            )
            # Skip GET polling noise — was bloating the JSON DB and freezing the API
            if request.method.upper() != "GET":
                try:
                    db.apiCallLogs.insert({
                        "user_id": key_record["user_id"],
                        "api_key_id": key_record["id"],
                        "method": request.method,
                        "path": request.url.path,
                        "query": str(request.query_params) if request.query_params else "",
                    })
                except Exception:
                    pass
            return key_record["user_id"]

    token = _bearer_token(request)
    if token and not token.startswith(("shopaymail_key_", "sm-")):
        user_id = verify_token(token)
        if user_id:
            return user_id

    if require:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Access token required")
    return None


def _is_admin_user(user_id: str | None) -> bool:
    if not user_id:
        return False
    user = db.users.find_one({"id": user_id})
    if not user:
        return False
    return user.get("plan_tier") == "admin" or user.get("email") == "admin@admin.com"


def _is_unlimited_api_request(request: Request) -> bool:
    return bool(getattr(request.state, "api_key_unlimited", False))


def enforce_ip_rate_limit(request: Request) -> None:
    if _is_unlimited_api_request(request):
        return
    ip = auto.client_ip(request)
    ok, retry = auto.check_ip_rate_limit(ip)
    if not ok:
        raise HTTPException(
            status_code=429,
            detail={"error": "rate_limited", "detail": "Too many requests from this IP (max 30/min)", "retry_after": retry},
        )


def enforce_rate_limit(request: Request, user_id: str) -> None:
    if _is_unlimited_api_request(request):
        return
    enforce_ip_rate_limit(request)
    user = db.users.find_one({"id": user_id})
    limits = auto.get_plan_limits(user.get("plan_tier") if user else "free")
    bucket = f"uid:{user_id}"
    api_key = request.headers.get("x-api-key")
    if api_key:
        bucket = f"key:{api_key[:24]}"
    ok, retry = auto.check_rate_limit(bucket, limits["rps"])
    if not ok:
        raise HTTPException(
            status_code=429,
            detail={"error": "rate_limited", "retry_after": retry}
        )


def enforce_inbox_create_rate(request: Request) -> None:
    """API key: max 10 mailbox creates per minute (skipped for unlimited admin keys)."""
    if _is_unlimited_api_request(request):
        return
    api_key = request.headers.get("x-api-key") or getattr(request.state, "api_key_raw", None)
    if not api_key:
        auth = request.headers.get("authorization") or ""
        if auth.startswith("Bearer ") and auth.split(" ", 1)[1].startswith(("sm-", "shopaymail_key_")):
            api_key = auth.split(" ", 1)[1]
    if api_key:
        ok, retry = auto.check_api_key_inbox_create_limit(api_key)
        if not ok:
            raise HTTPException(
                status_code=429,
                detail={
                    "error": "rate_limited",
                    "detail": "Max 10 mailbox creates per API key per minute",
                    "retry_after": retry,
                },
            )


def authorize_inbox_access(request: Request, mailbox: dict) -> None:
    if not mailbox:
        raise HTTPException(status_code=404, detail={"error": "not_found", "detail": "Inbox not found"})
    if auto.is_mailbox_expired(mailbox):
        raise HTTPException(status_code=410, detail={"error": "expired", "detail": "Inbox expired"})

    uid = None
    try:
        uid = authenticate_user(request, require=False)
    except Exception:
        uid = None

    if uid and mailbox.get("owner_id") == uid:
        return

    if _is_admin_user(uid):
        return

    if is_anonymous_temp_mailbox(mailbox) and not mailbox.get("password_hash"):
        return

    # Prefer header; query password kept only as last-resort for attachment links
    mailbox_password = _mailbox_password_from(request)
    if mailbox.get("password_hash") and mailbox_password:
        if _check_mailbox_password(mailbox, mailbox_password):
            return

    raise HTTPException(status_code=403, detail={"error": "forbidden", "detail": "Inbox access denied"})

def is_anonymous_temp_mailbox(mailbox: dict) -> bool:
    if not mailbox:
        return False
    # True anon temp: public domain id AND no owner (owned public-domain inboxes stay private)
    if mailbox.get("domain_id") == "public" and not mailbox.get("owner_id"):
        return True
    return not mailbox.get("owner_id") and not mailbox.get("password_hash")

def authorize_mailbox_access(request: Request, mailbox: dict, email_param: str = None) -> None:
    if not mailbox:
        raise HTTPException(status_code=404, detail="Mailbox not found")

    if email_param and email_param.lower().strip() != mailbox["email_address"].lower():
        raise HTTPException(status_code=403, detail="Mailbox access forbidden")

    mailbox_password = _mailbox_password_from(request)
    if mailbox.get("password_hash") and mailbox_password:
        if _check_mailbox_password(mailbox, mailbox_password):
            return

    has_auth = request.headers.get("authorization") or request.headers.get("x-api-key")
    if has_auth:
        uid = authenticate_user(request)
        if mailbox.get("owner_id") == uid or _is_admin_user(uid):
            return
        raise HTTPException(status_code=403, detail="Mailbox access forbidden")

    if is_anonymous_temp_mailbox(mailbox) and not mailbox.get("password_hash"):
        return

    raise HTTPException(status_code=403, detail="Mailbox access forbidden")

def authorize_email_access(request: Request, email_doc: dict, email_param: str = None) -> None:
    mailbox = db.mailboxes.find_one({"id": email_doc.get("mailbox_id")})
    authorize_mailbox_access(request, mailbox, email_param)

# --- User Profile Helper ---
def get_user_profile(user_id: str) -> dict:
    user = db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user

def _text_to_html(text: str) -> str:
    """Plain text -> safe HTML fragment (escaped, newlines preserved)."""
    return "<div>" + html.escape(text or "").replace("\n", "<br>") + "</div>"


# --- Outgoing SMTP Relay Helper ---
def relay_outgoing_email(from_email: str, to_email: str, subject: str, body: str):
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = from_email
    msg["To"] = to_email

    # Standard body attachments — escape before wrapping, or a body containing
    # markup would be injected raw into the outgoing HTML part.
    part1 = MIMEText(body, "plain", "utf-8")
    part2 = MIMEText(_text_to_html(body), "html", "utf-8")
    msg.attach(part1)
    msg.attach(part2)

    host = RELAY_CONFIG["host"]
    port = int(RELAY_CONFIG["port"])
    user = RELAY_CONFIG["user"]
    password = RELAY_CONFIG["pass"]

    # Port 465 is implicit TLS (SMTPS); everything else negotiates STARTTLS when
    # the relay advertises it. Sending credentials in the clear is never OK.
    if port == 465:
        server = smtplib.SMTP_SSL(host, port, timeout=20)
    else:
        server = smtplib.SMTP(host, port, timeout=20)

    with server:
        server.ehlo()
        if port != 465 and server.has_extn("starttls"):
            server.starttls()
            server.ehlo()
        if user and password:
            server.login(user, password)
        server.sendmail(from_email, [to_email], msg.as_string())

# --- WebSocket Listener ---
def _verify_ws_admin(token: str | None) -> bool:
    if not token:
        return False
    uid = verify_token(token)
    if not uid:
        return False
    user = db.users.find_one({"id": uid})
    return bool(
        user and (user.get("plan_tier") == "admin" or user.get("email") == "admin@admin.com")
    )


def _verify_ws_mailbox_access(
    token: str | None,
    mailbox: dict | None,
    mailbox_password: str | None = None,
) -> bool:
    if not mailbox:
        return False
    uid = verify_token(token) if token else None
    if uid and mailbox.get("owner_id") == uid:
        return True
    if uid and _is_admin_user(uid):
        return True
    if is_anonymous_temp_mailbox(mailbox) and not mailbox.get("password_hash"):
        return True
    if mailbox.get("password_hash") and mailbox_password:
        try:
            return bcrypt.checkpw(
                mailbox_password.encode("utf-8"),
                mailbox["password_hash"].encode("utf-8"),
            )
        except Exception:
            pass
    return False


@app.websocket("/")
async def websocket_root(websocket: WebSocket):
    mailbox_param = websocket.query_params.get("mailbox")
    token = websocket.query_params.get("token")
    mailbox_password = websocket.query_params.get("mailbox_password")
    wants_admin = websocket.query_params.get("admin") == "true"

    if wants_admin and not _verify_ws_admin(token):
        await websocket.close(code=4403, reason="Admin access denied")
        return

    is_admin = wants_admin and _verify_ws_admin(token)

    mailbox_record = None
    if mailbox_param:
        mailbox_record = db.mailboxes.find_one({"email_address": mailbox_param.lower().strip()})
        if not mailbox_record or not _verify_ws_mailbox_access(token, mailbox_record, mailbox_password):
            await websocket.close(code=4403, reason="Mailbox access denied")
            return
    elif not is_admin:
        # A socket that is neither admin nor bound to a mailbox receives nothing;
        # accepting it just lets anonymous clients pile up connections.
        await websocket.close(code=4400, reason="mailbox or admin required")
        return

    websocket.mailbox = mailbox_param.lower().strip() if mailbox_param else None
    websocket.token = token
    websocket.is_admin = is_admin

    await websocket.accept()
    active_ws_clients.add(websocket)

    try:
        while True:
            # Run receive loop to listen for client disconnects
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        active_ws_clients.discard(websocket)

# ==================== Auth Endpoints ====================
@app.post("/api/v1/auth/register")
async def register(request: Request):
    enforce_ip_rate_limit(request)
    body = await read_json_body(request)
    email_val = body.get("email")
    password = body.get("password")

    if not email_val or not password:
        return JSONResponse(status_code=400, content={"error": "Email and password are required"})

    clean_email = str(email_val).lower().strip()
    if not _VALID_EMAIL.fullmatch(clean_email):
        return JSONResponse(status_code=400, content={"error": "Enter a valid email address"})
    if len(str(password)) < 6:
        return JSONResponse(status_code=400, content={"error": "Password must be at least 6 characters"})
    # bcrypt silently truncates past 72 bytes — reject rather than accept a
    # password where the tail does not actually matter.
    if len(str(password).encode("utf-8")) > 72:
        return JSONResponse(status_code=400, content={"error": "Password must be at most 72 bytes"})

    existing = db.users.find_one({"email": clean_email})
    if existing:
        return JSONResponse(status_code=400, content={"error": "Email address already registered"})

    # Hash using bcrypt
    salt = bcrypt.gensalt(10)
    pwd_hash = bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")

    ip = auto.client_ip(request)
    geo = await asyncio.to_thread(auto.lookup_ip_geo, ip)

    new_user = db.users.insert({
        "email": clean_email,
        "password_hash": pwd_hash,
        "plan_tier": "free",
        "register_ip": ip,
        "register_country": geo.get("country", ""),
        "register_region": geo.get("region", ""),
        "register_city": geo.get("city", ""),
        "mailboxes_created": 0,
        "last_login_ip": ip,
        "last_login_at": datetime.datetime.utcnow().isoformat() + "Z",
    })

    db.logs.insert({
        "action": "USER_REGISTER",
        "user_id": new_user["id"],
        "details": f"Registered {clean_email} from {ip} ({geo.get('city') or ''}, {geo.get('region') or ''}, {geo.get('country') or ''})".strip(" ,")
    })

    token = create_token(new_user["id"])
    return {
        "token": token,
        "email": new_user["email"],
        "plan": new_user["plan_tier"],
        "server_boot_id": SERVER_BOOT_ID,
    }

@app.post("/api/v1/auth/login")
async def login(request: Request):
    enforce_ip_rate_limit(request)
    body = await read_json_body(request)
    email_val = body.get("email")
    password = body.get("password")

    if not email_val or not password:
        return JSONResponse(status_code=400, content={"error": "Email and password are required"})

    clean_email = email_val.lower().strip()
    user = db.users.find_one({"email": clean_email})

    if not user:
        return JSONResponse(status_code=401, content={"error": "Invalid email or password"})

    try:
        pwd_match = bcrypt.checkpw(password.encode("utf-8"), user["password_hash"].encode("utf-8"))
    except Exception:
        pwd_match = False

    if not pwd_match:
        return JSONResponse(status_code=401, content={"error": "Invalid email or password"})

    token = create_token(user["id"])
    client_host = auto.client_ip(request)
    db.users.update({"id": user["id"]}, {
        "last_login_ip": client_host,
        "last_login_at": datetime.datetime.utcnow().isoformat() + "Z",
    })

    db.logs.insert({
        "action": "USER_LOGIN",
        "user_id": user["id"],
        "details": f"Logged in from IP: {client_host}"
    })

    return {
        "token": token,
        "email": user["email"],
        "plan": user["plan_tier"],
        "server_boot_id": SERVER_BOOT_ID,
    }

@app.get("/api/v1/user/profile")
async def profile(request: Request):
    uid = authenticate_user(request)
    user = get_user_profile(uid)
    return {"email": user["email"], "plan": user["plan_tier"]}

# ==================== Public Mail Suffixes ====================
@app.get("/api/v1/public/domains")
async def get_public_domains(request: Request):
    host = request.headers.get("host", "localhost").split(":")[0]
    base_domain = get_clean_base_domain(host)
    unique_domains = auto.get_available_domains(base_domain)
    return {"domains": unique_domains}

@app.get("/api/v1/public/config")
async def get_public_config(request: Request):
    settings = auto.get_settings()
    host = request.headers.get("host", "localhost").split(":")[0]
    base = settings.get("public_base_url") or f"http://{host}:{HTTP_PORT}"
    mx_host = (settings.get("mx_host") or MX_HOST or "").strip().lower().rstrip(".")
    server_ip = (settings.get("server_ip") or SERVER_IP or "").strip()
    return {
        "send_mode": SEND_MODE,
        "smtp_port": SMTP_PORT,
        "imap_port": IMAP_PORT,
        "api_base_url": f"{base.rstrip('/')}/api/v1",
        "public_base_url": base.rstrip("/"),
        "server_boot_id": SERVER_BOOT_ID,
        "mx_host": mx_host,
        "server_ip": server_ip,
        "platform_name": settings.get("platform_name") or "SHOPAYMAIL",
    }

# ==================== Domains Pro API ====================
@app.get("/api/v1/domains")
async def list_domains(request: Request, owned: int = Query(0)):
    if owned:
        uid = authenticate_user(request)
        domains = db.domains.find({"owner_id": uid})
        return domains

    host = request.headers.get("host", "localhost").split(":")[0]
    base_domain = get_clean_base_domain(host)
    available = auto.get_available_domains(base_domain)
    return {
        "domains": available,
        "detail": [{"domain": d, "discord": False} for d in available],
    }

@app.post("/api/v1/domains")
async def add_domain(request: Request):
    uid = authenticate_user(request)
    body = await read_json_body(request)
    domain_name = body.get("domain_name")
    is_public = bool(body.get("is_public", False))

    if not domain_name:
        return JSONResponse(status_code=400, content={"error": "Domain name is required"})

    clean_domain = domain_name.strip().lower()
    existing = db.domains.find_one({"domain_name": clean_domain})
    if existing:
        return JSONResponse(status_code=400, content={"error": "Domain name already registered in the system"})

    # TXT Verification token
    txt_token = f"mailserver-verification={clean_domain}-{str(uuid.uuid4())[:8]}"

    new_domain = db.domains.insert({
        "domain_name": clean_domain,
        "owner_id": uid,
        "txt_verification_token": txt_token,
        "is_verified": 0,
        "is_public": is_public
    })

    db.logs.insert({
        "action": "DOMAIN_ADD",
        "user_id": uid,
        "details": f"Added domain {clean_domain} (public={is_public})"
    })

    return new_domain

@app.patch("/api/v1/domains/{domain_id}")
async def update_domain(domain_id: str, request: Request):
    uid = authenticate_user(request)
    domain = db.domains.find_one({"id": domain_id, "owner_id": uid})
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found")

    body = await read_json_body(request)
    if "is_public" not in body:
        return JSONResponse(status_code=400, content={"error": "is_public is required"})

    is_public = bool(body.get("is_public"))
    if is_public and not domain.get("is_verified"):
        return JSONResponse(
            status_code=400,
            content={"error": "Domain must be verified before it can be made public"},
        )

    db.domains.update({"id": domain_id}, {"is_public": is_public})
    db.logs.insert({
        "action": "DOMAIN_VISIBILITY_UPDATE",
        "user_id": uid,
        "details": f"Domain {domain['domain_name']} set to {'public' if is_public else 'private'}",
    })

    updated = db.domains.find_one({"id": domain_id})
    return updated

@app.post("/api/v1/domains/{domain_id}/verify")
async def verify_domain(domain_id: str, request: Request):
    uid = authenticate_user(request)
    domain = db.domains.find_one({"id": domain_id, "owner_id": uid})
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found")

    try:
        dns_status = await verify_domain_dns(domain["domain_name"])
        settings = auto.get_settings()
        domain_name = domain["domain_name"].lower().strip()
        expected_mx = {f"mx.{domain_name}"}
        mx_host = (settings.get("mx_host") or MX_HOST or "").lower().rstrip(".")
        if mx_host:
            expected_mx.add(mx_host)

        token_ok = txt_token_matches(dns_status, domain["txt_verification_token"])
        mx_ok = mx_points_to_server(dns_status, expected_mx)
        is_verified = 1 if (token_ok and mx_ok) else 0

        if is_verified:
            db.domains.update({"id": domain["id"]}, {"is_verified": 1})
            db.logs.insert({
                "action": "DOMAIN_VERIFY_SUCCESS",
                "user_id": uid,
                "details": f"Domain {domain['domain_name']} verified successfully"
            })

        return {
            "is_verified": is_verified,
            "txt_token_found": token_ok,
            "mx_valid": mx_ok,
            "expected_mx_hosts": sorted(expected_mx),
            "dns": dns_status
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "DNS check failed", "details": str(e)})

@app.delete("/api/v1/domains/{domain_id}")
async def delete_domain(domain_id: str, request: Request):
    uid = authenticate_user(request)
    deleted = _delete_domain_cascade(domain_id, owner_id=uid)
    if deleted == 0:
        raise HTTPException(status_code=404, detail="Domain not found")
    return {"success": True}

# ==================== Mailbox Creation ====================
@app.post("/api/v1/mailboxes")
async def post_mailbox(request: Request):
    # Determine if authorized (user JWT or API key)
    uid = None
    has_auth = False
    try:
        uid = authenticate_user(request)
        has_auth = True
    except Exception:
        pass
    
    body = await read_json_body(request)
    mailbox_name = body.get("mailbox_name")
    domain_name = body.get("domain_name")
    password = body.get("password")

    if not mailbox_name or not domain_name:
        return JSONResponse(status_code=400, content={"error": "mailbox_name and domain_name are required"})

    username = str(mailbox_name).lower().strip()
    domain = str(domain_name).lower().strip().rstrip(".")

    # Reject addresses SMTP could never route to (spaces, '@', slashes, ...)
    if not _VALID_LOCAL_PART.fullmatch(username):
        return JSONResponse(status_code=400, content={
            "error": "mailbox_name may only contain letters, digits, dot, underscore and hyphen (1-64 chars)"
        })
    if not _VALID_DOMAIN.fullmatch(domain):
        return JSONResponse(status_code=400, content={"error": "domain_name is not a valid domain"})

    full_email = f"{username}@{domain}"

    # Check database domains
    domain_record = db.domains.find_one({"domain_name": domain})

    # Resolve host base domain to verify if this is a public temp domain
    host = request.headers.get("host", "localhost").split(":")[0]
    base_domain = get_clean_base_domain(host)
    is_public_temp_domain = auto.is_public_mail_domain(domain, base_domain)

    if domain_record:
        # Custom registered domain in database
        if not domain_record.get("is_verified"):
            return JSONResponse(status_code=400, content={"error": "Domain DNS must be verified before creating mailboxes"})
        
        is_owner = (has_auth and uid == domain_record.get("owner_id"))
        is_public = domain_record.get("is_public", False)

        if not is_public and not is_owner:
            return JSONResponse(status_code=403, content={"error": "Domain is private and not registered under your account"})

        # If authenticated, create permanent mailbox (owned by the authenticated user)
        if has_auth:
            if not password:
                return JSONResponse(status_code=400, content={"error": "Password is required to secure mailbox logins"})

            mailbox = _insert_mailbox_locked(
                full_email=full_email,
                username=username,
                domain_id=domain_record["id"],
                owner_id=uid,
                password=password,
            )
            if mailbox is None:
                return JSONResponse(status_code=400, content={"error": "Mailbox address already taken"})

            db.logs.insert({
                "action": "MAILBOX_CREATE",
                "user_id": uid,
                "details": f"Created mailbox {full_email}"
            })

            return {"id": mailbox["id"], "email_address": mailbox["email_address"]}
        else:
            # Anonymous public mailbox — permanent until admin deletes
            mailbox = _insert_mailbox_locked(
                full_email=full_email,
                username=username,
                domain_id=domain_record["id"],
                owner_id=None,
                password=password,
            )
            if mailbox is None:
                return JSONResponse(status_code=400, content={"error": "Mailbox address already taken"})

            return {
                "id": mailbox["id"],
                "email_address": mailbox["email_address"],
            }

    else:
        # Domain is not custom registered. Check if it's one of base/public config domains
        if not is_public_temp_domain:
            return JSONResponse(status_code=400, content={"error": "Domain not supported for free public temp mail"})

        # Public mailbox (anonymous or logged-in) — permanent until admin deletes
        mailbox = _insert_mailbox_locked(
            full_email=full_email,
            username=username,
            domain_id="public",
            owner_id=uid if has_auth else None,
            password=password,
        )
        if mailbox is None:
            return JSONResponse(status_code=400, content={"error": "Mailbox address already taken"})

        return {
            "id": mailbox["id"],
            "email_address": mailbox["email_address"],
        }

@app.post("/api/v1/mailboxes/login")
async def mailbox_login(request: Request):
    body = await read_json_body(request)
    email_val = body.get("email_address")
    password = body.get("password")

    if not email_val:
        return JSONResponse(status_code=400, content={"error": "Email address is required"})

    clean_email = email_val.strip().lower()
    mailbox = db.mailboxes.find_one({"email_address": clean_email})
    if not mailbox:
        return JSONResponse(status_code=404, content={"error": "Mailbox account not found"})

    # Admin bypass — an authenticated admin can open any mailbox without its password.
    requester_id = authenticate_user(request, require=False)
    is_admin = _is_admin_user(requester_id)

    # Verify Password if protected (skipped for admins)
    if mailbox.get("password_hash") and not is_admin:
        if not password:
            return JSONResponse(status_code=401, content={"error": "Password required to log into this mailbox", "password_required": True})

        try:
            pwd_match = bcrypt.checkpw(password.encode("utf-8"), mailbox["password_hash"].encode("utf-8"))
        except Exception:
            pwd_match = False

        if not pwd_match:
            return JSONResponse(status_code=401, content={"error": "Incorrect mailbox password"})

    return {
        "success": True,
        "mailbox": {
            "id": mailbox["id"],
            "email_address": mailbox["email_address"],
            "domain_id": mailbox["domain_id"],
            "expires_at": mailbox.get("expires_at")
        }
    }

@app.get("/api/v1/mailboxes")
async def list_mailboxes(request: Request):
    uid = authenticate_user(request)
    mailboxes = db.mailboxes.find({"owner_id": uid})
    return mailboxes

@app.delete("/api/v1/mailboxes/{mailbox_id}")
async def delete_mailbox(mailbox_id: str, request: Request):
    uid = authenticate_user(request)
    mailbox = db.mailboxes.find_one({"id": mailbox_id, "owner_id": uid})
    if not mailbox:
        raise HTTPException(status_code=404, detail="Mailbox not found")
    _delete_mailbox_cascade(mailbox_id)
    return {"success": True}

@app.patch("/api/v1/mailboxes/{mailbox_id}/password")
async def update_mailbox_password(mailbox_id: str, request: Request):
    uid = authenticate_user(request)
    body = await read_json_body(request)
    new_password = body.get("password")
    if not new_password:
        return JSONResponse(status_code=400, content={"error": "Password is required"})

    mailbox = db.mailboxes.find_one({"id": mailbox_id, "owner_id": uid})
    if not mailbox:
        raise HTTPException(status_code=404, detail="Mailbox not found")

    salt = bcrypt.gensalt(10)
    pass_hash = bcrypt.hashpw(new_password.encode("utf-8"), salt).decode("utf-8")

    db.mailboxes.update({"id": mailbox["id"]}, {"password_hash": pass_hash})
    _invalidate_mailbox_pw_cache(mailbox["id"])

    db.logs.insert({
        "action": "MAILBOX_PASSWORD_RESET",
        "user_id": uid,
        "details": f"Reset password for mailbox {mailbox['email_address']}"
    })

    return {"success": True}

# ==================== Webmail Fetch/Operations ====================
def _collect_emails(
    request: Request,
    email: str | None,
    folder: str,
    search: str | None,
    limit: int,
):
    """Shared list logic. Plain function — never call a FastAPI route directly,
    or unfilled Query() defaults leak in as objects instead of values."""
    folder = (folder or "inbox").lower()
    limit = max(1, min(int(limit or 50), 200))

    # If email query parameter is not provided, fetch across all mailboxes of the user
    if not email:
        uid = authenticate_user(request)
        user_mailboxes = db.mailboxes.find({"owner_id": uid})
        mailbox_ids = [m["id"] for m in user_mailboxes]
        
        emails = []
        for mbox_id in mailbox_ids:
            emails.extend(db.emails.find({"mailbox_id": mbox_id, "folder": folder}))
    else:
        target_email = email.lower().strip()
        mailbox = db.mailboxes.find_one({"email_address": target_email})

        # Check mailbox password direct authentication
        mailbox_password = _mailbox_password_from(request)
        is_mailbox_auth_success = bool(
            mailbox and mailbox_password and _check_mailbox_password(mailbox, mailbox_password)
        )

        if not is_mailbox_auth_success:
            # Validate Auth context if header exists
            has_auth = request.headers.get("authorization") or request.headers.get("x-api-key")
            if has_auth:
                uid = authenticate_user(request)
                # Owner or admin can list
                if not mailbox or (
                    mailbox.get("owner_id") != uid and not _is_admin_user(uid)
                ):
                    return JSONResponse(status_code=403, content={"error": "Mailbox access forbidden"})
            else:
                # Non-auth temp mailbox access
                if not mailbox or not is_anonymous_temp_mailbox(mailbox) or mailbox.get("password_hash"):
                    return JSONResponse(status_code=403, content={"error": "Mailbox access forbidden"})

        if not mailbox:
            return []

        emails = db.emails.find({"mailbox_id": mailbox["id"], "folder": folder})

    # Sort descending date
    emails.sort(key=lambda e: e.get("created_at", ""), reverse=True)

    if search:
        search_str = search.lower().strip()
        emails = [
            e for e in emails 
            if (search_str in e.get("subject", "").lower() or
                search_str in e.get("from_address", "").lower() or
                search_str in (e.get("body_text") or "").lower())
        ]

    # Cap list size — full bodies only via GET /emails/{id}
    emails = emails[:limit]

    # Map responses to lean list snippets — full bodies only via GET /emails/{id}
    mapped_emails = []
    for e in emails:
        text = e.get("body_text", "") or ""
        mapped_emails.append({
            "id": e["id"],
            "from": e["from_address"],
            "to": e["to_address"],
            "subject": e["subject"],
            "created_at": e["created_at"],
            "is_read": e.get("is_read", 0),
            "snippet": (text[:100] + "...") if len(text) > 100 else text,
            "attachment_count": len(e.get("attachments", [])),
        })

    return mapped_emails


@app.get("/api/v1/emails")
async def get_emails(
    request: Request,
    email: str = Query(None),
    folder: str = Query("inbox"),
    search: str = Query(None),
    limit: int = Query(50, ge=1, le=200),
):
    return _collect_emails(request, email, folder, search, limit)


@app.get("/api/v1/emails/latest")
async def get_latest_email(
    request: Request,
    email: str = Query(None),
    folder: str = Query("inbox"),
):
    emails_list = _collect_emails(request, email, folder, None, 1)

    if isinstance(emails_list, JSONResponse):
        return emails_list

    if not emails_list or len(emails_list) == 0:
        return JSONResponse(status_code=404, content={"error": "No emails found"})
        
    latest = emails_list[0]
    
    email_doc = db.emails.find_one({"id": latest["id"]})
    if not email_doc:
        raise HTTPException(status_code=404, detail="Email not found")
        
    db.emails.update({"id": email_doc["id"]}, {"is_read": 1})

    headers = []
    if email_doc.get("headers"):
        try:
            headers = json.loads(email_doc["headers"])
        except Exception:
            pass

    return {
        "id": email_doc["id"],
        "from": email_doc["from_address"],
        "to": email_doc["to_address"],
        "subject": email_doc["subject"],
        "body_text": email_doc.get("body_text", ""),
        "body_html": email_doc.get("body_html", ""),
        "created_at": email_doc["created_at"],
        "attachments": email_doc.get("attachments", []),
        "headers": headers
    }

@app.get("/api/v1/emails/{email_id}")
async def get_email_by_id(email_id: str, request: Request, email: str = Query(None)):
    email_doc = db.emails.find_one({"id": email_id})
    if not email_doc:
        raise HTTPException(status_code=404, detail="Email not found")

    authorize_email_access(request, email_doc, email)

    # Mark as read
    db.emails.update({"id": email_id}, {"is_read": 1})

    # Parse headers string back to list
    headers = []
    if email_doc.get("headers"):
        try:
            headers = json.loads(email_doc["headers"])
        except Exception:
            pass

    return {
        "id": email_doc["id"],
        "from": email_doc["from_address"],
        "to": email_doc["to_address"],
        "subject": email_doc["subject"],
        "body_text": email_doc.get("body_text", ""),
        "body_html": email_doc.get("body_html", ""),
        "created_at": email_doc["created_at"],
        "attachments": email_doc.get("attachments", []),
        "headers": headers
    }

@app.patch("/api/v1/emails/{email_id}")
async def patch_email(email_id: str, request: Request, email: str = Query(None)):
    email_doc = db.emails.find_one({"id": email_id})
    if not email_doc:
        raise HTTPException(status_code=404, detail="Email not found")

    authorize_email_access(request, email_doc, email)

    body = await read_json_body(request)
    folder = body.get("folder")
    is_read = body.get("is_read")

    updates = {}
    if folder:
        updates["folder"] = folder.lower().strip()
    if is_read is not None:
        updates["is_read"] = 1 if is_read else 0

    updated = db.emails.update({"id": email_id}, updates)
    if updated == 0:
        raise HTTPException(status_code=404, detail="Email not found")

    return {"success": True}

@app.delete("/api/v1/emails/{email_id}")
async def delete_email(email_id: str, request: Request, email: str = Query(None)):
    email_doc = db.emails.find_one({"id": email_id})
    if not email_doc:
        raise HTTPException(status_code=404, detail="Email not found")

    authorize_email_access(request, email_doc, email)

    # Hard delete attachments from disk
    _purge_email_attachments(email_doc)

    db.emails.delete({"id": email_id})
    return {"success": True, "deleted": "hard"}

@app.get("/api/v1/attachments/{attachment_id}")
async def download_attachment(attachment_id: str, request: Request, email: str = Query(None)):
    parent_email, found_att = db.find_attachment(attachment_id)

    if not found_att or not parent_email:
        raise HTTPException(status_code=404, detail="Attachment metadata not found")

    authorize_email_access(request, parent_email, email)

    file_path = found_att.get("file_path")
    if file_path and os.path.exists(file_path):
        return FileResponse(
            path=file_path,
            filename=found_att.get("filename"),
            media_type=found_att.get("content_type", "application/octet-stream")
        )
    else:
        raise HTTPException(status_code=404, detail="Attachment file not found on disk")

# ==================== Send Outgoing SMTP Relay ====================
@app.post("/api/v1/emails/send")
async def send_email(request: Request):
    body = await read_json_body(request)
    from_email = body.get("from_email")
    to_email = body.get("to_email")
    subject = body.get("subject")
    body_text = body.get("body")

    if not from_email or not to_email or not subject or not body_text:
        return JSONResponse(status_code=400, content={"error": "from_email, to_email, subject, and body are required"})

    mailbox = db.mailboxes.find_one({"email_address": from_email.lower().strip()})
    if not mailbox:
        return JSONResponse(status_code=403, content={"error": "Sender email mailbox must be owned by the platform"})

    authorize_mailbox_access(request, mailbox, from_email.lower().strip())

    # Save to 'sent' folder immediately
    sent_doc = db.emails.insert({
        "mailbox_id": mailbox["id"],
        "from_address": from_email.lower().strip(),
        "to_address": to_email.lower().strip(),
        "subject": subject,
        "body_text": body_text,
        "body_html": _text_to_html(body_text),
        "folder": "sent",
        "is_read": 1,
        "byte_size": len(body_text),
        "attachments": []
    })

    if SEND_MODE == "dry-run":
        db.logs.insert({
            "action": "EMAIL_SEND_SIMULATION",
            "user_id": mailbox.get("owner_id"),
            "details": f"[SIMULATION] Sent email from {from_email} to {to_email}. Title: {subject}"
        })
        return {"success": True, "mode": "dry-run", "email": sent_doc}
    else:
        try:
            # Relay asynchronously in executor to keep fastapi loop responsive
            await asyncio.to_thread(relay_outgoing_email, from_email, to_email, subject, body_text)
            
            db.logs.insert({
                "action": "EMAIL_SEND_SUCCESS",
                "user_id": mailbox.get("owner_id"),
                "details": f"Successfully relayed email to {to_email}"
            })
            return {"success": True, "mode": "relay"}
        except Exception as e:
            db.logs.insert({
                "action": "EMAIL_SEND_ERROR",
                "user_id": mailbox.get("owner_id"),
                "details": f"Failed to relay email from {from_email} to {to_email}: {str(e)}"
            })
            return JSONResponse(status_code=500, content={"error": "Relay SMTP server failed to deliver email", "details": str(e)})

# ==================== API Keys API ====================
@app.get("/api/v1/keys")
async def list_keys(request: Request):
    uid = authenticate_user(request)
    keys = db.apiKeys.find({"user_id": uid})
    # Filter hash display
    formatted = [
        {
            "id": k["id"],
            "name": k["name"],
            "key_hash": _mask_api_key(k),
            "key_suffix": k.get("key_suffix", ""),
            "usage": k.get("usage_counter", 0),
            "created_at": k["created_at"]
        }
        for k in keys
    ]
    return formatted

@app.post("/api/v1/keys")
async def generate_key(request: Request):
    uid = authenticate_user(request)
    body = await read_json_body(request)
    name = body.get("name")
    if not name:
        return JSONResponse(status_code=400, content={"error": "Key name is required"})

    import secrets
    raw_key = f"sm-{secrets.token_urlsafe(24)}"
    
    new_key = db.apiKeys.insert({
        "user_id": uid,
        "key_hash": _hash_api_key(raw_key),
        "key_lookup": _api_key_lookup(raw_key),
        "key_suffix": raw_key[-4:],
        "name": name,
        "usage_counter": 0,
        "permissions": json.dumps({"read": True, "write": True})
    })

    return {**new_key, "key": raw_key, "key_hash": raw_key}

@app.get("/api/v1/keys/logs")
async def list_key_logs(request: Request, limit: int = Query(100, ge=1, le=500)):
    uid = authenticate_user(request)
    logs = db.apiCallLogs.find({"user_id": uid})
    logs.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return logs[:limit]

@app.delete("/api/v1/keys/{key_id}")
async def revoke_key(key_id: str, request: Request):
    uid = authenticate_user(request)
    deleted = db.apiKeys.delete({"id": key_id, "user_id": uid})
    if deleted == 0:
        raise HTTPException(status_code=404, detail="API Key not found")
    _invalidate_api_key_cache(key_id)
    return {"success": True}


@app.patch("/api/v1/keys/{key_id}")
async def rename_key(key_id: str, request: Request):
    uid = authenticate_user(request)
    body = await read_json_body(request)
    name = (body.get("name") or "").strip()
    if not name:
        return JSONResponse(status_code=400, content={"error": "Key name is required"})
    updated = db.apiKeys.update({"id": key_id, "user_id": uid}, {"name": name})
    if updated == 0:
        raise HTTPException(status_code=404, detail="API Key not found")
    _invalidate_api_key_cache(key_id)
    return {"success": True, "name": name}


# ==================== Automation API (smoothymail-style) ====================

def _create_inbox_record(
    *,
    domain: str,
    username: str | None,
    owner_id: str | None,
    api_key_id: str | None,
    inbox_type: str,
    days: int | None,
    password: str | None,
    source: str,
) -> dict:
    host_domain = domain.lower().strip().rstrip(".")
    local = (username or auto.random_local_part()).lower().strip()
    local = re.sub(r"[^a-z0-9._-]", "", local)[:25].strip("._-")
    if len(local) < 3:
        local = auto.random_local_part()

    if not _VALID_DOMAIN.fullmatch(host_domain):
        raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "Invalid domain"})

    full_email = f"{local}@{host_domain}"

    domain_record = db.domains.find_one({"domain_name": host_domain})
    domain_id = domain_record["id"] if domain_record else "public"

    permanent = True
    expires_at = None
    if days is not None and int(days) > 0:
        permanent = False
        expires_at = (
            datetime.datetime.utcnow() + datetime.timedelta(days=int(days))
        ).isoformat() + "Z"

    mailbox = _insert_mailbox_locked(
        full_email=full_email,
        username=local,
        domain_id=domain_id,
        owner_id=owner_id,
        password=password,
        extra={
            "expires_at": expires_at,
            "source": source,
            "api_key_id": api_key_id,
            "inbox_type": inbox_type,
        },
    )
    if mailbox is None:
        raise HTTPException(status_code=409, detail={"error": "request_failed", "detail": "Address taken"})

    if owner_id:
        user = db.users.find_one({"id": owner_id})
        if user:
            db.users.update({"id": owner_id}, {
                "mailboxes_created": int(user.get("mailboxes_created") or 0) + 1,
            })

    return {
        "email": mailbox["email_address"],
        "address": mailbox["email_address"],
        "local": local,
        "domain": host_domain,
        "permanent": permanent,
        "expires_at": expires_at,
        "source": source,
        "id": mailbox["id"],
    }


@app.get("/api/v1/me")
async def api_me(request: Request):
    uid = authenticate_user(request)
    enforce_rate_limit(request, uid)
    user = get_user_profile(uid)
    limits = auto.get_plan_limits(user.get("plan_tier", "free"))
    api_inboxes = auto.count_api_inboxes(uid)
    return {
        "email": user["email"],
        "plan": user.get("plan_tier", "free"),
        "limits": limits,
        "usage": {
            "api_inboxes": api_inboxes,
            "api_inbox_limit": limits["max_inboxes"],
        },
    }


@app.get("/api/v1/random-address")
async def random_address(
    request: Request,
    domain: str = Query(""),
    days: int | None = Query(None),
):
    uid = authenticate_user(request, require=False)
    if uid:
        enforce_rate_limit(request, uid)
    else:
        client_ip = request.client.host if request.client else "anon"
        ok, retry = auto.check_rate_limit(f"anon:{client_ip}", 5)
        if not ok:
            raise HTTPException(status_code=429, detail={"error": "rate_limited", "retry_after": retry})

    host = request.headers.get("host", "localhost").split(":")[0]
    base_domain = get_clean_base_domain(host)
    available = auto.get_available_domains(base_domain)
    if not available:
        raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "No active domains"})

    target_domain = (domain or available[0]).lower().strip()
    if target_domain not in available:
        raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "Domain unavailable"})

    api_key_id = getattr(request.state, "api_key_id", None)
    inbox = _create_inbox_record(
        domain=target_domain,
        username=None,
        owner_id=uid,
        api_key_id=api_key_id,
        inbox_type="private",
        days=days if days is not None else 0,
        password=None,
        source="api" if uid else "web",
    )
    return inbox


@app.post("/api/v1/inbox")
async def create_inbox(request: Request):
    uid = authenticate_user(request)
    enforce_rate_limit(request, uid)
    enforce_inbox_create_rate(request)
    user = get_user_profile(uid)
    limits = auto.get_plan_limits(user.get("plan_tier", "free"))
    if not _is_unlimited_api_request(request) and auto.count_api_inboxes(uid) >= limits["max_inboxes"]:
        raise HTTPException(status_code=409, detail={"error": "request_failed", "detail": "Inbox limit reached"})

    body = await read_json_body(request)
    domain = body.get("domain")
    if not domain:
        raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "domain is required"})

    host = request.headers.get("host", "localhost").split(":")[0]
    base_domain = get_clean_base_domain(host)
    available = auto.get_available_domains(base_domain)
    if domain.lower().strip() not in available:
        raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "Domain unavailable"})

    days = None
    if "days" in body and body.get("days") is not None:
        try:
            days = int(body.get("days"))
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "days must be an integer"})

    inbox = _create_inbox_record(
        domain=domain,
        username=body.get("username") or None,
        owner_id=uid,
        api_key_id=getattr(request.state, "api_key_id", None),
        inbox_type=body.get("type", "private"),
        days=days,
        password=body.get("password"),
        source="api",
    )
    return {"inbox": inbox}


@app.post("/api/v1/inbox/bulk")
async def bulk_create_inbox(request: Request):
    uid = authenticate_user(request)
    enforce_rate_limit(request, uid)
    enforce_inbox_create_rate(request)
    user = get_user_profile(uid)
    limits = auto.get_plan_limits(user.get("plan_tier", "free"))
    unlimited = _is_unlimited_api_request(request)

    body = await read_json_body(request)
    try:
        count = int(body.get("count", 0))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "count must be an integer"})
    domain = body.get("domain")
    if not domain or count < 1:
        raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "count and domain required"})

    if unlimited:
        capped = min(count, 5000)
    else:
        existing = auto.count_api_inboxes(uid)
        remaining = max(0, limits["max_inboxes"] - existing)
        if remaining <= 0:
            raise HTTPException(status_code=409, detail={"error": "request_failed", "detail": "Inbox limit reached"})
        capped = min(count, limits["bulk_max"], remaining)
    host = request.headers.get("host", "localhost").split(":")[0]
    base_domain = get_clean_base_domain(host)
    available = auto.get_available_domains(base_domain)
    if domain.lower().strip() not in available:
        raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "Domain unavailable"})

    days = None
    if "days" in body and body.get("days") is not None:
        try:
            days = int(body.get("days"))
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail={"error": "request_failed", "detail": "days must be an integer"})
    prefix = (body.get("prefix") or "bulk").strip()

    created = []
    addresses = []
    collisions = 0
    for _ in range(capped):
        try:
            inbox = _create_inbox_record(
                domain=domain,
                username=auto.random_local_part(prefix),
                owner_id=uid,
                api_key_id=getattr(request.state, "api_key_id", None),
                inbox_type=body.get("type", "private"),
                days=days,
                password=None,
                source="api",
            )
            created.append(inbox)
            addresses.append(inbox["email"])
        except HTTPException as exc:
            # A random-address collision should skip one slot, not kill the batch.
            if exc.status_code == 409:
                collisions += 1
                if collisions < 20:
                    continue
            break

    permanent = days is None or int(days or 0) == 0
    return {
        "requested": count,
        "capped_to": capped,
        "created_count": len(created),
        "permanent": permanent,
        "addresses": addresses,
        "inboxes": created,
    }


@app.get("/api/v1/inboxes")
async def list_api_inboxes(request: Request):
    uid = authenticate_user(request)
    enforce_rate_limit(request, uid)
    boxes = db.mailboxes.find({"owner_id": uid, "source": "api"})
    return {
        "inboxes": [
            {
                "email": m["email_address"],
                "permanent": not m.get("expires_at"),
                "expires_at": m.get("expires_at"),
                "source": m.get("source", "api"),
            }
            for m in boxes
        ]
    }


@app.get("/api/v1/inbox/{address}/verification")
async def inbox_verification(
    address: str,
    request: Request,
    provider: str = Query("any"),
):
    uid = authenticate_user(request, require=False)
    if uid:
        enforce_rate_limit(request, uid)

    clean = address.lower().strip()
    mailbox = db.mailboxes.find_one({"email_address": clean})
    authorize_inbox_access(request, mailbox)

    emails = db.emails.find({"mailbox_id": mailbox["id"], "folder": "inbox"})
    emails.sort(key=lambda e: e.get("created_at", ""), reverse=True)

    for e in emails:
        # Includes the subject — codes are very often only in the subject line.
        body = auto.searchable_text(e)
        from_addr = (e.get("from_address") or "").lower()
        if provider == "discord" and "discord" not in from_addr and "discord" not in body.lower():
            continue
        if provider == "otp" and not auto.extract_otp(body):
            continue

        otp = auto.extract_otp(body) if provider in ("any", "otp") else None
        links = auto.extract_links(body, provider if provider != "otp" else "any")
        link = links[0] if links else None
        if provider == "discord" and link:
            link = auto.resolve_discord_verify_link(link) or link

        if provider == "otp" and not otp:
            continue
        if provider == "discord" and not link:
            continue
        if provider == "any" and not otp and not link:
            continue

        try:
            ts = int(datetime.datetime.fromisoformat(e["created_at"].replace("Z", "+00:00")).timestamp())
        except Exception:
            ts = 0

        return {
            "address": clean,
            "otp": otp,
            "link": link,
            "from": e.get("from_address"),
            "timestamp": ts,
        }

    raise HTTPException(
        status_code=404,
        detail={"error": "not_found", "note": "No verification message yet — poll again"},
    )


@app.post("/api/v1/inbox/{address}/reactivate")
async def reactivate_inbox(address: str, request: Request):
    uid = authenticate_user(request)
    enforce_rate_limit(request, uid)
    clean = address.lower().strip()
    mailbox = db.mailboxes.find_one({"email_address": clean})
    if not mailbox or mailbox.get("owner_id") != uid:
        raise HTTPException(status_code=404, detail={"error": "not_found", "detail": "Inbox not found"})

    new_exp = (datetime.datetime.utcnow() + datetime.timedelta(days=7)).isoformat() + "Z"
    db.mailboxes.update({"id": mailbox["id"]}, {"expires_at": new_exp, "is_active": True})
    updated = db.mailboxes.find_one({"id": mailbox["id"]})
    return {
        "inbox": {
            "email": updated["email_address"],
            "expires_at": updated.get("expires_at"),
            "permanent": not updated.get("expires_at"),
        }
    }


@app.get("/api/v1/inbox/{address}")
async def read_inbox_mail(
    address: str,
    request: Request,
    since: int | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
):
    uid = authenticate_user(request, require=False)
    if uid:
        enforce_rate_limit(request, uid)

    clean = address.lower().strip()
    mailbox = db.mailboxes.find_one({"email_address": clean})
    authorize_inbox_access(request, mailbox)

    emails = db.emails.find({"mailbox_id": mailbox["id"], "folder": "inbox"})
    emails.sort(key=lambda e: e.get("created_at", ""), reverse=True)

    if since is not None:
        filtered = []
        for e in emails:
            try:
                ts = int(datetime.datetime.fromisoformat(e["created_at"].replace("Z", "+00:00")).timestamp())
                if ts > since:
                    filtered.append(e)
            except Exception:
                filtered.append(e)
        emails = filtered

    messages = [auto.format_message(e) for e in emails[:limit]]
    return {"address": clean, "count": len(messages), "messages": messages}


@app.get("/api/v1/message/{message_id}")
async def get_message_by_id(message_id: str, request: Request):
    uid = authenticate_user(request, require=False)
    if uid:
        enforce_rate_limit(request, uid)

    email_doc = db.emails.find_one({"id": message_id})
    if not email_doc:
        raise HTTPException(status_code=404, detail={"error": "not_found", "detail": "Message not found"})

    mailbox = db.mailboxes.find_one({"id": email_doc.get("mailbox_id")})
    authorize_inbox_access(request, mailbox)
    db.emails.update({"id": message_id}, {"is_read": 1})
    email_doc = {**email_doc, "is_read": 1}
    return {"message": auto.format_message(email_doc)}


@app.delete("/api/v1/inbox/{address}")
async def delete_inbox_by_address(address: str, request: Request):
    uid = authenticate_user(request)
    enforce_rate_limit(request, uid)
    clean = address.lower().strip()
    mailbox = db.mailboxes.find_one({"email_address": clean})
    if not mailbox or mailbox.get("owner_id") != uid:
        raise HTTPException(status_code=404, detail={"error": "not_found", "detail": "Inbox not found"})

    _delete_mailbox_cascade(mailbox["id"])
    return {"success": True, "deleted": clean}

# ==================== Admin API Operations ====================
def verify_admin(request: Request) -> str:
    """Verify admin via Bearer JWT only (no password query — avoids log leaks). Returns admin user id."""
    token = _bearer_token(request)
    if token:
        uid = verify_token(token)
        if uid and _is_admin_user(uid):
            return uid

    raise HTTPException(status_code=403, detail="Unauthorized access to admin console")

@app.get("/api/v1/admin/stats")
async def get_admin_stats(request: Request):
    verify_admin(request)

    users_count = db.users.count()
    domains_count = db.domains.count()
    mailboxes_count = db.mailboxes.count()
    emails_count = db.emails.count()

    db_size = 0
    db_file_path = os.path.join(ROOT_DIR, "data", "mailserver.json")
    if os.path.exists(db_file_path):
        try:
            db_size = os.path.getsize(db_file_path)
        except Exception:
            pass

    return {
        "users": users_count,
        "domains": domains_count,
        "mailboxes": mailboxes_count,
        "emails": emails_count,
        "db_size_bytes": db_size
    }

@app.get("/api/v1/admin/logs")
async def get_admin_logs(request: Request):
    verify_admin(request)
    logs = db.logs.find()
    # Sort descending
    logs.sort(key=lambda l: l.get("created_at", ""), reverse=True)
    return logs[:150]

@app.get("/api/v1/admin/users")
async def get_admin_users(request: Request):
    verify_admin(request)
    users = db.users.find()
    # One pass: owner_id -> count
    owner_counts: dict[str, int] = {}
    for m in db.mailboxes.find({}, copy_docs=False):
        oid = m.get("owner_id")
        if oid:
            owner_counts[oid] = owner_counts.get(oid, 0) + 1
    out = []
    for u in users:
        mbox_count = owner_counts.get(u["id"], 0)
        created_count = int(u.get("mailboxes_created") or mbox_count)
        out.append({
            "id": u["id"],
            "email": u["email"],
            "plan": u["plan_tier"],
            "created_at": u["created_at"],
            "register_ip": u.get("register_ip") or "",
            "register_country": u.get("register_country") or "",
            "register_region": u.get("register_region") or "",
            "register_city": u.get("register_city") or "",
            "last_login_ip": u.get("last_login_ip") or "",
            "last_login_at": u.get("last_login_at") or "",
            "mailboxes_created": created_count,
            "mailboxes_active": mbox_count,
        })
    return out


@app.post("/api/v1/admin/users/{user_id}/reset-password")
async def admin_reset_user_password(user_id: str, request: Request):
    verify_admin(request)
    body = await read_json_body(request)
    new_pass = (body.get("password") or "").strip()
    if len(new_pass) < 6:
        return JSONResponse(status_code=400, content={"error": "Password must be at least 6 characters"})
    user = db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    salt = bcrypt.gensalt(10)
    pwd_hash = bcrypt.hashpw(new_pass.encode("utf-8"), salt).decode("utf-8")
    db.users.update({"id": user_id}, {"password_hash": pwd_hash})
    db.logs.insert({
        "action": "ADMIN_RESET_PASSWORD",
        "details": f"Password reset for {user.get('email')}",
    })
    return {"success": True}


@app.post("/api/v1/admin/mailboxes/{mbox_id}/login")
async def admin_mailbox_login(mbox_id: str, request: Request):
    """Admin opens any mailbox in webmail without knowing its password."""
    verify_admin(request)
    mbox = db.mailboxes.find_one({"id": mbox_id})
    if not mbox:
        raise HTTPException(status_code=404, detail="Mailbox not found")
    safe = {k: v for k, v in mbox.items() if k != "password_hash"}
    safe["password_hash"] = bool(mbox.get("password_hash"))
    safe["admin_access"] = True
    return {"success": True, "mailbox": safe}


@app.get("/api/v1/admin/domains/{domain_id}/dns")
async def admin_domain_dns_records(domain_id: str, request: Request):
    """Show recommended + live DNS records for a domain."""
    verify_admin(request)
    domain = db.domains.find_one({"id": domain_id})
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found")
    settings = auto.get_settings()
    mx_host = (settings.get("mx_host") or MX_HOST or "mx.shopay.lol").rstrip(".")
    server_ip = settings.get("server_ip") or SERVER_IP or ""
    name = domain["domain_name"]
    txt_token = domain.get("txt_verification_token") or ""
    records = [
        {"type": "A", "host": mx_host, "value": server_ip or "YOUR_VPS_IP", "note": "MX host A record"},
        {"type": "MX", "host": name, "value": f"10 {mx_host}.", "note": "Receive mail"},
        {"type": "TXT", "host": name, "value": txt_token, "note": "ShopayMail ownership verify"},
        {"type": "TXT", "host": name, "value": f"v=spf1 mx a:{mx_host} ~all", "note": "SPF"},
        {"type": "TXT", "host": f"_dmarc.{name}", "value": "v=DMARC1; p=none; rua=mailto:dmarc@" + name, "note": "DMARC"},
    ]
    live = {}
    try:
        live = await check_txt_verification(name, txt_token)
    except Exception as e:
        live = {"error": str(e)}
    return {
        "domain": name,
        "is_verified": domain.get("is_verified"),
        "records": records,
        "live": live,
    }


@app.get("/api/v1/admin/domains")
async def get_admin_domains(request: Request):
    verify_admin(request)
    return db.domains.find()


@app.post("/api/v1/admin/domains")
async def admin_create_domain(request: Request):
    verify_admin(request)
    body = await read_json_body(request)
    domain_name = (body.get("domain_name") or "").lower().strip()
    if not domain_name or "." not in domain_name:
        return JSONResponse(status_code=400, content={"error": "Valid domain_name required"})

    if db.domains.find_one({"domain_name": domain_name}):
        return JSONResponse(status_code=400, content={"error": "Domain already exists"})

    owner_id = (body.get("owner_id") or "").strip() or None
    if owner_id and not db.users.find_one({"id": owner_id}):
        return JSONResponse(status_code=400, content={"error": "owner_id not found"})

    is_public = bool(body.get("is_public", False))
    is_verified = bool(body.get("is_verified", True))
    txt_token = f"mailserver-verification={domain_name}-{str(uuid.uuid4())[:8]}"

    domain = db.domains.insert({
        "domain_name": domain_name,
        "owner_id": owner_id,
        "txt_verification_token": txt_token,
        "is_verified": 1 if is_verified else 0,
        "is_public": is_public,
    })
    db.logs.insert({
        "action": "ADMIN_CREATE_DOMAIN",
        "details": f"Admin added domain {domain_name} verified={is_verified} public={is_public}",
    })
    return domain

@app.get("/api/v1/admin/mailboxes")
async def get_admin_mailboxes(
    request: Request,
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    q: str = Query(""),
    type: str = Query("all"),
):
    """Paginated mailbox list — never dump thousands of rows to the admin UI."""
    verify_admin(request)
    boxes = db.mailboxes.find()
    counts = db.email_counts_by_mailbox()
    qn = (q or "").lower().strip()
    type_f = (type or "all").lower().strip()

    filtered = []
    empty_count = 0
    for m in boxes:
        mid = m.get("id")
        ec = counts.get(mid, 0)
        if ec == 0:
            empty_count += 1
        if type_f == "public" and m.get("owner_id"):
            continue
        if type_f == "private" and not m.get("owner_id"):
            continue
        addr = (m.get("email_address") or "").lower()
        if qn and qn not in addr:
            continue
        filtered.append({
            "id": mid,
            "email_address": m.get("email_address"),
            "owner_id": m.get("owner_id"),
            "is_active": m.get("is_active", True),
            "email_count": ec,
            "created_at": m.get("created_at"),
            "expires_at": m.get("expires_at"),
            "inbox_type": m.get("inbox_type"),
        })

    filtered.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    total = len(filtered)
    pages = max(1, (total + limit - 1) // limit)
    page = min(page, pages)
    start = (page - 1) * limit
    items = filtered[start: start + limit]
    return {
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
        "pages": pages,
        "empty_count": empty_count,
    }

@app.delete("/api/v1/admin/mailboxes/{mbox_id}")
async def admin_delete_mailbox(mbox_id: str, request: Request):
    verify_admin(request)
    mbox = db.mailboxes.find_one({"id": mbox_id})
    if mbox:
        _delete_mailbox_cascade(mbox["id"])
        db.logs.insert({
            "action": "ADMIN_DELETE_MAILBOX",
            "details": f"Admin deleted mailbox address: {mbox['email_address']}"
        })
    return {"success": True}


@app.post("/api/v1/admin/mailboxes/bulk-delete")
async def admin_bulk_delete_mailboxes(request: Request):
    verify_admin(request)
    body = await read_json_body(request)
    ids = body.get("ids") or []
    if not isinstance(ids, list) or not ids:
        return JSONResponse(status_code=400, content={"error": "ids array required"})
    deleted = 0
    for mbox_id in ids:
        if _delete_mailbox_cascade(mbox_id):
            deleted += 1
    db.logs.insert({"action": "ADMIN_BULK_DELETE_MAILBOXES", "details": f"Deleted {deleted} mailboxes"})
    return {"success": True, "deleted": deleted}


@app.post("/api/v1/admin/mailboxes/clear-expiry")
async def admin_clear_mailbox_expiry(request: Request):
    verify_admin(request)
    updated = 0
    for m in db.mailboxes.find():
        if m.get("expires_at"):
            db.mailboxes.update({"id": m["id"]}, {"expires_at": None})
            updated += 1
    db.logs.insert({"action": "ADMIN_CLEAR_MAILBOX_EXPIRY", "details": f"Cleared expiry on {updated} mailboxes"})
    return {"success": True, "updated": updated}


@app.post("/api/v1/admin/mailboxes/delete-empty")
async def admin_delete_empty_mailboxes(request: Request):
    """Delete all mailboxes that have zero stored messages."""
    verify_admin(request)
    result = _cleanup_stale_empty_mailboxes(delete_all_empty=True, disposable_only=False)
    return {"success": True, **result}


@app.post("/api/v1/admin/users/bulk-delete")
async def admin_bulk_delete_users(request: Request):
    verify_admin(request)
    body = await read_json_body(request)
    ids = body.get("ids") or []
    if not isinstance(ids, list) or not ids:
        return JSONResponse(status_code=400, content={"error": "ids array required"})
    deleted = 0
    for user_id in ids:
        user = db.users.find_one({"id": user_id})
        if not user or user.get("email") == "admin@admin.com":
            continue
        if _delete_user_cascade(user_id):
            deleted += 1
    db.logs.insert({"action": "ADMIN_BULK_DELETE_USERS", "details": f"Deleted {deleted} users"})
    return {"success": True, "deleted": deleted}


@app.post("/api/v1/admin/domains/bulk-delete")
async def admin_bulk_delete_domains(request: Request):
    verify_admin(request)
    body = await read_json_body(request)
    ids = body.get("ids") or []
    if not isinstance(ids, list) or not ids:
        return JSONResponse(status_code=400, content={"error": "ids array required"})
    deleted = 0
    for domain_id in ids:
        if _delete_domain_cascade(domain_id):
            deleted += 1
    db.logs.insert({"action": "ADMIN_BULK_DELETE_DOMAINS", "details": f"Deleted {deleted} domains"})
    return {"success": True, "deleted": deleted}

@app.delete("/api/v1/admin/domains/{domain_id}")
async def admin_delete_domain(domain_id: str, request: Request):
    verify_admin(request)
    domain = db.domains.find_one({"id": domain_id})
    if domain:
        _delete_domain_cascade(domain["id"])
        db.logs.insert({
            "action": "ADMIN_DELETE_DOMAIN",
            "details": f"Admin deleted domain: {domain['domain_name']}"
        })
    return {"success": True}


@app.get("/api/v1/admin/settings")
async def admin_get_settings(request: Request):
    verify_admin(request)
    settings = auto.get_settings()
    return {
        **settings,
        "send_mode": SEND_MODE,
        "smtp_port": SMTP_PORT,
        "imap_port": IMAP_PORT,
        "mx_host": settings.get("mx_host") or MX_HOST,
        "server_ip": settings.get("server_ip") or SERVER_IP,
        "public_domains": auto.get_available_domains(""),
    }


@app.put("/api/v1/admin/settings")
async def admin_update_settings(request: Request):
    verify_admin(request)
    body = await read_json_body(request)
    allowed = {}
    if "public_base_url" in body:
        allowed["public_base_url"] = str(body["public_base_url"] or "").strip().rstrip("/")
    if "rate_limit_enabled" in body:
        allowed["rate_limit_enabled"] = bool(body["rate_limit_enabled"])
    if "mx_host" in body:
        allowed["mx_host"] = str(body["mx_host"] or "").strip().lower().rstrip(".")
    if "server_ip" in body:
        allowed["server_ip"] = str(body["server_ip"] or "").strip()
    if "platform_name" in body:
        allowed["platform_name"] = str(body["platform_name"] or "SHOPAYMAIL").strip() or "SHOPAYMAIL"
    updated = auto.save_settings(allowed)
    db.logs.insert({"action": "ADMIN_SETTINGS_UPDATE", "details": json.dumps(allowed)})
    return updated


@app.post("/api/v1/admin/users")
async def admin_create_user(request: Request):
    verify_admin(request)
    body = await read_json_body(request)
    email_val = (body.get("email") or "").lower().strip()
    pwd = body.get("password")
    plan = body.get("plan", "free")
    if not email_val or not pwd:
        return JSONResponse(status_code=400, content={"error": "email and password required"})
    if db.users.find_one({"email": email_val}):
        return JSONResponse(status_code=400, content={"error": "Email already exists"})
    salt = bcrypt.gensalt(10)
    pwd_hash = bcrypt.hashpw(pwd.encode("utf-8"), salt).decode("utf-8")
    user = db.users.insert({"email": email_val, "password_hash": pwd_hash, "plan_tier": plan})
    db.logs.insert({"action": "ADMIN_CREATE_USER", "details": f"Created {email_val} plan={plan}"})
    return {"id": user["id"], "email": user["email"], "plan": user["plan_tier"]}


@app.patch("/api/v1/admin/users/{user_id}")
async def admin_update_user(user_id: str, request: Request):
    verify_admin(request)
    body = await read_json_body(request)
    user = db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    updates = {}
    if "plan" in body:
        updates["plan_tier"] = body["plan"]
    if updates:
        db.users.update({"id": user_id}, updates)
    return {"success": True}


@app.delete("/api/v1/admin/users/{user_id}")
async def admin_delete_user(user_id: str, request: Request):
    verify_admin(request)
    user = db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.get("email") == "admin@admin.com":
        return JSONResponse(status_code=400, content={"error": "Cannot delete primary admin"})
    _delete_user_cascade(user_id)
    db.logs.insert({"action": "ADMIN_DELETE_USER", "details": f"Deleted user {user.get('email')}"})
    return {"success": True}


@app.post("/api/v1/admin/api-fetch")
async def admin_api_fetch(request: Request):
    """Admin tool: fetch inbox mail via API key for debugging."""
    verify_admin(request)
    body = await read_json_body(request)
    address = (body.get("address") or "").lower().strip()
    api_key = body.get("api_key", "").strip()
    provider = body.get("provider", "any")
    if not address:
        return JSONResponse(status_code=400, content={"error": "address required"})

    mailbox = db.mailboxes.find_one({"email_address": address})
    if not mailbox:
        return JSONResponse(status_code=404, content={"error": "Inbox not found"})

    emails = db.emails.find({"mailbox_id": mailbox["id"], "folder": "inbox"})
    emails.sort(key=lambda e: e.get("created_at", ""), reverse=True)
    messages = [auto.format_message(e) for e in emails[:20]]

    verification = None
    for e in emails:
        body_text = auto.searchable_text(e)
        from_addr = (e.get("from_address") or "").lower()
        if provider == "discord" and "discord" not in from_addr and "discord" not in body_text.lower():
            continue
        otp = auto.extract_otp(body_text)
        links = auto.extract_links(body_text, provider)
        if provider == "discord" and not links:
            continue
        if provider == "otp" and not otp:
            continue
        verification = {"otp": otp, "link": links[0] if links else None, "from": e.get("from_address")}
        break

    return {
        "address": address,
        "count": len(messages),
        "messages": messages,
        "verification": verification,
        "api_key_used": bool(api_key),
    }


@app.get("/api/v1/admin/probe/domains")
async def admin_probe_domains(request: Request):
    verify_admin(request)
    host = request.headers.get("host", "localhost").split(":")[0]
    base_domain = get_clean_base_domain(host)
    available = auto.get_available_domains(base_domain)
    return {"domains": available}


@app.get("/api/v1/admin/probe/me")
async def admin_probe_me(request: Request):
    verify_admin(request)
    uid = authenticate_user(request)
    user = get_user_profile(uid)
    limits = auto.get_plan_limits(user.get("plan_tier", "free"))
    return {
        "email": user["email"],
        "plan": user.get("plan_tier", "free"),
        "limits": limits,
        "api_inboxes": auto.count_api_inboxes(uid),
    }


@app.post("/api/v1/admin/probe/random-inbox")
async def admin_probe_random_inbox(request: Request):
    verify_admin(request)
    uid = authenticate_user(request)
    body = await read_json_body(request) if request.headers.get("content-type", "").startswith("application/json") else {}
    domain = (body.get("domain") or "").strip()
    host = request.headers.get("host", "localhost").split(":")[0]
    available = auto.get_available_domains(get_clean_base_domain(host))
    if not available:
        raise HTTPException(status_code=400, detail="No domains available")
    target = domain if domain in available else available[0]
    inbox = _create_inbox_record(
        domain=target,
        username=None,
        owner_id=uid,
        api_key_id=getattr(request.state, "api_key_id", None),
        inbox_type="private",
        days=body.get("days", 0) if body else 0,
        password=None,
        source="api",
    )
    return inbox


@app.post("/api/v1/admin/probe/create-inbox")
async def admin_probe_create_inbox(request: Request):
    verify_admin(request)
    uid = authenticate_user(request)
    body = await read_json_body(request)
    domain = body.get("domain")
    if not domain:
        return JSONResponse(status_code=400, content={"error": "domain required"})
    inbox = _create_inbox_record(
        domain=domain,
        username=body.get("username"),
        owner_id=uid,
        api_key_id=getattr(request.state, "api_key_id", None),
        inbox_type=body.get("type", "private"),
        days=body.get("days", 0),
        password=None,
        source="api",
    )
    return {"inbox": inbox}


@app.get("/api/v1/admin/probe/inboxes")
async def admin_probe_inboxes(request: Request):
    verify_admin(request)
    uid = authenticate_user(request)
    boxes = db.mailboxes.find({"owner_id": uid, "source": "api"})
    return {"inboxes": [{"email": m["email_address"], "expires_at": m.get("expires_at")} for m in boxes]}


@app.get("/api/v1/admin/probe/dns-verify")
async def admin_probe_dns_verify(
    request: Request,
    domain: str = Query(..., min_length=3),
    ):
    """Admin: live DNS TXT check for domain verification token + MX/SPF/DKIM/DMARC."""
    verify_admin(request)
    clean = domain.lower().strip()
    domain_record = db.domains.find_one({"domain_name": clean})
    expected = domain_record.get("txt_verification_token") if domain_record else None

    try:
        result = await check_txt_verification(clean, expected)
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "DNS lookup failed", "details": str(e)})

    return {
        **result,
        "registered_in_db": bool(domain_record),
        "domain_id": domain_record.get("id") if domain_record else None,
        "is_verified_in_db": bool(domain_record and domain_record.get("is_verified")),
        "owner_id": domain_record.get("owner_id") if domain_record else None,
        "would_verify": bool(result.get("txt_token_found")),
    }


# ==================== Admin unlimited API keys ====================

@app.get("/api/v1/admin/api-keys")
async def admin_list_api_keys(request: Request):
    verify_admin(request)
    keys = [k for k in db.apiKeys.find() if k.get("is_admin_key") or k.get("unlimited")]
    keys.sort(key=lambda k: k.get("created_at", ""), reverse=True)
    return [
        {
            "id": k["id"],
            "name": k.get("name") or "Admin God Key",
            "key_preview": f"sm-****{k.get('key_suffix', '****')}",
            "usage_counter": k.get("usage_counter", 0),
            "last_used_at": k.get("last_used_at"),
            "created_at": k.get("created_at"),
            "unlimited": True,
            "is_admin_key": True,
            "user_id": k.get("user_id"),
        }
        for k in keys
    ]


@app.post("/api/v1/admin/api-keys")
async def admin_create_api_key(request: Request):
    admin_uid = verify_admin(request)
    body = await read_json_body(request) if request.headers.get("content-type", "").startswith("application/json") else {}
    name = (body.get("name") or "ShopayMail God Key").strip()[:64]

    raw_key = f"sm-{secrets.token_urlsafe(32)}"
    new_key = db.apiKeys.insert({
        "user_id": admin_uid,
        "key_hash": _hash_api_key(raw_key),
        "key_lookup": _api_key_lookup(raw_key),
        "key_suffix": raw_key[-4:],
        "name": name,
        "usage_counter": 0,
        "unlimited": True,
        "is_admin_key": True,
        "permissions": json.dumps({"read": True, "write": True, "admin": True, "unlimited": True}),
    })
    db.logs.insert({
        "action": "ADMIN_CREATE_API_KEY",
        "user_id": admin_uid,
        "details": f"Created unlimited admin API key: {name}",
    })
    return {
        "id": new_key["id"],
        "name": name,
        "key": raw_key,
        "unlimited": True,
        "is_admin_key": True,
        "created_at": new_key.get("created_at"),
        "warning": "Copy now — this full key is shown only once.",
    }


@app.delete("/api/v1/admin/api-keys/{key_id}")
async def admin_revoke_api_key(key_id: str, request: Request):
    verify_admin(request)
    key = db.apiKeys.find_one({"id": key_id})
    if not key or not (key.get("is_admin_key") or key.get("unlimited")):
        raise HTTPException(status_code=404, detail="Admin API key not found")
    db.apiKeys.delete({"id": key_id})
    _invalidate_api_key_cache(key_id)
    db.logs.insert({
        "action": "ADMIN_REVOKE_API_KEY",
        "details": f"Revoked unlimited key {key.get('name')} (…{key.get('key_suffix')})",
    })
    return {"success": True}


# ==================== Frontend Hosting (static export in out/) ====================

def _safe_dist_file(*parts: str) -> str | None:
    """Return absolute path under DIST_DIR if it is a real file (no path traversal)."""
    if not os.path.isdir(DIST_DIR):
        return None
    candidate = os.path.abspath(os.path.join(DIST_DIR, *parts))
    root = os.path.abspath(DIST_DIR)
    if not candidate.startswith(root + os.sep) and candidate != root:
        return None
    return candidate if os.path.isfile(candidate) else None


def _register_frontend_routes() -> None:
    if not os.path.isdir(DIST_DIR):
        print(f"[warn] Frontend build not found at {DIST_DIR} — run: npm run build")
        return

    next_static = os.path.join(DIST_DIR, "_next")
    if os.path.isdir(next_static):
        app.mount("/_next", StaticFiles(directory=next_static), name="next_static")

    @app.get("/")
    async def serve_index():
        path = _safe_dist_file("index.html")
        if path:
            return FileResponse(path)
        return JSONResponse(status_code=404, content={"error": "Frontend not built. Run npm run build."})

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        # Never serve HTML for API — JSON 404 only
        if full_path == "api" or full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"error": "Not Found"})

        normalized = full_path.rstrip("/")

        for parts in (
            (normalized,),
            (f"{normalized}.html",),
            (normalized, "index.html"),
        ):
            path = _safe_dist_file(*parts)
            if path:
                return FileResponse(path)

        # Static assets in out/ root (favicon, etc.)
        path = _safe_dist_file(normalized)
        if path:
            return FileResponse(path)

        # App routes — never fall back to marketing homepage (/)
        if normalized == "en" or normalized.startswith("en/"):
            app_home = _safe_dist_file("en", "index.html") or _safe_dist_file("en.html")
            if app_home:
                return FileResponse(app_home)

        if normalized in ("login", "register", "price"):
            named = _safe_dist_file(f"{normalized}.html")
            if named:
                return FileResponse(named)

        index = _safe_dist_file("index.html")
        if index:
            return FileResponse(index)
        return JSONResponse(status_code=404, content={"error": "Not Found"})

    print(f"[ok] Serving frontend from {DIST_DIR}")


_register_frontend_routes()

# ==================== Event Loop Runner ====================
async def main():
    import uvicorn
    
    config = uvicorn.Config(app, host="0.0.0.0", port=HTTP_PORT, log_level="info")
    server = uvicorn.Server(config)
    
    print(f"===========================================================")
    print(f"CUSTOM DOMAIN SaaS EMAIL HOSTING PLATFORM (PYTHON) READY")
    print(f"===========================================================")
    print(f"Web Client / REST API : http://localhost:{HTTP_PORT}")
    print(f"SMTP Ingestion Service : Port {SMTP_PORT}")
    print(f"IMAP Mailbox Reader    : Port {IMAP_PORT} (plain — SSL OFF in client)")
    print(f"IMAPS (SSL/TLS)        : Port {IMAPS_PORT} (SSL ON in client)")
    print(f"===========================================================")

    try:
        await asyncio.gather(
            server.serve(),
            start_smtp_server(),
            start_imap_server(),
            _empty_inbox_cleanup_loop(),
        )
    finally:
        # Persist whatever the debounce timer still holds. Without this a
        # restart drops up to SAVE_DEBOUNCE_SECONDS of freshly received mail.
        print("Flushing database before shutdown...")
        db.flush()

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("Shutting down.")
