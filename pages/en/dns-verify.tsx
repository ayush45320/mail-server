import { useEffect } from 'react';
import Layout from '../../src/components/AppLayout';
import { DnsVerifyView } from '../../src/components/DnsVerifyView';
import { useMailServer } from '../../src/context/MailServerContext';
import { useRouter } from 'next/router';

export default function DnsVerifyPage() {
  const router = useRouter();
  const {
    activeDnsDomain,
    setActiveDnsDomain,
    verifiedDomains,
    verifyDns,
    serverIp,
    mailMxHost,
    platformName,
    loadPublicConfig,
    token,
    hydrated,
  } = useMailServer();

  const domainId = typeof router.query.id === 'string' ? router.query.id : '';

  useEffect(() => {
    loadPublicConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hydrated || !domainId || activeDnsDomain?.id === domainId) return;
    const found = verifiedDomains.find((d) => d.id === domainId);
    if (found) setActiveDnsDomain(found);
  }, [hydrated, domainId, verifiedDomains, activeDnsDomain?.id, setActiveDnsDomain]);

  useEffect(() => {
    if (!hydrated || !token) return;
    if (domainId && !verifiedDomains.length) {
      // loadUserDomains runs from route guard when token present
    }
  }, [hydrated, token, domainId, verifiedDomains.length]);

  return (
    <Layout activeView="dns-verify">
      <DnsVerifyView
        domain={activeDnsDomain}
        onBack={() => router.push('/en/domains')}
        onVerifyDns={verifyDns}
        serverIp={serverIp}
        mailMxHost={mailMxHost}
        platformName={platformName}
      />
    </Layout>
  );
}
