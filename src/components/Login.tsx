import React, { useState } from 'react';
import { Crown, Mail, Lock } from 'lucide-react';
import { TrustNotice } from './TrustNotice';

interface LoginProps {
  onNavigate: (path: string) => void;
  onLoginSubmit: (email: string, password: string) => Promise<void>;
}

export const Login: React.FC<LoginProps> = ({ onNavigate, onLoginSubmit }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setLoading(true);
    try {
      await onLoginSubmit(email, password);
    } catch (err) {
      // Errors handled by parent toast triggers
    } finally {
      setLoading(false);
    }
  };


  return (
    <section id="login-page" className="view-section auth-page-section">
      <div className="auth-container">
        <div className="auth-card panel-3d">
          <div className="auth-header">
            <div className="logo" onClick={() => onNavigate('/')} style={{ cursor: 'pointer' }}>
              <Crown className="icon-accent" />
              <span>SHOPAY<span className="text-gradient">MAIL</span></span>
            </div>
            <h3>Sign In to ShopayMail</h3>
            <p>Access your custom domains and permanent mailboxes.</p>
          </div>
          <TrustNotice variant="account" />
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="login-email">Account Email</label>
              <div className="input-wrapper">
                <Mail />
                <input
                  type="email"
                  id="login-email"
                  placeholder="owner@domain.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="login-password">Password</label>
              <div className="input-wrapper">
                <Lock />
                <input
                  type="password"
                  id="login-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </div>
            <button
              type="submit"
              className="btn btn-primary btn-glow w-full"
              style={{ height: '42px', fontSize: '0.95rem' }}
              disabled={loading}
            >
              {loading ? 'Logging in...' : 'Login'}
            </button>
          </form>
          <div className="auth-footer-links">
            <p>
              Don't have an account?{' '}
              <a href="#" onClick={(e) => { e.preventDefault(); onNavigate('/register'); }}>
                Register here
              </a>
            </p>
            <p style={{ marginTop: 8, fontSize: '0.8rem' }}>
              <a href="#" onClick={(e) => { e.preventDefault(); onNavigate('/privacy'); }}>Privacy</a>
              {' · '}
              <a href="#" onClick={(e) => { e.preventDefault(); onNavigate('/terms'); }}>Terms</a>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
