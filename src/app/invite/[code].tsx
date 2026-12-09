import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Join by link" calls={['GET /invites/:code', 'POST /invites/:code/join']} />;
}
