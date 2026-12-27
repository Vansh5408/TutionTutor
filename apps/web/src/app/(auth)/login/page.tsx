'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { API_BASE_URL, webApi, type SessionUser } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const { refreshUser, notify } = useApp();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    webApi
      .get<{ configured: boolean }>('/api/v1/auth/google/status')
      .then((res) => setGoogleConfigured(res.configured))
      .catch(() => undefined);
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFormError(null);
    try {
      const res = await webApi.post<{ user: SessionUser }>('/api/v1/auth/login', {
        email: email.trim(),
        password,
        ...(needsTotp && totpCode ? { totpCode: totpCode.trim() } : {}),
        clientType: 'web',
      });
      await refreshUser(true);
      notify('success', `Welcome back, ${res.user.name}!`);
      if (res.user.role === 'ADMIN') router.push('/admin');
      else if (res.user.role === 'TEACHER') router.push('/teacher');
      else router.push('/student');
    } catch (err) {
      const apiErr = err as { code?: string; message?: string };
      if (apiErr.code === 'TOTP_REQUIRED') {
        setNeedsTotp(true);
        setFormError('Two-factor authentication is enabled. Enter your 6-digit authenticator code.');
        notify('info', 'Enter your 6-digit 2FA Authenticator code.');
      } else {
        const msg = apiErr.message ?? 'Sign in failed.';
        setFormError(msg);
        notify('error', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setNeedsTotp(false);
    setTotpCode('');
    setFormError(null);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 lg:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-5 rounded-3xl bg-gradient-to-br from-slate-900 to-slate-950 text-white p-8 flex flex-col justify-between border border-slate-800 shadow-2xl">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <ShieldCheck className="h-4 w-4" /> Defense-in-Depth Auth
            </span>
            <h1 className="text-3xl font-extrabold leading-tight">
              Sign in to TutorPulse
            </h1>
            <p className="text-sm text-slate-300">
              Protected by Argon2id hashing, HttpOnly rotating refresh cookies with reuse detection, CSRF double-submit guards, and optional TOTP 2FA.
            </p>
          </div>

          <div className="mt-8 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Seeded Demo Accounts (click to fill)
            </div>
            {[
              { label: 'Student Demo', e: 'student@tutorpulse.local', p: 'Student@123456' },
              { label: 'Teacher Demo', e: 'ananya.math@tutorpulse.local', p: 'Teacher@123456' },
              { label: 'Super Admin', e: 'admin@tutorpulse.local', p: 'Admin@123456' },
            ].map((item) => (
              <button
                key={item.e}
                type="button"
                onClick={() => fillDemo(item.e, item.p)}
                className="w-full text-left rounded-xl bg-slate-800/80 hover:bg-emerald-500/20 border border-slate-700 hover:border-emerald-500/50 px-3.5 py-2.5 text-xs transition-all"
              >
                <div className="font-bold text-emerald-400">{item.label}</div>
                <div className="text-slate-300 font-mono text-[11px]">{item.e}</div>
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleLogin}
          className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-xl space-y-5"
        >
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Welcome Back</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              New to TutorPulse?{' '}
              <Link href="/register" className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline">
                Create an account
              </Link>
            </p>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
              <span>{formError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Email Address
            </label>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5">
              <Mail className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-transparent py-3 text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Password
            </label>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5">
              <Lock className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                required
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full bg-transparent py-3 text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                aria-label={showPass ? 'Hide password' : 'Show password'}
                onClick={() => setShowPass((v) => !v)}
                className="text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {needsTotp && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <KeyRound className="h-3.5 w-3.5" /> 6-Digit 2FA Authenticator Code
              </label>
              <input
                required
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="w-full rounded-xl border border-amber-500/50 bg-amber-500/5 px-4 py-3 text-sm font-mono tracking-widest text-slate-900 dark:text-white outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white font-bold text-sm shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 transition-all"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Sign In Securely
          </button>

          <div className="relative py-2">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200 dark:border-slate-800" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white dark:bg-slate-900 px-3 text-slate-500 dark:text-slate-400">
                or
              </span>
            </div>
          </div>

          <a
            href={googleConfigured ? `${API_BASE_URL}/api/v1/auth/google` : '#'}
            onClick={(e) => {
              if (!googleConfigured) {
                e.preventDefault();
                notify(
                  'info',
                  'Add GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in apps/api/.env to activate Google Sign-In.',
                );
              }
            }}
            className="w-full py-3 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
          >
            Continue with Google {googleConfigured ? '' : '(Configure in .env)'}
          </a>
        </form>
      </div>
    </div>
  );
}
