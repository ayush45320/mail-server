import React, { useMemo } from 'react';
import { Copy, Check, ExternalLink } from 'lucide-react';

interface ApiDocsViewProps {
  apiBaseUrl: string;
  sampleKey?: string;
}

function maskKey(key: string) {
  if (!key || key.length < 12) return key || 'sm-YOUR_API_KEY';
  return `${key.slice(0, 7)}…${key.slice(-4)}`;
}

export const ApiDocsView: React.FC<ApiDocsViewProps> = ({ apiBaseUrl, sampleKey }) => {
  const [copied, setCopied] = React.useState<string | null>(null);
  const base = apiBaseUrl.replace(/\/$/, '');
  const key = sampleKey || 'sm-YOUR_API_KEY';
  const keyDisplay = sampleKey ? maskKey(sampleKey) : 'sm-YOUR_API_KEY';
  const openApiUrl = `${base.replace('/api/v1', '')}/docs`;

  const copy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 2000);
  };

  const sampleDomain = 'yourdomain.com';
  const sampleInbox = `inbox@${sampleDomain}`;

  const ex = useMemo(() => ({
    random: `curl "${base}/random-address" \\\n  -H "x-api-key: ${key}"`,
    read: `curl "${base}/inbox/${sampleInbox}" \\\n  -H "x-api-key: ${key}"`,
    create: `curl -X POST "${base}/inbox" \\\n  -H "x-api-key: ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"domain":"${sampleDomain}","username":"mybox","days":0}'`,
    bulk: `curl -X POST "${base}/inbox/bulk" \\\n  -H "x-api-key: ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"count":10,"domain":"${sampleDomain}","days":0,"prefix":"bulk"}'`,
    verifyOtp: `curl "${base}/inbox/${sampleInbox}/verification?provider=otp" \\\n  -H "x-api-key: ${key}"`,
    verifyDiscord: `curl "${base}/inbox/${sampleInbox}/verification?provider=discord" \\\n  -H "x-api-key: ${key}"`,
    me: `curl "${base}/me" \\\n  -H "x-api-key: ${key}"`,
    domains: `curl "${base}/domains"`,
    inboxes: `curl "${base}/inboxes" \\\n  -H "x-api-key: ${key}"`,
    message: `curl "${base}/message/MESSAGE_ID" \\\n  -H "x-api-key: ${key}"`,
    deleteInbox: `curl -X DELETE "${base}/inbox/${sampleInbox}" \\\n  -H "x-api-key: ${key}"`,
    reactivate: `curl -X POST "${base}/inbox/${sampleInbox}/reactivate" \\\n  -H "x-api-key: ${key}"`,
  }), [base, key, sampleDomain, sampleInbox]);

  const discordPy = `"""discord.py — poll ShopayMail for Discord verify link"""
import time
import requests

API_BASE = "${base}"
API_KEY = "${key}"

session = requests.Session()
session.headers.update({"x-api-key": API_KEY})

# 1) Create a random inbox
r = session.get(f"{API_BASE}/random-address")
r.raise_for_status()
email = r.json()["email"]
print("Inbox:", email)

# 2) Use this address on Discord signup, then poll verification
while True:
    v = session.get(
        f"{API_BASE}/inbox/{email}/verification",
        params={"provider": "discord"},
    )
    if v.status_code == 200:
        data = v.json()
        print("Discord link:", data.get("link"))
        print("OTP (if any):", data.get("otp"))
        break
    if v.status_code != 404:
        v.raise_for_status()
    print("Waiting for Discord email…")
    time.sleep(3)`;

  const Code = ({ id, code }: { id: string; code: string }) => (
    <div className="api-code-block">
      <pre><code>{code}</code></pre>
      <button type="button" className="api-copy-btn" onClick={() => copy(code, id)}>
        {copied === id ? <Check size={14} /> : <Copy size={14} />}
        {copied === id ? 'Copied' : 'Copy'}
      </button>
    </div>
  );

  const TOC = [
    { id: 'quickstart', label: 'Quickstart' },
    { id: 'authentication', label: 'Authentication' },
    { id: 'rate-limits', label: 'Rate limits' },
    { id: 'domains', label: 'Domains' },
    { id: 'create-inbox', label: 'Create inbox' },
    { id: 'bulk-create', label: 'Bulk create' },
    { id: 'read-mail', label: 'Read mail' },
    { id: 'otp-verify', label: 'OTP & verify links' },
    { id: 'manage', label: 'Manage' },
    { id: 'errors', label: 'Errors' },
    { id: 'discord-py', label: 'discord.py' },
    { id: 'self-hosting', label: 'Self-hosting' },
  ];

  return (
    <div className="api-docs-page">
      <header className="api-docs-hero panel-3d">
        <div>
          <p className="api-kicker">Developers · REST API</p>
          <h1>Fetch mail over HTTP</h1>
          <p className="api-lead">
            Create temporary inboxes — one or thousands — read their mail, and pull OTP codes and
            Discord verification links programmatically. Every example below targets this server.
            No SDK required; use curl or any HTTP client.
          </p>
          {sampleKey && (
            <p className="api-docs-signed-in">
              Signed in — examples use your key <code>{keyDisplay}</code> and base URL below.
            </p>
          )}
        </div>
        <div className="api-meta-box panel-3d">
          <div><span>Base URL</span><code>{base}</code></div>
          <div><span>Auth header</span><code>x-api-key: sm-…</code></div>
          <div><span>Content-Type</span><code>application/json</code></div>
          <div>
            <span>Spec</span>
            <a href={openApiUrl} target="_blank" rel="noreferrer">
              OpenAPI /docs <ExternalLink size={12} style={{ display: 'inline', verticalAlign: 'middle' }} />
            </a>
          </div>
        </div>
      </header>

      <div className="api-docs-scroll-layout">
        <nav className="api-docs-toc panel-3d">
          {TOC.map((t) => (
            <a key={t.id} href={`#${t.id}`}>{t.label}</a>
          ))}
        </nav>

        <article className="api-docs-article panel-3d">
          <section id="quickstart" className="api-doc-section">
            <h2>Quickstart</h2>
            <p>Get a working inbox and read its mail in two calls.</p>
            <ol className="api-doc-steps">
              <li>Create a random inbox</li>
              <li>Read mail from that address</li>
            </ol>
            <Code id="qs-random" code={ex.random} />
            <Code id="qs-read" code={ex.read} />
            <p className="api-note">
              Windows PowerShell: use <code>curl.exe</code> on one line (no <code>\</code> line breaks).
            </p>
          </section>

          <section id="authentication" className="api-doc-section">
            <h2>Authentication</h2>
            <p>
              Send your API key in <code>x-api-key</code> or as{' '}
              <code>Authorization: Bearer sm-…</code>. Keys are created in the{' '}
              <strong>API Console</strong> page. Legacy <code>shopaymail_key_</code> keys still work.
            </p>
            <Code id="auth-me" code={ex.me} />
          </section>

          <section id="rate-limits" className="api-doc-section">
            <h2>Rate limits</h2>
            <p>Limits depend on your plan. Check usage with <code>GET /me</code>.</p>
            <table className="api-error-table">
              <thead><tr><th>Plan</th><th>Requests/sec</th><th>Bulk max</th><th>API inboxes</th></tr></thead>
              <tbody>
                <tr><td>free</td><td>2</td><td>10</td><td>25</td></tr>
                <tr><td>paid / shadow</td><td>20</td><td>100</td><td>100</td></tr>
                <tr><td>admin</td><td>999</td><td>1000</td><td>99999</td></tr>
              </tbody>
            </table>
            <p className="api-note">429 responses include <code>retry_after</code> seconds.</p>
          </section>

          <section id="domains" className="api-doc-section">
            <h2>Domains</h2>
            <p>List domains available for inbox creation (public + verified custom domains).</p>
            <Code id="doc-domains" code={ex.domains} />
            <p>Owned verified domains: <code>GET /domains?owned=1</code> (JWT or API key).</p>
          </section>

          <section id="create-inbox" className="api-doc-section">
            <h2>Create inbox</h2>
            <p><code>POST /inbox</code> — body fields:</p>
            <ul className="api-doc-list">
              <li><code>domain</code> (required)</li>
              <li><code>username</code> (optional — random if omitted)</li>
              <li><code>days</code> — <code>0</code> or omit = permanent; positive number = expires in N days</li>
              <li><code>password</code> (optional)</li>
            </ul>
            <Code id="doc-create" code={ex.create} />
            <p>Shortcut: <code>GET /random-address?domain=&amp;days=</code></p>
            <Code id="doc-random" code={ex.random} />
          </section>

          <section id="bulk-create" className="api-doc-section">
            <h2>Bulk create</h2>
            <p><code>POST /inbox/bulk</code> — <code>count</code>, <code>domain</code>, optional <code>prefix</code>, <code>days</code>.</p>
            <Code id="doc-bulk" code={ex.bulk} />
          </section>

          <section id="read-mail" className="api-doc-section">
            <h2>Read mail</h2>
            <p><code>GET /inbox/&lt;address&gt;?since=&amp;limit=</code> — newest first. Each message includes auto-detected <code>otp</code>.</p>
            <Code id="doc-read" code={ex.read} />
            <p>Single message: <code>GET /message/&lt;id&gt;</code></p>
            <Code id="doc-message" code={ex.message} />
          </section>

          <section id="otp-verify" className="api-doc-section">
            <h2>OTP &amp; verification links</h2>
            <p><code>GET /inbox/&lt;address&gt;/verification?provider=</code></p>
            <ul className="api-doc-list">
              <li><code>any</code> — latest OTP or link</li>
              <li><code>otp</code> — numeric code only</li>
              <li><code>discord</code> — Discord verify / click.discord.com link</li>
            </ul>
            <Code id="doc-verify-otp" code={ex.verifyOtp} />
            <Code id="doc-verify-discord" code={ex.verifyDiscord} />
            <p className="api-note">404 with a note means nothing matched yet — poll every 2–5 seconds.</p>
          </section>

          <section id="manage" className="api-doc-section">
            <h2>Manage</h2>
            <ul className="api-endpoint-list">
              <li><code>GET /inboxes</code> — API-created inboxes for your account</li>
              <li><code>POST /inbox/&lt;address&gt;/reactivate</code> — extend expired inbox</li>
              <li><code>DELETE /inbox/&lt;address&gt;</code> — delete inbox and all mail</li>
            </ul>
            <Code id="doc-inboxes" code={ex.inboxes} />
            <Code id="doc-reactivate" code={ex.reactivate} />
            <Code id="doc-delete" code={ex.deleteInbox} />
          </section>

          <section id="errors" className="api-doc-section">
            <h2>Errors</h2>
            <p>JSON body: <code>{`{ "error": "…", "detail": "…" }`}</code></p>
            <table className="api-error-table">
              <thead><tr><th>Status</th><th>error</th><th>Meaning</th></tr></thead>
              <tbody>
                <tr><td>400</td><td>request_failed</td><td>Bad domain or request body</td></tr>
                <tr><td>401</td><td>—</td><td>Missing or invalid API key / JWT</td></tr>
                <tr><td>403</td><td>forbidden</td><td>Not your inbox</td></tr>
                <tr><td>404</td><td>not_found</td><td>Inbox or message missing</td></tr>
                <tr><td>409</td><td>request_failed</td><td>Address taken or inbox limit reached</td></tr>
                <tr><td>410</td><td>expired</td><td>Inbox expired</td></tr>
                <tr><td>429</td><td>rate_limited</td><td>Slow down — see retry_after</td></tr>
              </tbody>
            </table>
          </section>

          <section id="discord-py" className="api-doc-section">
            <h2>discord.py</h2>
            <p>
              Example Python script: create an inbox, trigger Discord signup with that email,
              then poll until the verification link arrives. Save as <code>discord.py</code> and run with{' '}
              <code>pip install requests</code>.
            </p>
            <Code id="discord-py" code={discordPy} />
          </section>

          <section id="self-hosting" className="api-doc-section">
            <h2>Self-hosting</h2>
            <p>Run the stack on your VPS:</p>
            <Code id="self-host" code={`# Terminal 1 — API + SMTP + IMAP\npython backend/main.py\n\n# Terminal 2 — Web UI\nnpm run dev\n\n# Set public URL in Admin → Settings → Public API base URL`} />
            <p className="api-note">
              SMTP ingest: port 2525 · IMAP: 1143 · HTTP API: 8000 · Set <code>JWT_SECRET</code> and{' '}
              <code>ADMIN_PASSWORD</code> in production.
            </p>
          </section>
        </article>
      </div>
    </div>
  );
};
