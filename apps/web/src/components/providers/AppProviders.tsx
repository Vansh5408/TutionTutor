'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  convertMinorCurrency,
  formatMoney,
  type CurrencyCode,
} from '@tutorpulse/shared';
import { webApi, type SessionUser } from '@/lib/api';

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface AppContextValue {
  user: SessionUser | null;
  loadingUser: boolean;
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  refreshUser: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<SessionUser | null>>;
  logout: () => Promise<void>;
  formatDisplayMoney: (amountMinor: number, baseCurrency?: CurrencyCode) => string;
  notify: (type: ToastMessage['type'], text: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [currency, setCurrencyState] = useState<CurrencyCode>('INR');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await webApi.get<{ user: SessionUser }>('/api/v1/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setLoadingUser(false);
    }
  }, []);

  useEffect(() => {
    const savedTheme =
      typeof window !== 'undefined'
        ? (localStorage.getItem('tp_theme') as 'dark' | 'light' | null)
        : null;
    const initialTheme = savedTheme ?? 'dark';
    setTheme(initialTheme);
    document.documentElement.classList.toggle('dark', initialTheme === 'dark');

    const savedCurrency =
      typeof window !== 'undefined'
        ? (localStorage.getItem('tp_currency') as CurrencyCode | null)
        : null;
    if (savedCurrency === 'INR' || savedCurrency === 'USD') {
      setCurrencyState(savedCurrency);
    }

    void refreshUser();
  }, [refreshUser]);

  const setCurrency = useCallback((c: CurrencyCode) => {
    setCurrencyState(c);
    if (typeof window !== 'undefined') {
      localStorage.setItem('tp_currency', c);
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        localStorage.setItem('tp_theme', next);
      }
      document.documentElement.classList.toggle('dark', next === 'dark');
      return next;
    });
  }, []);

  const logout = useCallback(async () => {
    await webApi.post('/api/v1/auth/logout', {}).catch(() => undefined);
    setUser(null);
    notify('info', 'Signed out securely.');
  }, [notify]);

  const formatDisplayMoney = useCallback(
    (amountMinor: number, baseCurrency: CurrencyCode = 'INR') => {
      const converted = convertMinorCurrency(amountMinor, baseCurrency, currency);
      return formatMoney(converted, currency, { compact: true });
    },
    [currency],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      loadingUser,
      currency,
      setCurrency,
      theme,
      toggleTheme,
      refreshUser,
      setUser,
      logout,
      formatDisplayMoney,
      notify,
    }),
    [
      user,
      loadingUser,
      currency,
      setCurrency,
      theme,
      toggleTheme,
      refreshUser,
      logout,
      formatDisplayMoney,
      notify,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl px-4 py-3 text-sm font-medium shadow-xl border backdrop-blur-lg transition-all ${
              t.type === 'success'
                ? 'bg-emerald-950/90 text-emerald-100 border-emerald-500/40'
                : t.type === 'error'
                  ? 'bg-rose-950/90 text-rose-100 border-rose-500/40'
                  : 'bg-slate-900/90 text-slate-100 border-slate-700'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProviders');
  return ctx;
}
