import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Video,
  Wallet,
} from 'lucide-react';
import { fetchServerCatalog } from '@/lib/server-catalog';
import { HomeSearchForm } from '@/components/home/HomeSearchForm';
import { HeroFeeSimulator } from '@/components/home/HeroFeeSimulator';
import { FeaturedTeachersSection } from '@/components/home/FeaturedTeachersSection';

export const revalidate = 30;

export default async function HomePage() {
  const catalog = await fetchServerCatalog({
    limit: 3,
    useDemoFallback: true,
  });

  return (
    <div className="relative overflow-hidden">
      {/* HERO SECTION */}
      <section className="gradient-mesh border-b border-slate-200/70 dark:border-slate-800/70">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <Sparkles className="h-3.5 w-3.5" />
                Pro-Grade Hybrid Tuition Marketplace • Web & Mobile App
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.08]">
                Book Verified Part-Time Teachers{' '}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400">
                  by the Hour.
                </span>
              </h1>

              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                Pick a teacher, choose <strong className="text-slate-900 dark:text-white">30m, 1h, 1.5h, 2h, or 3h</strong> slots, and pay securely into escrow. Learn online via live WebRTC & whiteboard, or book doorstep home tuition protected by <strong className="text-slate-900 dark:text-white">Start/End OTP check-in</strong>.
              </p>

              <HomeSearchForm />

              <div className="flex flex-wrap items-center gap-5 pt-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <BadgeCheck className="h-4 w-4 text-emerald-500" /> Admin KYC-Verified Tutors
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-4 w-4 text-amber-500" /> OTP Arrival Verification
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Wallet className="h-4 w-4 text-emerald-500" /> 12h Full Refund Shield
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <HeroFeeSimulator />
            </div>
          </div>
        </div>
      </section>

      {/* BENTO FACILITIES SECTION */}
      <section id="how-it-works" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Built for Real Learning, Verified Delivery & Zero Trust Gaps
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            Every workflow—from hourly slot locking to classroom delivery and payout reconciliation—runs through hardened API guarantees.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            {
              icon: CalendarClock,
              title: 'Atomic Hourly & Pack Booking',
              desc: 'Pick 30m, 1h, 1.5h, 2h, or 3h slots against live teacher calendars with PostgreSQL serializable overlap locks preventing double-booking.',
            },
            {
              icon: Video,
              title: 'Online WebRTC + Whiteboard',
              desc: 'Launch 1-on-1 video/audio classrooms with screen sharing, a synchronized multi-color collaborative whiteboard, live timer, and homework notes.',
            },
            {
              icon: KeyRound,
              title: 'Home Tuition Start & End OTP',
              desc: 'In-person classes generate hashed 6-digit arrival & completion OTPs held by the student so physical hours are verified before payout.',
            },
            {
              icon: Wallet,
              title: 'Escrow Ledger & Payouts',
              desc: 'Student funds stay safely in escrow until completion. Teachers track pending vs. available balance and withdraw via UPI or bank transfer.',
            },
            {
              icon: LockKeyhole,
              title: 'Enterprise Auth & Security',
              desc: 'Argon2id passwords, rotating refresh tokens with reuse detection, CSRF double-submit protection, magic-byte KYC upload checks, and 2FA.',
            },
            {
              icon: ShieldCheck,
              title: 'Complete Admin Command',
              desc: 'Full platform control: verify Teacher KYC documents, adjust commission %, resolve disputes, issue refunds, and inspect immutable audit logs.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 hover:border-emerald-500/40 transition-colors"
            >
              <div className="h-11 w-11 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center mb-4">
                <item.icon className="h-5 w-5" />
              </div>
              <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-2">{item.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* FEATURED TEACHERS */}
      <section className="border-y border-slate-200/80 dark:border-slate-800/80 bg-slate-100/50 dark:bg-slate-900/30">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                Featured Verified Teachers
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                KYC-approved educators ready for flexible hourly online or home sessions.
              </p>
            </div>
            <Link
              href="/teachers"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:text-emerald-500"
            >
              Explore all teachers <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <FeaturedTeachersSection
            initialTeachers={catalog.teachers}
            initialUsingFallback={catalog.usingFallback}
            teachersPath={catalog.teachersPath}
          />
        </div>
      </section>

      {/* THREE PORTALS SECTION */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 p-7 bg-white dark:bg-slate-900 space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Section 01 • Student
            </span>
            <h3 className="text-2xl font-bold text-slate-900 dark:text-white">Student Portal</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Search tutors, reserve 30m–3h slots, pay with Sandbox UPI/Cards or Wallet, reveal doorstep OTPs, attend whiteboard classes, and download receipts.
            </p>
            <Link
              href="/register?role=STUDENT"
              className="inline-flex items-center gap-2 text-sm font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Join as Student <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 p-7 bg-white dark:bg-slate-900 space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Section 02 • Teacher
            </span>
            <h3 className="text-2xl font-bold text-slate-900 dark:text-white">Teacher Studio</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Set your own hourly rate, configure weekly slots, upload KYC credentials, verify student OTPs at home visits, and withdraw earnings anytime.
            </p>
            <Link
              href="/register?role=TEACHER"
              className="inline-flex items-center gap-2 text-sm font-bold text-amber-600 dark:text-amber-400 hover:underline"
            >
              Apply as Part-Time Teacher <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="rounded-3xl border border-emerald-500/40 p-7 bg-gradient-to-br from-slate-900 to-slate-950 text-white space-y-4 shadow-xl">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 inline-flex items-center gap-1.5">
              <UserCheck className="h-3.5 w-3.5" /> Section 03 • Complete Access
            </span>
            <h3 className="text-2xl font-bold">Admin Command</h3>
            <p className="text-sm text-slate-300">
              Approve Teacher KYC docs, adjust 15% commission & refund rules, inspect bookings, settle disputes, approve payouts, and audit all security events.
            </p>
            <Link
              href="/admin"
              className="inline-flex items-center gap-2 text-sm font-bold text-emerald-400 hover:underline"
            >
              Open Admin Console <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
