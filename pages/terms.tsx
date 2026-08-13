import { useRouter } from 'next/router';
import { LegalPage } from '../src/components/LegalPage';

export default function TermsPage() {
  const router = useRouter();
  return (
    <LegalPage title="Terms of Service" onNavigate={(p) => router.push(p)}>
      <p>
        By using ShopayMail you agree to use the service lawfully. ShopayMail provides email
        hosting, temporary inboxes, and API access for developers and account owners.
      </p>
      <h2 style={{ color: '#fff', fontSize: '1.1rem', margin: '24px 0 10px' }}>Acceptable use</h2>
      <ul style={{ paddingLeft: 20 }}>
        <li>No phishing, fraud, or impersonation of other brands or login pages</li>
        <li>No spam, harassment, or illegal content sent through the platform</li>
        <li>No attempts to steal third-party account credentials</li>
        <li>API and temp mail may be used for testing, QA, and legitimate sign-up flows you own</li>
      </ul>
      <h2 style={{ color: '#fff', fontSize: '1.1rem', margin: '24px 0 10px' }}>Official login pages</h2>
      <p>
        Password fields on this site are only for <strong>ShopayMail account login</strong> or{' '}
        <strong>your ShopayMail mailbox</strong> (email@yourdomain.com). This is not Discord,
        Google, or any other third-party login. Always verify the URL shows your ShopayMail domain.
      </p>
      <h2 style={{ color: '#fff', fontSize: '1.1rem', margin: '24px 0 10px' }}>Service limits</h2>
      <p>
        Free and paid tiers have rate limits and inbox caps. We may suspend accounts or domains
        that violate these terms or trigger abuse reports.
      </p>
    </LegalPage>
  );
}
