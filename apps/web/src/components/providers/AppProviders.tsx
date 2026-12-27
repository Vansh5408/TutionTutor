'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  convertMinorCurrency,
  formatMoney,
  type CurrencyCode,
} from '@tutorpulse/shared';
import { X } from 'lucide-react';
import {
  webApi,
  type FavoriteRecord,
  type SessionUser,
  type TeacherCardItem,
} from '@/lib/api';
import {
  clearSwrCache,
  mutateSwrCache,
  swrGet,
} from '@/lib/swr';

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
  refreshUser: (force?: boolean) => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<SessionUser | null>>;
  logout: () => Promise<void>;
  formatDisplayMoney: (amountMinor: number, baseCurrency?: CurrencyCode) => string;
  notify: (type: ToastMessage['type'], text: string) => void;
  favoriteTeacherIds: string[];
  favoriteTeachers: TeacherCardItem[];
  loadingFavorites: boolean;
  togglingFavoriteId: string | null;
  refreshFavorites: (force?: boolean) => Promise<void>;
  toggleFavorite: (teacherId: string) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function normalizeFavoriteTeachers(
  res: { favorites?: Array<FavoriteRecord | TeacherCardItem>; teachers?: TeacherCardItem[] },
): TeacherCardItem[] {
  if (Array.isArray(res.teachers)) {
    return res.teachers;
  }
  if (!Array.isArray(res.favorites)) return [];
  const items: TeacherCardItem[] = [];
  for (const entry of res.favorites) {
    if ('teacher' in entry && entry.teacher) {
      items.push(entry.teacher);
    } else if ('hourlyRateMinor' in entry && 'user' in entry) {
      items.push(entry as TeacherCardItem);
    }
  }
  return items;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [currency, setCurrencyState] = useState<CurrencyCode>('INR');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [favoriteTeachers, setFavoriteTeachers] = useState<TeacherCardItem[]>([]);
  const [loadingFavorites, setLoadingFavorites] = useState(false);
  const [togglingFavoriteId, setTogglingFavoriteId] = useState<string | null>(null);
  const prevUserIdRef = useRef<string | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshUser = useCallback(async (force = false) => {
    try {
      const data = await swrGet<{ user: SessionUser }>('/api/v1/auth/me', {
        dedupIntervalMs: force ? 0 : 10000,
        force,
      });
      if (prevUserIdRef.current && prevUserIdRef.current !== data.user.id) {
        clearSwrCache();
      }
      prevUserIdRef.current = data.user.id;
      setUser(data.user);
    } catch {
      prevUserIdRef.current = null;
      setUser(null);
    } finally {
      setLoadingUser(false);
    }
  }, []);

  const userId = user?.id ?? null;
  const userRole = user?.role ?? null;

  const refreshFavorites = useCallback(
    async (force = false) => {
      if (!userId || userRole !== 'STUDENT') {
        setFavoriteTeachers([]);
        return;
      }
      setLoadingFavorites(true);
      try {
        const res = await swrGet<{
          favorites?: Array<FavoriteRecord | TeacherCardItem>;
          teachers?: TeacherCardItem[];
        }>('/api/v1/favorites', {
          dedupIntervalMs: force ? 0 : 15000,
          force,
        });
        setFavoriteTeachers(normalizeFavoriteTeachers(res));
      } catch {
        // ignore gracefully if endpoint unavailable
      } finally {
        setLoadingFavorites(false);
      }
    },
    [userId, userRole],
  );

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

    void refreshUser(false);
  }, [refreshUser]);

  useEffect(() => {
    if (userId && userRole === 'STUDENT') {
      void refreshFavorites(false);
    } else {
      setFavoriteTeachers([]);
    }
  }, [userId, userRole, refreshFavorites]);

  const favoriteTeacherIds = useMemo(
    () => favoriteTeachers.map((t) => t.id),
    [favoriteTeachers],
  );

  const toggleFavorite = useCallback(
    async (teacherId: string) => {
      if (teacherId.startsWith('demo-')) {
        notify('info', 'Preview tutor cannot be saved. Sign in and browse live teachers.');
        return;
      }
      if (!user) {
        notify('info', 'Sign in as a Student to save favorite tutors.');
        return;
      }
      if (user.role !== 'STUDENT') {
        notify('error', 'Only Student accounts can save favorite tutors.');
        return;
      }

      const alreadySaved = favoriteTeacherIds.includes(teacherId);
      setTogglingFavoriteId(teacherId);
      try {
        if (alreadySaved) {
          await webApi.delete(`/api/v1/favorites/${teacherId}`);
          setFavoriteTeachers((prev) => {
            const next = prev.filter((t) => t.id !== teacherId);
            mutateSwrCache('/api/v1/favorites', { teachers: next });
            return next;
          });
          notify('info', 'Removed tutor from Saved list.');
        } else {
          const added = await webApi.post<{
            favorite?: FavoriteRecord;
            favorited?: boolean;
          }>(`/api/v1/favorites/${teacherId}`, {});
          if (added?.favorite?.teacher) {
            const addedTeacher = added.favorite.teacher;
            setFavoriteTeachers((prev) => {
              const next = prev.some((t) => t.id === addedTeacher.id)
                ? prev
                : [addedTeacher, ...prev];
              mutateSwrCache('/api/v1/favorites', { teachers: next });
              return next;
            });
          } else {
            void refreshFavorites(true);
          }
          notify('success', 'Saved tutor to your favorites!');
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Could not update favorites.');
      } finally {
        setTogglingFavoriteId(null);
      }
    },
    [user, favoriteTeacherIds, notify, refreshFavorites],
  );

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
    prevUserIdRef.current = null;
    clearSwrCache();
    setUser(null);
    setFavoriteTeachers([]);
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
      favoriteTeacherIds,
      favoriteTeachers,
      loadingFavorites,
      togglingFavoriteId,
      refreshFavorites,
      toggleFavorite,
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
      favoriteTeacherIds,
      favoriteTeachers,
      loadingFavorites,
      togglingFavoriteId,
      refreshFavorites,
      toggleFavorite,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`rounded-xl px-4 py-3 text-sm font-medium shadow-xl border backdrop-blur-lg transition-all flex items-start justify-between gap-3 ${
              t.type === 'success'
                ? 'bg-emerald-950/95 text-emerald-100 border-emerald-500/40'
                : t.type === 'error'
                  ? 'bg-rose-950/95 text-rose-100 border-rose-500/40'
                  : 'bg-slate-900/95 text-slate-100 border-slate-700'
            }`}
          >
            <span>{t.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="opacity-70 hover:opacity-100 shrink-0 mt-0.5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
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
