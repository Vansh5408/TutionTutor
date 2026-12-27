import Link from 'next/link';
import { GraduationCap, Lock, ShieldCheck } from 'lucide-react';

export function Footer() {
  return (
    <footer className="no-print border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-950">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2 space-y-3">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-emerald-500 text-white flex items-center justify-center">
                <GraduationCap className="h-4 w-4" />
              </div>
              <span className="text-lg font-bold text-slate-900 dark:text-white">
                Tutor<span className="text-emerald-500">Pulse</span>
              </span>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md">
              Enterprise-grade part-time tuition marketplace for flexible hourly learning—online via live interactive whiteboard or in-person with OTP arrival verification and escrow protection.
            </p>
            <div className="flex flex-wrap gap-3 pt-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> KYC-Verified Tutors
              </span>
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3.5 w-3.5 text-emerald-500" /> Escrow & RBAC Protected
              </span>
            </div>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Platform</h4>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li><Link href="/teachers" className="hover:text-emerald-500 transition-colors">Browse Teachers</Link></li>
              <li><Link href="/register?role=STUDENT" className="hover:text-emerald-500 transition-colors">Student Sign Up</Link></li>
              <li><Link href="/register?role=TEACHER" className="hover:text-emerald-500 transition-colors">Teach Part-Time</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Portals</h4>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li><Link href="/student" className="hover:text-emerald-500 transition-colors">Student Portal</Link></li>
              <li><Link href="/teacher" className="hover:text-emerald-500 transition-colors">Teacher Studio</Link></li>
              <li><Link href="/admin" className="hover:text-emerald-500 transition-colors">Admin Command Center</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-200 dark:border-slate-800/80 flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
          <p>© {new Date().getFullYear()} TutorPulse Technologies. Built with Argon2id, Rotating JWTs & Escrow Ledger.</p>
          <p>Web + React Native Expo App • Unified API</p>
        </div>
      </div>
    </footer>
  );
}
