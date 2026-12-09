import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Vote" calls={['GET /leagues/:id/rounds/:n', 'POST /leagues/:id/rounds/:n/vote']} />;
}
