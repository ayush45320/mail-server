import { Login } from '../src/components/Login';
import { useRouter } from 'next/router';
import { useMailServer } from '../src/context/MailServerContext';

export default function LoginPage() {
  const router = useRouter();
  const { handleLoginSubmit } = useMailServer();

  return (
    <Login
      onNavigate={(path) => router.push(path)}
      onLoginSubmit={handleLoginSubmit}
    />
  );
}
