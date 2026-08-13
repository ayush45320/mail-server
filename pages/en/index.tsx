import Layout from '../../src/components/AppLayout';
import { WebmailView } from '../../src/components/WebmailView';
import { useMailServer } from '../../src/context/MailServerContext';
import { useRouter } from 'next/router';
import { isDomainVerified } from '../../src/lib/domain';

export default function WebmailPage() {
  const router = useRouter();
  const {
    activeMailbox,
    publicDomains,
    verifiedDomains,
    emails,
    activeEmail,
    selectEmail,
    deleteEmail,
    generateRandomMailbox,
    createMailbox,
    triggerOpenCompose,
    refreshEmailList,
    searchQuery,
    setSearchQuery,
    autoRefresh,
    setAutoRefresh,
    setActiveMailbox,
    mailboxPassword,
    token,
    showToast,
  } = useMailServer();

  const allAvailableDomains = Array.from(
    new Set([
      ...publicDomains,
      ...verifiedDomains.filter((d) => isDomainVerified(d.is_verified)).map((d) => d.domain_name)
    ])
  );

  return (
    <Layout activeView="webmail">
      <WebmailView
        activeMailbox={activeMailbox}
        publicDomains={allAvailableDomains}
        emails={emails}
        activeEmail={activeEmail}
        onSelectEmail={selectEmail}
        onDeleteEmail={deleteEmail}
        onGenerateMailbox={generateRandomMailbox}
        onCreateMailbox={createMailbox}
        onComposeClick={triggerOpenCompose}
        refreshEmailList={refreshEmailList}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        autoRefresh={autoRefresh}
        setAutoRefresh={setAutoRefresh}
        onShowCreator={() => setActiveMailbox(null)}
        onNavigate={(path) => router.push(path)}
        onCopyEmail={() => showToast('Email address copied', 'success')}
        mailboxPassword={mailboxPassword}
        authToken={token}
      />
    </Layout>
  );
}
