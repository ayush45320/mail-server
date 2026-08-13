import React, { useState } from 'react';
import { Mail, Lock, KeyRound } from 'lucide-react';
import { TrustNotice } from './TrustNotice';

interface MailLoginViewProps {
  onMailboxLogin: (email: string, pass: string) => Promise<void>;
}

export const MailLoginView: React.FC<MailLoginViewProps> = ({ onMailboxLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setLoading(true);
    try {
      await onMailboxLogin(email, password);
      setEmail('');
      setPassword('');
    } catch (err) {
      // Handled globally
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      id="view-mail-login"
      className="view-panel glass"
      style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: 'calc(100vh - 120px)',
        width: '100%'
      }}
    >
      <div className="auth-container" style={{ maxWidth: '500px', width: '100%' }}>
        <div
          className="auth-card glass"
          style={{
            padding: '40px',
            borderRadius: '16px',
            border: '1px solid rgba(124, 58, 237, 0.18) !important',
            boxShadow: 'var(--shadow-lg), 0 0 40px rgba(124, 58, 237, 0.08)'
          }}
        >
          <div className="auth-header" style={{ textAlign: 'center', marginBottom: '30px' }}>
            <h3
              style={{
                fontFamily: 'var(--font-title)',
                fontSize: '1.5rem',
                fontWeight: 800,
                color: '#fff',
                marginBottom: '8px',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                justifyContent: 'center'
              }}
            >
              <KeyRound style={{ color: '#a855f7' }} /> Direct Mailbox Login
            </h3>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Access and read messages for any previously created mailbox address.
            </p>
          </div>
          <TrustNotice variant="mailbox" />
          <form onSubmit={handleSubmit}>
            <div className="form-group" style={{ marginBottom: '20px' }}>
              <label
                htmlFor="login-mbox-email"
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  letterSpacing: '0.5px'
                }}
              >
                Mailbox Email Address
              </label>
              <div className="input-wrapper" style={{ marginTop: '6px' }}>
                <Mail style={{ position: 'absolute', left: '12px', color: 'rgba(124, 58, 237, 0.8)', width: '18px' }} />
                <input
                  type="email"
                  id="login-mbox-email"
                  placeholder="e.g. ayush@domain.com"
                  style={{ width: '100%', paddingLeft: '38px' }}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="form-group" style={{ marginBottom: '25px' }}>
              <label
                htmlFor="login-mbox-password"
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  letterSpacing: '0.5px'
                }}
              >
                Mailbox Password (Optional)
              </label>
              <div className="input-wrapper" style={{ marginTop: '6px' }}>
                <Lock style={{ position: 'absolute', left: '12px', color: 'rgba(124, 58, 237, 0.8)', width: '18px' }} />
                <input
                  type="password"
                  id="login-mbox-password"
                  placeholder="Leave blank if no password was set"
                  style={{ width: '100%', paddingLeft: '38px' }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>
            <button
              type="submit"
              className="btn btn-primary btn-glow w-full"
              style={{ height: '44px', fontSize: '0.95rem', fontWeight: 600 }}
              disabled={loading}
            >
              {loading ? 'Logging in...' : 'Log into Mailbox'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
