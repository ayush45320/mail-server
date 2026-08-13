# ShopayMail — Self-Hosted Mail Platform

A **free self-hosted** email platform with SMTP ingestion, IMAP, webmail, custom domains, and a REST API.  
Stack: **Next.js** frontend + **Python FastAPI** backend.

---

## Features

- **Temp mail** — instant anonymous inboxes on shared domains (24h expiry)
- **Custom domains** — verify DNS (SPF, MX, DKIM, DMARC) and create permanent mailboxes
- **SMTP ingestion** — receive mail on port `2525` (configurable)
- **IMAP** — sync to Outlook, Thunderbird, mobile (port `1143`)
- **Webmail** — real-time WebSocket notifications
- **REST API** — API keys for automation
- **Admin panel** — users, domains, mailboxes, audit logs

---

## Quick Start

### 1. Install dependencies

```bash
npm install
pip install -r backend/requirements.txt
```

### 2. Development (two terminals)

**Terminal A — API + SMTP + IMAP:**
```bash
python backend/main.py
```

**Terminal B — Next.js dev (proxies `/api` to port 8000):**
```bash
npm run dev
```

Open **http://localhost:3000** for the UI. API runs at **http://localhost:8000**.

### 3. Production

```bash
npm run build
python backend/main.py
```

FastAPI serves the static `out/` build and `/api/v1` on port **8000** (set `PORT` env var to change).

---

## Configuration

Environment variables (or edit `backend/config.py`):

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8000` | HTTP API + web UI port |
| `SMTP_PORT` | `2525` | Inbound SMTP |
| `IMAP_PORT` | `1143` | IMAP server |
| `IMAPS_PORT` | `993` | IMAP over TLS (needs a cert; see below) |
| `JWT_SECRET` | random, persisted to `data/.jwt_secret` | Session signing key |
| `ADMIN_PASSWORD` | `admin@12` | Password for the seeded `admin@admin.com` account |
| `SEND_MODE` | `dry-run` | `dry-run` or `relay` for outbound mail |
| `SMTP_RELAY_HOST` | `smtp.mailgun.org` | Relay host when `SEND_MODE=relay` |
| `SMTP_RELAY_PORT` | `587` | `465` uses implicit TLS; others use STARTTLS |
| `CORS_ORIGINS` | `*` | Comma-separated allow-list. **Set this in production.** |
| `MX_HOST` | — | Shared MX hostname; also the CN of the generated IMAPS cert |
| `SERVER_IP` | — | Public IP, shown in DNS guides and added to the IMAPS cert |
| `PUBLIC_DOMAINS` | — | Extra comma-separated public temp-mail domains |

Public temp domains come from `PUBLIC_DOMAINS` plus any domain marked
**public + verified** in Admin → Domains. There are no built-in defaults.

---

## DNS Setup (Custom Domains)

1. **MX** — `@` → `mx.yourdomain.com` (priority 10), or the platform `MX_HOST` if one is set
2. **TXT (ownership)** — `@` → `mailserver-verification=yourdomain.com-xxxx`  
   *(Copy the exact token from the DNS Guide in your dashboard. It must be its **own** TXT record — an exact, standalone match. Do not append it to your SPF record.)*
3. **TXT (SPF)** — `@` → `v=spf1 mx a ~all` *(separate record)*
4. **TXT (DKIM)** — `mail._domainkey` → your DKIM public key
5. **TXT (DMARC)** — `_dmarc` → `v=DMARC1; p=none;`

Verification succeeds only when **both** checks pass: the ownership TXT token is
found as an exact standalone record, **and** an MX record points at
`mx.yourdomain.com` or the configured `MX_HOST`.

---

## Default Admin Account

Seeded on first run (see `backend/db.py`):

- Email: `admin@admin.com`
- Password: `admin@12` (or whatever `ADMIN_PASSWORD` was set to on **first** run)

The password is only applied when the account is seeded. Changing
`ADMIN_PASSWORD` later has no effect — use Admin → Users → Reset password.

Change this before any public deployment.

---

## Security Notes

- Email and attachment endpoints require mailbox ownership or temp-mailbox access
- Set a strong `JWT_SECRET` and `ADMIN_PASSWORD` in production
- Restrict CORS with `CORS_ORIGINS=https://your.domain` for public deployments
- API keys are bcrypt-hashed, but `data/mailserver.json` still holds every
  mailbox password hash and session secret — protect this file (`chmod 600`)
- Passwordless public temp mailboxes are readable by **anyone** who knows the
  address. Set a mailbox password for anything that matters.
- IMAPS uses a self-signed cert unless you place your own at `data/imap.crt`
  and `data/imap.key` — clients will warn until you do

---

## Data Storage

- Database: `data/mailserver.json`
- Attachments: `data/attachments/`

No external database or cloud storage required.
