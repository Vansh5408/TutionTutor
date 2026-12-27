'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BadgeCheck,
  Calculator,
  CalendarClock,
  KeyRound,
  Laptop,
  LockKeyhole,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Video,
  Wallet,
} from 'lucide-react';
import { calculateBookingQuote } from '@tutorpulse/shared';
import { useApp } from '@/components/providers/AppProviders';
import { webApi, type TeacherCardItem } from '@/lib/api';
import { TeacherCard } from '@/components/teachers/TeacherCard';

const DEMO_FALLBACK_TEACHERS: TeacherCardItem[] = [
  {
    id: 'demo-1',
    userId: 'u-1',
    headline: 'IIT Madras PhD • Calculus, JEE & IB Mathematics Specialist',
    bio: '9+ years mentoring school and university learners.',
    qualifications: 'PhD Mathematics (IIT Madras)',
    yearsExperience: 9,
    hourlyRateMinor: 85000,
    currency: 'INR',
    teachingMode: 'HYBRID',
    city: 'Bengaluru',
    locality: 'Indiranagar',
    serviceRadiusKm: 10,
    pack5DiscountBps: 800,
    pack10DiscountBps: 1500,
    instantBook: true,
    languages: ['English', 'Hindi'],
    kycStatus: 'APPROVED',
    isFeatured: true,
    averageRating: 4.94,
    totalReviews: 48,
    totalCompletedHours: 312,
    user: { id: 'u-1', name: 'Dr. Ananya Krishnan' },
    subjects: [
      {
        id: 'ts-1',
        subjectId: 's-1',
        gradeLevels: ['Class 11-12', 'JEE'],
        subject: { id: 's-1', name: 'Mathematics', slug: 'mathematics', category: 'STEM', isActive: true },
      },
    ],
  },
  {
    id: 'demo-2',
    userId: 'u-2',
    headline: 'Senior Staff Engineer • Python, DSA & System Design Mentor',
    bio: 'Practical coding & interview prep.',
    qualifications: 'B.Tech CSE (NIT Surathkal)',
    yearsExperience: 7,
    hourlyRateMinor: 110000,
    currency: 'INR',
    teachingMode: 'ONLINE',
    city: 'Pune',
    locality: 'Kothrud',
    serviceRadiusKm: 10,
    pack5DiscountBps: 800,
    pack10DiscountBps: 1500,
    instantBook: true,
    languages: ['English'],
    kycStatus: 'APPROVED',
    isFeatured: true,
    averageRating: 4.89,
    totalReviews: 34,
    totalCompletedHours: 215,
    user: { id: 'u-2', name: 'Rohan Kulkarni' },
    subjects: [
      {
        id: 'ts-2',
        subjectId: 's-2',
        gradeLevels: ['College', 'Beginners'],
        subject: { id: 's-2', name: 'Computer Science & Python', slug: 'cs', category: 'Tech', isActive: true },
      },
    ],
  },
  {
    id: 'demo-3',
    userId: 'u-3',
    headline: 'M.Sc. Physics & Chemistry • Home Tuition + Live Whiteboard',
    bio: 'CBSE, ICSE & NEET diagnostic sessions.',
    qualifications: 'M.Sc. Physics, B.Ed.',
    yearsExperience: 6,
    hourlyRateMinor: 60000,
    currency: 'INR',
    teachingMode: 'HYBRID',
    city: 'Mumbai',
    locality: 'Bandra West',
    serviceRadiusKm: 12,
    pack5DiscountBps: 800,
    pack10DiscountBps: 1500,
    instantBook: true,
    languages: ['English', 'Marathi'],
    kycStatus: 'APPROVED',
    isFeatured: true,
    averageRating: 4.85,
    totalReviews: 29,
    totalCompletedHours: 190,
    user: { id: 'u-3', name: 'Meera Deshmukh' },
    subjects: [
      {
        id: 'ts-3',
        subjectId: 's-3',
        gradeLevels: ['Class 9-12', 'NEET'],
        subject: { id: 's-3', name: 'Physics', slug: 'physics', category: 'STEM', isActive: true },
      },
    ],
  },
];

export default function HomePage() {
  const router = useRouter();
  const { formatDisplayMoney } = useApp();
  const [searchText, setSearchText] = useState('');
  const [searchMode, setSearchMode] = useState<string>('');
  const [featuredTeachers, setFeaturedTeachers] = useState<TeacherCardItem[]>([]);
  const [usingFallback, setUsingFallback] = useState(false);

  // Interactive Hero Hourly Quote Simulator
  const [simHourlyMinor, setSimHourlyMinor] = useState(70000);
  const [simDuration, setSimDuration] = useState(90);
  const [simPack, setSimPack] = useState<1 | 5 | 10>(1);

  const simQuote = useMemo(() => {
    const packBps = simPack === 10 ? 1500 : simPack === 5 ? 800 : 0;
    return calculateBookingQuote({
      hourlyRateMinor: simHourlyMinor,
      durationMinutes: simDuration,
      sessionCount: simPack,
      packDiscountBps: packBps,
      commissionBps: 1500,
    });
  }, [simHourlyMinor, simDuration, simPack]);

  useEffect(() => {
    webApi
      .get<{ teachers: TeacherCardItem[] }>('/api/v1/teachers?limit=3')
      .then((res) => {
        if (res.teachers.length > 0) {
          setFeaturedTeachers(res.teachers);
        } else {
          setFeaturedTeachers(DEMO_FALLBACK_TEACHERS);
          setUsingFallback(true);
        }
      })
      .catch(() => {
        setFeaturedTeachers(DEMO_FALLBACK_TEACHERS);
        setUsingFallback(true);
      });
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (searchText.trim()) params.set('q', searchText.trim());
    if (searchMode) params.set('mode', searchMode);
    router.push(`/teachers?${params.toString()}`);
  };

  return (
    <div className="relative overflow-hidden">
      {/* HERO SECTION */}
      <section className="gradient-mesh border-b border-slate-200/70 dark:border-slate-800/70">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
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

              {/* QUICK SEARCH BAR */}
              <form
                onSubmit={handleSearch}
                className="p-2 rounded-2xl glass-panel shadow-xl flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <div className="flex items-center gap-2.5 flex-1 px-3 py-2">
                  <Search className="h-5 w-5 text-emerald-500 shrink-0" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Subject, city, or teacher (e.g., Calculus, Python, Bengaluru)"
                    className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
                  />
                </div>
                <select
                  value={searchMode}
                  onChange={(e) => setSearchMode(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-medium outline-none"
                >
                  <option value="">All Modes</option>
                  <option value="ONLINE">Online Live</option>
                  <option value="IN_PERSON">Home Tuition</option>
                </select>
                <button
                  type="submit"
                  className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 transition-all"
                >
                  Find Tutors <ArrowRight className="h-4 w-4" />
                </button>
              </form>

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

            {/* INTERACTIVE HERO HOURLY SIMULATOR */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl glass-panel p-6 shadow-2xl space-y-5 border border-emerald-500/20">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calculator className="h-5 w-5 text-emerald-500" />
                    <h2 className="font-bold text-slate-900 dark:text-white">
                      Live Hourly Fee Simulator
                    </h2>
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-500">
                    Escrow Protected
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-slate-500">Teacher Hourly Rate</span>
                    <span className="text-slate-900 dark:text-white">
                      {formatDisplayMoney(simHourlyMinor, 'INR')}/hr
                    </span>
                  </div>
                  <input
                    type="range"
                    min={30000}
                    max={200000}
                    step={5000}
                    value={simHourlyMinor}
                    onChange={(e) => setSimHourlyMinor(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-semibold text-slate-500">
                    Session Duration
                  </span>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[30, 60, 90, 120, 180].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSimDuration(m)}
                        className={`py-2 rounded-xl text-xs font-bold transition-all ${
                          simDuration === m
                            ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/25'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m < 60 ? `${m}m` : `${m / 60}h`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-semibold text-slate-500">
                    Single vs. Multi-Session Pack
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { count: 1 as const, label: 'Single Slot' },
                      { count: 5 as const, label: '5-Pack (-8%)' },
                      { count: 10 as const, label: '10-Pack (-15%)' },
                    ].map((p) => (
                      <button
                        key={p.count}
                        type="button"
                        onClick={() => setSimPack(p.count)}
                        className={`py-2 px-2 rounded-xl text-xs font-bold transition-all ${
                          simPack === p.count
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-100/90 dark:bg-slate-950/70 p-4 space-y-2 text-sm border border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between text-slate-500">
                    <span>Base Tuition</span>
                    <span>{formatDisplayMoney(simQuote.baseTuitionMinor, 'INR')}</span>
                  </div>
                  {simQuote.packDiscountMinor > 0 && (
                    <div className="flex justify-between text-emerald-500 font-medium">
                      <span>Pack Savings</span>
                      <span>-{formatDisplayMoney(simQuote.packDiscountMinor, 'INR')}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-extrabold text-base pt-2 border-t border-slate-200 dark:border-slate-800">
                    <span>Student Pays into Escrow</span>
                    <span className="text-emerald-500">
                      {formatDisplayMoney(simQuote.studentTotalMinor, 'INR')}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Teacher Net (after 15% platform fee)</span>
                    <span>{formatDisplayMoney(simQuote.teacherNetMinor, 'INR')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* BENTO FACILITIES SECTION */}
      <section id="how-it-works" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
          <h2 className="text-3xl font-extrabold tracking-tight">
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
              desc: 'Launch 1-on-1 video/audio classrooms with a synchronized multi-color collaborative whiteboard, live timer, and homework attachments.',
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
              <h3 className="font-bold text-lg mb-2">{item.title}</h3>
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
              <h2 className="text-3xl font-extrabold tracking-tight">
                Featured Verified Teachers
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                KYC-approved educators ready for flexible hourly online or home sessions.
              </p>
            </div>
            <Link
              href="/teachers"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-500 hover:text-emerald-400"
            >
              Explore all teachers <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {usingFallback && (
            <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
              Showing curated preview tutors. Connect your Supabase/Neon `DATABASE_URL` in `apps/api/.env` and run `pnpm db:seed` to load live teachers from your Cloud PostgreSQL database.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {featuredTeachers.map((teacher) => (
              <TeacherCard key={teacher.id} teacher={teacher} />
            ))}
          </div>
        </div>
      </section>

      {/* THREE PORTALS SECTION */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 p-7 bg-white dark:bg-slate-900 space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-500">
              Section 01 • Student
            </span>
            <h3 className="text-2xl font-bold">Student Portal</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Search tutors, reserve 30m–3h slots, pay with Sandbox UPI/Cards or Wallet, reveal doorstep OTPs, attend whiteboard classes, and download homework.
            </p>
            <Link
              href="/register?role=STUDENT"
              className="inline-flex items-center gap-2 text-sm font-bold text-emerald-500 hover:underline"
            >
              Join as Student <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 p-7 bg-white dark:bg-slate-900 space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-500">
              Section 02 • Teacher
            </span>
            <h3 className="text-2xl font-bold">Teacher Studio</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Set your own hourly rate, configure weekly slots, upload KYC credentials, verify student OTPs at home visits, and withdraw earnings anytime.
            </p>
            <Link
              href="/register?role=TEACHER"
              className="inline-flex items-center gap-2 text-sm font-bold text-amber-500 hover:underline"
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
