'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { webApi, type AuthSessionItem } from '@/lib/api';

function summarizeUserAgent(ua?: string | null, label?: string | null): string {
  if (!ua) return label ? `${label} session` : 'Browser / App session';
  if (ua.includes('Expo') || ua.includes('ReactNative') || label === 'mobile') {
    return 'TutorPulse Mobile App';
  }
  if (ua.includes('Edg/')) return 'Microsoft Edge';
  if (ua.includes('Chrome/')) return 'Google Chrome';
  if (ua.includes('Firefox/')) return 'Mozilla Firefox';
  if (ua.includes('Safari/')) return 'Apple Safari';
  return ua.slice(0, 48);
}

export function SecuritySettingsPanel() {
  const { user, refreshUser, setUser, notify } = useApp();
  const router = useRouter();

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  // TOTP 2FA state
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [loadingTotp, setLoadingTotp] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'secret' | 'uri' | null>(null);

  // Sessions state
  const [sessions, setSessions] = useState<AuthSessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    setSessionsError(null);
    try {
      const res = await webApi.get<{ sessions: AuthSessionItem[] }>('/api/v1/auth/sessions');
      setSessions(res.sessions ?? []);
    } catch (err) {
      setSessionsError(
        err instanceof Error ? err.message : 'Could not load active device sessions.',
      );
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void loadSessions();
    }
  }, [user, loadSessions]);

  const handleCopy = async (text: string, which: 'secret' | 'uri') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(which);
      notify('success', which === 'secret' ? '2FA secret copied.' : 'otpauth URI copied.');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      notify('error', 'Clipboard access unavailable.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPassword(true);
    try {
      await webApi.post('/api/v1/auth/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      notify('success', 'Password updated and other sessions rotated.');
      void loadSessions();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Password change failed.');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleStartTotp = async () => {
    setLoadingTotp(true);
    try {
      const res = await webApi.post<{ secret: string; otpauthUri: string }>(
        '/api/v1/auth/totp/setup',
        {},
      );
      setTotpSetup(res);
      setTotpCode('');
      notify('info', 'Scan or copy the 2FA secret into your authenticator app, then verify a 6-digit code.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to initialize 2FA setup.');
    } finally {
      setLoadingTotp(false);
    }
  };

  const handleConfirmTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(totpCode.trim())) {
      notify('error', 'Enter a valid 6-digit authenticator code.');
      return;
    }
    setLoadingTotp(true);
    try {
      await webApi.post('/api/v1/auth/totp/confirm', { code: totpCode.trim() });
      setTotpSetup(null);
      setTotpCode('');
      await refreshUser();
      notify('success', 'Two-Factor Authentication (2FA) is now enabled!');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setLoadingTotp(false);
    }
  };

  const handleDisableTotp = async () => {
    setLoadingTotp(true);
    try {
      await webApi.post('/api/v1/auth/totp/disable', {});
      setTotpSetup(null);
      setTotpCode('');
      await refreshUser();
      notify('info', 'Two-Factor Authentication has been disabled.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to disable 2FA.');
    } finally {
      setLoadingTotp(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setRevokingId(sessionId);
    try {
      await webApi.delete(`/api/v1/auth/sessions/${sessionId}`);
      notify('success', 'Device session revoked.');
      void loadSessions();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not revoke session.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleLogoutAllDevices = async () => {
    setLoggingOutAll(true);
    try {
      await webApi.post('/api/v1/auth/logout-all', {});
      setUser(null);
      notify('info', 'All active sessions across all devices have been revoked.');
      router.push('/login');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Logout all devices failed.');
    } finally {
      setLoggingOutAll(false);
    }
  };

  if (!user) return null;

  const passwordChecks = [
    { label: '8+ chars', ok: newPassword.length >= 8 },
    { label: 'Upper', ok: /[A-Z]/.test(newPassword) },
    { label: 'Lower', ok: /[a-z]/.test(newPassword) },
    { label: 'Number', ok: /[0-9]/.test(newPassword) },
    { label: 'Symbol', ok: /[^A-Za-z0-9]/.test(newPassword) },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* TOTP 2FA CARD */}
        <div className="lg:col-span-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-emerald-500" />
                Two-Factor Authentication (TOTP 2FA)
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Protect your account with a 6-digit time-based code from Google Authenticator, Authy, or 1Password.
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                user.totpEnabled
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              {user.totpEnabled ? '2FA Enabled' : '2FA Off'}
            </span>
          </div>

          {user.totpEnabled ? (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                Your account requires a 6-digit authenticator code on every sign-in.
              </div>
              <button
                type="button"
                disabled={loadingTotp}
                onClick={() => void handleDisableTotp()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold hover:bg-rose-500/20 disabled:opacity-50"
              >
                {loadingTotp && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Disable 2FA
              </button>
            </div>
          ) : totpSetup ? (
            <form onSubmit={handleConfirmTotp} className="space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                    <span>Manual Secret Key (Base32)</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(totpSetup.secret, 'secret')}
                      className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      {copiedKey === 'secret' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      Copy Secret
                    </button>
                  </div>
                  <div className="font-mono text-sm font-bold tracking-wider break-all p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-emerald-400 select-all">
                    {totpSetup.secret}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                    <span>Provisioning URI (otpauth://)</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(totpSetup.otpauthUri, 'uri')}
                      className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      {copiedKey === 'uri' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      Copy URI
                    </button>
                  </div>
                  <div className="font-mono text-[11px] break-all p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 select-all">
                    {totpSetup.otpauthUri}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Enter 6-Digit Code to Confirm 2FA
                </label>
                <div className="flex gap-2">
                  <input
                    required
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 font-mono text-base tracking-widest text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={loadingTotp}
                    className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {loadingTotp && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Verify & Enable
                  </button>
                  <button
                    type="button"
                    onClick={() => setTotpSetup(null)}
                    className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <span>
                  2FA is currently disabled. Enabling TOTP adds a second verification step when signing in on Web or Mobile.
                </span>
              </div>
              <button
                type="button"
                disabled={loadingTotp}
                onClick={() => void handleStartTotp()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-md shadow-emerald-500/20 disabled:opacity-50"
              >
                {loadingTotp && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Set Up Authenticator 2FA
              </button>
            </div>
          )}
        </div>

        {/* CHANGE PASSWORD CARD */}
        <form
          onSubmit={handleChangePassword}
          className="lg:col-span-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Lock className="h-5 w-5 text-emerald-500" />
              Change Password
            </h2>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-emerald-500 inline-flex items-center gap-1"
            >
              {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showPasswords ? 'Hide' : 'Show'}
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Current Password
            </label>
            <input
              required
              type={showPasswords ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white outline-none focus:border-emerald-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              New Strong Password
            </label>
            <input
              required
              type={showPasswords ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 8 chars with symbol & number"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white outline-none focus:border-emerald-500"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {passwordChecks.map((c) => (
                <span
                  key={c.label}
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                    c.ok
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {c.label}
                </span>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={changingPassword}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 transition-colors"
          >
            {changingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Update Password
          </button>
        </form>
      </div>

      {/* ACTIVE DEVICE SESSIONS */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Active Device Sessions
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Review signed-in web & mobile sessions backed by rotating refresh tokens.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSessions()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingSessions ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              disabled={loggingOutAll}
              onClick={() => void handleLogoutAllDevices()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
            >
              {loggingOutAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
              Logout All Devices
            </button>
          </div>
        </div>

        {loadingSessions ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
            Loading device sessions...
          </div>
        ) : sessionsError ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
            <span>{sessionsError}</span>
            <button type="button" onClick={() => void loadSessions()} className="font-bold underline">
              Retry
            </button>
          </div>
        ) : sessions.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No active sessions found.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {sessions.map((s) => {
              const isMobile = s.deviceLabel === 'mobile' || s.userAgent?.includes('Expo');
              const isRevoked = Boolean(s.revokedAt);
              return (
                <div
                  key={s.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-emerald-500 shrink-0">
                      {isMobile ? (
                        <Smartphone className="h-5 w-5" />
                      ) : (
                        <Laptop className="h-5 w-5" />
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {summarizeUserAgent(s.userAgent, s.deviceLabel)}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {s.deviceLabel ?? 'web'}
                        </span>
                        {s.isCurrent && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                            Current Session
                          </span>
                        )}
                        {isRevoked && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-500">
                            Revoked
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        IP: <span className="font-mono">{s.ipAddress ?? 'unknown'}</span> • Signed in{' '}
                        {new Date(s.createdAt).toLocaleString()} • Expires{' '}
                        {new Date(s.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  {!isRevoked && (
                    <button
                      type="button"
                      disabled={revokingId === s.id}
                      onClick={() => void handleRevokeSession(s.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-500/10 disabled:opacity-50 self-start sm:self-center"
                    >
                      {revokingId === s.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Revoke
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
