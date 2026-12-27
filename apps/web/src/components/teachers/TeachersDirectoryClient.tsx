'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Filter,
  Heart,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { TeacherCard } from '@/components/teachers/TeacherCard';
import { getSwrCache, isAbortError, primeSwrCache, swrGet } from '@/lib/swr';
import type { SubjectItem, TeacherCardItem } from '@/lib/types';

export interface TeachersInitialQuery {
  q: string;
  mode: string;
  subjectId: string;
  city: string;
  maxRateRupees: number;
  sortBy: string;
}

function buildQueryApiPath(query: {
  q: string;
  mode: string;
  subjectId: string;
  city: string;
  maxRateRupees: number;
  sortBy: string;
}): string {
  const params = new URLSearchParams();
  if (query.q.trim()) params.set('q', query.q.trim());
  if (query.mode) params.set('mode', query.mode);
  if (query.subjectId) params.set('subjectId', query.subjectId);
  if (query.city.trim()) params.set('city', query.city.trim());
  params.set('maxRateMinor', String(Math.round(query.maxRateRupees * 100)));
  params.set('sortBy', query.sortBy);
  return `/api/v1/teachers?${params.toString()}`;
}

export function TeachersDirectoryClient({
  initialTeachers,
  initialSubjects,
  initialUsingFallback,
  initialFetchedFromApi,
  initialQuery,
  initialPath,
}: {
  initialTeachers: TeacherCardItem[];
  initialSubjects: SubjectItem[];
  initialUsingFallback: boolean;
  initialFetchedFromApi: boolean;
  initialQuery: TeachersInitialQuery;
  initialPath: string;
}) {
  const { user, favoriteTeacherIds, formatDisplayMoney } = useApp();

  const [q, setQ] = useState(initialQuery.q);
  const [debouncedQ, setDebouncedQ] = useState(initialQuery.q);
  const [mode, setMode] = useState(initialQuery.mode);
  const [subjectId, setSubjectId] = useState(initialQuery.subjectId);
  const [city, setCity] = useState(initialQuery.city);
  const [debouncedCity, setDebouncedCity] = useState(initialQuery.city);
  const [maxRateRupees, setMaxRateRupees] = useState(initialQuery.maxRateRupees);
  const [sortBy, setSortBy] = useState(initialQuery.sortBy);
  const [savedOnly, setSavedOnly] = useState(false);

  const [subjects, setSubjects] = useState<SubjectItem[]>(initialSubjects);
  const [teachers, setTeachers] = useState<TeacherCardItem[]>(initialTeachers);
  const [usingFallback, setUsingFallback] = useState(initialUsingFallback);
  const [loading, setLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeRequestRef = useRef<AbortController | null>(null);
  const mountedInitialPathRef = useRef<boolean>(true);

  const currentPath = useMemo(
    () =>
      buildQueryApiPath({
        q: debouncedQ,
        mode,
        subjectId,
        city: debouncedCity,
        maxRateRupees,
        sortBy,
      }),
    [debouncedQ, mode, subjectId, debouncedCity, maxRateRupees, sortBy],
  );

  // Prime SWR cache with SSR-prefetched data so back/forth navigation renders instantaneously
  if (initialFetchedFromApi) {
    primeSwrCache(initialPath, { teachers: initialTeachers });
    primeSwrCache(currentPath, { teachers: initialTeachers });
    if (initialSubjects.length > 0) {
      primeSwrCache('/api/v1/subjects', { subjects: initialSubjects });
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q), 250);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCity(city), 250);
    return () => clearTimeout(timer);
  }, [city]);

  useEffect(() => {
    const controller = new AbortController();
    swrGet<{ subjects: SubjectItem[] }>('/api/v1/subjects', {
      dedupIntervalMs: initialFetchedFromApi && initialSubjects.length > 0 ? 30000 : 0,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted && Array.isArray(res.subjects)) {
          setSubjects(res.subjects);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [initialFetchedFromApi, initialSubjects.length]);

  const loadTeachers = useCallback(
    async (targetPath: string, opts: { force?: boolean; silent?: boolean } = {}) => {
      activeRequestRef.current?.abort();
      const controller = new AbortController();
      activeRequestRef.current = controller;

      const cached = getSwrCache<{ teachers: TeacherCardItem[] }>(targetPath);
      if (cached) {
        setTeachers(cached.data.teachers);
        setError(null);
        setLoading(false);
        setIsRefreshing(true);
      } else if (!opts.silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const res = await swrGet<{ teachers: TeacherCardItem[] }>(targetPath, {
          dedupIntervalMs: opts.force ? 0 : 15000,
          force: opts.force,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setTeachers(res.teachers);
        setUsingFallback(false);
        setError(null);
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        if (!opts.silent) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not reach API. Ensure apps/api is running with your PostgreSQL URL.',
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (mountedInitialPathRef.current) {
      mountedInitialPathRef.current = false;
      if (initialFetchedFromApi) {
        // SSR already fetched fresh data for this exact initial filter; zero duplicate call!
        return;
      }
      // SSR timed out or API was offline; run a silent background check without spinner
      void loadTeachers(currentPath, { force: true, silent: true });
      return () => {
        activeRequestRef.current?.abort();
      };
    }

    void loadTeachers(currentPath);
    return () => {
      activeRequestRef.current?.abort();
    };
  }, [currentPath, initialFetchedFromApi, loadTeachers]);

  const handleResetFilters = () => {
    setQ('');
    setDebouncedQ('');
    setMode('');
    setSubjectId('');
    setCity('');
    setDebouncedCity('');
    setMaxRateRupees(2500);
    setSortBy('rating');
    setSavedOnly(false);
  };

  const displayedTeachers = savedOnly
    ? teachers.filter((t) => favoriteTeacherIds.includes(t.id))
    : teachers;

  const hasActiveFilters =
    Boolean(q || mode || subjectId || city || savedOnly) || maxRateRupees !== 2500;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Find Verified Part-Time Teachers
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Filter by subject, online live classroom or home visit, city, and hourly rate.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isRefreshing && (
            <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 mr-1">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-500" />
              Updating
            </span>
          )}
          {user?.role === 'STUDENT' && (
            <button
              type="button"
              onClick={() => setSavedOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                savedOnly
                  ? 'border-rose-500 bg-rose-500/10 text-rose-500'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${savedOnly ? 'fill-rose-500' : ''}`} />
              Saved Only ({favoriteTeacherIds.length})
            </button>
          )}
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <select
              value={sortBy}
              aria-label="Sort teachers"
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-3.5 py-2 text-sm font-medium outline-none"
            >
              <option value="rating">Top Rated</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="experience">Most Experienced</option>
            </select>
          </div>
        </div>
      </div>

      {usingFallback && (
        <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3">
          <span>
            Showing curated preview tutors while the live API warms up or runs offline.
          </span>
          <button
            type="button"
            onClick={() => void loadTeachers(currentPath, { force: true })}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold shrink-0"
          >
            <RefreshCw className="h-3 w-3" /> Sync Live
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <aside className="lg:col-span-3 space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 sticky top-24">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                <Filter className="h-4 w-4 text-emerald-500" /> Filter Tutors
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Keyword
              </label>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 bg-slate-50 dark:bg-slate-950">
                <Search className="h-4 w-4 text-slate-400 shrink-0" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Name, exam, skill..."
                  className="w-full bg-transparent text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Subject
              </label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white outline-none"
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
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Delivery Mode
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white outline-none"
              >
                <option value="">Online & Home Tuition</option>
                <option value="ONLINE">Online Live Classroom</option>
                <option value="IN_PERSON">In-Person Home Tuition</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                City
              </label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g., Bengaluru, Mumbai"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-600 dark:text-slate-400">Max Hourly Rate</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {formatDisplayMoney(maxRateRupees * 100, 'INR')}/hr
                </span>
              </div>
              <input
                type="range"
                aria-label="Maximum hourly rate"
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
                />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-800 dark:text-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadTeachers(currentPath, { force: true })}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </button>
            </div>
          ) : displayedTeachers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {savedOnly
                  ? 'No saved teachers match your active filters.'
                  : 'No verified teachers match your current filters. Try widening the rate or city.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {displayedTeachers.map((t) => (
                <TeacherCard key={t.id} teacher={t} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
