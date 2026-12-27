import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { TutorPulseApiClient } from '@tutorpulse/shared';

export const MOBILE_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

const ACCESS_KEY = 'tp_mobile_access_token';
const REFRESH_KEY = 'tp_mobile_refresh_token';

const memoryFallback = new Map<string, string>();

async function saveSecureItem(key: string, val: string): Promise<void> {
  if (Platform.OS === 'web') {
    memoryFallback.set(key, val);
    return;
  }
  await SecureStore.setItemAsync(key, val);
}

async function readSecureItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return memoryFallback.get(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

async function deleteSecureItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    memoryFallback.delete(key);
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

export const mobileApi = new TutorPulseApiClient({
  baseUrl: MOBILE_API_BASE_URL,
  mode: 'bearer',
  getAccessToken: () => readSecureItem(ACCESS_KEY),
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
      return false;
    } catch {
      return false;
    }
  },
});
