import Layout from '../../src/components/AppLayout';
import { PricingView } from '../../src/components/PricingView';
import { useRouter } from 'next/router';

export default function PricingPage() {
  const router = useRouter();

  return (
    <Layout activeView="pricing">
      <PricingView
        onNavigate={(path) => router.push(path)}
      />
    </Layout>
  );
}
