import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { ApiError, TutorPulseApiClient } from '@tutorpulse/shared';

declare const process: { env: Record<string, string | undefined> };

const configuredBaseUrl =
  typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_API_URL : undefined;

export const MOBILE_API_BASE_URL =
  configuredBaseUrl && configuredBaseUrl.trim().length > 0
    ? configuredBaseUrl.trim().replace(/\/$/, '')
    : 'http://localhost:4000';

const ACCESS_KEY = 'tp_mobile_access_token';
const REFRESH_KEY = 'tp_mobile_refresh_token';

const memoryFallback = new Map<string, string>();
const unauthorizedListeners = new Set<() => void>();

export function subscribeUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

async function saveSecureItem(key: string, val: string): Promise<void> {
  if (Platform.OS === 'web') {
    memoryFallback.set(key, val);
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(key, val);
      }
    } catch {
      // fallback to memory map
    }
    return;
  }
  await SecureStore.setItemAsync(key, val);
}

async function readSecureItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    const mem = memoryFallback.get(key);
    if (mem) return mem;
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const stored = window.sessionStorage.getItem(key);
        if (stored) {
          memoryFallback.set(key, stored);
          return stored;
        }
      }
    } catch {
      // ignore sessionStorage access errors
    }
    return null;
  }
  return SecureStore.getItemAsync(key);
}

async function deleteSecureItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    memoryFallback.delete(key);
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function storeMobileTokens(
  accessToken: string,
  refreshToken: string,
): Promise<void> {
  await Promise.all([
    saveSecureItem(ACCESS_KEY, accessToken),
    saveSecureItem(REFRESH_KEY, refreshToken),
  ]);
}

export async function clearMobileTokens(): Promise<void> {
  await Promise.all([deleteSecureItem(ACCESS_KEY), deleteSecureItem(REFRESH_KEY)]);
}

export async function getStoredRefreshToken(): Promise<string | null> {
  return readSecureItem(REFRESH_KEY);
}

export async function hasStoredTokens(): Promise<{
  hasAccess: boolean;
  hasRefresh: boolean;
}> {
  const [access, refresh] = await Promise.all([
    readSecureItem(ACCESS_KEY),
    readSecureItem(REFRESH_KEY),
  ]);
  return {
    hasAccess: Boolean(access),
    hasRefresh: Boolean(refresh),
  };
}

export function getErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (err instanceof ApiError) {
    return err.message || fallback;
  }
  if (err instanceof Error) {
    if (err.message.toLowerCase().includes('network request failed')) {
      return `Cannot reach API at ${MOBILE_API_BASE_URL}. Ensure the API server is running and reachable.`;
    }
    return err.message || fallback;
  }
  return fallback;
}

export const mobileApi = new TutorPulseApiClient({
  baseUrl: MOBILE_API_BASE_URL,
  mode: 'bearer',
  getAccessToken: () => readSecureItem(ACCESS_KEY),
  onUnauthorized: () => {
    notifyUnauthorized();
  },
  onRefreshToken: async () => {
    const refreshToken = await readSecureItem(REFRESH_KEY);
    if (!refreshToken) return false;
    try {
      const resp = await fetch(`${MOBILE_API_BASE_URL}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!resp.ok) {
        await clearMobileTokens();
        return false;
      }
      const data = (await resp.json()) as {
        accessToken?: string;
        refreshToken?: string;
      };
      if (data.accessToken && data.refreshToken) {
        await storeMobileTokens(data.accessToken, data.refreshToken);
        return true;
      }
      await clearMobileTokens();
      return false;
    } catch {
      return false;
    }
  },
});
