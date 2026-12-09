import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Round detail" calls={['GET /leagues/:id/rounds/:n']} />;
}
