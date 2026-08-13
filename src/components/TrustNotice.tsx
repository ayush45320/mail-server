import React from 'react';
import { ShieldCheck } from 'lucide-react';

interface TrustNoticeProps {
  variant?: 'account' | 'mailbox';
}

export const TrustNotice: React.FC<TrustNoticeProps> = ({ variant = 'account' }) => {
  const host = typeof window !== 'undefined' ? window.location.host : 'mail.shopay.lol';
  return (
    <div className="trust-notice" role="note">
      <ShieldCheck size={18} aria-hidden />
      <div>
        <strong>Official ShopayMail — {host}</strong>
        <p>
          {variant === 'mailbox'
            ? 'This form logs into your ShopayMail inbox only. It is not Discord, Google, or any other site.'
            : 'This is your ShopayMail account login for domains and API settings — not a third-party site.'}
        </p>
      </div>
    </div>
  );
};
