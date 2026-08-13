import { useRouter } from 'next/router';
import Layout from '../../src/components/AppLayout';
import { ApiConsoleView } from '../../src/components/ApiConsoleView';
import { useMailServer } from '../../src/context/MailServerContext';

export default function ApiPage() {
  const router = useRouter();
  const {
    apiKeys,
    apiBaseUrl,
    generateApiKey,
    revokeApiKey,
    renameApiKey,
    fetchApiKeyLogs,
  } = useMailServer();

  return (
    <Layout activeView="api">
      <ApiConsoleView
        apiKeys={apiKeys}
        apiBaseUrl={apiBaseUrl}
        onGenerateKey={generateApiKey}
        onRevokeKey={revokeApiKey}
        onRenameKey={renameApiKey}
        onFetchLogs={fetchApiKeyLogs}
        onNavigateDocs={() => router.push('/en/api-docs')}
      />
    </Layout>
  );
}
