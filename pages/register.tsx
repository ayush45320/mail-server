import { Register } from '../src/components/Register';
import { useRouter } from 'next/router';
import { useMailServer } from '../src/context/MailServerContext';

export default function RegisterPage() {
  const router = useRouter();
  const { handleRegisterSubmit } = useMailServer();

  return (
    <Register
      onNavigate={(path) => router.push(path)}
      onRegisterSubmit={handleRegisterSubmit}
    />
  );
}
