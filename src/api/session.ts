import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'resolution-league.session-token';

// SecureStore has no web implementation, so fall back to localStorage there.
async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}
async function setItem(key: string, token: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (token) globalThis.localStorage?.setItem(key, token);
    else globalThis.localStorage?.removeItem(key);
    return;
  }
  if (token) await SecureStore.setItemAsync(key, token);
  else await SecureStore.deleteItemAsync(key);
}

export const getToken = () => getItem(KEY);
export const setToken = (token: string | null) => setItem(KEY, token);
const LOGIN = 'resolution-league.pending-login';
export const loginStorage = { read: () => getItem(LOGIN), write: (value: string | null) => setItem(LOGIN, value) };
