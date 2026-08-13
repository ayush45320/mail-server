"""
Regression tests for the bugs fixed in the audit.

Run from the project root:
    python -m pytest backend/test_regressions.py -v
or without pytest:
    python backend/test_regressions.py

Every test runs against a throwaway data directory, so your real
data/mailserver.json is never touched.
"""
import os
import sys
import shutil
import asyncio
import tempfile
import threading
import smtplib
import imaplib
import socket
import time

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

# Point the whole app at a scratch data dir + free ports BEFORE importing it.
_TMP = tempfile.mkdtemp(prefix="mailserver-tests-")


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


SMTP_TEST_PORT = _free_port()
IMAP_TEST_PORT = _free_port()

os.environ["PUBLIC_DOMAINS"] = "testmail.local"
os.environ["SMTP_PORT"] = str(SMTP_TEST_PORT)
os.environ["IMAP_PORT"] = str(IMAP_TEST_PORT)
os.environ["IMAPS_PORT"] = "0"
os.environ["JWT_SECRET"] = "test-secret-not-for-production"
os.environ["SERVER_BOOT_ID"] = "test-boot"

import backend.db as db_mod  # noqa: E402

# Redirect persistence at the scratch dir before the singleton loads anything.
db_mod.DATA_DIR = _TMP
db_mod.ATTACHMENTS_DIR = os.path.join(_TMP, "attachments")
db_mod.DB_FILE = os.path.join(_TMP, "mailserver.json")
os.makedirs(db_mod.ATTACHMENTS_DIR, exist_ok=True)

from fastapi.testclient import TestClient  # noqa: E402
from backend.main import app  # noqa: E402
from backend.db import db  # noqa: E402
from backend import automation as auto  # noqa: E402
from backend.smtp_server import start_smtp_server, _unstuff_dot_lines  # noqa: E402
import backend.imap_server as imap_mod  # noqa: E402
from backend.imap_server import start_imap_server  # noqa: E402

# Keep any generated TLS material in the scratch dir, never in the real data/.
imap_mod._CERT_DIR = _TMP
imap_mod._CERT_FILE = os.path.join(_TMP, "imap.crt")
imap_mod._KEY_FILE = os.path.join(_TMP, "imap.key")

client = TestClient(app)
_FAILURES: list[str] = []


def check(condition, label):
    if condition:
        print(f"  PASS  {label}")
    else:
        print(f"  FAIL  {label}")
        _FAILURES.append(label)


def _auth(email="user@test.com", password="pw123456"):
    r = client.post("/api/v1/auth/register", json={"email": email, "password": password})
    if r.status_code != 200:
        r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    return {"Authorization": f"Bearer {r.json()['token']}"}


# ── HTTP API ────────────────────────────────────────────────────────────────
def test_latest_email_does_not_crash():
    """Regression: /emails/latest called the /emails route function directly,
    so `search`/`limit` arrived as fastapi Query objects -> AttributeError 500."""
    print("\n[emails/latest]")
    client.post("/api/v1/mailboxes", json={
        "mailbox_name": "latest", "domain_name": "testmail.local"})
    mb = db.mailboxes.find_one({"email_address": "latest@testmail.local"})
    db.emails.insert({
        "mailbox_id": mb["id"], "from_address": "a@b.com",
        "to_address": "latest@testmail.local", "subject": "Code 998877",
        "body_text": "your code is 998877", "body_html": "", "folder": "inbox",
        "is_read": 0, "attachments": [], "headers": "[]",
    })
    r = client.get("/api/v1/emails/latest", params={"email": "latest@testmail.local"})
    check(r.status_code == 200, f"returns 200 (got {r.status_code})")
    check(r.json().get("subject") == "Code 998877", "returns the newest message")

    r = client.get("/api/v1/emails", params={"email": "latest@testmail.local", "search": "998877"})
    check(r.status_code == 200 and len(r.json()) == 1, "search filter still works")
    r = client.get("/api/v1/emails", params={"email": "latest@testmail.local", "search": "nomatch"})
    check(r.status_code == 200 and len(r.json()) == 0, "search excludes non-matches")


def test_malformed_input_is_400_not_500():
    """Regression: bad JSON and a bare 'Bearer' header raised, returning 500."""
    print("\n[malformed input]")
    r = client.post("/api/v1/auth/login", content=b"{not json",
                    headers={"Content-Type": "application/json"})
    check(r.status_code == 400, f"malformed JSON -> 400 (got {r.status_code})")

    r = client.get("/api/v1/user/profile", headers={"Authorization": "Bearer"})
    check(r.status_code == 401, f"bare 'Bearer' header -> 401 (got {r.status_code})")

    r = client.post("/api/v1/auth/login", json=["not", "an", "object"])
    check(r.status_code == 400, f"JSON array body -> 400 (got {r.status_code})")


def test_registration_validation():
    """Regression: any string was accepted as an email and a 1-char password."""
    print("\n[registration validation]")
    r = client.post("/api/v1/auth/register", json={"email": "notanemail", "password": "pw123456"})
    check(r.status_code == 400, f"invalid email rejected (got {r.status_code})")
    r = client.post("/api/v1/auth/register", json={"email": "ok@test.com", "password": "a"})
    check(r.status_code == 400, f"short password rejected (got {r.status_code})")


def test_mailbox_address_validation():
    """Regression: no validation, so 'a b@x' / 'a@b@x' became real mailboxes."""
    print("\n[address validation]")
    for bad in ("has space", "at@sign", "sla/sh", ""):
        r = client.post("/api/v1/mailboxes", json={
            "mailbox_name": bad, "domain_name": "testmail.local"})
        check(r.status_code == 400, f"rejects mailbox_name {bad!r} (got {r.status_code})")


def test_duplicate_mailbox_rejected():
    print("\n[duplicate mailbox]")
    body = {"mailbox_name": "dupe", "domain_name": "testmail.local"}
    r1 = client.post("/api/v1/mailboxes", json=body)
    r2 = client.post("/api/v1/mailboxes", json=body)
    check(r1.status_code == 200, "first create succeeds")
    check(r2.status_code == 400, f"second create rejected (got {r2.status_code})")
    rows = [m for m in db.mailboxes.find() if m["email_address"] == "dupe@testmail.local"]
    check(len(rows) == 1, f"exactly one row stored (got {len(rows)})")


def test_concurrent_creates_produce_one_mailbox():
    """Regression: the existence check and the insert were not under one lock,
    so parallel requests for the same address created duplicate rows."""
    print("\n[concurrent create race]")
    addr = "racer@testmail.local"
    results = []

    def create():
        results.append(client.post("/api/v1/mailboxes", json={
            "mailbox_name": "racer", "domain_name": "testmail.local"}).status_code)

    threads = [threading.Thread(target=create) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    rows = [m for m in db.mailboxes.find() if m["email_address"] == addr]
    check(len(rows) == 1, f"exactly one mailbox after 8 racing creates (got {len(rows)})")
    check(results.count(200) == 1, f"exactly one 200 response (got {results.count(200)})")


def test_api_key_revocation_is_immediate():
    """Regression: a 120s auth cache kept revoked keys working."""
    print("\n[api key revocation]")
    h = _auth("keys@test.com")
    raw = client.post("/api/v1/keys", json={"name": "k"}, headers=h).json()["key"]
    key_id = client.get("/api/v1/keys", headers=h).json()[0]["id"]

    r = client.get("/api/v1/me", headers={"x-api-key": raw})
    check(r.status_code in (200, 429), f"key works before revoke (got {r.status_code})")

    client.delete(f"/api/v1/keys/{key_id}", headers=h)
    r = client.get("/api/v1/me", headers={"x-api-key": raw})
    check(r.status_code == 401, f"key rejected right after revoke (got {r.status_code})")


def test_mailbox_password_change_is_immediate():
    """Regression: a 300s cache kept the OLD password valid after a reset."""
    print("\n[mailbox password reset]")
    h = _auth("mbox@test.com")
    client.post("/api/v1/domains", json={"domain_name": "owned.test"}, headers=h)
    dom = db.domains.find_one({"domain_name": "owned.test"})
    db.domains.update({"id": dom["id"]}, {"is_verified": 1})

    client.post("/api/v1/mailboxes", json={
        "mailbox_name": "secure", "domain_name": "owned.test", "password": "oldpass1"}, headers=h)
    mb = db.mailboxes.find_one({"email_address": "secure@owned.test"})

    r = client.get("/api/v1/emails", params={"email": "secure@owned.test"},
                   headers={"x-mailbox-password": "oldpass1"})
    check(r.status_code == 200, f"old password works first (got {r.status_code})")

    client.patch(f"/api/v1/mailboxes/{mb['id']}/password",
                 json={"password": "newpass1"}, headers=h)

    r = client.get("/api/v1/emails", params={"email": "secure@owned.test"},
                   headers={"x-mailbox-password": "oldpass1"})
    check(r.status_code == 403, f"old password rejected after reset (got {r.status_code})")
    r = client.get("/api/v1/emails", params={"email": "secure@owned.test"},
                   headers={"x-mailbox-password": "newpass1"})
    check(r.status_code == 200, f"new password accepted (got {r.status_code})")


def test_password_protected_mailbox_is_private():
    print("\n[mailbox access control]")
    r = client.get("/api/v1/emails", params={"email": "secure@owned.test"})
    check(r.status_code == 403, f"no credentials -> 403 (got {r.status_code})")
    r = client.get("/api/v1/emails", params={"email": "secure@owned.test"},
                   headers={"x-mailbox-password": "wrongpw"})
    check(r.status_code == 403, f"wrong password -> 403 (got {r.status_code})")


def test_cleanup_spares_real_mailboxes():
    """Regression: the hourly sweep deleted ANY empty mailbox over 24h old,
    including permanent custom-domain and password-protected ones."""
    print("\n[empty-inbox cleanup]")
    old = "2020-01-01T00:00:00Z"

    throwaway = db.mailboxes.insert({
        "email_address": "throwaway@testmail.local", "mailbox_name": "throwaway",
        "domain_id": "public", "owner_id": None, "is_active": True,
        "password_hash": "", "expires_at": None})
    business = db.mailboxes.insert({
        "email_address": "ceo@company.test", "mailbox_name": "ceo",
        "domain_id": "some-custom-domain-id", "owner_id": "someone",
        "is_active": True, "password_hash": "$2b$10$fakehashfakehashfakeha",
        "expires_at": None})
    # Collection.update() deliberately preserves created_at, so age it in place.
    for row in (throwaway, business):
        db.mailboxes.find_one({"id": row["id"]}, copy_docs=False)["created_at"] = old

    targets = {m["email_address"] for m in auto.find_empty_mailboxes(min_age_hours=24)}
    check("throwaway@testmail.local" in targets, "disposable public inbox is swept")
    check("ceo@company.test" not in targets, "custom-domain business mailbox is spared")

    all_targets = {m["email_address"]
                   for m in auto.find_empty_mailboxes(min_age_hours=None, disposable_only=False)}
    check("ceo@company.test" in all_targets, "explicit admin sweep can still target it")


def test_admin_delete_removes_attachment_files():
    """Regression: admin delete paths dropped rows but orphaned files on disk."""
    print("\n[attachment cleanup]")
    admin = _auth_admin()
    r = client.post("/api/v1/admin/domains",
                    json={"domain_name": "attach.test", "is_verified": True}, headers=admin)
    dom_id = r.json()["id"]
    mb = db.mailboxes.insert({
        "email_address": "att@attach.test", "mailbox_name": "att",
        "domain_id": dom_id, "owner_id": None, "is_active": True,
        "password_hash": "", "expires_at": None})

    path = os.path.join(db_mod.ATTACHMENTS_DIR, "test-attachment.bin")
    with open(path, "wb") as f:
        f.write(b"payload")
    db.emails.insert({
        "mailbox_id": mb["id"], "from_address": "a@b.com", "to_address": "att@attach.test",
        "subject": "with attachment", "body_text": "", "body_html": "", "folder": "inbox",
        "is_read": 0, "headers": "[]",
        "attachments": [{"id": "att1", "filename": "t.bin", "file_path": path,
                         "content_type": "application/octet-stream", "file_size": 7}]})

    check(os.path.exists(path), "attachment file exists before delete")
    client.delete(f"/api/v1/admin/domains/{dom_id}", headers=admin)
    check(not os.path.exists(path), "attachment file removed with the domain")
    check(db.mailboxes.find_one({"id": mb["id"]}) is None, "mailbox row removed too")


def _auth_admin():
    r = client.post("/api/v1/auth/login",
                    json={"email": "admin@admin.com", "password": "admin@12"})
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_admin_requires_admin():
    print("\n[admin authz]")
    h = _auth("plain@test.com")
    for path in ("/api/v1/admin/stats", "/api/v1/admin/users", "/api/v1/admin/settings"):
        r = client.get(path, headers=h)
        check(r.status_code == 403, f"non-admin blocked from {path} (got {r.status_code})")
        r = client.get(path)
        check(r.status_code == 403, f"anonymous blocked from {path} (got {r.status_code})")


def test_primary_admin_cannot_be_bulk_deleted():
    """Regression: bulk-delete skipped the single-delete guard on the admin."""
    print("\n[primary admin protection]")
    admin = _auth_admin()
    admin_row = db.users.find_one({"email": "admin@admin.com"})
    client.post("/api/v1/admin/users/bulk-delete",
                json={"ids": [admin_row["id"]]}, headers=admin)
    still = db.users.find_one({"email": "admin@admin.com"})
    check(still is not None, "primary admin survives bulk delete")


def test_outbound_body_is_escaped():
    """Regression: the body was interpolated into HTML unescaped."""
    print("\n[html escaping]")
    client.post("/api/v1/mailboxes", json={
        "mailbox_name": "sender", "domain_name": "testmail.local"})
    r = client.post("/api/v1/emails/send", json={
        "from_email": "sender@testmail.local", "to_email": "x@y.com",
        "subject": "s", "body": "<script>alert(1)</script>"})
    stored = r.json()["email"]["body_html"]
    check("<script>" not in stored, "script tag escaped in stored HTML")
    check("&lt;script&gt;" in stored, "escaped form present")


# ── SMTP / IMAP ─────────────────────────────────────────────────────────────
def _start_protocol_servers():
    ready = threading.Event()

    def run():
        async def boot():
            asyncio.create_task(start_smtp_server())
            asyncio.create_task(start_imap_server())
            await asyncio.sleep(0.5)
            ready.set()
            while True:
                await asyncio.sleep(3600)
        try:
            asyncio.run(boot())
        except Exception as exc:  # pragma: no cover
            print(f"  protocol server thread died: {exc}")
            ready.set()

    threading.Thread(target=run, daemon=True).start()
    ready.wait(timeout=15)
    time.sleep(0.5)


def test_dot_unstuffing_unit():
    """Regression: SMTP transparency was never undone, so every line starting
    with '.' arrived with an extra dot."""
    print("\n[dot unstuffing]")
    check(_unstuff_dot_lines(b"..hello\r\n") == b".hello\r\n", "leading '..' at start of data")
    check(_unstuff_dot_lines(b"a\r\n..b\r\n") == b"a\r\n.b\r\n", "'..' after CRLF")
    check(_unstuff_dot_lines(b"a\r\n...b\r\n") == b"a\r\n..b\r\n", "'...' collapses by one")
    check(_unstuff_dot_lines(b"no dots here\r\n") == b"no dots here\r\n", "untouched otherwise")


def test_smtp_delivery_preserves_body():
    print("\n[smtp delivery]")
    msg = (
        "From: Real Sender <real@example.com>\r\n"
        "To: smtptest@testmail.local\r\n"
        "Subject: Verify 654321\r\n"
        "\r\n"
        "First line.\r\n"
        ". dotted line\r\n"
        "..double dotted\r\n"
        "Last line.\r\n"
    )
    s = smtplib.SMTP("127.0.0.1", SMTP_TEST_PORT, timeout=10)
    s.sendmail("envelope@example.com", ["smtptest@testmail.local"], msg)
    s.sendmail("envelope@example.com", ["smtptest@testmail.local"],
               msg.replace("Verify 654321", "Second 111222"))
    s.quit()
    time.sleep(0.6)

    mb = db.mailboxes.find_one({"email_address": "smtptest@testmail.local"})
    check(mb is not None, "public recipient auto-created a mailbox")
    rows = sorted(db.emails.find({"mailbox_id": mb["id"]}),
                  key=lambda e: e["created_at"])
    check(len(rows) == 2, f"both messages on one connection stored (got {len(rows)})")

    body = rows[0]["body_text"]
    check(". dotted line" in body, "single leading dot preserved exactly")
    check("..double dotted" in body, "double leading dot preserved exactly")
    check("...double" not in body, "no extra dot added")
    check(rows[0]["from_address"] == "real@example.com",
          "header From preferred over envelope sender")

    # The endpoint answers with the newest message, i.e. the second one sent.
    # Its code lives only in the Subject — which used not to be scanned at all.
    r = client.get("/api/v1/inbox/smtptest@testmail.local/verification")
    check(r.status_code == 200, f"verification endpoint returns 200 (got {r.status_code})")
    check(r.json().get("otp") == "111222",
          f"OTP read from the Subject line (got {r.json().get('otp')!r})")


def test_imap_client_flow():
    print("\n[imap]")
    M = imaplib.IMAP4("127.0.0.1", IMAP_TEST_PORT)
    M.login("smtptest@testmail.local", "any")

    typ, data = M.lsub()
    folders = [d for d in data if d]
    check(typ == "OK" and len(folders) == 5,
          f"LSUB lists subscribed folders (got {len(folders)})")

    typ, data = M.list()
    check(typ == "OK" and len([d for d in data if d]) == 5, "LIST lists folders")

    M.select("INBOX")
    typ, data = M.search(None, "ALL")
    check(typ == "OK" and len(data[0].split()) == 2, "SEARCH ALL finds both messages")

    typ, data = M.fetch("1:*", "(FLAGS RFC822.SIZE)")
    joined = b" ".join(x if isinstance(x, bytes) else b"".join(x) for x in data)
    check(b"First line" not in joined, "metadata-only FETCH does not ship the body")
    check(b"RFC822.SIZE" in joined, "metadata-only FETCH still returns the size")

    typ, data = M.uid("FETCH", "1", "(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])")
    header_line = data[0][0]
    check(b"BODY.PEEK" not in header_line, "response uses BODY[...], never BODY.PEEK[...]")
    check(b"BODY[HEADER.FIELDS" in header_line, "header fetch labelled correctly")

    typ, data = M.fetch("1", "(RFC822)")
    check(b"First line" in data[0][1], "full RFC822 fetch returns the body")

    M.store("1", "+FLAGS", "\\Seen")
    mb = db.mailboxes.find_one({"email_address": "smtptest@testmail.local"})
    rows = sorted(db.emails.find({"mailbox_id": mb["id"]}), key=lambda e: e["created_at"])
    check(rows[0].get("is_read") == 1, "STORE \\Seen persists to the database")

    M.logout()


def test_imap_rejects_bad_password():
    print("\n[imap authz]")
    M = imaplib.IMAP4("127.0.0.1", IMAP_TEST_PORT)
    try:
        M.login("secure@owned.test", "wrongpassword")
        check(False, "wrong mailbox password rejected")
    except imaplib.IMAP4.error:
        check(True, "wrong mailbox password rejected")
    try:
        M.logout()
    except Exception:
        pass


def main():
    print("=" * 62)
    print("ShopayMail regression suite")
    print(f"scratch data dir: {_TMP}")
    print("=" * 62)

    test_latest_email_does_not_crash()
    test_malformed_input_is_400_not_500()
    test_registration_validation()
    test_mailbox_address_validation()
    test_duplicate_mailbox_rejected()
    test_concurrent_creates_produce_one_mailbox()
    test_api_key_revocation_is_immediate()
    test_mailbox_password_change_is_immediate()
    test_password_protected_mailbox_is_private()
    test_cleanup_spares_real_mailboxes()
    test_admin_delete_removes_attachment_files()
    test_admin_requires_admin()
    test_primary_admin_cannot_be_bulk_deleted()
    test_outbound_body_is_escaped()

    test_dot_unstuffing_unit()
    _start_protocol_servers()
    test_smtp_delivery_preserves_body()
    test_imap_client_flow()
    test_imap_rejects_bad_password()

    print("\n" + "=" * 62)
    if _FAILURES:
        print(f"{len(_FAILURES)} CHECK(S) FAILED:")
        for f in _FAILURES:
            print(f"  - {f}")
    else:
        print("All checks passed.")
    print("=" * 62)

    db.flush()
    shutil.rmtree(_TMP, ignore_errors=True)
    return 1 if _FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
