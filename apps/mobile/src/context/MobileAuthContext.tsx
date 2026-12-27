import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type {
  AccountStatus,
  CurrencyCode,
  KycStatus,
  UserRole,
} from '@tutorpulse/shared';
import {
  clearMobileTokens,
  getStoredRefreshToken,
  hasStoredTokens,
  mobileApi,
  storeMobileTokens,
  subscribeUnauthorized,
} from '../lib/mobile-api';

export interface MobileUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  status?: AccountStatus;
  preferredCurrency: CurrencyCode;
  totpEnabled?: boolean;
  studentProfile?: {
    id: string;
    city?: string | null;
    gradeLevel?: string | null;
    addressLine?: string | null;
  } | null;
  teacherProfile?: {
    id: string;
    kycStatus: KycStatus;
    city?: string;
    hourlyRateMinor?: number;
  } | null;
}

interface MobileAuthContextValue {
  user: MobileUser | null;
  loading: boolean;
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
  login: (email: string, password: string, totpCode?: string) => Promise<MobileUser>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  clearSessionLocally: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);

export function MobileAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MobileUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState<CurrencyCode>('INR');

  const refreshUser = useCallback(async () => {
    try {
      const { hasAccess, hasRefresh } = await hasStoredTokens();
      if (!hasAccess && !hasRefresh) {
        setUser(null);
        return;
      }
      const data = await mobileApi.get<{ user: MobileUser | null }>('/api/v1/auth/me');
      setUser(data.user);
      if (data.user?.preferredCurrency) {
        setCurrency(data.user.preferredCurrency);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    return subscribeUnauthorized(() => {
      setUser(null);
      setLoading(false);
    });
  }, []);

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
      setCurrency(res.user.preferredCurrency ?? 'INR');
      return res.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    const refreshToken = await getStoredRefreshToken();
    await mobileApi
      .post('/api/v1/auth/logout', refreshToken ? { refreshToken } : {})
      .catch(() => undefined);
    await clearMobileTokens();
    setUser(null);
  }, []);

  const logoutAll = useCallback(async () => {
    await mobileApi.post('/api/v1/auth/logout-all', {}).catch(() => undefined);
    await clearMobileTokens();
    setUser(null);
  }, []);

  const clearSessionLocally = useCallback(async () => {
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
      logoutAll,
      clearSessionLocally,
      refreshUser,
    }),
    [user, loading, currency, login, logout, logoutAll, clearSessionLocally, refreshUser],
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
