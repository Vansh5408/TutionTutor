'use client';

import React, { useMemo, useState } from 'react';
import { BarChart3, Laptop, PieChart, TrendingUp, Users } from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';

export interface AnalyticsBucketPoint {
  date?: string;
  month?: string;
  label: string;
  bookingsCount: number;
  completedCount?: number;
  grossVolumeMinor: number;
  platformRevenueMinor: number;
}

export interface StatusBreakdownItem {
  status: string;
  count: number;
}

export interface TopSubjectItem {
  subjectId: string;
  name: string;
  category?: string;
  bookingsCount: number;
  grossVolumeMinor: number;
  platformRevenueMinor: number;
}

export interface AdminAnalyticsPayload {
  daily?: AnalyticsBucketPoint[];
  monthly?: AnalyticsBucketPoint[];
  topSubjects?: TopSubjectItem[];
  statusBreakdown?: StatusBreakdownItem[];
  modeBreakdown?: {
    ONLINE: number;
    IN_PERSON: number;
  };
}

const STATUS_COLORS: Record<string, string> = {
  COMPLETED: '#10b981',
  CONFIRMED: '#0ea5e9',
  IN_PROGRESS: '#6366f1',
  PENDING_PAYMENT: '#f59e0b',
  CANCELLED: '#94a3b8',
  REFUNDED: '#f97316',
  DISPUTED: '#f43f5e',
};

export function AdminAnalyticsSection({
  analytics,
  loading,
}: {
  analytics: AdminAnalyticsPayload | null;
  loading: boolean;
}) {
  const { formatDisplayMoney } = useApp();
  const [timeframe, setTimeframe] = useState<'daily' | 'monthly'>('daily');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const series = useMemo(() => {
    const raw =
      timeframe === 'daily'
        ? (analytics?.daily ?? [])
        : (analytics?.monthly ?? []);
    return raw.map((d) => ({
      key: d.date ?? d.month ?? d.label,
      label: d.label,
      bookings: d.bookingsCount ?? 0,
      grossMinor: d.grossVolumeMinor ?? 0,
      commissionMinor: d.platformRevenueMinor ?? 0,
    }));
  }, [analytics, timeframe]);

  const statusItems = useMemo(() => {
    const all = analytics?.statusBreakdown ?? [];
    const nonZero = all.filter((s) => s.count > 0);
    return nonZero.length > 0 ? nonZero : all;
  }, [analytics]);

  const topSubjects = analytics?.topSubjects ?? [];
  const modeBreakdown = analytics?.modeBreakdown;

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        <div className="lg:col-span-4 h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-xs text-slate-600 dark:text-slate-400">
        Analytics timeseries data unavailable right now.
      </div>
    );
  }

  const maxGross = Math.max(1, ...series.map((d) => d.grossMinor));
  const totalStatusCount = Math.max(
    1,
    statusItems.reduce((acc, item) => acc + item.count, 0),
  );
  const maxSubjectCount = Math.max(1, ...topSubjects.map((s) => s.bookingsCount));

  const svgWidth = 640;
  const svgHeight = 220;
  const chartTop = 20;
  const chartBottom = 185;
  const chartHeight = chartBottom - chartTop;
  const slotWidth = series.length > 0 ? (svgWidth - 40) / series.length : 60;
  const barWidth = Math.max(16, Math.min(44, slotWidth * 0.54));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* REVENUE & BOOKINGS SVG BAR CHART */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-500" />
                {timeframe === 'daily' ? '7-Day' : '6-Month'} Gross Volume & Commission
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Hover bars to inspect gross volume, platform fee, and bookings.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-950 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setTimeframe('daily');
                    setHoveredIdx(null);
                  }}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    timeframe === 'daily'
                      ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  7 Days
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimeframe('monthly');
                    setHoveredIdx(null);
                  }}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    timeframe === 'monthly'
                      ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  6 Months
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Gross Volume
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Commission Revenue
              </span>
            </div>
            {hoveredIdx !== null && series[hoveredIdx] && (
              <div className="px-3 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/30 font-semibold text-emerald-700 dark:text-emerald-300">
                {series[hoveredIdx].label}:{' '}
                {formatDisplayMoney(series[hoveredIdx].grossMinor, 'INR')} (Fee:{' '}
                {formatDisplayMoney(series[hoveredIdx].commissionMinor, 'INR')}) •{' '}
                {series[hoveredIdx].bookings} bookings
              </div>
            )}
          </div>

          {series.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No booking timeseries recorded yet.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full h-56 select-none"
                role="img"
                aria-label="Revenue and booking volume chart"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = chartBottom - frac * chartHeight;
                  return (
                    <line
                      key={frac}
                      x1={20}
                      x2={svgWidth - 20}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeDasharray="3 3"
                    />
                  );
                })}

                {series.map((point, idx) => {
                  const xCenter = 20 + idx * slotWidth + slotWidth / 2;
                  const grossH =
                    point.grossMinor > 0
                      ? Math.max(8, (point.grossMinor / maxGross) * chartHeight)
                      : 3;
                  const commH =
                    point.commissionMinor > 0
                      ? Math.max(4, (point.commissionMinor / maxGross) * chartHeight)
                      : 0;
                  const yGross = chartBottom - grossH;
                  const yComm = chartBottom - commH;
                  const isHovered = hoveredIdx === idx;

                  return (
                    <g
                      key={point.key}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={xCenter - barWidth / 2}
                        y={yGross}
                        width={barWidth}
                        height={grossH}
                        rx={6}
                        fill={isHovered ? '#34d399' : '#10b981'}
                        opacity={point.grossMinor > 0 ? 0.92 : 0.22}
                      />
                      {commH > 0 && (
                        <rect
                          x={xCenter - barWidth / 2}
                          y={yComm}
                          width={barWidth}
                          height={commH}
                          rx={4}
                          fill="#f59e0b"
                          opacity={0.95}
                        />
                      )}
                      {point.bookings > 0 && (
                        <text
                          x={xCenter}
                          y={Math.max(12, yGross - 6)}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="700"
                          fill="currentColor"
                          className="text-slate-700 dark:text-slate-200"
                        >
                          {point.bookings}
                        </text>
                      )}
                      <text
                        x={xCenter}
                        y={svgHeight - 10}
                        textAnchor="middle"
                        fontSize="10"
                        fill="currentColor"
                        className="text-slate-500 dark:text-slate-400"
                      >
                        {point.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* BOOKING STATUS & MODE MIX */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <PieChart className="h-4 w-4 text-amber-500" />
            Booking Status Mix
          </h3>

          {statusItems.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
              No booking status breakdown yet.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                {statusItems.map((s) => (
                  <div
                    key={s.status}
                    title={`${s.status}: ${s.count}`}
                    style={{
                      width: `${(s.count / totalStatusCount) * 100}%`,
                      backgroundColor: STATUS_COLORS[s.status] ?? '#64748b',
                    }}
                  />
                ))}
              </div>

              <div className="space-y-2 pt-1">
                {statusItems.map((s) => {
                  const pct = Math.round((s.count / totalStatusCount) * 100);
                  return (
                    <div
                      key={s.status}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: STATUS_COLORS[s.status] ?? '#64748b',
                          }}
                        />
                        {s.status.replace(/_/g, ' ')}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {s.count}{' '}
                        <span className="text-slate-500 dark:text-slate-400 font-normal">
                          ({pct}%)
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {modeBreakdown && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Laptop className="h-3.5 w-3.5 text-emerald-500" /> Online
                </div>
                <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {modeBreakdown.ONLINE}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Users className="h-3.5 w-3.5 text-amber-500" /> Home Visit
                </div>
                <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {modeBreakdown.IN_PERSON}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* TOP SUBJECTS BAR CHART */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-sky-500" />
          Top Subjects by Bookings & Volume
        </h3>
        {topSubjects.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Subject analytics will appear as bookings accumulate.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {topSubjects.map((sub) => {
              const widthPct = Math.max(
                8,
                Math.round((sub.bookingsCount / maxSubjectCount) * 100),
              );
              return (
                <div key={sub.subjectId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      {sub.name}
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-400">
                      {sub.bookingsCount} sessions •{' '}
                      <strong className="text-emerald-600 dark:text-emerald-400">
                        {formatDisplayMoney(sub.grossVolumeMinor, 'INR')}
                      </strong>
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-500"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
