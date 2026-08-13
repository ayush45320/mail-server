import sys
import os
import re
import time
import datetime
import uuid
import json
import email
import threading
import html as html_mod
from email import policy
import asyncio

# Ensure parent directory is in sys.path to allow running from any folder
backend_dir = os.path.dirname(os.path.abspath(__file__))
parent_dir = os.path.dirname(backend_dir)
if parent_dir not in sys.path:
    sys.path.insert(0, parent_dir)

from backend.db import db, ATTACHMENTS_DIR, _safe_html_truncate
from backend.config import SMTP_PORT
from backend import automation as auto

active_ws_clients = set()
_smtp_rcpt_buckets: dict[str, list[float]] = {}
_smtp_mailbox_lock = threading.Lock()
SMTP_RCPT_LIMIT_PER_MIN = 60

# Matches the SIZE we advertise in EHLO. Without a cap, one client streaming
# forever grows a bytearray until the process is OOM-killed.
MAX_MESSAGE_BYTES = 20 * 1024 * 1024
MAX_RECIPIENTS = 100
MAX_ATTACHMENTS = 20
MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
# Idle clients must not pin a coroutine and its buffers indefinitely.
COMMAND_TIMEOUT = 120.0
DATA_TIMEOUT = 300.0

# Keep strong refs to broadcast tasks — a bare create_task() result can be
# garbage collected before it runs.
_broadcast_tasks: set = set()


def _safe_attachment_name(name: str) -> str:
    """Reduce an attacker-controlled filename to a harmless disk name.

    Anything that could escape ATTACHMENTS_DIR or confuse Windows (path
    separators, drive colons, NULs, leading dots) is replaced.
    """
    cleaned = re.sub(r'[^A-Za-z0-9._-]', "_", str(name or ""))
    cleaned = cleaned.lstrip(".") or "attachment"
    return cleaned[:120]


def _unstuff_dot_lines(data: bytes) -> bytes:
    """Undo SMTP transparency (RFC 5321 §4.5.2).

    A sender doubles any leading '.' on a line; the receiver must remove exactly
    one. Skipping this corrupted every message containing such a line.

    Works per line, so it is correct whether it is handed one line or a whole
    block, and whether the sender used CRLF or bare LF.
    """
    out = bytearray()
    for line in data.splitlines(keepends=True):
        if line.startswith(b"."):
            line = line[1:]
        out.extend(line)
    return bytes(out)


def _smtp_rcpt_allowed(client_key: str) -> bool:
    now = time.time()
    window = _smtp_rcpt_buckets.setdefault(client_key, [])
    window[:] = [t for t in window if now - t < 60.0]
    if len(window) >= SMTP_RCPT_LIMIT_PER_MIN:
        return False
    window.append(now)
    return True

def broadcast_new_email(mailbox_address, email_data):
    payload = json.dumps({
        "type": "NEW_EMAIL",
        "mailbox": mailbox_address,
        "email": {
            "id": email_data["id"],
            "from": email_data["from_address"],
            "to": email_data["to_address"],
            "subject": email_data["subject"],
            "created_at": email_data["created_at"],
            "is_read": False
        }
    })

    # Alert connected clients
    for client in list(active_ws_clients):
        try:
            # Check state
            # client is a FastAPI WebSocket connection
            # If client's mailbox matches or client is admin, send
            client_mailbox = getattr(client, "mailbox", None)
            client_is_admin = getattr(client, "is_admin", False)

            if client_mailbox == mailbox_address or client_is_admin:
                task = asyncio.create_task(_safe_ws_send(client, payload))
                _broadcast_tasks.add(task)
                task.add_done_callback(_broadcast_tasks.discard)
        except Exception as e:
            print(f"WebSocket broadcast exception: {e}")


async def _safe_ws_send(client, payload: str) -> None:
    """Send, and drop the client if the socket is already gone.

    Failures used to surface as 'Task exception was never retrieved' and dead
    sockets accumulated in active_ws_clients for the process lifetime.
    """
    try:
        await client.send_text(payload)
    except Exception:
        active_ws_clients.discard(client)

async def start_smtp_server():
    try:
        server = await asyncio.start_server(handle_smtp_connection, '0.0.0.0', SMTP_PORT)
    except OSError as exc:
        # Report and carry on — a busy SMTP port must not kill the web API too.
        print(f"[warn] SMTP could not bind 0.0.0.0:{SMTP_PORT} — {exc}")
        return
    addr = server.sockets[0].getsockname()
    print(f"SMTP Server listening on {addr[0]}:{addr[1]}")
    async with server:
        await server.serve_forever()

async def handle_smtp_connection(reader, writer):
    peer = writer.get_extra_info("peername")
    client_key = peer[0] if peer else "unknown"

    writer.write(b"220 custom-domain-mail-platform SMTP Ready\r\n")
    await writer.drain()

    # Connection transaction state
    mail_from = None
    recipients = []
    
    try:
        while True:
            try:
                line_bytes = await asyncio.wait_for(reader.readline(), COMMAND_TIMEOUT)
            except asyncio.TimeoutError:
                writer.write(b"421 4.4.2 Idle timeout, closing connection\r\n")
                await writer.drain()
                break
            except ValueError:
                writer.write(b"500 5.5.2 Line too long\r\n")
                await writer.drain()
                break
            if not line_bytes:
                break

            line = line_bytes.decode("utf-8", errors="ignore").strip()
            if not line:
                continue

            # Command extraction
            command_parts = line.split(" ", 1)
            cmd = command_parts[0].upper()
            args = command_parts[1] if len(command_parts) > 1 else ""

            if cmd in ("HELO", "EHLO"):
                writer.write(b"250-custom-domain-mail-platform\r\n250-SIZE 20971520\r\n250 HELP\r\n")
                await writer.drain()
                
            elif cmd == "MAIL":
                # Parse MAIL FROM:<email>
                match = re.search(r"FROM:\s*<(.*?)>", args, re.IGNORECASE)
                if not match:
                    # Try parsing without angle brackets
                    from_arg = args.replace("FROM:", "").strip()
                    mail_from = from_arg
                else:
                    mail_from = match.group(1)
                
                mail_from = mail_from.strip().lower()
                writer.write(b"250 2.1.0 OK\r\n")
                await writer.drain()
                
            elif cmd == "RCPT":
                # Parse RCPT TO:<email>
                match = re.search(r"TO:\s*<(.*?)>", args, re.IGNORECASE)
                if not match:
                    to_arg = args.replace("TO:", "").strip()
                    email_str = to_arg
                else:
                    email_str = match.group(1)
                
                email_str = email_str.strip().lower()
                
                # Validate recipient domain
                email_parts = email_str.split("@")
                if len(email_parts) != 2:
                    writer.write(b"501 5.1.3 Invalid recipient address format\r\n")
                    await writer.drain()
                    continue
                
                username, domain_name = email_parts
                if not username or not domain_name:
                    writer.write(b"501 5.1.3 Invalid recipient address format\r\n")
                    await writer.drain()
                    continue

                if len(recipients) >= MAX_RECIPIENTS:
                    writer.write(b"452 4.5.3 Too many recipients\r\n")
                    await writer.drain()
                    continue

                if email_str in recipients:
                    # Already accepted — do not deliver the same message twice
                    writer.write(b"250 2.1.5 OK\r\n")
                    await writer.drain()
                    continue

                # Check Case 1: Public temp domain (env, host, or DB public+verified)
                is_public = auto.is_public_mail_domain(domain_name)
                
                if is_public:
                    with _smtp_mailbox_lock:
                        mailbox = db.mailboxes.find_one({"email_address": email_str})
                        if mailbox and not mailbox.get("is_active", True):
                            # Reactivate so RCPT 250 is not followed by silent drop
                            db.mailboxes.update({"id": mailbox["id"]}, {"is_active": True})
                            mailbox = db.mailboxes.find_one({"id": mailbox["id"]})
                        if not mailbox:
                            if not _smtp_rcpt_allowed(client_key):
                                writer.write(b"452 4.5.3 Too many recipients - rate limit\r\n")
                                await writer.drain()
                                continue
                            if not db.mailboxes.find_one({"email_address": email_str}):
                                db.mailboxes.insert({
                                    "email_address": email_str,
                                    "mailbox_name": username,
                                    "domain_id": "public",
                                    "owner_id": None,
                                    "is_active": True,
                                    "expires_at": None,
                                    "password_hash": ""
                                })
                    recipients.append(email_str)
                    writer.write(b"250 2.1.5 OK\r\n")
                else:
                    # Check Case 2: Custom domain registered and verified
                    custom_domain = db.domains.find_one({"domain_name": domain_name, "is_verified": 1})
                    if custom_domain:
                        mailbox = db.mailboxes.find_one({"email_address": email_str, "is_active": True})
                        if mailbox:
                            recipients.append(email_str)
                            writer.write(b"250 2.1.5 OK\r\n")
                        else:
                            writer.write(f"550 5.1.1 Mailbox {email_str} does not exist\r\n".encode("utf-8"))
                    else:
                        writer.write(f"554 5.7.1 Domain {domain_name} is not managed by this server\r\n".encode("utf-8"))
                await writer.drain()
                
            elif cmd == "DATA":
                if not mail_from or not recipients:
                    writer.write(b"503 5.5.1 Bad sequence of commands\r\n")
                    await writer.drain()
                    continue
                
                writer.write(b"354 Start mail input; end with <CR><LF>.<CR><LF>\r\n")
                await writer.drain()

                # Read line-by-line until the lone "." terminator. Reading in
                # fixed chunks used to swallow any command pipelined behind the
                # terminator and could break on a half-received marker.
                data_accum = bytearray()
                too_big = False
                terminated = False
                while True:
                    try:
                        data_line = await asyncio.wait_for(reader.readline(), DATA_TIMEOUT)
                    except asyncio.TimeoutError:
                        raise ConnectionError("timeout while reading DATA")
                    except ValueError:
                        # readline() buffer limit exceeded — line far too long
                        too_big = True
                        break
                    if not data_line:
                        break  # client hung up mid-message
                    if data_line in (b".\r\n", b".\n"):
                        terminated = True
                        break
                    if len(data_accum) + len(data_line) > MAX_MESSAGE_BYTES:
                        too_big = True
                        # Keep draining so the client finishes its transaction
                        # instead of seeing a broken pipe.
                        continue
                    if not too_big:
                        data_accum.extend(_unstuff_dot_lines(data_line))

                if too_big:
                    writer.write(b"552 5.3.4 Message exceeds maximum size\r\n")
                elif not terminated:
                    writer.write(b"451 4.3.0 Connection lost before end of DATA\r\n")
                else:
                    # Strip the trailing CRLF that closes the final body line
                    mail_content = bytes(data_accum)
                    if mail_content.endswith(b"\r\n"):
                        mail_content = mail_content[:-2]
                    elif mail_content.endswith(b"\n"):
                        mail_content = mail_content[:-1]

                    try:
                        await process_incoming_mail(mail_from, recipients, mail_content)
                        writer.write(b"250 2.0.0 OK Message accepted for delivery\r\n")
                    except Exception as ex:
                        print(f"Error processing mail data: {ex}")
                        writer.write(b"451 4.3.0 Local error in processing\r\n")

                await writer.drain()
                # Reset transaction state
                mail_from = None
                recipients = []
                
            elif cmd == "RSET":
                mail_from = None
                recipients = []
                writer.write(b"250 2.0.0 OK\r\n")
                await writer.drain()
                
            elif cmd == "NOOP":
                writer.write(b"250 2.0.0 OK\r\n")
                await writer.drain()
                
            elif cmd == "QUIT":
                writer.write(b"221 2.0.0 Bye\r\n")
                await writer.drain()
                break
                
            else:
                writer.write(b"500 5.5.1 Command unrecognized\r\n")
                await writer.drain()
                
    except Exception as e:
        print(f"SMTP Server socket error: {e}")
    finally:
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass

async def process_incoming_mail(mail_from, rcpt_list, raw_content):
    from email.utils import parseaddr

    # Parse MIME email message using standard Python policy
    msg = email.message_from_bytes(raw_content, policy=policy.default)

    # policy.default returns header objects; force plain str so the value is
    # always JSON-serialisable, and cap it so a huge Subject cannot bloat the DB.
    try:
        subject = str(msg.get("subject") or "").strip()
    except Exception:
        subject = ""
    subject = (subject or "(No Subject)")[:500]

    # Prefer header From (real sender) over envelope bounce address
    header_from_raw = msg.get("From", "") or ""
    _, header_email = parseaddr(header_from_raw)
    display_from = (header_email or mail_from or "").strip().lower()
    if not display_from:
        display_from = (mail_from or "unknown").strip().lower()
    
    # Keep only useful headers; full MIME headers were bloating the DB (~17MB+)
    headers_list = []
    for k, v in msg.items():
        kl = (k or "").lower()
        if kl in ("from", "to", "subject", "date", "message-id", "reply-to", "content-type"):
            headers_list.append([k, str(v)[:500]])
    headers_json = json.dumps(headers_list)

    # Extract body and attachments
    body_text = ""
    body_html = ""
    attachments = []

    if msg.is_multipart():
        for part in msg.walk():
            content_type = part.get_content_type()
            content_disposition = part.get_content_disposition()
            filename = part.get_filename()

            if content_disposition == "attachment" or filename:
                # Attachment handling
                if len(attachments) >= MAX_ATTACHMENTS:
                    continue
                filename = str(filename or f"attachment_{uuid.uuid4().hex[:8]}")[:200]
                try:
                    attachment_bytes = part.get_payload(decode=True) or b""
                except Exception:
                    continue
                if len(attachment_bytes) > MAX_ATTACHMENT_BYTES:
                    continue
                attachments.append({
                    "filename": filename,
                    "content_type": content_type,
                    "content": attachment_bytes
                })
            else:
                # Body content
                payload = part.get_payload(decode=True)
                if payload is None:
                    continue
                if content_type == "text/plain":
                    body_text += payload.decode("utf-8", errors="ignore")
                elif content_type == "text/html":
                    body_html += payload.decode("utf-8", errors="ignore")
    else:
        content_type = msg.get_content_type()
        payload = msg.get_payload(decode=True) or b""
        if content_type == "text/plain":
            body_text = payload.decode("utf-8", errors="ignore")
        elif content_type == "text/html":
            body_html = payload.decode("utf-8", errors="ignore")

    # If no html body parsed, generate basic html wrapping text body.
    # Escape first — this came from a text/plain part, so any markup in it is
    # literal text and must not become live HTML in the webmail reader.
    if not body_html and body_text:
        body_html = "<div>" + html_mod.escape(body_text).replace("\n", "<br>") + "</div>"

    # Cap sizes before insert. The db layer re-applies the authoritative caps
    # (db._truncate_email_fields) with tag-safe HTML truncation, so keep this
    # generous and aligned — an 8 KB cut here used to chop long emails (Discord)
    # mid-button and break the "Verify Login" button.
    if len(body_html) > 48000:
        body_html = _safe_html_truncate(body_html, 48000)
    if len(body_text) > 16000:
        body_text = body_text[:16000] + "\n...[truncated]"

    # Save to each recipient's inbox
    for recipient_email in rcpt_list:
        mailbox = db.mailboxes.find_one({"email_address": recipient_email, "is_active": True})
        if not mailbox:
            continue
        
        # Save email document
        email_doc = {
            "mailbox_id": mailbox["id"],
            "from_address": display_from,
            "to_address": recipient_email,
            "subject": subject,
            "body_text": body_text,
            "body_html": body_html,
            "headers": headers_json,
            "folder": "inbox",
            "is_read": 0,
            "byte_size": len(body_html) if body_html else len(body_text),
            "attachments": []
        }
        
        email_inserted = db.emails.insert(email_doc)
        
        # Write attachments to disk if any
        if attachments:
            saved_attachments = []
            for att in attachments:
                file_id = str(uuid.uuid4()).replace("-", "")[:12]
                safe_name = _safe_attachment_name(att["filename"])
                filename_disk = f"{file_id}-{safe_name}"
                save_path = os.path.join(ATTACHMENTS_DIR, filename_disk)

                try:
                    with open(save_path, "wb") as af:
                        af.write(att["content"])
                except OSError as exc:
                    # A full or read-only disk must not abort delivery of the
                    # message itself, nor of the remaining recipients.
                    print(f"Failed to store attachment {safe_name}: {exc}")
                    continue

                db.logs.insert({
                    "action": "ATTACHMENT_SAVE",
                    "user_id": mailbox.get("owner_id"),
                    "details": f"Saved attachment {att['filename']} to {save_path}"
                })
                
                saved_attachments.append({
                    "id": file_id,
                    "filename": att["filename"],
                    "content_type": att["content_type"],
                    "file_size": len(att["content"]),
                    "file_path": save_path
                })
            
            # Update email document with attachments details
            db.emails.update({"id": email_inserted["id"]}, {"attachments": saved_attachments})
            email_inserted["attachments"] = saved_attachments
            
        # Trigger WebSocket alerts
        broadcast_new_email(recipient_email, email_inserted)
        
        # Insert log — clean display from (not bounce envelope)
        db.logs.insert({
            "action": "INCOMING_EMAIL",
            "user_id": mailbox.get("owner_id"),
            "details": f"{display_from} → {recipient_email}"
        })
