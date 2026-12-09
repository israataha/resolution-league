import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Goal history" calls={['GET /goals/:id']} />;
}
