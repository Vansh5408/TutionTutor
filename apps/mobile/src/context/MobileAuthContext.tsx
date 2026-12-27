import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { CurrencyCode, UserRole } from '@tutorpulse/shared';
import {
  clearMobileTokens,
  getStoredRefreshToken,
  mobileApi,
  storeMobileTokens,
} from '../lib/mobile-api';

export interface MobileUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  preferredCurrency: CurrencyCode;
}

interface MobileAuthContextValue {
  user: MobileUser | null;
  loading: boolean;
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
  login: (email: string, password: string, totpCode?: string) => Promise<MobileUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);

export function MobileAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MobileUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState<CurrencyCode>('INR');

  const refreshUser = useCallback(async () => {
    try {
      const data = await mobileApi.get<{ user: MobileUser }>('/api/v1/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(
    async (email: string, password: string, totpCode?: string) => {
      const res = await mobileApi.post<{
        user: MobileUser;
        accessToken: string;
        refreshToken: string;
      }>('/api/v1/auth/login', {
        email,
        password,
        ...(totpCode ? { totpCode } : {}),
        clientType: 'mobile',
      });
      await storeMobileTokens(res.accessToken, res.refreshToken);
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    const refreshToken = await getStoredRefreshToken();
    await mobileApi
      .post('/api/v1/auth/logout', { refreshToken })
      .catch(() => undefined);
    await clearMobileTokens();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      currency,
      setCurrency,
      login,
      logout,
      refreshUser,
    }),
    [user, loading, currency, login, logout, refreshUser],
  );

  return (
    <MobileAuthContext.Provider value={value}>
      {children}
    </MobileAuthContext.Provider>
  );
}

export function useMobileAuth() {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) throw new Error('useMobileAuth must be inside MobileAuthProvider');
  return ctx;
}
