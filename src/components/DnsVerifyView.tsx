import React, { useState } from 'react';
import { ArrowLeft, SearchCode, Copy, Check, Loader } from 'lucide-react';
import { isDomainVerified } from '../lib/domain';

interface CustomDomain {
  id: string;
  domain_name: string;
  is_verified: number | boolean;
  txt_verification_token: string;
  created_at: string;
}

interface DnsVerifyViewProps {
  domain: CustomDomain | null;
  onBack: () => void;
  onVerifyDns: (id: string) => Promise<any>;
  serverIp?: string;
  /** Platform shared MX host from admin settings (optional) */
  mailMxHost?: string;
  platformName?: string;
}

function CopyCell({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      onClick={() => {
        navigator.clipboard.writeText(value);
        setOk(true);
        setTimeout(() => setOk(false), 1200);
      }}
      style={{
        background: 'transparent',
        border: 'none',
        color: ok ? '#4ade80' : '#94a3b8',
        cursor: 'pointer',
        padding: '2px 4px',
        display: 'inline-flex',
        verticalAlign: 'middle',
      }}
    >
      {ok ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

export const DnsVerifyView: React.FC<DnsVerifyViewProps> = ({
  domain,
  onBack,
  onVerifyDns,
  serverIp = '',
  mailMxHost = '',
  platformName = 'SHOPAYMAIL',
}) => {
  const [checking, setChecking] = useState(false);
  const [verified, setVerified] = useState(false);
  const [lastCheck, setLastCheck] = useState<any>(null);

  if (!domain) {
    return (
      <div id="view-dns-verify" className="view-panel panel-3d" style={{ width: '100%', textAlign: 'center', padding: '48px 24px' }}>
        <p style={{ color: 'var(--text-secondary)', marginBottom: 20 }}>
          No domain selected. Open a domain from the Domains page, or use a direct link with <code>?id=DOMAIN_ID</code>.
        </p>
        <button className="btn btn-primary" onClick={onBack}>Go to Domains</button>
      </div>
    );
  }

  const name = domain.domain_name.replace(/\.$/, '').toLowerCase();
  const perDomainMx = `mx.${name}`;
  const platformMx = mailMxHost.replace(/\.$/, '').toLowerCase();
  const mxHost = perDomainMx;
  const ip = serverIp || 'YOUR_VPS_IP';
  const token = domain.txt_verification_token;
  const isVerified = verified || isDomainVerified(domain.is_verified);

  const records = [
    {
      type: 'A',
      name: 'mx',
      value: ip,
      hint: `Creates ${mxHost} → your VPS. Proxy: DNS only (grey cloud).`,
    },
    {
      type: 'MX',
      name: '@',
      value: mxHost,
      hint: `Priority 10. Mail for this domain goes to ${mxHost}.`,
    },
    {
      type: 'TXT',
      name: '@',
      value: token,
      hint: 'Ownership proof (exact match required). Separate from SPF.',
    },
  ];

  const handleCheck = async () => {
    setChecking(true);
    try {
      const res = await onVerifyDns(domain.id);
      setLastCheck(res);
      if (res.is_verified) setVerified(true);
    } catch {
      // toast global
    } finally {
      setChecking(false);
    }
  };

  return (
    <div id="view-dns-verify" className="view-panel panel-3d" style={{ width: '100%' }}>
      <div className="panel-back" onClick={onBack}>
        <ArrowLeft style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 4 }} /> Back to Domains
      </div>

      <div className="dns-smooth-head">
        <div className="dns-smooth-title-row">
          <h3 className="dns-smooth-domain">{name}</h3>
          <span className="dns-smooth-tag">{platformName}</span>
          <span className={`dns-smooth-status ${isVerified ? 'ok' : 'pending'}`}>
            {isVerified ? 'VERIFIED' : 'PENDING'}
          </span>
        </div>
        <p className="dns-smooth-sub">
          Add these records in Cloudflare for <strong>{name}</strong> only, then Re-check:
        </p>
      </div>

      {!serverIp && (
        <p className="dns-smooth-warn">
          VPS IP missing — set it in Admin → Settings → VPS public IP.
        </p>
      )}

      {platformMx && platformMx !== perDomainMx && (
        <p className="dns-smooth-note" style={{ marginBottom: 12 }}>
          Platform shared MX host is <code>{platformMx}</code>. Per-domain setup uses <code>{perDomainMx}</code> (recommended).
        </p>
      )}

      <div className="dns-smooth-table-wrap">
        <table className="dns-smooth-table">
          <thead>
            <tr>
              <th>Type</th>
              <th>Name</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={`${r.type}-${r.name}`}>
                <td><span className="dns-smooth-type">{r.type}</span></td>
                <td>
                  <code>{r.name}</code>
                  <CopyCell value={r.name} />
                </td>
                <td>
                  <code>{r.value}</code>
                  <CopyCell value={r.value} />
                  {r.type === 'MX' && (
                    <div className="dns-smooth-hint">Priority: <code>10</code></div>
                  )}
                  {r.hint && <div className="dns-smooth-hint">{r.hint}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="dns-smooth-actions">
        <button className="btn btn-primary" onClick={handleCheck} disabled={checking}>
          {checking ? (
            <><Loader className="animate-spin" size={16} /> Checking…</>
          ) : (
            <><SearchCode size={16} /> Re-check</>
          )}
        </button>
        {lastCheck && !isVerified && (
          <span className="dns-smooth-fail">
            {!lastCheck.txt_token_found && 'Ownership TXT missing. '}
            {!lastCheck.mx_valid && 'MX not pointing to expected host. '}
            Wait 1–5 min after DNS changes.
          </span>
        )}
        {isVerified && (
          <span className="dns-smooth-ok-msg">Domain verified. You can create mailboxes.</span>
        )}
      </div>

      <div className="dns-smooth-note">
        All records go in the <strong>{name}</strong> DNS zone only.
        Verification requires both the ownership TXT token and MX pointing to <code>{mxHost}</code>
        {platformMx && platformMx !== perDomainMx ? ` (or platform host ${platformMx})` : ''}.
      </div>
    </div>
  );
};
