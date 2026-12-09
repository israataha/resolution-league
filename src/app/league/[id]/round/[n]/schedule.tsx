import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Set round schedule (admin)" calls={['PUT /leagues/:id/rounds/:n/schedule']} />;
}
