import React from 'react';
import { Zap, Sparkles, Check, Info } from 'lucide-react';

interface PricingViewProps {
  onNavigate: (path: string) => void;
}

const TIERS = [
  {
    name: 'Free (self-hosted)',
    price: '$0',
    desc: 'Run ShopayMail on your own VPS — unlimited mailboxes on your hardware.',
    features: [
      '2 API requests/sec',
      '25 API inboxes',
      'Custom domains (DNS verify)',
      'SMTP + IMAP + Webmail',
      'Permanent mailboxes',
    ],
    cta: 'Open Webmail',
    path: '/en',
  },
  {
    name: 'Shadow',
    price: 'Admin',
    desc: 'Higher API limits — assigned by server administrator.',
    features: [
      '20 requests/sec',
      '100 API inboxes',
      'Bulk inbox creation',
      'Priority rate limits',
    ],
    cta: 'Register account',
    path: '/register',
    popular: true,
  },
  {
    name: 'Phantom',
    price: 'Admin',
    desc: 'Maximum throughput for automation workloads.',
    features: [
      '999 requests/sec',
      'Unlimited API inboxes',
      'Bulk up to 1000',
      'Admin-assigned only',
    ],
    cta: 'Contact admin',
    path: '/login',
  },
];

export const PricingView: React.FC<PricingViewProps> = ({ onNavigate }) => {
  return (
    <div id="view-pricing" className="view-panel glass" style={{ padding: '20px', overflowY: 'auto', width: '100%' }}>
      <div className="panel-header" style={{ marginBottom: '30px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
        <h3 style={{ fontFamily: 'var(--font-title)', fontSize: '1.8rem', fontWeight: 800, color: '#fff' }}>API Rate Limits</h3>
        <p style={{ fontSize: '0.95rem', color: 'var(--text-secondary)', marginTop: '6px' }}>
          ShopayMail is free to self-host. Paid tiers are not billed here — ask your admin to upgrade your plan.
        </p>
      </div>

      <div className="shopay-pricing-grid" style={{ display: 'flex', gap: '20px', justifyContent: 'center', flexWrap: 'wrap', width: '100%' }}>
        {TIERS.map((tier) => (
          <div
            key={tier.name}
            className="shopay-price-card glass"
            style={{
              flex: 1,
              minWidth: '280px',
              maxWidth: '340px',
              padding: '30px',
              borderRadius: '16px',
              border: tier.popular ? '1px solid rgba(168, 85, 247, 0.28)' : '1px solid rgba(255,255,255,0.06)',
              display: 'flex',
              flexDirection: 'column',
              background: 'rgba(10, 12, 22, 0.45)',
              position: 'relative',
            }}
          >
            {tier.popular && (
              <span className="badge bg-violet" style={{ position: 'absolute', top: '15px', right: '15px', fontSize: '0.65rem' }}>Popular</span>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '1.15rem', color: '#fff', marginBottom: '12px' }}>
              {tier.name.includes('Phantom') ? <Sparkles style={{ color: '#c084fc', width: 18, height: 18 }} /> : <Zap style={{ color: '#a855f7', width: 18, height: 18 }} />}
              {tier.name}
            </div>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '20px' }}>{tier.desc}</p>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: '#fff', fontFamily: 'var(--font-title)', marginBottom: '25px' }}>
              {tier.price}
            </div>
            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '35px', padding: 0, flex: 1 }}>
              {tier.features.map((f) => (
                <li key={f} style={{ fontSize: '0.88rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Check style={{ color: '#a855f7', width: 16, height: 16, flexShrink: 0 }} /> {f}
                </li>
              ))}
            </ul>
            <button className="btn btn-primary btn-glow w-full" style={{ height: '40px' }} onClick={() => onNavigate(tier.path)}>
              {tier.cta}
            </button>
          </div>
        ))}
      </div>

      <p style={{ textAlign: 'center', marginTop: 24, fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Info size={14} /> No payment processor — plan changes are made in Admin → Users.
      </p>
    </div>
  );
};
