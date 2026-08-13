import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Key, Trash2, Copy, Check, Terminal, RefreshCw, Pencil, Loader,
  Zap, Play, ScrollText, BookOpen, Timer, Layers, Inbox, RotateCw, X,
} from 'lucide-react';

type CallResult = { status: number; ok: boolean; data: any } | { error: string };

/** How long "Wait for OTP" keeps polling before giving up. */
const POLL_ATTEMPTS = 30;
const POLL_INTERVAL_MS = 2000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface ApiKey {
  id: string;
  name: string;
  key_hash: string;
  usage: number;
  created_at: string;
}

interface ApiCallLog {
  id: string;
  method: string;
  path: string;
  query?: string;
  created_at: string;
  api_key_id?: string;
}

interface ApiConsoleViewProps {
  apiKeys: ApiKey[];
  apiBaseUrl: string;
  onGenerateKey: (name: string) => Promise<string | null>;
  onRevokeKey: (id: string) => Promise<void>;
  onRenameKey: (id: string, name: string) => Promise<void>;
  onFetchLogs: () => Promise<ApiCallLog[]>;
  onNavigateDocs: () => void;
}

type ConsoleTab = 'keys' | 'playground' | 'logs' | 'fetcher';

function maskKey(key: string) {
  if (key.length <= 14) return key;
  return `${key.slice(0, 10)}…${key.slice(-4)}`;
}

export const ApiConsoleView: React.FC<ApiConsoleViewProps> = ({
  apiKeys, apiBaseUrl, onGenerateKey, onRevokeKey, onRenameKey, onFetchLogs, onNavigateDocs,
}) => {
  const [tab, setTab] = useState<ConsoleTab>('keys');
  const [keyName, setKeyName] = useState('');
  const [newKey, setNewKey] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyBlocked, setCopyBlocked] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [selectedKeyId, setSelectedKeyId] = useState<string>('');
  const [logs, setLogs] = useState<ApiCallLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const [method, setMethod] = useState('GET');
  const [path, setPath] = useState('/random-address');
  const [body, setBody] = useState('');
  const [running, setRunning] = useState(false);
  const [response, setResponse] = useState<any>(null);

  const [fetchAddress, setFetchAddress] = useState('');
  const [fetchDomain, setFetchDomain] = useState('');
  const [fetchUsername, setFetchUsername] = useState('');
  const [fetchProvider, setFetchProvider] = useState('discord');
  const [fetchResult, setFetchResult] = useState<any>(null);
  const [fetchCount, setFetchCount] = useState('5');
  const [fetchMessageId, setFetchMessageId] = useState('');
  const [polling, setPolling] = useState(false);
  const [pollStatus, setPollStatus] = useState('');
  const pollAbort = useRef(false);

  // Stop an in-flight poll if the user navigates away mid-wait.
  useEffect(() => () => { pollAbort.current = true; }, []);

  const base = apiBaseUrl.replace(/\/$/, '');

  useEffect(() => {
    if (apiKeys.length && !selectedKeyId) {
      setSelectedKeyId(apiKeys[0].id);
    }
  }, [apiKeys, selectedKeyId]);

  const selectedKey = apiKeys.find((k) => k.id === selectedKeyId);
  const activeKey = newKey || (selectedKey?.key_hash?.includes('****') ? '' : selectedKey?.key_hash || '');

  const copy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 2000);
  };

  const copyKey = (k: { id: string; key_hash: string }) => {
    if (newKey) {
      copy(newKey, k.id);
      return;
    }
    if (k.key_hash.includes('****')) {
      setCopyBlocked(k.id);
      setTimeout(() => setCopyBlocked(null), 2500);
      return;
    }
    copy(k.key_hash, k.id);
  };

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const data = await onFetchLogs();
      setLogs(data || []);
    } catch {
      setLogs([]);
    } finally {
      setLogsLoading(false);
    }
  }, [onFetchLogs]);

  useEffect(() => {
    if (tab !== 'logs') return;
    loadLogs();
  }, [tab, loadLogs]);

  const handleGenerate = async () => {
    if (!keyName.trim()) return;
    setGenerating(true);
    const key = await onGenerateKey(keyName.trim());
    if (key) {
      setNewKey(key);
      setSelectedKeyId('');
    }
    setKeyName('');
    setGenerating(false);
  };

  const saveRename = async (id: string) => {
    if (!editName.trim()) return;
    await onRenameKey(id, editName.trim());
    setEditingId(null);
  };

  /** Fire one request and return the result without touching any UI state.
   *  Polling loops use this so each attempt does not wipe the visible result. */
  const rawCall = async (m: string, p: string, b?: string): Promise<CallResult> => {
    const url = `${base}${p.startsWith('/') ? p : `/${p}`}`;
    try {
      const opts: RequestInit = {
        method: m,
        headers: {
          'x-api-key': activeKey,
          ...(b ? { 'Content-Type': 'application/json' } : {}),
        },
      };
      if (b && m !== 'GET') opts.body = b;
      const res = await fetch(url, opts);
      const text = await res.text();
      let data: any;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, ok: res.ok, data };
    } catch (e: any) {
      return { error: e.message || 'Request failed' };
    }
  };

  const apiCall = async (m: string, p: string, b?: string) => {
    if (!activeKey) {
      const out = { error: 'Select or create an API key first' };
      setResponse(out);
      return out;
    }
    setRunning(true);
    setFetchResult(null);
    try {
      const out = await rawCall(m, p, b);
      setResponse(out);
      return out;
    } finally {
      setRunning(false);
      if (tab === 'logs') loadLogs();
    }
  };

  const runPlayground = () => apiCall(method, path, body || undefined);

  // A poll keeps firing requests, so it must disable the other buttons too.
  const busy = running || polling;

  const runFetcher = async (action: string) => {
    setFetchResult({ action, loading: true });
    let out;
    switch (action) {
      case 'domains':
        out = await apiCall('GET', '/domains');
        break;
      case 'me':
        out = await apiCall('GET', '/me');
        break;
      case 'random':
        out = await apiCall('GET', fetchDomain ? `/random-address?domain=${encodeURIComponent(fetchDomain)}` : '/random-address');
        if (out && 'data' in out && out.data?.email) setFetchAddress(out.data.email);
        break;
      case 'inboxes':
        out = await apiCall('GET', '/inboxes');
        break;
      case 'create':
        if (!fetchDomain) {
          out = { error: 'domain required' };
          break;
        }
        out = await apiCall('POST', '/inbox', JSON.stringify({
          domain: fetchDomain,
          username: fetchUsername || undefined,
          days: 0,
        }));
        if (out && 'data' in out && out.data?.inbox?.email) setFetchAddress(out.data.inbox.email);
        break;
      case 'read':
        if (!fetchAddress) { out = { error: 'inbox address required' }; break; }
        out = await apiCall('GET', `/inbox/${encodeURIComponent(fetchAddress)}`);
        // Remember the newest message id so "Get message" works with one click
        if (out && 'data' in out && out.data?.messages?.[0]?.id) {
          setFetchMessageId(out.data.messages[0].id);
        }
        break;
      case 'verify':
        if (!fetchAddress) { out = { error: 'inbox address required' }; break; }
        out = await apiCall('GET', `/inbox/${encodeURIComponent(fetchAddress)}/verification?provider=${fetchProvider}`);
        break;
      case 'bulk': {
        if (!fetchDomain) { out = { error: 'domain required' }; break; }
        const count = parseInt(fetchCount, 10);
        if (!Number.isFinite(count) || count < 1) { out = { error: 'count must be a positive number' }; break; }
        out = await apiCall('POST', '/inbox/bulk', JSON.stringify({
          domain: fetchDomain,
          count,
          prefix: fetchUsername || undefined,
          days: 0,
        }));
        if (out && 'data' in out && out.data?.addresses?.length) {
          setFetchAddress(out.data.addresses[0]);
        }
        break;
      }
      case 'latest':
        if (!fetchAddress) { out = { error: 'inbox address required' }; break; }
        out = await apiCall('GET', `/emails/latest?email=${encodeURIComponent(fetchAddress)}`);
        break;
      case 'since': {
        if (!fetchAddress) { out = { error: 'inbox address required' }; break; }
        // Only mail from the last 5 minutes — the usual "did it arrive yet?" check
        const since = Math.floor(Date.now() / 1000) - 300;
        out = await apiCall('GET', `/inbox/${encodeURIComponent(fetchAddress)}?since=${since}`);
        break;
      }
      case 'message':
        if (!fetchMessageId) { out = { error: 'message id required — run "Read inbox" first' }; break; }
        out = await apiCall('GET', `/message/${encodeURIComponent(fetchMessageId)}`);
        break;
      case 'reactivate':
        if (!fetchAddress) { out = { error: 'inbox address required' }; break; }
        out = await apiCall('POST', `/inbox/${encodeURIComponent(fetchAddress)}/reactivate`);
        break;
      case 'delete':
        if (!fetchAddress) { out = { error: 'inbox address required' }; break; }
        if (!confirm(`Permanently delete ${fetchAddress} and all its messages?`)) {
          out = { error: 'cancelled' };
          break;
        }
        out = await apiCall('DELETE', `/inbox/${encodeURIComponent(fetchAddress)}`);
        break;
      case 'config':
        out = await apiCall('GET', '/public/config');
        break;
      case 'keylogs':
        out = await apiCall('GET', '/keys/logs?limit=25');
        break;
      default:
        out = { error: 'unknown action' };
    }
    setFetchResult({ action, ...(out || {}) });
  };

  /** Create an inbox and immediately wait for its verification code —
   *  the full signup flow an automation script would run. */
  const runCreateAndWait = async () => {
    if (!fetchDomain) {
      setFetchResult({ action: 'create+wait', error: 'domain required' });
      return;
    }
    const created = await apiCall('POST', '/inbox', JSON.stringify({
      domain: fetchDomain,
      username: fetchUsername || undefined,
      days: 0,
    }));
    const address = created && 'data' in created ? created.data?.inbox?.email : null;
    if (!address) {
      setFetchResult({ action: 'create+wait', step: 'create failed', ...(created || {}) });
      return;
    }
    setFetchAddress(address);
    await pollForVerification(address);
  };

  /** Poll the verification endpoint until a code/link shows up. */
  const pollForVerification = async (addressOverride?: string) => {
    const address = addressOverride || fetchAddress;
    if (!address) {
      setFetchResult({ action: 'poll', error: 'inbox address required' });
      return;
    }
    if (!activeKey) {
      setFetchResult({ action: 'poll', error: 'Select or create an API key first' });
      return;
    }

    pollAbort.current = false;
    setPolling(true);
    setFetchResult({ action: 'poll', address, waiting: true });

    const path = `/inbox/${encodeURIComponent(address)}/verification?provider=${fetchProvider}`;
    try {
      for (let attempt = 1; attempt <= POLL_ATTEMPTS; attempt++) {
        if (pollAbort.current) {
          setPollStatus('Cancelled');
          setFetchResult({ action: 'poll', address, cancelled: true, attempts: attempt - 1 });
          return;
        }
        setPollStatus(`Waiting for mail — attempt ${attempt}/${POLL_ATTEMPTS}`);

        const out = await rawCall('GET', path);
        const found = 'data' in out && out.ok && (out.data?.otp || out.data?.link);
        if (found) {
          setPollStatus(`Found after ${attempt} attempt${attempt === 1 ? '' : 's'}`);
          setFetchResult({ action: 'poll', address, attempts: attempt, ...out });
          setResponse(out);
          return;
        }
        // 404 just means "nothing yet"; anything else is a real failure.
        if ('error' in out || (out.status !== 404 && !out.ok)) {
          setPollStatus('Stopped on error');
          setFetchResult({ action: 'poll', address, attempts: attempt, ...out });
          return;
        }
        await sleep(POLL_INTERVAL_MS);
      }
      setPollStatus('Timed out');
      setFetchResult({
        action: 'poll',
        address,
        timedOut: true,
        attempts: POLL_ATTEMPTS,
        note: `No verification mail after ${(POLL_ATTEMPTS * POLL_INTERVAL_MS) / 1000}s`,
      });
    } finally {
      setPolling(false);
      if (tab === 'logs') loadLogs();
    }
  };

  const TABS: { id: ConsoleTab; label: string; icon: React.ReactNode }[] = [
    { id: 'keys', label: 'API Keys', icon: <Key size={15} /> },
    { id: 'playground', label: 'Playground', icon: <Terminal size={15} /> },
    { id: 'logs', label: 'Call logs', icon: <ScrollText size={15} /> },
    { id: 'fetcher', label: 'Fetcher', icon: <Zap size={15} /> },
  ];

  return (
    <div className="api-console-page">
      <header className="api-console-head">
        <div>
          <p className="api-kicker">Developers · API Console</p>
          <h1>Keys, calls &amp; testing</h1>
          <p className="api-lead">Generate keys, send test requests, view call history, and run fetchers.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onNavigateDocs}>
          <BookOpen size={14} /> Full API docs
        </button>
      </header>

      <div className="api-console-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`api-console-tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {tab === 'keys' && (
        <div className="api-console-panel panel-3d">
          <div className="api-key-form">
            <input
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Key name (e.g. discord-bot)"
              className="admin-input"
            />
            <button type="button" className="btn btn-primary nav-admin-btn" onClick={handleGenerate} disabled={generating}>
              {generating ? <Loader className="animate-spin" size={14} /> : <Key size={14} />}
              Generate key
            </button>
          </div>

          {newKey && (
            <div className="api-new-key panel-3d">
              <p><strong>New key — copy now</strong> (shown once):</p>
              <code>{newKey}</code>
              <button type="button" onClick={() => copy(newKey, 'new')}>
                {copied === 'new' ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          )}

          <ul className="api-key-list">
            {apiKeys.map((k) => (
              <li key={k.id} className="panel-3d">
                <div className="api-key-row-main">
                  {editingId === k.id ? (
                    <div className="admin-inline-edit">
                      <input className="admin-input" value={editName} onChange={(e) => setEditName(e.target.value)} />
                      <button type="button" className="btn btn-primary" style={{ height: '32px' }} onClick={() => saveRename(k.id)}>Save</button>
                      <button type="button" className="btn btn-secondary" style={{ height: '32px' }} onClick={() => setEditingId(null)}>Cancel</button>
                    </div>
                  ) : (
                    <>
                      <strong>{k.name}</strong>
                      <code>{maskKey(k.key_hash)}</code>
                      <small>{k.usage ?? 0} API calls · {new Date(k.created_at).toLocaleDateString()}</small>
                    </>
                  )}
                </div>
                <div className="api-key-row-actions">
                  <button type="button" className="admin-icon-btn" title="Rename" onClick={() => { setEditingId(k.id); setEditName(k.name); }}>
                    <Pencil size={14} />
                  </button>
                  <button type="button" className="admin-icon-btn" title="Copy" onClick={() => copyKey(k)}>
                    {copied === k.id ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                  {copyBlocked === k.id && (
                    <small style={{ color: '#f87171', marginLeft: 4 }}>Shown once at creation</small>
                  )}
                  <button type="button" onClick={() => onRevokeKey(k.id)} aria-label="Revoke">
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
            {apiKeys.length === 0 && !newKey && <li className="api-empty">No keys yet — generate one above</li>}
          </ul>
        </div>
      )}

      {tab === 'playground' && (
        <div className="api-console-panel panel-3d">
          <div className="api-playground-bar">
            <select className="admin-select" value={selectedKeyId} onChange={(e) => { setSelectedKeyId(e.target.value); setNewKey(null); }} style={{ minWidth: '160px' }}>
              {newKey && <option value="">New key (session)</option>}
              {apiKeys.map((k) => (
                <option key={k.id} value={k.id}>{k.name}</option>
              ))}
            </select>
            <select className="admin-select" value={method} onChange={(e) => setMethod(e.target.value)} style={{ width: '100px' }}>
              {['GET', 'POST', 'PATCH', 'DELETE'].map((m) => <option key={m}>{m}</option>)}
            </select>
            <input
              className="admin-input"
              style={{ flex: 1 }}
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="/random-address"
            />
            <button type="button" className="btn btn-primary" onClick={runPlayground} disabled={running}>
              {running ? <Loader className="animate-spin" size={14} /> : <Play size={14} />} Send
            </button>
          </div>
          {method !== 'GET' && (
            <textarea
              className="api-playground-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder='{"domain":"yourdomain.com","days":0}'
              rows={4}
            />
          )}
          <p className="api-note">Base: <code>{base}</code> · Header: <code>x-api-key</code></p>
          {response && (
            <pre className="admin-code-block">{JSON.stringify(response, null, 2)}</pre>
          )}
        </div>
      )}

      {tab === 'logs' && (
        <div className="api-console-panel panel-3d">
          <div className="admin-tab-head">
            <h3>Recent API calls (via x-api-key)</h3>
            <button type="button" className="btn btn-secondary" onClick={loadLogs} disabled={logsLoading}>
              {logsLoading ? <Loader className="animate-spin" size={14} /> : <RefreshCw size={14} />} Refresh
            </button>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>{['Time', 'Method', 'Path', 'Query'].map((h) => <th key={h}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td><code style={{ fontSize: '0.75rem' }}>{new Date(log.created_at).toLocaleString()}</code></td>
                    <td><span className="admin-log-tag">{log.method}</span></td>
                    <td><code>{log.path}</code></td>
                    <td style={{ fontSize: '0.78rem', color: '#9ca3af' }}>{log.query || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {logs.length === 0 && !logsLoading && <p className="api-empty" style={{ padding: '24px' }}>No API calls logged yet</p>}
          </div>
        </div>
      )}

      {tab === 'fetcher' && (
        <div className="api-console-panel panel-3d">
          <p style={{ color: '#9ca3af', fontSize: '0.88rem', marginBottom: '12px' }}>
            Quick probes using your selected API key. Same as the automation endpoints — no curl needed.
          </p>

          <p className="api-fetcher-label">Account &amp; server</p>
          <div className="admin-probe-row">
            {[
              { id: 'domains', label: 'domains' },
              { id: 'me', label: 'me' },
              { id: 'random', label: 'random address' },
              { id: 'inboxes', label: 'my inboxes' },
              { id: 'config', label: 'server config' },
              { id: 'keylogs', label: 'key logs' },
            ].map((a) => (
              <button key={a.id} type="button" className="btn btn-secondary" disabled={busy} onClick={() => runFetcher(a.id)}>
                {a.label}
              </button>
            ))}
          </div>

          <hr className="admin-divider" />

          <p className="api-fetcher-label">Create inboxes</p>
          <div className="admin-probe-inputs">
            <input className="admin-input" placeholder="domain" value={fetchDomain} onChange={(e) => setFetchDomain(e.target.value)} />
            <input className="admin-input" placeholder="username / prefix (optional)" value={fetchUsername} onChange={(e) => setFetchUsername(e.target.value)} />
            <input
              className="admin-input"
              style={{ width: '90px' }}
              type="number"
              min={1}
              placeholder="count"
              value={fetchCount}
              onChange={(e) => setFetchCount(e.target.value)}
            />
            <button type="button" className="btn btn-primary" disabled={busy || !fetchDomain} onClick={() => runFetcher('create')}>
              <Inbox size={14} /> Create inbox
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy || !fetchDomain} onClick={() => runFetcher('bulk')}>
              <Layers size={14} /> Bulk create
            </button>
            <button type="button" className="btn btn-glow" disabled={busy || !fetchDomain} onClick={runCreateAndWait}>
              <Zap size={14} /> Create &amp; wait for OTP
            </button>
          </div>

          <hr className="admin-divider" />

          <p className="api-fetcher-label">Read an inbox</p>
          <div className="admin-probe-inputs">
            <input className="admin-input" style={{ flex: 1, minWidth: '220px' }} placeholder="inbox@yourdomain.com" value={fetchAddress} onChange={(e) => setFetchAddress(e.target.value)} />
            <select className="admin-select" value={fetchProvider} onChange={(e) => setFetchProvider(e.target.value)}>
              <option value="any">any</option>
              <option value="otp">otp</option>
              <option value="discord">discord</option>
            </select>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runFetcher('read')}>Read inbox</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runFetcher('latest')}>Latest email</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runFetcher('since')}>New in last 5 min</button>
            <button type="button" className="btn btn-glow" disabled={busy} onClick={() => runFetcher('verify')}>Get OTP / link</button>
          </div>

          <div className="admin-probe-inputs" style={{ marginTop: '10px' }}>
            {polling ? (
              <button type="button" className="btn btn-secondary" onClick={() => { pollAbort.current = true; }}>
                <X size={14} /> Cancel wait
              </button>
            ) : (
              <button type="button" className="btn btn-primary" disabled={busy || !fetchAddress} onClick={() => pollForVerification()}>
                <Timer size={14} /> Wait for OTP (up to {(POLL_ATTEMPTS * POLL_INTERVAL_MS) / 1000}s)
              </button>
            )}
            <button type="button" className="btn btn-secondary" disabled={busy || !fetchAddress} onClick={() => runFetcher('reactivate')}>
              <RotateCw size={14} /> Reactivate
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy || !fetchAddress} onClick={() => runFetcher('delete')}>
              <Trash2 size={14} /> Delete inbox
            </button>
          </div>

          <div className="admin-probe-inputs" style={{ marginTop: '10px' }}>
            <input
              className="admin-input"
              style={{ flex: 1, minWidth: '220px' }}
              placeholder="message id (auto-filled by Read inbox)"
              value={fetchMessageId}
              onChange={(e) => setFetchMessageId(e.target.value)}
            />
            <button type="button" className="btn btn-secondary" disabled={busy || !fetchMessageId} onClick={() => runFetcher('message')}>
              Get message
            </button>
          </div>

          {(polling || pollStatus) && (
            <p className="api-note" style={{ marginTop: '12px' }}>
              {polling && <Loader className="animate-spin" size={13} style={{ verticalAlign: 'middle', marginRight: '6px' }} />}
              {pollStatus}
            </p>
          )}

          {fetchResult && (
            <pre className="admin-code-block">{JSON.stringify(fetchResult, null, 2)}</pre>
          )}
        </div>
      )}
    </div>
  );
};
