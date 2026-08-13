import sys
import os
import asyncio
import bcrypt
import datetime

# Ensure parent directory is in sys.path to allow running from any folder
backend_dir = os.path.dirname(os.path.abspath(__file__))
parent_dir = os.path.dirname(backend_dir)
if parent_dir not in sys.path:
    sys.path.insert(0, parent_dir)

from email.utils import format_datetime
from backend.db import db
from backend.config import IMAP_PORT, IMAPS_PORT, MX_HOST, SERVER_IP

FOLDER_CANON = {
    "inbox": "INBOX",
    "sent": "Sent",
    "trash": "Trash",
    "spam": "Spam",
    "drafts": "Drafts",
}

# Guardrails for untrusted clients
IDLE_TIMEOUT = 1800.0   # 30 min, matches the RFC 3501 minimum autologout
MAX_LINE_BYTES = 64 * 1024

_CERT_DIR = os.path.join(parent_dir, "data")
_CERT_FILE = os.path.join(_CERT_DIR, "imap.crt")
_KEY_FILE = os.path.join(_CERT_DIR, "imap.key")


def _ensure_imap_tls_cert() -> tuple[str, str] | None:
    """Create a self-signed cert for IMAPS if missing. Returns (cert, key) paths.

    Drop a real certificate at data/imap.crt + data/imap.key to use your own —
    a self-signed cert makes clients show a trust warning on every connection.
    """
    os.makedirs(_CERT_DIR, exist_ok=True)
    if os.path.exists(_CERT_FILE) and os.path.exists(_KEY_FILE):
        return _CERT_FILE, _KEY_FILE

    # The subject must match the host clients actually connect to, so it comes
    # from config rather than being hardcoded to one specific deployment.
    hostname = (MX_HOST or "").strip().rstrip(".") or "localhost"
    alt_names = [f"DNS:{hostname}", "DNS:localhost"]
    if SERVER_IP:
        alt_names.append(f"IP:{SERVER_IP}")

    try:
        import subprocess
        subprocess.run(
            [
                "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                "-keyout", _KEY_FILE, "-out", _CERT_FILE, "-days", "825",
                "-subj", f"/CN={hostname}",
                "-addext", "subjectAltName=" + ",".join(alt_names),
            ],
            check=True,
            capture_output=True,
            timeout=60,
        )
        try:
            os.chmod(_KEY_FILE, 0o600)
        except OSError:
            pass
        print(f"Generated self-signed IMAP TLS cert for {hostname} at {_CERT_FILE}")
        return _CERT_FILE, _KEY_FILE
    except FileNotFoundError:
        print("IMAP TLS cert generation skipped: openssl not found on PATH")
        return None
    except Exception as exc:
        print(f"IMAP TLS cert generation failed: {exc}")
        return None


def _imap_ssl_context():
    import ssl
    paths = _ensure_imap_tls_cert()
    if not paths:
        return None
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.minimum_version = ssl.TLSVersion.TLSv1_2
        ctx.load_cert_chain(paths[0], paths[1])
        return ctx
    except Exception as exc:
        # A corrupt or mismatched cert/key pair must not abort startup.
        print(f"IMAPS disabled — could not load TLS cert: {exc}")
        return None


def _imap_tokenize(line: str) -> list[str]:
    """Parse IMAP atoms and quoted strings (passwords with spaces / special chars)."""
    tokens: list[str] = []
    i = 0
    n = len(line)
    while i < n:
        while i < n and line[i] in " \t":
            i += 1
        if i >= n:
            break
        if line[i] == '"':
            i += 1
            buf: list[str] = []
            while i < n:
                ch = line[i]
                if ch == "\\" and i + 1 < n:
                    buf.append(line[i + 1])
                    i += 2
                    continue
                if ch == '"':
                    i += 1
                    break
                buf.append(ch)
                i += 1
            tokens.append("".join(buf))
        else:
            start = i
            while i < n and line[i] not in " \t":
                i += 1
            tokens.append(line[start:i])
    return tokens


def _folder_key(name: str) -> str:
    return (name or "inbox").replace('"', "").strip().lower()


async def _serve_imap(host: str, port: int, ssl_ctx=None, label: str = "IMAP"):
    """Serve one listener. A bind failure is reported, never fatal — losing
    IMAPS on :993 must not take the HTTP API and SMTP down with it."""
    try:
        server = await asyncio.start_server(handle_client, host, port, ssl=ssl_ctx)
    except OSError as exc:
        print(f"[warn] {label} could not bind {host}:{port} — {exc}")
        return
    addr = server.sockets[0].getsockname()
    mode = "SSL" if ssl_ctx else "plain"
    print(f"{label} listening on {addr[0]}:{addr[1]} ({mode})")
    async with server:
        await server.serve_forever()


async def start_imap_server():
    """Plain IMAP on IMAP_PORT + SSL IMAPS on IMAPS_PORT (if cert available)."""
    tasks = [_serve_imap("0.0.0.0", IMAP_PORT, None, "IMAP")]
    ctx = _imap_ssl_context()
    if ctx and IMAPS_PORT:
        tasks.append(_serve_imap("0.0.0.0", IMAPS_PORT, ctx, "IMAPS"))
    else:
        print(
            f"IMAPS ({IMAPS_PORT}) disabled — no TLS cert; "
            f"use plain IMAP :{IMAP_PORT} with SSL OFF in client"
        )
    await asyncio.gather(*tasks)
async def handle_client(reader, writer):
    session = {
        "authenticated": False,
        "user": None,
        "folder": "inbox"
    }

    try:
        # Send greeting — do not advertise AUTH=PLAIN until AUTHENTICATE is implemented
        writer.write(b"* OK [CAPABILITY IMAP4rev1] Free-Mail-Server IMAP Service Ready\r\n")
        await writer.drain()

        buffer = ""
        while True:
            try:
                data = await asyncio.wait_for(reader.read(4096), IDLE_TIMEOUT)
            except asyncio.TimeoutError:
                writer.write(b"* BYE Idle timeout\r\n")
                await writer.drain()
                break
            if not data:
                break

            buffer += data.decode("utf-8", errors="ignore")
            # A client that never sends CRLF used to grow this buffer without
            # limit until the process ran out of memory.
            if len(buffer) > MAX_LINE_BYTES:
                writer.write(b"* BYE Line too long\r\n")
                await writer.drain()
                break

            while "\r\n" in buffer:
                line_idx = buffer.find("\r\n")
                line = buffer[:line_idx].strip()
                buffer = buffer[line_idx + 2:]

                if line:
                    await handle_imap_command(writer, session, line)
    except ConnectionError:
        pass
    except Exception as e:
        print(f"IMAP Client handling exception: {e}")
    finally:
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass

async def handle_imap_command(writer, session, line):
    tokens = _imap_tokenize(line)
    if len(tokens) < 2:
        writer.write(b"* BAD Command too short\r\n")
        await writer.drain()
        return

    tag = tokens[0]
    command = tokens[1].upper()
    args = tokens[2:]

    # Commands accessible without authentication
    if command == "CAPABILITY":
        writer.write(b"* CAPABILITY IMAP4rev1\r\n")
        writer.write(f"{tag} OK CAPABILITY completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "NOOP":
        writer.write(f"{tag} OK NOOP completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "LOGOUT":
        writer.write(b"* BYE IMAP Server signing off\r\n")
        writer.write(f"{tag} OK LOGOUT completed\r\n".encode("utf-8"))
        await writer.drain()
        try:
            writer.close()
        except Exception:
            pass
        return

    if command == "LOGIN":
        if len(args) < 2:
            writer.write(f"{tag} BAD LOGIN requires username and password\r\n".encode("utf-8"))
            await writer.drain()
            return
        
        raw_user = args[0].lower().strip()
        raw_pass = args[1]

        mailbox = db.mailboxes.find_one({"email_address": raw_user, "is_active": True})
        if not mailbox:
            writer.write(f"{tag} NO LOGIN failed - Mailbox not found\r\n".encode("utf-8"))
            await writer.drain()
            return

        # Authenticate — password required whenever one is set
        auth_success = False
        pwd_hash = mailbox.get("password_hash", "")
        if pwd_hash:
            try:
                auth_success = bcrypt.checkpw(raw_pass.encode("utf-8"), pwd_hash.encode("utf-8"))
            except Exception:
                auth_success = False
        elif not mailbox.get("owner_id") and (
            mailbox.get("domain_id") == "public" or not mailbox.get("password_hash")
        ):
            # Passwordless anonymous temp only (matches HTTP auth rules)
            auth_success = True

        if auth_success:
            session["authenticated"] = True
            session["user"] = mailbox
            session["folder"] = "inbox"
            writer.write(f"{tag} OK LOGIN completed\r\n".encode("utf-8"))
        else:
            writer.write(f"{tag} NO LOGIN failed - Password incorrect\r\n".encode("utf-8"))
        await writer.drain()
        return

    # All subsequent commands require authentication
    if not session["authenticated"]:
        writer.write(f"{tag} NO [AUTHENTICATIONREQUIRED] Authentication required to run this command\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "LIST" or command == "LSUB":
        # The untagged replies must echo the command name. Answering LSUB with
        # "* LIST" made clients see zero subscribed folders.
        for folder in ("INBOX", "Sent", "Trash", "Spam", "Drafts"):
            writer.write(f'* {command} (\\HasNoChildren) "/" "{folder}"\r\n'.encode("utf-8"))
        writer.write(f"{tag} OK {command} completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command in ("SELECT", "EXAMINE"):
        if len(args) < 1:
            writer.write(f"{tag} BAD {command} requires folder argument\r\n".encode("utf-8"))
            await writer.drain()
            return
        
        folder_name = _folder_key(args[0])
        if folder_name not in FOLDER_CANON:
            writer.write(f"{tag} NO Folder does not exist\r\n".encode("utf-8"))
            await writer.drain()
            return

        session["folder"] = folder_name
        emails = db.emails.find({"mailbox_id": session["user"]["id"], "folder": session["folder"]})
        emails.sort(key=lambda e: e.get("created_at", ""))
        mode = "READ-ONLY" if command == "EXAMINE" else "READ-WRITE"

        unseen = [n for n, e in enumerate(emails, start=1) if not e.get("is_read")]

        writer.write(f"* {len(emails)} EXISTS\r\n".encode("utf-8"))
        writer.write(b"* 0 RECENT\r\n")
        writer.write(b"* FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)\r\n")
        # Several clients (Outlook in particular) refuse a mailbox that does not
        # advertise PERMANENTFLAGS.
        writer.write(b"* OK [PERMANENTFLAGS (\\Seen \\Deleted)] Limited flags permitted\r\n")
        writer.write(b"* OK [UIDVALIDITY 1] UIDs valid\r\n")
        writer.write(f"* OK [UIDNEXT {len(emails) + 1}] Predicted next UID\r\n".encode("utf-8"))
        if unseen:
            writer.write(f"* OK [UNSEEN {unseen[0]}] First unseen message\r\n".encode("utf-8"))
        writer.write(f"{tag} OK [{mode}] {command} completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "SEARCH":
        # Clients (imaplib, Outlook, etc.) use SEARCH ALL after SELECT — was missing → 0 messages
        emails = db.emails.find({"mailbox_id": session["user"]["id"], "folder": session.get("folder", "inbox")})
        emails.sort(key=lambda e: e.get("created_at", ""))
        criteria = " ".join(args).upper() if args else "ALL"

        matched = []
        for i, email in enumerate(emails, start=1):
            keep = True
            if "UNSEEN" in criteria and email.get("is_read"):
                keep = False
            if "SEEN" in criteria and "UNSEEN" not in criteria and not email.get("is_read"):
                keep = False
            if keep:
                matched.append(str(i))

        writer.write(f"* SEARCH {' '.join(matched)}\r\n".encode("utf-8"))
        writer.write(f"{tag} OK SEARCH completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "UID":
        # Minimal UID support — map UID N == sequence N for this simple server
        if not args:
            writer.write(f"{tag} BAD UID requires subcommand\r\n".encode("utf-8"))
            await writer.drain()
            return
        sub = args[0].upper()
        rest = args[1:]
        if sub in ("SEARCH", "FETCH", "STORE"):
            # Rebuild with proper quoting for passwords not needed; args already tokenized
            rebuilt = f"{tag} {sub}"
            for a in rest:
                if (" " in a) or ('"' in a):
                    rebuilt += ' "' + a.replace("\\", "\\\\").replace('"', '\\"') + '"'
                else:
                    rebuilt += " " + a
            await handle_imap_command(writer, session, rebuilt)
            return
        if sub == "EXPUNGE":
            await handle_imap_command(writer, session, f"{tag} EXPUNGE")
            return
        writer.write(f"{tag} BAD UID {sub} not supported\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "STATUS":
        if len(args) < 1:
            writer.write(f"{tag} BAD STATUS requires folder argument\r\n".encode("utf-8"))
            await writer.drain()
            return
        
        target_folder = _folder_key(args[0])
        display = FOLDER_CANON.get(target_folder, args[0].replace('"', ""))
        emails = db.emails.find({"mailbox_id": session["user"]["id"], "folder": target_folder})
        unseen = len([e for e in emails if not e.get("is_read")])

        writer.write(f'* STATUS "{display}" (MESSAGES {len(emails)} UNSEEN {unseen})\r\n'.encode("utf-8"))
        writer.write(f"{tag} OK STATUS completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "CLOSE":
        session["folder"] = "inbox"
        writer.write(f"{tag} OK CLOSE completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "EXPUNGE":
        # STORE \\Deleted already moves to trash; acknowledge so clients finish delete UX
        writer.write(f"{tag} OK EXPUNGE completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "APPEND":
        writer.write(f"{tag} NO [CANNOT] APPEND not supported on this server\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "FETCH":
        if len(args) < 1:
            writer.write(f"{tag} BAD FETCH requires sequence range\r\n".encode("utf-8"))
            await writer.drain()
            return
        
        seq_range = args[0]
        emails = db.emails.find({"mailbox_id": session["user"]["id"], "folder": session["folder"]})
        emails.sort(key=lambda e: e.get("created_at", ""))

        start_idx = 1
        end_idx = len(emails)

        if seq_range == "*":
            start_idx = end_idx = max(1, len(emails))
        elif ":" in seq_range:
            parts = seq_range.split(":")
            if parts[0] == "*":
                start_idx = max(1, len(emails))
            else:
                try:
                    start_idx = int(parts[0])
                except ValueError:
                    start_idx = 1
            if parts[1] != "*":
                try:
                    end_idx = int(parts[1])
                except ValueError:
                    end_idx = len(emails)
            else:
                end_idx = len(emails)
        else:
            try:
                start_idx = int(seq_range)
                end_idx = start_idx
            except ValueError:
                pass

        # Clamp indices
        if start_idx < 1:
            start_idx = 1
        if end_idx > len(emails):
            end_idx = len(emails)

        for i in range(start_idx, end_idx + 1):
            if i - 1 >= len(emails) or i - 1 < 0:
                continue
            email = emails[i - 1]

            # Construct compliant standard RFC822 mail envelope
            from_addr = email.get("from_address", "")
            to_addr = email.get("to_address", "")
            subject = email.get("subject", "(No Subject)")
            
            created_at_str = email.get("created_at", "")
            try:
                dt = datetime.datetime.fromisoformat(created_at_str.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=datetime.timezone.utc)
                date_rfc = format_datetime(dt)
                internaldate = dt.astimezone(datetime.timezone.utc).strftime("%d-%b-%Y %H:%M:%S +0000")
            except Exception:
                dt = datetime.datetime.now(datetime.timezone.utc)
                date_rfc = format_datetime(dt)
                internaldate = dt.strftime("%d-%b-%Y %H:%M:%S +0000")

            email_id = email.get("id", "")
            body_html = email.get("body_html", "")
            body_text = email.get("body_text", "")
            content = body_html if body_html else body_text

            headers = ""
            headers += f"From: {from_addr}\r\n"
            headers += f"To: {to_addr}\r\n"
            headers += f"Subject: {subject}\r\n"
            headers += f"Date: {date_rfc}\r\n"
            headers += f"Message-ID: <{email_id}@mailserver.local>\r\n"
            headers += "MIME-Version: 1.0\r\n"
            if body_html:
                headers += 'Content-Type: text/html; charset="utf-8"\r\n'
            else:
                headers += 'Content-Type: text/plain; charset="utf-8"\r\n'
            headers += "Content-Transfer-Encoding: 8bit\r\n"

            rfc822 = headers + "\r\n" + f"{content}"
            rfc822_bytes = rfc822.encode("utf-8", errors="ignore")
            size = len(rfc822_bytes)
            seen_flag = "\\Seen" if email.get("is_read") else ""

            # What did the client ask for? Strip RFC822.SIZE first so it can
            # never be mistaken for a request for the RFC822 body itself.
            req = " ".join(args[1:]).upper() if len(args) > 1 else "BODY[]"
            req_compact = req.replace(" ", "")
            body_req = req_compact.replace("RFC822.SIZE", "").replace("RFC822.HEADER", "")

            wants_headers_only = "HEADER.FIELDS" in body_req or "[HEADER]" in body_req
            wants_body = (
                "BODY[" in body_req
                or "BODY.PEEK[" in body_req
                or "RFC822" in body_req
                or len(args) <= 1
            )

            # Fixed items every response carries
            prefix = (
                f'* {i} FETCH (UID {i} FLAGS ({seen_flag}) '
                f'INTERNALDATE "{internaldate}" RFC822.SIZE {size}'
            )

            if wants_headers_only:
                hdr_bytes = headers.encode("utf-8", errors="ignore")
                # Responses always use BODY[...] — .PEEK is a request-only
                # modifier, and echoing it back breaks strict clients.
                writer.write(
                    f"{prefix} BODY[HEADER.FIELDS (FROM SUBJECT DATE)] "
                    f"{{{len(hdr_bytes)}}}\r\n".encode("utf-8")
                )
                writer.write(hdr_bytes)
                writer.write(b")\r\n")
            elif wants_body:
                item = "RFC822" if "RFC822" in body_req else "BODY[]"
                writer.write(f"{prefix} {item} {{{size}}}\r\n".encode("utf-8"))
                writer.write(rfc822_bytes)
                writer.write(b")\r\n")
            else:
                # Metadata-only request (e.g. FLAGS RFC822.SIZE) — sending the
                # whole message here wasted bandwidth and confused clients.
                writer.write(f"{prefix})\r\n".encode("utf-8"))
            await writer.drain()

        writer.write(f"{tag} OK FETCH completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    if command == "STORE":
        # Persist \Seen / \Deleted style flags into our DB
        if len(args) >= 2 and session.get("user"):
            seq = args[0]
            flag_part = " ".join(args[1:]).upper()
            emails = db.emails.find({"mailbox_id": session["user"]["id"], "folder": session.get("folder", "inbox")})
            emails.sort(key=lambda e: e.get("created_at", ""))
            try:
                indices = []
                if ":" in seq:
                    a, b = seq.split(":", 1)
                    start = 1 if a == "*" else int(a)
                    end = len(emails) if b == "*" else int(b)
                    indices = list(range(start - 1, end))
                elif seq == "*":
                    indices = [len(emails) - 1] if emails else []
                else:
                    indices = [int(seq) - 1]
                for idx in indices:
                    if 0 <= idx < len(emails):
                        email_doc = emails[idx]
                        if "\\SEEN" in flag_part and ("+FLAGS" in flag_part or "FLAGS" in flag_part):
                            if "-FLAGS" in flag_part:
                                db.emails.update({"id": email_doc["id"]}, {"is_read": 0})
                            else:
                                db.emails.update({"id": email_doc["id"]}, {"is_read": 1})
                        if "\\DELETED" in flag_part and ("+FLAGS" in flag_part or "FLAGS" in flag_part):
                            if "-FLAGS" not in flag_part:
                                db.emails.update({"id": email_doc["id"]}, {"folder": "trash"})
            except Exception:
                pass
        writer.write(f"{tag} OK STORE completed\r\n".encode("utf-8"))
        await writer.drain()
        return

    # Do not fake-OK unknown commands (silent data loss for APPEND etc.)
    writer.write(f"{tag} BAD Unknown command {command}\r\n".encode("utf-8"))
    await writer.drain()
