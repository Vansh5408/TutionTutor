'use client';

import Link from 'next/link';
import {
  BadgeCheck,
  Clock,
  Heart,
  Laptop,
  Loader2,
  MapPin,
  Star,
  Users,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import type { TeacherCardItem } from '@/lib/api';

export function TeacherCard({ teacher }: { teacher: TeacherCardItem }) {
  const {
    formatDisplayMoney,
    favoriteTeacherIds,
    togglingFavoriteId,
    toggleFavorite,
  } = useApp();

  const isFavorite = favoriteTeacherIds.includes(teacher.id);
  const isToggling = togglingFavoriteId === teacher.id;

  return (
    <div className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5 shadow-sm hover:shadow-xl hover:border-emerald-500/40 transition-all duration-200 flex flex-col justify-between">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-bold text-lg flex items-center justify-center shadow-md shadow-emerald-500/20 shrink-0">
              {teacher.user.name
                .split(' ')
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="font-bold text-slate-900 dark:text-white group-hover:text-emerald-500 transition-colors truncate">
                  {teacher.user.name}
                </h3>
                <BadgeCheck className="h-4 w-4 text-emerald-500 shrink-0" />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1 truncate">
                <MapPin className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {teacher.city}
                  {teacher.locality ? ` • ${teacher.locality}` : ''}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 shrink-0">
            <div className="text-right">
              <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                {formatDisplayMoney(teacher.hourlyRateMinor, teacher.currency)}
              </div>
              <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                per hour
              </div>
            </div>
            <button
              type="button"
              disabled={isToggling}
              onClick={() => void toggleFavorite(teacher.id)}
              aria-label={isFavorite ? 'Remove from saved tutors' : 'Save tutor'}
              title={isFavorite ? 'Remove from saved tutors' : 'Save tutor'}
              className={`p-2 rounded-xl border transition-all ${
                isFavorite
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-500 hover:border-rose-500/40'
              }`}
            >
              {isToggling ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Heart className={`h-4 w-4 ${isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
              )}
            </button>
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

        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 pt-1">
          <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {teacher.averageRating > 0 ? teacher.averageRating.toFixed(2) : 'New'}
            <span className="text-slate-500 dark:text-slate-400 font-normal">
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
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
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
