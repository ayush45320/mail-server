import { PricingPage } from '../src/components/PricingPage';
import { useRouter } from 'next/router';

export default function StandalonePricingPage() {
  const router = useRouter();

  return (
    <PricingPage
      onNavigate={(path) => router.push(path)}
    />
  );
}
