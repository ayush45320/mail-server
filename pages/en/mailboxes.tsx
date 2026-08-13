import { isDomainVerified } from '../../src/lib/domain';
import Layout from '../../src/components/AppLayout';
import { MailboxesView } from '../../src/components/MailboxesView';
import { useMailServer } from '../../src/context/MailServerContext';
import { useRouter } from 'next/router';

export default function MailboxesPage() {
  const router = useRouter();
  const {
    myMailboxes,
    verifiedDomains,
    setMboxDomain,
    setShowMailboxModal,
    setActiveMailbox,
    setEmails,
    setActiveEmail,
    deleteMailbox,
    resetMailboxPassword,
    showToast
  } = useMailServer();

  return (
    <Layout activeView="mailboxes">
      <MailboxesView
        mailboxes={myMailboxes}
        onCreateClick={() => {
          const verified = verifiedDomains.filter((d) => isDomainVerified(d.is_verified));
          if (verified.length === 0) {
            return showToast('You must add and verify at least one custom domain first!', 'error');
          }
          setMboxDomain(verified[0].domain_name);
          setShowMailboxModal(true);
        }}
        onOpenWebmail={(email) => {
          const mbox = myMailboxes.find((m) => m.email_address === email);
          if (mbox) {
            setActiveMailbox(mbox);
            setEmails([]);
            setActiveEmail(null);
            router.push('/en');
          }
        }}
        onDeleteMailbox={deleteMailbox}
        onResetPassword={resetMailboxPassword}
      />
    </Layout>
  );
}
