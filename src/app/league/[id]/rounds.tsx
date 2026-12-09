import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Rounds" calls={['GET /leagues/:id/rounds']} />;
}
