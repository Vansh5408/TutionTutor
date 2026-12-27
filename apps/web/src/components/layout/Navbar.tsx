'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  CheckCheck,
  GraduationCap,
  Loader2,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  UserCircle2,
  X,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { webApi, type NotificationItem } from '@/lib/api';
import { mutateSwrCache, swrGet } from '@/lib/swr';

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function Navbar() {
  const { user, currency, setCurrency, theme, toggleTheme, logout, notify } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Notifications state
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [notifError, setNotifError] = useState<string | null>(null);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const userId = user?.id ?? null;

  const fetchNotifications = useCallback(
    async (silent = false, force = false) => {
      if (!userId) {
        setNotifications([]);
        setUnreadCount(0);
        return;
      }
      if (!silent) setLoadingNotifs(true);
      setNotifError(null);
      try {
        const res = await swrGet<{
          notifications: NotificationItem[];
          unreadCount?: number;
        }>('/api/v1/notifications', {
          dedupIntervalMs: force ? 0 : 15000,
          force,
        });
        const list = res.notifications ?? [];
        setNotifications(list);
        setUnreadCount(
          typeof res.unreadCount === 'number'
            ? res.unreadCount
            : list.filter((n) => !n.isRead).length,
        );
      } catch (err) {
        if (!silent) {
          setNotifError(err instanceof Error ? err.message : 'Unable to load notifications.');
        }
      } finally {
        if (!silent) setLoadingNotifs(false);
      }
    },
    [userId],
  );

  // Fetch notifications on session sign-in and poll every 45s without re-fetching on route navigation
  useEffect(() => {
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      setNotifOpen(false);
      return;
    }
    void fetchNotifications(true, false);
    const interval = setInterval(() => {
      void fetchNotifications(true, true);
    }, 45000);
    return () => clearInterval(interval);
  }, [userId, fetchNotifications]);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [notifOpen]);

  const handleToggleNotif = () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) {
      void fetchNotifications(false, true);
    }
  };

  const handleMarkOneRead = async (item: NotificationItem) => {
    if (!item.isRead) {
      const updatedList = notifications.map((n) =>
        n.id === item.id ? { ...n, isRead: true } : n,
      );
      const nextUnread = Math.max(0, unreadCount - 1);
      setNotifications(updatedList);
      setUnreadCount(nextUnread);
      mutateSwrCache('/api/v1/notifications', {
        notifications: updatedList,
        unreadCount: nextUnread,
      });
      try {
        await webApi.patch(`/api/v1/notifications/${item.id}/read`, {});
      } catch {
        void fetchNotifications(true, true);
      }
    }
    if (item.link && item.link.startsWith('/') && !item.link.startsWith('//')) {
      setNotifOpen(false);
      setMobileOpen(false);
      router.push(item.link);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 && notifications.every((n) => n.isRead)) return;
    setMarkingAll(true);
    try {
      await webApi.patch('/api/v1/notifications/read-all', {});
      const updated = notifications.map((n) => ({ ...n, isRead: true }));
      setNotifications(updated);
      setUnreadCount(0);
      mutateSwrCache('/api/v1/notifications', {
        notifications: updated,
        unreadCount: 0,
      });
      notify('success', 'All notifications marked as read.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to mark notifications read.');
    } finally {
      setMarkingAll(false);
    }
  };

  const portalHref =
    user?.role === 'ADMIN'
      ? '/admin'
      : user?.role === 'TEACHER'
        ? '/teacher'
        : '/student';

  const navItems = [
    { href: '/teachers', label: 'Find Teachers' },
    { href: '/#how-it-works', label: 'How It Works' },
    ...(user
      ? [
          {
            href: portalHref,
            label:
              user.role === 'ADMIN'
                ? 'Admin Command'
                : user.role === 'TEACHER'
                  ? 'Teacher Studio'
                  : 'Student Portal',
          },
        ]
      : [{ href: '/register?role=TEACHER', label: 'Teach Part-Time' }]),
  ];

  const handleLogout = async () => {
    setMobileOpen(false);
    setNotifOpen(false);
    setNotifications([]);
    setUnreadCount(0);
    await logout();
    router.push('/');
  };

  const renderNotificationBell = () => {
    if (!user) return null;
    return (
      <div className="relative" ref={notifContainerRef}>
        <button
          type="button"
          onClick={handleToggleNotif}
          aria-label="Toggle notifications"
          aria-expanded={notifOpen}
          className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {notifOpen && (
          <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl z-50 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Notifications
                </span>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    {unreadCount} unread
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void fetchNotifications(false, true)}
                  title="Refresh notifications"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingNotifs ? 'animate-spin' : ''}`} />
                </button>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    disabled={markingAll}
                    onClick={() => void handleMarkAllRead()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold disabled:opacity-50"
                  >
                    {markingAll ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <CheckCheck className="h-3.5 w-3.5" />
                    )}
                    Mark all read
                  </button>
                )}
              </div>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {loadingNotifs && notifications.length === 0 ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                  Loading notifications...
                </div>
              ) : notifError ? (
                <div className="p-4 text-xs text-rose-500 text-center space-y-2">
                  <p>{notifError}</p>
                  <button
                    type="button"
                    onClick={() => void fetchNotifications(false, true)}
                    className="underline font-semibold"
                  >
                    Retry
                  </button>
                </div>
              ) : notifications.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  You&apos;re all caught up! No notifications yet.
                </div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => void handleMarkOneRead(n)}
                    className={`w-full text-left px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-start gap-3 ${
                      !n.isRead ? 'bg-emerald-500/5 dark:bg-emerald-500/10' : ''
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                        !n.isRead ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    />
                    <div className="flex-1 min-w-0 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {n.title}
                        </p>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                          {formatRelativeTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {n.body}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <header className="no-print sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-950/85 backdrop-blur-xl">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20 group-hover:scale-105 transition-transform">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div className="flex flex-col leading-none">
              <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Tutor<span className="text-emerald-500">Pulse</span>
              </span>
              <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Hourly Tuition
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/70'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-100/80 dark:bg-slate-900">
              {(['INR', 'USD'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCurrency(c)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                    currency === c
                      ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {c === 'INR' ? '₹ INR' : '$ USD'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-700" />
              )}
            </button>

            {renderNotificationBell()}

            {user ? (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
                <Link
                  href={portalHref}
                  className="flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-sm font-medium text-slate-900 dark:text-slate-100 hover:border-emerald-500/50 transition-colors"
                >
                  {user.role === 'ADMIN' ? (
                    <ShieldCheck className="h-4 w-4 text-amber-500" />
                  ) : (
                    <UserCircle2 className="h-4 w-4 text-emerald-500" />
                  )}
                  <span className="max-w-[120px] truncate">{user.name}</span>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    {user.role}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="p-2 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  className="px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-emerald-500 transition-colors"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold shadow-lg shadow-emerald-500/25 transition-all"
                >
                  Get Started
                </Link>
              </div>
            )}
          </div>

          <div className="md:hidden flex items-center gap-2">
            {renderNotificationBell()}
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle mobile menu"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="md:hidden py-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`block px-3 py-2 rounded-lg text-sm font-medium ${
                  pathname === item.href
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                {item.label}
              </Link>
            ))}
            <div className="flex items-center justify-between px-3 pt-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCurrency('INR')}
                  className={`px-2.5 py-1 rounded text-xs font-bold ${
                    currency === 'INR'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  ₹ INR
                </button>
                <button
                  type="button"
                  onClick={() => setCurrency('USD')}
                  className={`px-2.5 py-1 rounded text-xs font-bold ${
                    currency === 'USD'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  $ USD
                </button>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-amber-400" />
                ) : (
                  <Moon className="h-4 w-4 text-slate-700" />
                )}
              </button>
            </div>
            {user ? (
              <div className="px-3 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  Signed in as <strong className="text-slate-900 dark:text-white">{user.name}</strong> ({user.role})
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full text-left py-2 text-sm font-semibold text-rose-500 hover:underline"
                >
                  Sign Out ({user.email})
                </button>
              </div>
            ) : (
              <div className="flex gap-2 px-3 pt-2">
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center py-2 rounded-lg bg-emerald-500 text-white text-sm font-semibold"
                >
                  Register
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
