'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Filter, Loader2, Search, SlidersHorizontal } from 'lucide-react';
import {
  webApi,
  type SubjectItem,
  type TeacherCardItem,
} from '@/lib/api';
import { TeacherCard } from '@/components/teachers/TeacherCard';

function TeachersDirectoryInner() {
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams.get('q') ?? '');
  const [mode, setMode] = useState(searchParams.get('mode') ?? '');
  const [subjectId, setSubjectId] = useState('');
  const [city, setCity] = useState('');
  const [maxRateRupees, setMaxRateRupees] = useState(2500);
  const [sortBy, setSortBy] = useState('rating');

  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    webApi
      .get<{ subjects: SubjectItem[] }>('/api/v1/subjects')
      .then((res) => setSubjects(res.subjects))
      .catch(() => undefined);
  }, []);

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (mode) params.set('mode', mode);
      if (subjectId) params.set('subjectId', subjectId);
      if (city.trim()) params.set('city', city.trim());
      params.set('maxRateMinor', String(maxRateRupees * 100));
      params.set('sortBy', sortBy);

      const res = await webApi.get<{ teachers: TeacherCardItem[] }>(
        `/api/v1/teachers?${params.toString()}`,
      );
      setTeachers(res.teachers);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach API. Ensure apps/api is running with your Cloud PostgreSQL URL.',
      );
    } finally {
      setLoading(false);
    }
  }, [q, mode, subjectId, city, maxRateRupees, sortBy]);

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">
            Find Verified Part-Time Teachers
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Filter by subject, online live classroom or home visit, city, and hourly rate.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-slate-400" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium outline-none"
          >
            <option value="rating">Top Rated</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="experience">Most Experienced</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <aside className="lg:col-span-3 space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 sticky top-24">
            <div className="flex items-center gap-2 font-bold text-sm">
              <Filter className="h-4 w-4 text-emerald-500" /> Filter Tutors
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-500">Keyword</label>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 bg-slate-50 dark:bg-slate-950">
                <Search className="h-4 w-4 text-slate-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Name, exam, skill..."
                  className="w-full bg-transparent text-sm outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-500">Subject</label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 outline-none"
              >
                <option value="">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-500">Delivery Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 outline-none"
              >
                <option value="">Online & Home Tuition</option>
                <option value="ONLINE">Online Live Classroom</option>
                <option value="IN_PERSON">In-Person Home Tuition</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-500">City</label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g., Bengaluru, Mumbai"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-500">Max Hourly Rate</span>
                <span className="text-emerald-500">₹{maxRateRupees}/hr</span>
              </div>
              <input
                type="range"
                min={300}
                max={3000}
                step={50}
                value={maxRateRupees}
                onChange={(e) => setMaxRateRupees(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
          </div>
        </aside>

        <div className="lg:col-span-9">
          {loading ? (
            <div className="flex items-center justify-center py-20 text-slate-500 gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
              Loading verified teachers...
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-700 dark:text-amber-300">
              {error}
            </div>
          ) : teachers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center text-slate-500">
              No verified teachers match your current filters. Try widening the rate or city.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {teachers.map((t) => (
                <TeacherCard key={t.id} teacher={t} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function TeachersPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-sm text-slate-500">Loading directory...</div>}>
      <TeachersDirectoryInner />
    </Suspense>
  );
}
