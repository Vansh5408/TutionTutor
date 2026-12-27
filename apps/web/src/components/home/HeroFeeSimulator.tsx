'use client';

import React, { useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import { calculateBookingQuote } from '@tutorpulse/shared';
import { useApp } from '@/components/providers/AppProviders';

export function HeroFeeSimulator() {
  const { formatDisplayMoney } = useApp();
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

  return (
    <div className="rounded-3xl glass-panel p-6 shadow-2xl space-y-5 border border-emerald-500/20">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calculator className="h-5 w-5 text-emerald-500" />
          <h2 className="font-bold text-slate-900 dark:text-white">
            Live Hourly Fee Simulator
          </h2>
        </div>
        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
          Escrow Protected
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex justify-between text-xs font-semibold">
          <span className="text-slate-600 dark:text-slate-400">Teacher Hourly Rate</span>
          <span className="text-slate-900 dark:text-white">
            {formatDisplayMoney(simHourlyMinor, 'INR')}/hr
          </span>
        </div>
        <input
          type="range"
          aria-label="Teacher hourly rate"
          min={30000}
          max={200000}
          step={5000}
          value={simHourlyMinor}
          onChange={(e) => setSimHourlyMinor(Number(e.target.value))}
          className="w-full accent-emerald-500"
        />
      </div>

      <div className="space-y-2">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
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
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {m < 60 ? `${m}m` : `${m / 60}h`}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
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
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl bg-slate-100/90 dark:bg-slate-950/70 p-4 space-y-2 text-sm border border-slate-200 dark:border-slate-800">
        <div className="flex justify-between text-slate-600 dark:text-slate-400">
          <span>Base Tuition</span>
          <span>{formatDisplayMoney(simQuote.baseTuitionMinor, 'INR')}</span>
        </div>
        {simQuote.packDiscountMinor > 0 && (
          <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-medium">
            <span>Pack Savings</span>
            <span>-{formatDisplayMoney(simQuote.packDiscountMinor, 'INR')}</span>
          </div>
        )}
        <div className="flex justify-between font-extrabold text-base pt-2 border-t border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white">
          <span>Student Pays into Escrow</span>
          <span className="text-emerald-600 dark:text-emerald-400">
            {formatDisplayMoney(simQuote.studentTotalMinor, 'INR')}
          </span>
        </div>
        <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
          <span>Teacher Net (after 15% platform fee)</span>
          <span>{formatDisplayMoney(simQuote.teacherNetMinor, 'INR')}</span>
        </div>
      </div>
    </div>
  );
}
