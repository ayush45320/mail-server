import React from 'react';
import {
  Crown, Inbox, KeyRound, Tag, Globe, Users, Shield,
  UserCheck, LogOut, Edit, RefreshCw, MailPlus, BookOpen, Key,
} from 'lucide-react';

interface DashboardProps {
  onNavigate: (path: string) => void;
  token: string | null;
  userEmail: string | null;
  userPlan?: string | null;
  unreadCount: number;
  activeView: string;
  onLogout: () => void;
  onComposeClick: () => void;
  onNewMailbox?: () => void;
  onRefresh?: () => void;
  children: React.ReactNode;
}

export const Dashboard: React.FC<DashboardProps> = ({
  onNavigate,
  token,
  userEmail,
  userPlan,
  unreadCount,
  activeView,
  onLogout,
  onComposeClick,
  onNewMailbox,
  onRefresh,
  children,
}) => {
  const planLabel =
    userPlan === 'admin' ? 'Administrator' :
    userPlan === 'pro' || userPlan === 'paid' ? 'Pro Account' :
    userEmail ? 'Free Account' : '';

  const isAdmin = userPlan === 'admin' || userEmail === 'admin@admin.com';

  const viewMeta: Record<string, { title: string; subtitle: string }> = {
    webmail: { title: 'Inbox', subtitle: 'Temporary & permanent mailboxes' },
    'mail-login': { title: 'Mail Login', subtitle: 'Sign in to a password-protected mailbox' },
    pricing: { title: 'Pricing', subtitle: 'Plans and limits' },
    domains: { title: 'Custom Domains', subtitle: 'Add and verify your domains' },
    'dns-verify': { title: 'DNS Verification', subtitle: 'Confirm ownership via TXT record' },
    mailboxes: { title: 'Mailboxes', subtitle: 'Manage business mailbox accounts' },
    api: { title: 'API Console', subtitle: 'Keys, playground, logs & fetcher' },
    'api-docs': { title: 'API Documentation', subtitle: 'Full REST reference — one page' },
    admin: { title: 'Admin', subtitle: 'Server console' },
  };

  const meta = viewMeta[activeView] || viewMeta.webmail;

  return (
    <section id="app-dashboard" className="view-section">
      <aside className="sidebar panel-3d">
        <div className="sidebar-header" onClick={() => onNavigate('/en')}>
          <Crown className="icon-accent" size={18} />
          <span>SHOPAY<span className="text-gradient">MAIL</span></span>
        </div>

        <nav className="navigation-menu">
          <div>
            <div className="menu-label">Mail</div>
            <ul className="folder-list">
              <li className={activeView === 'webmail' ? 'active' : ''} onClick={() => onNavigate('/en')}>
                <a href="#" onClick={(e) => e.preventDefault()}>
                  <Inbox /> Inbox
                  {unreadCount > 0 && (
                    <span className={`badge badge-pill ${unreadCount > 0 ? 'pulse-badge' : ''}`}>
                      {unreadCount}
                    </span>
                  )}
                </a>
              </li>
              <li className={activeView === 'mail-login' ? 'active' : ''} onClick={() => onNavigate('/en/mail-login')}>
                <a href="#" onClick={(e) => e.preventDefault()}>
                  <KeyRound /> Mail Login
                </a>
              </li>
              <li className={activeView === 'pricing' ? 'active' : ''} onClick={() => onNavigate('/en/pricing')}>
                <a href="#" onClick={(e) => e.preventDefault()}>
                  <Tag /> Pricing
                </a>
              </li>
            </ul>
          </div>

          {token && (
            <div id="sidebar-pro-section">
              <div className="menu-label">Workspace</div>
              <ul className="folder-list">
                <li className={activeView === 'domains' ? 'active' : ''} onClick={() => onNavigate('/en/domains')}>
                  <a href="#" onClick={(e) => e.preventDefault()}>
                    <Globe /> Domains
                  </a>
                </li>
                <li className={activeView === 'mailboxes' ? 'active' : ''} onClick={() => onNavigate('/en/mailboxes')}>
                  <a href="#" onClick={(e) => e.preventDefault()}>
                    <Users /> Mailboxes
                  </a>
                </li>
                <li className={activeView === 'api' ? 'active' : ''} onClick={() => onNavigate('/en/api')}>
                  <a href="#" onClick={(e) => e.preventDefault()}>
                    <Key /> API Console
                  </a>
                </li>
                <li className={activeView === 'api-docs' ? 'active' : ''} onClick={() => onNavigate('/en/api-docs')}>
                  <a href="#" onClick={(e) => e.preventDefault()}>
                    <BookOpen /> API Docs
                  </a>
                </li>
                {isAdmin && (
                  <li className={activeView === 'admin' ? 'active' : ''} onClick={() => onNavigate('/en/admin')}>
                    <a href="#" onClick={(e) => e.preventDefault()}>
                      <Shield /> Admin
                    </a>
                  </li>
                )}
              </ul>
            </div>
          )}
        </nav>

        <div className="sidebar-footer">
          {token && userEmail ? (
            <div className="profile-card">
              <div className="profile-avatar">
                <UserCheck size={16} />
              </div>
              <div className="profile-info">
                <div className="profile-name" title={userEmail}>{userEmail}</div>
                <div className="profile-plan">{planLabel}</div>
              </div>
              <button type="button" className="btn-icon" title="Logout" onClick={onLogout}>
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-secondary w-full" style={{ fontSize: '0.82rem' }} onClick={() => onNavigate('/login')}>
              Sign in
            </button>
          )}
        </div>
      </aside>

      <main className="main-content panel-3d">
        <header className="content-header">
          <div className="header-left">
            <h2 id="view-title">{meta.title}</h2>
            <p className="header-subtitle">{meta.subtitle}</p>
          </div>
          <div className="header-right">
            {activeView === 'webmail' && unreadCount > 0 && (
              <span className="dash-header-stat">
                <strong>{unreadCount}</strong> unread
              </span>
            )}
            {activeView === 'webmail' && onRefresh && (
              <button type="button" className="btn btn-secondary" onClick={onRefresh} style={{ height: '34px', fontSize: '0.82rem' }}>
                <RefreshCw size={14} /> Refresh
              </button>
            )}
            {(activeView === 'webmail' || activeView === 'mailboxes') && (
              <button type="button" className="btn btn-primary nav-admin-btn" onClick={onComposeClick} style={{ height: '34px', fontSize: '0.82rem' }}>
                <Edit size={14} /> Compose
              </button>
            )}
            {activeView === 'mailboxes' && onNewMailbox && (
              <button type="button" className="btn btn-secondary" onClick={onNewMailbox} style={{ height: '34px', fontSize: '0.82rem' }}>
                <MailPlus size={14} /> New mailbox
              </button>
            )}
          </div>
        </header>

        <div className="panes-container">
          {children}
        </div>
      </main>
    </section>
  );
};
