import { useRouter } from 'next/router';
import Layout from '../../src/components/AppLayout';
import { ApiDocsView } from '../../src/components/ApiDocsView';
import { useMailServer } from '../../src/context/MailServerContext';

export default function ApiDocsPage() {
  const router = useRouter();
  const { apiKeys, apiBaseUrl } = useMailServer();

  return (
    <Layout activeView="api-docs">
      <div className="api-docs-toolbar">
        <button type="button" className="btn btn-secondary" onClick={() => router.push('/en/api')}>
          ← API Console (keys &amp; fetcher)
        </button>
      </div>
      <ApiDocsView
        apiBaseUrl={apiBaseUrl}
      />
    </Layout>
  );
}
