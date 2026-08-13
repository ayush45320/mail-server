import { useRouter } from 'next/router';
import { LegalPage } from '../src/components/LegalPage';

export default function PrivacyPage() {
  const router = useRouter();
  return (
    <LegalPage title="Privacy Policy" onNavigate={(p) => router.push(p)}>
      <p>
        ShopayMail is a self-hosted mail platform. We provide temporary inboxes, mailbox login,
        and custom domain hosting for legitimate testing, development, and personal use.
      </p>
      <h2 style={{ color: '#fff', fontSize: '1.1rem', margin: '24px 0 10px' }}>What we collect</h2>
      <ul style={{ paddingLeft: 20 }}>
        <li>Account email and hashed password when you register</li>
        <li>Mailbox addresses and messages you create or receive on our servers</li>
        <li>API usage logs for rate limiting and abuse prevention</li>
      </ul>
      <h2 style={{ color: '#fff', fontSize: '1.1rem', margin: '24px 0 10px' }}>What we do not do</h2>
      <ul style={{ paddingLeft: 20 }}>
        <li>We do not impersonate Discord, Google, or any third-party login page</li>
        <li>We do not sell mailbox contents to third parties</li>
        <li>We do not phish for credentials on external services</li>
      </ul>
      <h2 style={{ color: '#fff', fontSize: '1.1rem', margin: '24px 0 10px' }}>Data retention</h2>
      <p>
        Temporary inboxes may expire or be deleted when unused. You can delete your domains and
        mailboxes from the dashboard. Empty API inboxes may be removed automatically after 24 hours.
      </p>
      <h2 style={{ color: '#fff', fontSize: '1.1rem', margin: '24px 0 10px' }}>Contact</h2>
      <p>
        For privacy questions or to report abuse, contact the site operator through the email
        listed in your account dashboard or deployment administrator.
      </p>
    </LegalPage>
  );
}
