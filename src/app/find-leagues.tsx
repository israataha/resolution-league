import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Find leagues" calls={['GET /leagues/open?q=&duration=', 'POST /leagues/:id/join']} />;
}
