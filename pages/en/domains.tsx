import Layout from '../../src/components/AppLayout';
import { DomainsView } from '../../src/components/DomainsView';
import { useMailServer } from '../../src/context/MailServerContext';
import { useRouter } from 'next/router';

export default function DomainsPage() {
  const router = useRouter();
  const { verifiedDomains, addDomain, updateDomainVisibility, removeDomain, setActiveDnsDomain } = useMailServer();

  return (
    <Layout activeView="domains">
      <DomainsView
        domains={verifiedDomains}
        onAddDomain={addDomain}
        onUpdateVisibility={updateDomainVisibility}
        onRemoveDomain={removeDomain}
        onOpenDnsGuide={(dom) => {
          setActiveDnsDomain(dom);
          router.push(`/en/dns-verify?id=${dom.id}`);
        }}
      />
    </Layout>
  );
}
