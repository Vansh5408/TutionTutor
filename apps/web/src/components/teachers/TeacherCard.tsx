'use client';

import Link from 'next/link';
import {
  BadgeCheck,
  Clock,
  Laptop,
  MapPin,
  Star,
  Users,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import type { TeacherCardItem } from '@/lib/api';

export function TeacherCard({ teacher }: { teacher: TeacherCardItem }) {
  const { formatDisplayMoney } = useApp();

  return (
    <div className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5 shadow-sm hover:shadow-xl hover:border-emerald-500/40 transition-all duration-200 flex flex-col justify-between">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-bold text-lg flex items-center justify-center shadow-md shadow-emerald-500/20 shrink-0">
              {teacher.user.name
                .split(' ')
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="font-bold text-slate-900 dark:text-white group-hover:text-emerald-500 transition-colors">
                  {teacher.user.name}
                </h3>
                <BadgeCheck className="h-4 w-4 text-emerald-500 shrink-0" />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <MapPin className="h-3 w-3" />
                {teacher.city}
                {teacher.locality ? ` • ${teacher.locality}` : ''}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-lg font-extrabold text-slate-900 dark:text-white">
              {formatDisplayMoney(teacher.hourlyRateMinor, teacher.currency)}
            </div>
            <div className="text-[11px] font-medium text-slate-500">per hour</div>
          </div>
        </div>

        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 line-clamp-2">
          {teacher.headline}
        </p>

        <div className="flex flex-wrap gap-1.5">
          {teacher.subjects.slice(0, 3).map((s) => (
            <span
              key={s.id}
              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              {s.subject.name}
            </span>
          ))}
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
          <span className="inline-flex items-center gap-1 font-semibold text-amber-500">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {teacher.averageRating > 0 ? teacher.averageRating.toFixed(2) : 'New'}
            <span className="text-slate-400 font-normal">
              ({teacher.totalReviews})
            </span>
          </span>

          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {teacher.yearsExperience}y exp • {Math.round(teacher.totalCompletedHours)}h taught
          </span>
        </div>
      </div>

      <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          {teacher.teachingMode === 'ONLINE' ? (
            <>
              <Laptop className="h-3.5 w-3.5" /> Online Live
            </>
          ) : teacher.teachingMode === 'IN_PERSON' ? (
            <>
              <Users className="h-3.5 w-3.5" /> Home Visit
            </>
          ) : (
            <>
              <Laptop className="h-3.5 w-3.5" /> Online + Home
            </>
          )}
        </span>

        <Link
          href={`/teachers/${teacher.id}`}
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors"
        >
          View & Book
        </Link>
      </div>
    </div>
  );
}
