import { Welcome } from '../src/components/Welcome';
import { SeoHead } from '../src/components/SeoHead';
import { useRouter } from 'next/router';

export default function Home() {
  const router = useRouter();

  return (
    <>
      <SeoHead jsonLd />
      <Welcome
        onNavigate={(path) => router.push(path)}
        onEnterDashboard={() => router.push('/en')}
      />
    </>
  );
}
