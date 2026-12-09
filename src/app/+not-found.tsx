import { router } from 'expo-router';

import { Button } from '@/components/ui/primitives';
import { EmptyState, Screen } from '@/components/ui/Screen';

export default function NotFoundScreen() {
  return (
    <Screen>
      <EmptyState
        title="This page doesn't exist"
        message="The link may be old or mistyped."
        action={<Button title="Go home" onPress={() => router.replace('/')} />}
      />
    </Screen>
  );
}
