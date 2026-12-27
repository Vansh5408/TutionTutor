'use client';

import React, { useEffect, useState } from 'react';
import { TeacherCard } from '@/components/teachers/TeacherCard';
import { primeSwrCache, swrGet } from '@/lib/swr';
import type { TeacherCardItem } from '@/lib/types';

export function FeaturedTeachersSection({
  initialTeachers,
  initialUsingFallback,
  teachersPath,
}: {
  initialTeachers: TeacherCardItem[];
  initialUsingFallback: boolean;
  teachersPath: string;
}) {
  const [teachers, setTeachers] = useState<TeacherCardItem[]>(initialTeachers);
  const [usingFallback, setUsingFallback] = useState(initialUsingFallback);

  if (!initialUsingFallback && initialTeachers.length > 0) {
    primeSwrCache(teachersPath, { teachers: initialTeachers });
  }

  useEffect(() => {
    const controller = new AbortController();
    // Silent background revalidation if SSR served fallback or stale data; never shows a loading spinner.
    swrGet<{ teachers: TeacherCardItem[] }>(teachersPath, {
      dedupIntervalMs: initialUsingFallback ? 0 : 30000,
      force: initialUsingFallback,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted && Array.isArray(res.teachers) && res.teachers.length > 0) {
          setTeachers(res.teachers);
          setUsingFallback(false);
        }
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, [teachersPath, initialUsingFallback]);

  return (
    <>
      {usingFallback && (
        <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          Showing curated preview tutors. Connect your PostgreSQL{' '}
          <code className="font-mono font-bold">DATABASE_URL</code> in{' '}
          <code className="font-mono font-bold">apps/api/.env</code> and run{' '}
          <code className="font-mono font-bold">pnpm db:seed</code> to load live teachers.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {teachers.map((teacher) => (
          <TeacherCard key={teacher.id} teacher={teacher} />
        ))}
      </div>
    </>
  );
}
