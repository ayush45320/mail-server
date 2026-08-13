import React, { useState, useEffect, useRef } from 'react';
import { downloadAttachment } from '../lib/api';
import { Mail, User, Lock, Crown, RefreshCw, Copy, PlusCircle, Edit3, Search, MailOpen, Trash2, Paperclip, ChevronDown, Zap, ArrowRight } from 'lucide-react';

function sanitizeEmailHtml(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/data:text\/html/gi, '');
}

// Parse a CSS color string ("rgb(a)" / "#hex" / "transparent") into RGBA.
function parseColor(c: string): [number, number, number, number] | null {
  if (!c) return null;
  const s = c.trim().toLowerCase();
  if (s === 'transparent') return [0, 0, 0, 0];
  const rgb = s.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const p = rgb[1].split(',').map((x) => parseFloat(x));
    return [p[0] || 0, p[1] || 0, p[2] || 0, p[3] === undefined ? 1 : p[3]];
  }
  let hex = s.startsWith('#') ? s.slice(1) : '';
  if (hex.length === 3) hex = hex.split('').map((h) => h + h).join('');
  if (hex.length === 6) {
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 1];
  }
  return null;
}

// Relative luminance (0 = black, 1 = white).
function luminance([r, g, b]: [number, number, number, number]): number {
  const chan = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}

function contrastRatio(a: [number, number, number, number], b: [number, number, number, number]): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Walk up the tree to find the first opaque background color behind an element.
function effectiveBg(el: Element | null, win: Window): [number, number, number, number] {
  let node: Element | null = el;
  while (node && node.nodeType === 1) {
    const bg = parseColor(win.getComputedStyle(node).backgroundColor);
    if (bg && bg[3] > 0.1) return bg;
    node = node.parentElement;
  }
  return [255, 255, 255, 1]; // assume white page background
}

// Ensure button-style links (links sitting on a colored background) have a
// readable, contrasting label instead of inheriting a low-contrast color.
function fixButtonLinks(doc: Document): void {
  const win = doc.defaultView;
  if (!win) return;
  doc.querySelectorAll('a').forEach((a) => {
    const bg = effectiveBg(a, win);
    // A "button" has a non-white/near-white background behind it.
    const isButton = contrastRatio(bg, [255, 255, 255, 1]) > 1.15;
    if (!isButton) return;
    const textColor = parseColor(win.getComputedStyle(a).color) || [0, 0, 0, 1];
    if (contrastRatio(textColor, bg) < 3) {
      // Pick black or white text — whichever contrasts better with the button.
      const useWhite = contrastRatio([255, 255, 255, 1], bg) >= contrastRatio([17, 17, 17, 1], bg);
      a.style.setProperty('color', useWhite ? '#ffffff' : '#111111', 'important');
    }
    a.style.setProperty('text-decoration', 'none', 'important');
  });
}

const formatEmailDate = (dateStr: string) => {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  
  const dDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const nowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffTime = nowDate.getTime() - dDate.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  
  if (diffDays <= 0) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } else if (diffDays === 1) {
    return 'Yesterday';
  } else if (diffDays < 7) {
    return d.toLocaleDateString([], { weekday: 'short' });
  } else {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
};

interface WebmailViewProps {
  activeMailbox: any;
  publicDomains: string[];
  emails: any[];
  activeEmail: any;
  onSelectEmail: (id: string) => Promise<void>;
  onDeleteEmail: () => Promise<void>;
  onGenerateMailbox: () => void;
  onCreateMailbox: (username: string, subdomain: string, domain: string, pass: string) => Promise<void>;
  onComposeClick: () => void;
  refreshEmailList: () => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  autoRefresh: boolean;
  setAutoRefresh: (b: boolean) => void;
  onShowCreator: () => void;
  onNavigate: (path: string) => void;
  onCopyEmail?: () => void;
  mailboxPassword?: string;
  authToken?: string | null;
}

export const WebmailView: React.FC<WebmailViewProps> = ({
  activeMailbox,
  publicDomains,
  emails,
  activeEmail,
  onSelectEmail,
  onDeleteEmail,
  onGenerateMailbox,
  onCreateMailbox,
  onComposeClick,
  refreshEmailList,
  searchQuery,
  setSearchQuery,
  autoRefresh,
  setAutoRefresh,
  onShowCreator,
  onNavigate,
  onCopyEmail,
  mailboxPassword = '',
  authToken = null,
}) => {
  // Creator form state
  const [username, setUsername] = useState('mailbox');
  const [subdomain, setSubdomain] = useState('');
  const [domain, setDomain] = useState(publicDomains[0] || '');
  const [password, setPassword] = useState('');


  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (publicDomains.length > 0 && !domain) {
      setDomain(publicDomains[0]);
    }
  }, [publicDomains, domain]);

  // Write email body into iframe after render — safe approach
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    if (!activeEmail) {
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) { doc.open(); doc.write(''); doc.close(); }
      return;
    }

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(`<!DOCTYPE html>
<html>
<head>
<style>
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #334155;
    line-height: 1.6;
    padding: 20px;
    margin: 0;
    background: #fff;
    font-size: 14px;
  }
  /* Only style "plain" text links — button-style links (those with their own
     background) are left alone and fixed up by fixButtonLinks() below. */
  a:not([style*="background"]) { color: #7c3aed; text-decoration: underline; }
  img { max-width: 100%; height: auto; }
  pre { white-space: pre-wrap; word-break: break-word; background: #f8f8f8; padding: 12px; border-radius: 4px; }
</style>
</head>
<body>${sanitizeEmailHtml(activeEmail.body_html || (activeEmail.body_text || '').replace(/\n/g, '<br>') || '<em>No content</em>')}</body>
</html>`);
      doc.close();
      fixButtonLinks(doc);
    }
  }, [activeEmail]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateMailbox(username, subdomain, domain, password);
  };

  const copyEmailAddress = () => {
    if (activeMailbox) {
      navigator.clipboard.writeText(activeMailbox.email_address);
      onCopyEmail?.();
    }
  };

  const formatBytes = (bytes: number, decimals = 2) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  };

  return (
    <div id="view-webmail" className="webmail-container" style={{ width: '100%' }}>
      {/* Centered Premium Mailbox Creator Hero Card */}
      <div id="temp-mailbox-bar" className="mailbox-generator-hero panel-3d">
        {/* Mailbox creation panel */}
        {!activeMailbox ? (
          <div id="mailbox-creator-panel" className="mailbox-panel">
            <div className="hero-title-group" style={{ textAlign: 'left', width: '100%' }}>
              <h3>
                <Mail style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: '6px', color: '#a855f7' }} />{' '}
                Your Temporary Email
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                Create or generate a temporary email address.
              </p>
            </div>

            {/* High fidelity mock layout composer */}
            <form onSubmit={handleCreateSubmit} style={{ width: '100%' }}>
              <div className="address-composer-grid">
                <div className="composer-field-wrapper">
                  <User className="field-icon" />
                  <input
                    type="text"
                    placeholder="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>

                <span className="composer-separator">@</span>

                <div className="composer-field-wrapper">
                  <input
                    type="text"
                    placeholder="subdomain"
                    value={subdomain}
                    onChange={(e) => setSubdomain(e.target.value)}
                  />
                </div>

                <span className="composer-separator">.</span>

                <div className="composer-select-wrapper">
                  <select
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    disabled={publicDomains.length === 0}
                  >
                    {publicDomains.length === 0 ? (
                      <option value="">No public domains</option>
                    ) : (
                      publicDomains.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))
                    )}
                  </select>
                  <ChevronDown className="select-chevron-right" />
                </div>
              </div>

              {publicDomains.length === 0 && (
                <p style={{ fontSize: '0.82rem', color: '#f59e0b', margin: '10px 0 0' }}>
                  No public domains configured. Add one in Admin → Domains (mark as Public + Verified).
                </p>
              )}

              {/* Optional Password Field */}
              <div className="password-optional-container">
                <div className="composer-field-wrapper w-full">
                  <Lock className="field-icon" />
                  <input
                    type="password"
                    placeholder="Add password to lock this mailbox (optional)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </div>

              {/* Premium Free Plan Badge capsule matching mockup */}
              <div className="plan-mock-capsule">
                <div className="plan-avatar">
                  <Crown style={{ width: '16px', height: '16px' }} />
                </div>
                <div className="plan-details">
                  <strong>
                    Free Plan Limited <span className="badge-plan-mock">ACTIVE</span>
                  </strong>
                  <p>
                    Free tier requests are slower. Upgrade for <strong>Ultra Fast</strong> processing and premium
                    features.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-mock-upgrade"
                  onClick={() => onNavigate('/en/pricing')}
                >
                  <Zap style={{ width: '12px', height: '12px' }} /> Upgrade Now{' '}
                  <ArrowRight style={{ width: '12px', height: '12px' }} />
                </button>
              </div>

              {/* Composer Actions Row */}
              <div className="composer-actions-row">
                <button type="button" className="btn btn-mock-generate" onClick={onGenerateMailbox}>
                  <RefreshCw /> Generate New
                </button>
                <button type="submit" className="btn btn-primary" style={{ flex: 1, height: '44px', fontWeight: 600 }} disabled={publicDomains.length === 0}>
                  Create Mailbox
                </button>
              </div>
            </form>
          </div>
        ) : (
          /* Active Email Status Box (when a mailbox is created) */
          <div id="active-mailbox-box" className="mailbox-panel">
            <div className="hero-title-group" style={{ textAlign: 'left', width: '100%' }}>
              <h3>📬 Your Active Mailbox Address</h3>
              <span className="live-pulse-dot">
                <span className="pulse-ring"></span> Inbound SMTP Active (Listening for incoming mail)
              </span>
            </div>

            <div className="active-mailbox-showcase">
              <h1 className="active-email-text text-gradient-purple" id="active-email-address" style={{ margin: '10px 0' }}>
                {activeMailbox.email_address}
              </h1>

              <div className="active-mailbox-actions">
                <button className="btn btn-primary capsule-action-btn" onClick={copyEmailAddress}>
                  <Copy /> Copy Address
                </button>
                <button className="btn btn-secondary capsule-action-btn compose-btn" onClick={onComposeClick}>
                  <Edit3 /> Compose Email
                </button>
                <button className="btn btn-secondary capsule-action-btn" onClick={onShowCreator}>
                  <PlusCircle /> Create New
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Split Threads and Reader View */}
      <div className="split-pane">
        {/* Left: Email Threads List */}
        <div className="email-list-pane panel-3d">
          <div className="recent-messages-header">
            <div className="recent-left">
              <Mail style={{ color: '#a855f7' }} />
              <div>
                <strong>Recent Messages</strong>
                <p>Emails will appear here automatically.</p>
              </div>
            </div>
            <div className="recent-right">
              <span className="toggle-label">Auto-refresh</span>
              <label className="switch-toggle">
                <input
                  type="checkbox"
                  checked={autoRefresh}
                  onChange={(e) => setAutoRefresh(e.target.checked)}
                />
                <span className="switch-slider"></span>
              </label>
              <button className="btn btn-mock-refresh" onClick={refreshEmailList}>
                <RefreshCw /> Refresh
              </button>
            </div>
          </div>

          <div className="search-bar">
            <Search />
            <input
              type="text"
              placeholder="Search emails..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="email-threads-container" id="email-threads-list">
            {emails.length === 0 ? (
              <div className="empty-state">
                <MailOpen />
                <p>Your inbox is empty. Waiting for incoming SMTP messages...</p>
              </div>
            ) : (
              emails.map((email) => {
                const timeStr = formatEmailDate(email.created_at);
                const isRead = email.is_read !== 0;
                const isActive = activeEmail && activeEmail.id === email.id;

                return (
                  <div
                    key={email.id}
                    className={`email-thread-item ${!isRead ? 'unread' : ''} ${isActive ? 'active' : ''}`}
                    onClick={() => onSelectEmail(email.id)}
                  >
                    <div className="thread-header">
                      <span className="thread-sender">{email.from}</span>
                      <span className="thread-date">{timeStr}</span>
                    </div>
                    <div className="thread-subject">{email.subject}</div>
                    <div className="thread-snippet">{email.snippet}</div>
                    {email.attachment_count > 0 && (
                      <div className="thread-footer">
                        <span className="badge bg-cyan">
                          <Paperclip style={{ width: '12px', height: '12px' }} /> {email.attachment_count}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Email Reading View */}
        <div className="email-reading-pane panel-3d" id="email-viewer-pane">
          {!activeEmail ? (
            <div className="empty-state reader-empty">
              <MailOpen />
              <p>Select an email from the left pane to view its content.</p>
            </div>
          ) : (
            <div id="email-reader-content" className="email-reader-content">
              <div className="email-header-details">
                <div className="email-subject-line">
                  <h3 id="read-subject">{activeEmail.subject}</h3>
                  <div className="header-options">
                    <button className="btn btn-secondary btn-sm" onClick={onDeleteEmail}>
                      <Trash2 className="text-red" style={{ width: '16px', height: '16px' }} />
                    </button>
                  </div>
                </div>
                <div className="email-meta-info">
                  <div className="meta-sender">
                    <span className="label">From:</span>
                    <span className="value" id="read-from">
                      {activeEmail.from}
                    </span>
                  </div>
                  <div className="meta-date" id="read-date">
                    {new Date(activeEmail.created_at).toLocaleString()}
                  </div>
                </div>
              </div>
              <hr />
              <div className="email-body-content">
                <iframe
                  ref={iframeRef}
                  id="email-body-iframe"
                  sandbox="allow-same-origin"
                  src="about:blank"
                  title="Email Body"
                ></iframe>
              </div>

              {/* Attachments Section */}
              {activeEmail.attachments && activeEmail.attachments.length > 0 && (
                <div id="email-attachments-section" className="email-attachments">
                  <div className="attachments-title">
                    <Paperclip /> Attachments
                  </div>
                  <div className="attachments-list" id="read-attachments-list">
                    {activeEmail.attachments.map((att: any) => (
                      <button
                        type="button"
                        key={att.id}
                        className="attachment-chip"
                        onClick={() => {
                          downloadAttachment(att.id, att.filename || 'attachment', {
                            mailboxEmail: activeMailbox?.email_address,
                            mailboxPassword: mailboxPassword || null,
                            token: authToken,
                          }).catch(() => {});
                        }}
                      >
                        <Paperclip />
                        <span>
                          {att.filename} ({formatBytes(att.file_size)})
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
