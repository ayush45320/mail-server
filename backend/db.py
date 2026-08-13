"""
In-memory JSON database with indexes + debounced compact saves.
Designed so hot lookups (mailbox address, emails by mailbox) are O(1)/O(k)
instead of scanning the whole file.
"""
from __future__ import annotations

import os
import json
import uuid
import copy
import atexit
import datetime
import threading
from collections import defaultdict

import bcrypt

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BACKEND_DIR)
DATA_DIR = os.path.join(ROOT_DIR, "data")
ATTACHMENTS_DIR = os.path.join(DATA_DIR, "attachments")
DB_FILE = os.path.join(DATA_DIR, "mailserver.json")

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(ATTACHMENTS_DIR, exist_ok=True)

MAX_LOGS = 400
MAX_API_CALL_LOGS = 200
SAVE_DEBOUNCE_SECONDS = 8.0
API_KEY_USAGE_SAVE_EVERY = 50

# Hard caps so the JSON file cannot grow without bound again.
# HTML is generous because real transactional emails (e.g. Discord) carry huge
# per-link tracking URLs and would otherwise get cut mid-button. See
# _safe_html_truncate for why we never slice in the middle of a tag.
MAX_BODY_HTML = 48_000
MAX_BODY_TEXT = 16_000
MAX_HEADERS = 1_500
MAX_EMAILS_PER_MAILBOX = 100
MAX_EMAILS_TOTAL = 15_000


def _safe_html_truncate(html: str, limit: int) -> str:
    """Truncate HTML without splitting a tag.

    A naive html[:limit] can cut in the middle of a `<a href="...long...">`,
    leaving a dangling tag that browsers render as a broken/empty element
    (this is exactly what made Discord's "Verify Login" button vanish). We back
    off to the last '>' before the limit so the kept markup is always
    well-formed.
    """
    if len(html) <= limit:
        return html
    cut = html.rfind(">", 0, limit)
    # If no tag boundary in a reasonable window, fall back to a plain cut.
    if cut < limit - 2000:
        cut = limit - 1
    return html[: cut + 1] + "\n<!-- truncated -->"


def _now_iso() -> str:
    return datetime.datetime.utcnow().isoformat() + "Z"


def _truncate_email_fields(doc: dict) -> dict:
    """Shrink oversized MIME fields before insert/update."""
    html = doc.get("body_html") or ""
    text = doc.get("body_text") or ""
    headers = doc.get("headers") or ""
    if isinstance(html, str) and len(html) > MAX_BODY_HTML:
        doc["body_html"] = _safe_html_truncate(html, MAX_BODY_HTML)
    if isinstance(text, str) and len(text) > MAX_BODY_TEXT:
        doc["body_text"] = text[:MAX_BODY_TEXT] + "\n...[truncated]"
    if isinstance(headers, str) and len(headers) > MAX_HEADERS:
        doc["headers"] = headers[:MAX_HEADERS]
    return doc


class Collection:
    def __init__(self, name: str, db_instance: "FileDatabase"):
        self.name = name
        self.db = db_instance

    @property
    def data(self):
        if self.name not in self.db.store:
            self.db.store[self.name] = []
        return self.db.store[self.name]

    @data.setter
    def data(self, value):
        self.db.store[self.name] = value

    def count(self, query=None) -> int:
        if not query:
            with self.db.lock:
                return len(self.data)
        return len(self.find(query, copy_docs=False))

    def find(self, query=None, *, copy_docs: bool = True, limit: int | None = None):
        if query is None:
            query = {}
        with self.db.lock:
            items = self.db._indexed_scan(self.name, query)
            out = []
            for item in items:
                out.append(item.copy() if copy_docs else item)
                if limit is not None and len(out) >= limit:
                    break
            return out

    def find_one(self, query=None, *, copy_docs: bool = True):
        if query is None:
            query = {}
        with self.db.lock:
            items = self.db._indexed_scan(self.name, query)
            if not items:
                return None
            item = items[0]
            return item.copy() if copy_docs else item

    def insert(self, doc):
        with self.db.lock:
            new_doc = {
                "id": str(uuid.uuid4()).replace("-", "")[:24],
                "created_at": _now_iso(),
            }
            new_doc.update(doc)
            if self.name == "emails":
                _truncate_email_fields(new_doc)

            self.data.append(new_doc)
            self.db._index_add(self.name, new_doc)

            if self.name == "logs" and len(self.data) > MAX_LOGS:
                removed = self.data[:-MAX_LOGS]
                self.data[:] = self.data[-MAX_LOGS:]
                for r in removed:
                    self.db._index_remove(self.name, r)
            elif self.name == "apiCallLogs" and len(self.data) > MAX_API_CALL_LOGS:
                removed = self.data[:-MAX_API_CALL_LOGS]
                self.data[:] = self.data[-MAX_API_CALL_LOGS:]
                for r in removed:
                    self.db._index_remove(self.name, r)
            elif self.name == "emails":
                self.db._enforce_email_caps_locked(new_doc.get("mailbox_id"))

            self.db.schedule_save()
            return new_doc.copy()

    def update(self, query, update_doc):
        with self.db.lock:
            updated_count = 0
            matches = list(self.db._indexed_scan(self.name, query))
            for item in matches:
                self.db._index_remove(self.name, item)
                orig_id = item.get("id")
                orig_created = item.get("created_at")
                item.update(update_doc)
                item["id"] = orig_id
                if orig_created is not None:
                    item["created_at"] = orig_created
                if self.name == "emails":
                    _truncate_email_fields(item)
                self.db._index_add(self.name, item)
                updated_count += 1
            if updated_count > 0:
                self.db.schedule_save()
            return updated_count

    def delete(self, query):
        with self.db.lock:
            matches = list(self.db._indexed_scan(self.name, query))
            if not matches:
                return 0
            ids = {m.get("id") for m in matches}
            for m in matches:
                self.db._index_remove(self.name, m)
            self.data[:] = [x for x in self.data if x.get("id") not in ids]
            self.db.schedule_save()
            return len(matches)


class FileDatabase:
    def __init__(self):
        self.store = {
            "users": [],
            "domains": [],
            "mailboxes": [],
            "emails": [],
            "apiKeys": [],
            "apiCallLogs": [],
            "logs": [],
            "settings": [],
        }
        self.lock = threading.RLock()
        self._save_lock = threading.Lock()
        self.save_timer = None
        self._dirty = False
        self._api_key_usage_since_save = 0
        self._saving = False

        # Indexes (doc references, not copies)
        self._by_id: dict[str, dict[str, dict]] = defaultdict(dict)
        self._mailboxes_by_address: dict[str, dict] = {}
        self._mailboxes_by_owner: dict[str, list] = defaultdict(list)
        self._emails_by_mailbox: dict[str, list] = defaultdict(list)
        self._api_keys_by_lookup: dict[str, dict] = {}
        self._attachment_parent: dict[str, str] = {}  # att_id -> email_id

        self.users = Collection("users", self)
        self.domains = Collection("domains", self)
        self.mailboxes = Collection("mailboxes", self)
        self.emails = Collection("emails", self)
        self.apiKeys = Collection("apiKeys", self)
        self.apiCallLogs = Collection("apiCallLogs", self)
        self.logs = Collection("logs", self)
        self.settings = Collection("settings", self)

        self.load()

    # ── Index helpers ──────────────────────────────────────────────
    def _rebuild_indexes(self):
        self._by_id = defaultdict(dict)
        self._mailboxes_by_address = {}
        self._mailboxes_by_owner = defaultdict(list)
        self._emails_by_mailbox = defaultdict(list)
        self._api_keys_by_lookup = {}
        self._attachment_parent = {}
        for name, rows in self.store.items():
            if not isinstance(rows, list):
                continue
            for doc in rows:
                self._index_add(name, doc)

    def _index_add(self, name: str, doc: dict):
        did = doc.get("id")
        if did:
            self._by_id[name][did] = doc
        if name == "mailboxes":
            addr = (doc.get("email_address") or "").lower()
            if addr:
                self._mailboxes_by_address[addr] = doc
            owner = doc.get("owner_id")
            if owner:
                bucket = self._mailboxes_by_owner[owner]
                # Identity check, not `in` — `in` compares dicts field by field,
                # which turns every insert into a deep scan of the whole bucket.
                if not any(d is doc for d in bucket):
                    bucket.append(doc)
        elif name == "emails":
            mid = doc.get("mailbox_id")
            if mid:
                bucket = self._emails_by_mailbox[mid]
                if not any(d is doc for d in bucket):
                    bucket.append(doc)
            for att in doc.get("attachments") or []:
                aid = att.get("id")
                if aid:
                    self._attachment_parent[aid] = did
        elif name == "apiKeys":
            lookup = doc.get("key_lookup")
            if lookup:
                self._api_keys_by_lookup[lookup] = doc

    def _index_remove(self, name: str, doc: dict):
        did = doc.get("id")
        if did and did in self._by_id[name]:
            del self._by_id[name][did]
        if name == "mailboxes":
            addr = (doc.get("email_address") or "").lower()
            if self._mailboxes_by_address.get(addr) is doc:
                del self._mailboxes_by_address[addr]
            owner = doc.get("owner_id")
            if owner:
                bucket = self._mailboxes_by_owner.get(owner)
                if bucket:
                    bucket[:] = [d for d in bucket if d is not doc]
        elif name == "emails":
            mid = doc.get("mailbox_id")
            if mid:
                bucket = self._emails_by_mailbox.get(mid)
                if bucket:
                    bucket[:] = [d for d in bucket if d is not doc]
            for att in doc.get("attachments") or []:
                aid = att.get("id")
                if aid and self._attachment_parent.get(aid) == did:
                    del self._attachment_parent[aid]
        elif name == "apiKeys":
            lookup = doc.get("key_lookup")
            if lookup and self._api_keys_by_lookup.get(lookup) is doc:
                del self._api_keys_by_lookup[lookup]

    def _matches(self, item: dict, query: dict) -> bool:
        for k, v in query.items():
            if item.get(k) != v:
                return False
        return True

    def _indexed_scan(self, name: str, query: dict) -> list:
        """Return matching doc refs (caller holds lock)."""
        if not query:
            return list(self.store.get(name) or [])

        # id lookup
        if set(query.keys()) == {"id"}:
            doc = self._by_id[name].get(query["id"])
            return [doc] if doc else []

        if name == "mailboxes":
            if "email_address" in query:
                addr = (query["email_address"] or "").lower()
                doc = self._mailboxes_by_address.get(addr)
                if not doc:
                    return []
                if self._matches(doc, query):
                    return [doc]
                return []
            if "owner_id" in query and len(query) == 1:
                return list(self._mailboxes_by_owner.get(query["owner_id"], []))
            if "owner_id" in query:
                return [d for d in self._mailboxes_by_owner.get(query["owner_id"], []) if self._matches(d, query)]

        if name == "emails":
            if "mailbox_id" in query:
                candidates = self._emails_by_mailbox.get(query["mailbox_id"], [])
                return [d for d in candidates if self._matches(d, query)]

        if name == "apiKeys" and "key_lookup" in query:
            doc = self._api_keys_by_lookup.get(query["key_lookup"])
            if doc and self._matches(doc, query):
                return [doc]
            return []

        # Fallback linear scan
        return [d for d in (self.store.get(name) or []) if self._matches(d, query)]

    def _enforce_email_caps_locked(self, mailbox_id: str | None):
        """Keep per-mailbox and global email counts bounded."""
        if mailbox_id:
            bucket = self._emails_by_mailbox.get(mailbox_id) or []
            if len(bucket) > MAX_EMAILS_PER_MAILBOX:
                # Sort oldest first by created_at
                ordered = sorted(bucket, key=lambda e: e.get("created_at") or "")
                excess = ordered[: len(ordered) - MAX_EMAILS_PER_MAILBOX]
                excess_ids = {e.get("id") for e in excess}
                for e in excess:
                    self._index_remove("emails", e)
                self.store["emails"] = [e for e in self.store["emails"] if e.get("id") not in excess_ids]

        total = len(self.store.get("emails") or [])
        if total > MAX_EMAILS_TOTAL:
            ordered = sorted(self.store["emails"], key=lambda e: e.get("created_at") or "")
            excess = ordered[: total - MAX_EMAILS_TOTAL]
            excess_ids = {e.get("id") for e in excess}
            for e in excess:
                self._index_remove("emails", e)
            self.store["emails"] = [e for e in self.store["emails"] if e.get("id") not in excess_ids]

    def email_counts_by_mailbox(self) -> dict[str, int]:
        with self.lock:
            return {mid: len(rows) for mid, rows in self._emails_by_mailbox.items()}

    def find_attachment(self, attachment_id: str) -> tuple[dict | None, dict | None]:
        with self.lock:
            email_id = self._attachment_parent.get(attachment_id)
            if not email_id:
                # slow fallback once
                for em in self.store.get("emails") or []:
                    for att in em.get("attachments") or []:
                        if att.get("id") == attachment_id:
                            self._attachment_parent[attachment_id] = em.get("id")
                            return em.copy(), att.copy()
                return None, None
            em = self._by_id["emails"].get(email_id)
            if not em:
                return None, None
            for att in em.get("attachments") or []:
                if att.get("id") == attachment_id:
                    return em.copy(), att.copy()
            return None, None

    def mailbox_has_emails(self, mailbox_id: str) -> bool:
        with self.lock:
            return bool(self._emails_by_mailbox.get(mailbox_id))

    # ── Persistence ────────────────────────────────────────────────
    def load(self):
        if not os.path.exists(DB_FILE):
            self.save_sync()
            self.seed_admin()
            return

        load_error: Exception | None = None
        try:
            with open(DB_FILE, "r", encoding="utf-8") as f:
                self.store = json.load(f)
            for col in ["users", "domains", "mailboxes", "emails", "apiKeys", "apiCallLogs", "logs", "settings"]:
                if col not in self.store:
                    self.store[col] = []
            trimmed = False
            if len(self.store.get("logs", [])) > MAX_LOGS:
                self.store["logs"] = self.store["logs"][-MAX_LOGS:]
                trimmed = True
            if len(self.store.get("apiCallLogs", [])) > MAX_API_CALL_LOGS:
                self.store["apiCallLogs"] = self.store["apiCallLogs"][-MAX_API_CALL_LOGS:]
                trimmed = True
            self._rebuild_indexes()
            if trimmed:
                self.save_sync()
            self.seed_admin()
            return
        except Exception as err:
            # Bind outside the handler: Python deletes `err` when the except
            # block ends, so referencing it further down raised NameError and
            # masked the real corruption message.
            load_error = err
            print(f"Error loading database: {err}")

        backup_dir = os.path.dirname(DB_FILE)
        backups = sorted(
            (f for f in os.listdir(backup_dir) if f.startswith("mailserver.json.bak-")),
            reverse=True,
        )
        for backup_name in backups:
            backup_path = os.path.join(backup_dir, backup_name)
            try:
                with open(backup_path, "r", encoding="utf-8") as f:
                    self.store = json.load(f)
                for col in ["users", "domains", "mailboxes", "emails", "apiKeys", "apiCallLogs", "logs", "settings"]:
                    if col not in self.store:
                        self.store[col] = []
                self._rebuild_indexes()
                print(f"Recovered database from backup: {backup_name}")
                self.save_sync()
                self.seed_admin()
                return
            except Exception as backup_err:
                print(f"Backup {backup_name} also unreadable: {backup_err}")

        corrupt_path = f"{DB_FILE}.corrupt-{int(datetime.datetime.utcnow().timestamp())}"
        try:
            os.rename(DB_FILE, corrupt_path)
            print(f"Moved unreadable database to {corrupt_path}")
        except Exception:
            pass
        raise RuntimeError(
            f"Database file {DB_FILE} is corrupt and no valid backup was found. "
            "Restore from backup manually before starting."
        ) from load_error

    def seed_admin(self):
        try:
            from backend.config import ADMIN_PASSWORD
            admin_email = "admin@admin.com"
            admin_user = self.users.find_one({"email": admin_email})
            if not admin_user:
                salt = bcrypt.gensalt(10)
                pwd = (ADMIN_PASSWORD or "admin@12").encode("utf-8")
                pass_hash = bcrypt.hashpw(pwd, salt).decode("utf-8")
                self.users.insert({
                    "email": admin_email,
                    "password_hash": pass_hash,
                    "plan_tier": "admin",
                })
                print("Seeded default admin credentials (admin@admin.com)")
        except Exception as e:
            print(f"Failed to seed default admin: {e}")

    def bump_api_key_usage(self, key_id: str) -> None:
        should_save = False
        with self.lock:
            item = self._by_id["apiKeys"].get(key_id)
            if not item:
                return
            item["usage_counter"] = int(item.get("usage_counter", 0) or 0) + 1
            item["last_used_at"] = _now_iso()
            self._api_key_usage_since_save += 1
            if self._api_key_usage_since_save >= API_KEY_USAGE_SAVE_EVERY:
                self._api_key_usage_since_save = 0
                should_save = True
        if should_save:
            self.schedule_save()

    def schedule_save(self):
        self._dirty = True
        with self._save_lock:
            if self.save_timer and self.save_timer.is_alive():
                return
            self.save_timer = threading.Timer(SAVE_DEBOUNCE_SECONDS, self._debounced_save)
            self.save_timer.daemon = True
            self.save_timer.start()

    def flush(self):
        """Write pending changes now. Call on shutdown — the debounce timer is a
        daemon thread, so without this the last ~8s of writes are lost on exit."""
        with self._save_lock:
            timer = self.save_timer
            self.save_timer = None
        if timer:
            timer.cancel()
        if self._dirty:
            self._dirty = False
            self.save_sync()

    def _debounced_save(self):
        if not self._dirty:
            return
        self._dirty = False
        self.save_sync()
        if self._dirty:
            self.schedule_save()

    def save_sync(self):
        # Claim the writer slot atomically. The old check-then-set let two
        # threads write the same .tmp file and race on os.replace, which can
        # leave a half-written database on disk.
        with self._save_lock:
            if self._saving:
                self._dirty = True
                return
            self._saving = True

        # Unique temp name per writer, so a stale temp can never be picked up.
        temp_file = f"{DB_FILE}.{os.getpid()}.{threading.get_ident()}.tmp"
        try:
            # Snapshot under lock, serialize outside so readers aren't blocked as long
            with self.lock:
                snapshot = copy.deepcopy(self.store)
            with open(temp_file, "w", encoding="utf-8") as f:
                json.dump(snapshot, f, ensure_ascii=False, separators=(",", ":"))
                f.flush()
                os.fsync(f.fileno())
            os.replace(temp_file, DB_FILE)
        except Exception as err:
            print(f"Failed to save database atomically: {err}")
            try:
                if os.path.exists(temp_file):
                    os.remove(temp_file)
            except Exception:
                pass
        finally:
            with self._save_lock:
                self._saving = False


db = FileDatabase()

# Last line of defence: flush on interpreter exit so an unexpected shutdown
# (PM2 restart, Ctrl+C, crash in another thread) does not drop recent mail.
atexit.register(db.flush)
