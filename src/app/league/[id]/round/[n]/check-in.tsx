import { Placeholder } from '@/components/Placeholder';

export default function Screen() {
  return <Placeholder title="Weekly check-in" calls={['POST /leagues/:id/rounds/:n/checkin']} />;
}
