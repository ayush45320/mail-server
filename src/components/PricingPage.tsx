import React from 'react';
import { Crown, Zap, Sparkles, Check, Info } from 'lucide-react';

interface PricingPageProps {
  onNavigate: (path: string) => void;
}

const TIERS = [
  {
    name: 'Free (self-hosted)',
    price: '$0',
    desc: 'Run ShopayMail on your own VPS.',
    features: ['2 API req/s', '25 API inboxes', 'Custom domains', 'Permanent mailboxes'],
    cta: 'Get started',
    path: '/register',
  },
  {
    name: 'Shadow / Pulse',
    price: 'Via admin',
    desc: 'Higher limits for automation — admin assigns your plan tier.',
    features: ['20–50 req/s', '100–500 inboxes', 'Bulk create', 'No payment UI'],
    cta: 'Login',
    path: '/login',
    popular: true,
  },
  {
    name: 'Phantom',
    price: 'Via admin',
    desc: 'Maximum API throughput.',
    features: ['999 req/s', 'Unlimited inboxes', 'Bulk 1000', 'Enterprise use'],
    cta: 'Login',
    path: '/login',
  },
];

export const PricingPage: React.FC<PricingPageProps> = ({ onNavigate }) => {
  return (
    <section id="pricing-page" className="view-section auth-page-section" style={{ maxWidth: '100%', padding: '40px 20px', minHeight: '100vh' }}>
      <div className="panel-header" style={{ marginBottom: '30px', textAlign: 'center' }}>
        <div className="logo" onClick={() => onNavigate('/')} style={{ cursor: 'pointer', marginBottom: 20, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Crown className="icon-accent" />
          <span>SHOPAY<span className="text-gradient">MAIL</span></span>
        </div>
        <h3 style={{ fontFamily: 'var(--font-title)', fontSize: '1.8rem', fontWeight: 800, color: '#fff' }}>Plans &amp; Limits</h3>
        <p style={{ fontSize: '0.95rem', color: 'var(--text-secondary)', marginTop: 6 }}>
          Self-hosted — no subscription checkout. Admin upgrades accounts manually.
        </p>
      </div>

      <div className="shopay-pricing-grid" style={{ display: 'flex', gap: 20, justifyContent: 'center', flexWrap: 'wrap', maxWidth: 1200, margin: '0 auto' }}>
        {TIERS.map((tier) => (
          <div key={tier.name} className="shopay-price-card glass" style={{ flex: 1, minWidth: 280, maxWidth: 340, padding: 30, borderRadius: 16, border: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontWeight: 700, fontSize: '1.15rem', color: '#fff', marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
              {tier.name.includes('Phantom') ? <Sparkles style={{ color: '#c084fc' }} /> : <Zap style={{ color: '#a855f7' }} />}
              {tier.name}
            </div>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: 20 }}>{tier.desc}</p>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: '#fff', marginBottom: 25 }}>{tier.price}</div>
            <ul style={{ listStyle: 'none', padding: 0, flex: 1, marginBottom: 30 }}>
              {tier.features.map((f) => (
                <li key={f} style={{ fontSize: '0.88rem', marginBottom: 10, display: 'flex', gap: 8 }}>
                  <Check style={{ color: '#a855f7', width: 16, flexShrink: 0 }} /> {f}
                </li>
              ))}
            </ul>
            <button className="btn btn-primary w-full" onClick={() => onNavigate(tier.path)}>{tier.cta}</button>
          </div>
        ))}
      </div>

      <p style={{ textAlign: 'center', marginTop: 24, color: 'var(--text-muted)', fontSize: '0.85rem', display: 'flex', justifyContent: 'center', gap: 6 }}>
        <Info size={14} /> Hosting cost = your VPS only.
      </p>
    </section>
  );
};
