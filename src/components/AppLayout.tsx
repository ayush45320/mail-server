import React from 'react';
import { useRouter } from 'next/router';
import { isDomainVerified } from '../lib/domain';
import { useMailServer } from '../context/MailServerContext';
import { Dashboard } from './Dashboard';
import { X, Send, User, Info, CheckCircle, AlertTriangle, Loader } from 'lucide-react';

interface LayoutProps {
  children: React.ReactNode;
  activeView: string;
}

export default function AppLayout({ children, activeView }: LayoutProps) {
  const router = useRouter();
  const {
    token,
    hydrated,
    userEmail,
    userPlan,
    emails,
    showComposeModal,
    setShowComposeModal,
    composeFrom,
    setComposeFrom,
    composeTo,
    setComposeTo,
    composeSubject,
    setComposeSubject,
    composeBody,
    setComposeBody,
    composeModeWarning,
    handleComposeSubmit,
    triggerOpenCompose,
    showMailboxModal,
    setShowMailboxModal,
    mboxPrefix,
    setMboxPrefix,
    mboxDomain,
    setMboxDomain,
    mboxPassword,
    setMboxPassword,
    verifiedDomains,
    handleCreateBusinessMailbox,
    handleLogout,
    toasts,
    refreshEmailList,
  } = useMailServer();

  const unreadCount = emails.filter((e) => e.is_read === 0).length;

  if (!hydrated) {
    return (
      <div className="route-loading-screen">
        <Loader size={28} className="route-loading-spin" />
        <span>Loading…</span>
      </div>
    );
  }

  return (
    <>
      <Dashboard
        onNavigate={(path) => router.push(path)}
        token={token}
        userEmail={userEmail}
        userPlan={userPlan}
        unreadCount={unreadCount}
        activeView={activeView}
        onLogout={handleLogout}
        onComposeClick={triggerOpenCompose}
        onNewMailbox={() => setShowMailboxModal(true)}
        onRefresh={activeView === 'webmail' ? refreshEmailList : undefined}
      >
        {children}
      </Dashboard>

      {/* Toast notifications */}
      <div id="toast-container">
        {toasts.map((t) => {
          let IconComp = Info;
          if (t.type === 'success') IconComp = CheckCircle;
          if (t.type === 'error') IconComp = AlertTriangle;
          return (
            <div key={t.id} className={`toast glass ${t.type}`}>
              <IconComp />
              <span>{t.message}</span>
            </div>
          );
        })}
      </div>

      {/* Modal: Create Business Mailbox */}
      {showMailboxModal && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowMailboxModal(false); }}>
          <div className="modal-card glass">
            <div className="modal-header">
              <h3>Create New Business Mailbox</h3>
              <button className="btn-close" onClick={() => setShowMailboxModal(false)}>
                <X />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-row" style={{ display: 'flex', gap: '12px', marginBottom: '18px' }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <label htmlFor="mbox-username">Email Prefix</label>
                  <input
                    type="text"
                    id="mbox-username"
                    placeholder="info"
                    value={mboxPrefix}
                    onChange={(e) => setMboxPrefix(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label htmlFor="mbox-domain-select">Domain</label>
                  <select
                    id="mbox-domain-select"
                    value={mboxDomain}
                    onChange={(e) => setMboxDomain(e.target.value)}
                  >
                    {verifiedDomains
                      .filter((d) => isDomainVerified(d.is_verified))
                      .map((d) => (
                        <option key={d.id} value={d.domain_name}>
                          {d.domain_name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: '22px' }}>
                <label htmlFor="mbox-password">Mailbox Password (for Webmail/IMAP)</label>
                <input
                  type="password"
                  id="mbox-password"
                  placeholder="Enter mailbox password"
                  value={mboxPassword}
                  onChange={(e) => setMboxPassword(e.target.value)}
                />
              </div>
              <button
                className="btn btn-primary w-full"
                style={{ height: '42px', fontWeight: 600 }}
                onClick={handleCreateBusinessMailbox as any}
                disabled={!mboxPassword.trim()}
              >
                Create Mailbox Account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Compose Email */}
      {showComposeModal && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowComposeModal(false); }}>
          <div className="modal-card compose-card glass">
            <div className="modal-header">
              <h3>New Outbound Message</h3>
              <button className="btn-close" onClick={() => setShowComposeModal(false)}>
                <X />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label htmlFor="compose-from">From</label>
                <div className="input-wrapper">
                  <User style={{ position: 'absolute', left: '12px', color: 'var(--text-muted)', width: '16px', height: '16px' }} />
                  <input
                    type="email"
                    id="compose-from"
                    value={composeFrom}
                    onChange={(e) => setComposeFrom(e.target.value)}
                    disabled
                  />
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="compose-to">To Recipient</label>
                <div className="input-wrapper">
                  <User style={{ position: 'absolute', left: '12px', color: 'var(--text-muted)', width: '16px', height: '16px' }} />
                  <input
                    type="email"
                    id="compose-to"
                    placeholder="recipient@external.com"
                    value={composeTo}
                    onChange={(e) => setComposeTo(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="compose-subject">Subject</label>
                <input
                  type="text"
                  id="compose-subject"
                  placeholder="Message subject title"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor="compose-body">Message Content</label>
                <textarea
                  id="compose-body"
                  placeholder="Write your email body here..."
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                />
              </div>
              <div className="compose-footer">
                <span className="status-warning">{composeModeWarning}</span>
                <button
                  className="btn btn-primary"
                  style={{ height: '40px' }}
                  onClick={handleComposeSubmit as any}
                >
                  <Send style={{ width: '16px', height: '16px' }} /> Send Mail
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
