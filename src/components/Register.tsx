import React, { useState } from 'react';
import { Crown, Mail, Lock } from 'lucide-react';

interface RegisterProps {
  onNavigate: (path: string) => void;
  onRegisterSubmit: (email: string, password: string) => Promise<void>;
}

export const Register: React.FC<RegisterProps> = ({ onNavigate, onRegisterSubmit }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setLoading(true);
    try {
      await onRegisterSubmit(email, password);
    } catch (err) {
      // Errors handled by parent toast triggers
    } finally {
      setLoading(false);
    }
  };

  return (
    <section id="register-page" className="view-section auth-page-section">
      <div className="auth-container">
        <div className="auth-card panel-3d">
          <div className="auth-header">
            <div className="logo" onClick={() => onNavigate('/')} style={{ cursor: 'pointer' }}>
              <Crown className="icon-accent" />
              <span>SHOPAY<span className="text-gradient">MAIL</span></span>
            </div>
            <h3>Create Pro Account</h3>
            <p>Start hosting mailboxes under your custom domains.</p>
          </div>
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="register-email">Account Email</label>
              <div className="input-wrapper">
                <Mail />
                <input
                  type="email"
                  id="register-email"
                  placeholder="owner@domain.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="register-password">Password</label>
              <div className="input-wrapper">
                <Lock />
                <input
                  type="password"
                  id="register-password"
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
              {loading ? 'Creating Account...' : 'Register'}
            </button>
          </form>
          <div className="auth-footer-links">
            <p>
              Already have an account?{' '}
              <a href="#" onClick={(e) => { e.preventDefault(); onNavigate('/login'); }}>
                Login here
              </a>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
