'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { GraduationCap, Loader2, ShieldCheck, Users } from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { webApi } from '@/lib/api';

function RegisterInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { notify } = useApp();

  const initialRole =
    searchParams.get('role') === 'TEACHER' ? 'TEACHER' : 'STUDENT';
  const [role, setRole] = useState<'STUDENT' | 'TEACHER'>(initialRole);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const checks = [
    { label: '8+ chars', ok: password.length >= 8 },
    { label: 'Uppercase', ok: /[A-Z]/.test(password) },
    { label: 'Lowercase', ok: /[a-z]/.test(password) },
    { label: 'Number', ok: /[0-9]/.test(password) },
    { label: 'Symbol', ok: /[^A-Za-z0-9]/.test(password) },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await webApi.post('/api/v1/auth/register', {
        name: name.trim(),
        email: email.trim(),
        password,
        role,
        phone: phone.trim() || undefined,
        city: city.trim() || undefined,
      });
      notify('success', 'Account created! Sign in to enter your portal.');
      router.push('/login');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <form
        onSubmit={handleSubmit}
        className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-2xl space-y-6"
      >
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold">Create Your TutorPulse Account</h1>
          <p className="text-sm text-slate-500">
            Already registered?{' '}
            <Link href="/login" className="text-emerald-500 font-semibold hover:underline">
              Sign in here
            </Link>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setRole('STUDENT')}
            className={`p-4 rounded-2xl border text-left transition-all ${
              role === 'STUDENT'
                ? 'border-emerald-500 bg-emerald-500/10'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <GraduationCap className="h-5 w-5 text-emerald-500 mb-2" />
            <div className="font-bold text-sm">I am a Student</div>
            <div className="text-xs text-slate-500">Book tutors by the hour</div>
          </button>

          <button
            type="button"
            onClick={() => setRole('TEACHER')}
            className={`p-4 rounded-2xl border text-left transition-all ${
              role === 'TEACHER'
                ? 'border-amber-500 bg-amber-500/10'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <Users className="h-5 w-5 text-amber-500 mb-2" />
            <div className="font-bold text-sm">I am a Teacher</div>
            <div className="text-xs text-slate-500">Teach part-time & earn</div>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-500">Full Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Aarav Patel"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-500">Email</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-500">Phone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 9876543210"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-500">City</label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Bengaluru"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm outline-none"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-500">Strong Password</label>
          <input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters with symbol & number"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm outline-none"
          />
          <div className="flex flex-wrap gap-2">
            {checks.map((c) => (
              <span
                key={c.label}
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  c.ok
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                {c.label}
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-500 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
          Admin accounts cannot be self-registered for security. Teacher accounts go through KYC approval before appearing publicly.
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Register as {role === 'STUDENT' ? 'Student' : 'Teacher'}
        </button>
      </form>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-sm text-slate-500">Loading...</div>}>
      <RegisterInner />
    </Suspense>
  );
}
