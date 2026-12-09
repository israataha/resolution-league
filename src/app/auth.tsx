import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { useSession } from '@/auth/session';
import { LoadingState, Screen } from '@/components/ui/Screen';
import { Body } from '@/components/ui/Text';
import { Button } from '@/components/ui/primitives';

export default function AuthRedirect() {
  const { token, error } = useLocalSearchParams<{ token?: string; error?: string }>();
  const { finishLogin, pendingDestination } = useSession();
  const [failure, setMessage] = useState('');
  const message = error === 'access_denied' ? 'Sign-in was cancelled.' :
    error || typeof token !== 'string' || !token ? 'Sign-in did not return a session.' : failure;

  useEffect(() => {
    if (error || typeof token !== 'string' || !token) return;
    let active = true;
    finishLogin(token).then(next => { if (active) router.replace(next); }).catch(e => { if (active) setMessage(e instanceof Error ? e.message : 'Sign-in failed.'); });
    return () => { active = false; };
  }, [error, token, finishLogin]);

  if (!message) return <LoadingState />;
  return <Screen><Body>{message}</Body><Button title="Sign in again" onPress={async () => {
    const next = await pendingDestination();
    router.replace({ pathname: '/sign-in', params: next ? { next } : {} });
  }} /></Screen>;
}
