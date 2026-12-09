import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Sign in" calls={['POST /auth/login', 'GET /me']} />;
}
