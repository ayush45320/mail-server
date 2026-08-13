import Layout from '../../src/components/AppLayout';
import { MailLoginView } from '../../src/components/MailLoginView';
import { useMailServer } from '../../src/context/MailServerContext';

export default function MailLoginPage() {
  const { mailboxLogin } = useMailServer();

  return (
    <Layout activeView="mail-login">
      <MailLoginView
        onMailboxLogin={mailboxLogin}
      />
    </Layout>
  );
}
