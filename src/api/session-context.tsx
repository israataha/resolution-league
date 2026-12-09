import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, ApiRequestError } from './client';
import { getToken, setToken } from './session';
import { send, USE_IN_APP_MOCK } from './transport';

WebBrowser.maybeCompleteAuthSession();

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (count, err) => !(err instanceof ApiRequestError && err.status < 500) && count < 2,
    },
  },
});

type Session = {
  /** null = signed out, undefined = still reading storage. */
  token: string | null | undefined;
  signIn: (handle: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

/** Reads `token` or `error` from the URL the API redirects back to. */
function tokenFromRedirect(url: string): string {
  const { queryParams } = Linking.parse(url);
  const error = queryParams?.error;
  if (error) throw new Error(`Sign-in failed (${String(error)}).`);
  const token = queryParams?.token;
  if (typeof token !== 'string' || !token) throw new Error('Sign-in did not return a session.');
  return token;
}

/**
 * atproto sign-in: the API runs OAuth with the person's PDS (a confidential client),
 * then redirects back to us with a session token. The app never sees atproto credentials.
 */
async function authorize(handle: string): Promise<string> {
  const redirectUri = Linking.createURL('auth');
  const { authorizeUrl } = await api.login({ handle, redirectUri });

  if (USE_IN_APP_MOCK) {
    // No browser needed: ask the in-app mock's callback where it would redirect.
    const res = await send(new URL(authorizeUrl).pathname + new URL(authorizeUrl).search, { method: 'GET', redirect: 'manual' });
    const location = res.headers.get('location');
    if (!location) throw new Error('Mock sign-in did not redirect.');
    return tokenFromRedirect(location);
  }

  const result = await WebBrowser.openAuthSessionAsync(authorizeUrl, redirectUri);
  if (result.type !== 'success') throw new Error('Sign-in was cancelled.');
  return tokenFromRedirect(result.url);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setTokenState] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    getToken().then(setTokenState, () => setTokenState(null));
  }, []);

  const signIn = useCallback(async (handle: string) => {
    const t = await authorize(handle.trim().replace(/^@/, ''));
    await setToken(t);
    queryClient.clear();
    setTokenState(t);
  }, []);

  const signOut = useCallback(async () => {
    await api.logout().catch(() => {});
    await setToken(null);
    queryClient.clear();
    setTokenState(null);
  }, []);

  const value = useMemo(() => ({ token, signIn, signOut }), [token, signIn, signOut]);
  return (
    <QueryClientProvider client={queryClient}>
      <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
    </QueryClientProvider>
  );
}

export function useSession() {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession must be used inside SessionProvider');
  return s;
}

/** The signed-in person (their DID is how we know which rows are "you"). */
export function useMe() {
  const { token } = useSession();
  return useQuery({ queryKey: ['me'], queryFn: api.me, enabled: !!token, staleTime: Infinity });
}
