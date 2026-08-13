/** True for a bare IPv4/IPv6 literal — those have no "api." sibling host. */
function isIpLiteral(hostname: string): boolean {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.includes(':') || hostname.startsWith('[');
}

/**
 * Resolve the API host for a page served from `hostname`.
 *
 * The default is SAME-ORIGIN, because the documented production layout has
 * FastAPI serving both `out/` and `/api/v1` from one port. Only the split
 * `mail.<domain>` / `www.<domain>` layouts hop to the `api.` sibling.
 *
 * Previously any dotted hostname was rewritten to `api.<hostname>`, which sent
 * single-host deployments — and every deployment reached by raw IP — to a host
 * that does not exist, so the whole UI failed with network errors.
 */
function apiHostFor(hostname: string): string | null {
  if (isIpLiteral(hostname)) return null;
  if (hostname.startsWith('api.')) return null;
  if (hostname.startsWith('mail.')) return `api.${hostname.slice(5)}`;
  if (hostname.startsWith('www.')) return `api.${hostname.slice(4)}`;
  return null;
}

/**
 * API base URL.
 *
 * Local dev (localhost:any port) → http://localhost:8000/api/v1
 * Explicit NEXT_PUBLIC_API_BASE  → that value
 * Split host (mail./www.)        → https://api.<domain>/api/v1
 * Everything else                → same-origin /api/v1
 */
export function getApiBase(): string {
  if (typeof window !== 'undefined' && isDevFrontend()) {
    return 'http://localhost:8000/api/v1';
  }

  const envBase = process.env.NEXT_PUBLIC_API_BASE;
  if (envBase) return envBase.replace(/\/$/, '');

  if (typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    const apiHost = apiHostFor(hostname);
    if (apiHost) return `${protocol}//${apiHost}/api/v1`;
  }

  return '/api/v1';
}

/** Prefer header-based download — avoids putting mailbox password in URL/history. */
export async function downloadAttachment(
  attachmentId: string,
  filename: string,
  opts: {
    mailboxEmail?: string;
    mailboxPassword?: string | null;
    token?: string | null;
  } = {},
): Promise<void> {
  const base = `${getApiBase()}/attachments/${attachmentId}`;
  const params = new URLSearchParams();
  if (opts.mailboxEmail) params.set('email', opts.mailboxEmail);
  const qs = params.toString();
  const url = qs ? `${base}?${qs}` : base;

  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.mailboxPassword) headers['x-mailbox-password'] = opts.mailboxPassword;

  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename || 'attachment';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

/** @deprecated Prefer downloadAttachment — keeps password out of the URL */
export function getAttachmentUrl(
  attachmentId: string,
  mailboxEmail?: string,
  _mailboxPassword?: string | null,
): string {
  const base = `${getApiBase()}/attachments/${attachmentId}`;
  const params = new URLSearchParams();
  if (mailboxEmail) params.set('email', mailboxEmail);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function getWsUrl(
  mailboxEmail: string,
  token?: string | null,
  mailboxPassword?: string | null,
): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  let host: string;

  // Must mirror getApiBase() exactly — a WS host that disagrees with the API
  // host means live mail notifications silently never connect.
  if (isDevFrontend()) {
    host = 'localhost:8000';
  } else if (process.env.NEXT_PUBLIC_API_HOST) {
    host = process.env.NEXT_PUBLIC_API_HOST;
  } else if (process.env.NEXT_PUBLIC_API_BASE) {
    try {
      host = new URL(process.env.NEXT_PUBLIC_API_BASE).host;
    } catch {
      host = window.location.host;
    }
  } else {
    host = apiHostFor(window.location.hostname) || window.location.host;
  }

  const params = new URLSearchParams({ mailbox: mailboxEmail });
  if (token) params.set('token', token);
  if (mailboxPassword) params.set('mailbox_password', mailboxPassword);
  return `${protocol}//${host}?${params.toString()}`;
}

export function getPublicApiBase(): string {
  return getApiBase();
}

export function isDevFrontend(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  );
}

export function formatApiNetworkError(err: unknown, _apiBase?: string): string {
  if (err instanceof TypeError) {
    return 'Network error — API unreachable. Check your connection.';
  }
  if (err instanceof Error) return err.message;
  return 'Request failed';
}
