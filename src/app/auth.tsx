import { Redirect } from 'expo-router';

import { LoadingState } from '@/components/ui/Screen';

/**
 * Where the API's OAuth redirect lands (resolutionleague://auth?token=...).
 * The sign-in screen's auth session normally consumes it first; if the OS opens
 * the app here directly instead, just go home.
 */
export default function AuthRedirect() {
  return (
    <>
      <LoadingState />
      <Redirect href="/" />
    </>
  );
}
