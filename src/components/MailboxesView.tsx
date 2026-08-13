import React, { useMemo, useState } from 'react';
import { Plus, Trash2, KeyRound, ShieldCheck, ShieldAlert, X, ChevronLeft, ChevronRight } from 'lucide-react';

interface MailboxAccount {
  id: string;
  email_address: string;
  mailbox_name: string;
  owner_id: string;
  created_at: string;
  password_hash?: string;
  expires_at?: string | null;
}

interface MailboxesViewProps {
  mailboxes: MailboxAccount[];
  onCreateClick: () => void;
  onOpenWebmail: (email: string) => void;
  onDeleteMailbox: (id: string) => Promise<void>;
  onResetPassword: (id: string, newPass: string) => Promise<void>;
}

export const MailboxesView: React.FC<MailboxesViewProps> = ({
  mailboxes,
  onCreateClick,
  onOpenWebmail,
  onDeleteMailbox,
  onResetPassword
}) => {
  const [selectedMbox, setSelectedMbox] = useState<MailboxAccount | null>(null);
  const [newPass, setNewPass] = useState('');
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;
  const pages = Math.max(1, Math.ceil(mailboxes.length / PAGE_SIZE));
  const pageSafe = Math.min(page, pages);
  const pageItems = useMemo(() => {
    const start = (pageSafe - 1) * PAGE_SIZE;
    return mailboxes.slice(start, start + PAGE_SIZE);
  }, [mailboxes, pageSafe]);

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMbox || !newPass.trim()) return;
    setLoading(true);
    try {
      await onResetPassword(selectedMbox.id, newPass.trim());
      setNewPass('');
      setSelectedMbox(null);
    } catch (err) {
      // Handled globally
    } finally {
      setLoading(false);
    }
  };

  return (
    <div id="view-mailboxes" className="view-panel panel-3d" style={{ width: '100%' }}>
      <div className="panel-header">
        <h3>Mailbox Accounts Manager</h3>
        <button className="btn btn-primary nav-admin-btn" onClick={onCreateClick}>
          <Plus /> Create Mailbox
        </button>
      </div>

      <div className="table-container glass">
        <table>
          <thead>
            <tr>
              <th>Mailbox Email</th>
              <th>Username</th>
              <th>Password Protection</th>
              <th>Status</th>
              <th>Type</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="mailboxes-table-body">
            {mailboxes.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center text-muted" style={{ padding: '20px' }}>
                  No business mailboxes created yet. Click "Create Mailbox".
                </td>
              </tr>
            ) : (
              pageItems.map((mbox) => {
                const hasPassword = !!mbox.password_hash;
                const isExpired = mbox.expires_at
                  ? new Date(mbox.expires_at).getTime() < Date.now()
                  : false;
                const statusLabel = isExpired ? 'Expired' : 'Active';
                const statusClass = isExpired ? 'bg-orange' : 'bg-emerald';
                const typeLabel = mbox.expires_at ? 'Temporary' : 'Permanent';

                return (
                  <tr key={mbox.id}>
                    <td>
                      <strong>{mbox.email_address}</strong>
                    </td>
                    <td>
                      <code>{mbox.mailbox_name}</code>
                    </td>
                    <td>
                      {hasPassword ? (
                        <span className="badge bg-violet" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <ShieldCheck style={{ width: '12px', height: '12px' }} /> Password Secured
                        </span>
                      ) : (
                        <span className="badge bg-slate" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <ShieldAlert style={{ width: '12px', height: '12px' }} /> Open Access
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${statusClass}`}>{statusLabel}</span>
                    </td>
                    <td>
                      <span className="badge bg-blue" style={{ fontSize: '0.75rem' }}>{typeLabel}</span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => onOpenWebmail(mbox.email_address)}
                        >
                          Webmail
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          title="Change password"
                          onClick={() => setSelectedMbox(mbox)}
                        >
                          <KeyRound style={{ width: '14px', height: '14px' }} />
                        </button>
                        <button
                          className="btn-icon text-red"
                          title="Delete"
                          onClick={() => onDeleteMailbox(mbox.id)}
                        >
                          <Trash2 style={{ width: '14px', height: '14px' }} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {mailboxes.length > PAGE_SIZE && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 14 }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={pageSafe <= 1} onClick={() => setPage(pageSafe - 1)}>
            <ChevronLeft size={14} /> Prev
          </button>
          <span className="text-muted" style={{ fontSize: '0.85rem' }}>
            {mailboxes.length} mailboxes · page {pageSafe}/{pages}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={pageSafe >= pages} onClick={() => setPage(pageSafe + 1)}>
            Next <ChevronRight size={14} />
          </button>
        </div>
      )}

      {/* Change Password Modal overlay */}
      {selectedMbox && (
        <div className="modal-overlay" onClick={() => setSelectedMbox(null)}>
          <div className="modal-card glass" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Change Mailbox Password</h3>
              <button className="btn-close" onClick={() => setSelectedMbox(null)}>
                <X />
              </button>
            </div>
            <form onSubmit={handleResetSubmit} className="modal-body">
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                Reset the access password for <strong>{selectedMbox.email_address}</strong>. External IMAP clients will need to re-authenticate.
              </p>
              <div className="form-group" style={{ marginBottom: '18px' }}>
                <label htmlFor="reset-new-password">New Mailbox Password</label>
                <input
                  type="password"
                  id="reset-new-password"
                  placeholder="Enter new password"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  required
                  disabled={loading}
                  autoFocus
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary w-full"
                style={{ height: '40px', fontWeight: 600 }}
                disabled={loading}
              >
                {loading ? 'Resetting...' : 'Update Password Credentials'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
