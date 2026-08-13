import React, { useState } from 'react';
import { Plus, Globe, CheckCircle, AlertCircle, Trash2, Users, Lock } from 'lucide-react';
import { isDomainVerified } from '../lib/domain';

interface CustomDomain {
  id: string;
  domain_name: string;
  is_verified: number | boolean;
  txt_verification_token: string;
  created_at: string;
  is_public?: boolean | number;
}

interface DomainsViewProps {
  domains: CustomDomain[];
  onAddDomain: (domainName: string, isPublic?: boolean) => Promise<void>;
  onUpdateVisibility: (id: string, isPublic: boolean) => Promise<void>;
  onRemoveDomain: (id: string) => Promise<void>;
  onOpenDnsGuide: (domain: CustomDomain) => void;
}

export const DomainsView: React.FC<DomainsViewProps> = ({
  domains,
  onAddDomain,
  onUpdateVisibility,
  onRemoveDomain,
  onOpenDnsGuide
}) => {
  const [showDrawer, setShowDrawer] = useState(false);
  const [newDomain, setNewDomain] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [loading, setLoading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    setLoading(true);
    try {
      await onAddDomain(newDomain.trim(), isPublic);
      setNewDomain('');
      setIsPublic(false);
      setShowDrawer(false);
    } catch (err) {
      // Handled globally
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePublic = async (d: CustomDomain) => {
    const isPub = d.is_public === true || (d.is_public as number) === 1;
    if (!isPub && !isDomainVerified(d.is_verified)) {
      return;
    }
    const next = !isPub;
    const msg = next
      ? `Make ${d.domain_name} public? Anyone can create temp mailboxes on this domain via API/webmail.`
      : `Make ${d.domain_name} private? Only you can create mailboxes on it.`;
    if (!confirm(msg)) return;

    setTogglingId(d.id);
    try {
      await onUpdateVisibility(d.id, next);
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div id="view-domains" className="view-panel panel-3d" style={{ width: '100%' }}>
      <div className="panel-header">
        <h3>Custom Domains Registry</h3>
        <button className="btn btn-primary nav-admin-btn" onClick={() => setShowDrawer(true)}>
          <Plus /> Add Domain
        </button>
      </div>

      {/* Add Domain drawer */}
      {showDrawer && (
        <div id="add-domain-drawer" className="drawer glass">
          <h4>Add New Custom Domain</h4>
          <p className="drawer-desc">Insert your registered domain name. We will generate an ownership TXT verification token.</p>
          <form onSubmit={handleSubmit} className="form-row" style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
            <div style={{ display: 'flex', gap: '12px', width: '100%', flexWrap: 'wrap' }}>
              <input
                type="text"
                placeholder="mybusiness.com"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                required
                disabled={loading}
                style={{ flex: '2 1 200px' }}
              />
              <select
                value={isPublic ? 'public' : 'private'}
                onChange={(e) => setIsPublic(e.target.value === 'public')}
                disabled={loading}
                style={{
                  flex: '1 1 150px',
                  padding: '10px 14px',
                  borderRadius: '6px',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  background: 'rgba(255, 255, 255, 0.05)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  outline: 'none'
                }}
              >
                <option value="private" style={{ background: '#1e1b4b', color: '#fff' }}>Private (Only Me)</option>
                <option value="public" style={{ background: '#1e1b4b', color: '#fff' }}>Public (Everyone)</option>
              </select>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="submit" className="btn btn-primary nav-admin-btn" disabled={loading} style={{ padding: '0 20px', height: '38px' }}>
                {loading ? 'Adding...' : 'Add Domain'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setShowDrawer(false)} style={{ padding: '0 20px', height: '38px' }}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="domain-grid-container" id="domains-list-grid">
        {domains.length === 0 ? (
          <div className="empty-state" style={{ gridColumn: '1/-1' }}>
            <Globe />
            <p>No custom domains linked yet. Add a domain to secure your custom accounts.</p>
          </div>
        ) : (
          domains.map((d) => {
            const isVerified = isDomainVerified(d.is_verified);
            const isPub = d.is_public === true || (d.is_public as any) === 1;
            return (
              <div key={d.id} className="domain-card glass">
                <div className="domain-card-header">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <h4 style={{ margin: 0 }}>{d.domain_name}</h4>
                    <span className={`badge ${isPub ? 'bg-violet' : 'bg-slate'}`} style={{ width: 'fit-content', fontSize: '0.65rem', padding: '2px 8px' }}>
                      {isPub ? 'Public Shared' : 'Private Domain'}
                    </span>
                  </div>
                  {isVerified ? (
                    <span className="badge bg-emerald" style={{ alignSelf: 'flex-start' }}>
                      <CheckCircle style={{ width: '12px' }} /> Active
                    </span>
                  ) : (
                    <span className="badge bg-rose" style={{ alignSelf: 'flex-start' }}>
                      <AlertCircle style={{ width: '12px' }} /> Pending Verify
                    </span>
                  )}
                </div>
                <div className="domain-card-body">
                  <div>Added: {new Date(d.created_at).toLocaleDateString()}</div>
                  <div className="font-sm text-gradient">Token: {d.txt_verification_token}</div>
                </div>
                <div className="domain-card-actions" style={{ flexWrap: 'wrap', gap: '8px' }}>
                  <button className="btn btn-secondary btn-sm" onClick={() => onOpenDnsGuide(d)}>
                    DNS Guide
                  </button>
                  {isVerified && (
                    <button
                      type="button"
                      className={`btn btn-sm ${isPub ? 'btn-secondary' : 'btn-primary'}`}
                      disabled={togglingId === d.id}
                      onClick={() => handleTogglePublic(d)}
                      title={isPub ? 'Only you can use this domain' : 'Allow public temp mail on this domain'}
                    >
                      {isPub ? (
                        <><Lock style={{ width: 14, height: 14 }} /> Make Private</>
                      ) : (
                        <><Users style={{ width: 14, height: 14 }} /> Make Public</>
                      )}
                    </button>
                  )}
                  {!isVerified && !isPub && (
                    <span className="badge bg-slate" style={{ fontSize: '0.65rem' }}>
                      Verify DNS to enable public
                    </span>
                  )}
                  <button
                    className="btn btn-secondary btn-sm text-red"
                    title="Remove"
                    onClick={() => onRemoveDomain(d.id)}
                  >
                    <Trash2 style={{ width: '14px', height: '14px' }} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
