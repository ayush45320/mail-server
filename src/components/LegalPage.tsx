import React from 'react';
import { Crown, ArrowLeft } from 'lucide-react';

interface LegalPageProps {
  title: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

export const LegalPage: React.FC<LegalPageProps> = ({ title, onNavigate, children }) => (
  <section className="view-section auth-page-section" style={{ padding: '48px 24px 80px' }}>
    <div className="auth-container" style={{ maxWidth: 720, margin: '0 auto' }}>
      <button type="button" className="btn btn-secondary" onClick={() => onNavigate('/')} style={{ marginBottom: 24 }}>
        <ArrowLeft size={16} /> Back to home
      </button>
      <div className="auth-card panel-3d" style={{ padding: '36px 40px', textAlign: 'left' }}>
        <div className="logo" style={{ marginBottom: 20, cursor: 'pointer' }} onClick={() => onNavigate('/')}>
          <Crown className="icon-accent" />
          <span>SHOPAY<span className="text-gradient">MAIL</span></span>
        </div>
        <h1 style={{ fontSize: '1.75rem', marginBottom: 8 }}>{title}</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: 28 }}>
          Last updated: {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
        </p>
        <div className="legal-body" style={{ color: 'var(--text-secondary)', lineHeight: 1.75, fontSize: '0.95rem' }}>
          {children}
        </div>
      </div>
    </div>
  </section>
);
