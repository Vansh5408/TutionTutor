'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Gauge,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { webApi } from '@/lib/api';
import { isAbortError } from '@/lib/swr';

export interface SystemHealthPayload {
  status?: string;
  timestamp?: string;
  uptimeSeconds?: number;
  latency?: {
    p50Ms?: number;
    p95Ms?: number;
    p99Ms?: number;
    maxMs?: number;
    avgMs?: number;
    sampleCount?: number;
    slaTargetMs?: number;
  };
  p50Ms?: number;
  p95Ms?: number;
  p99Ms?: number;
  maxMs?: number;
  cache?: {
    hitRate?: number;
    hits?: number;
    misses?: number;
    coalesced?: number;
    l1Entries?: number;
    redisConnected?: boolean;
    backend?: string;
  };
  cacheHitRate?: number;
  concurrency?: {
    inFlight?: number;
    maxInFlight?: number;
    shedCount?: number;
  };
  inFlight?: number;
  shedCount?: number;
  eventLoopLagMs?: number;
  eventLoop?: {
    lagMs?: number;
    p99LagMs?: number;
  };
  circuitBreaker?: {
    state?: 'CLOSED' | 'OPEN' | 'HALF_OPEN' | string;
    failures?: number;
    lastOpenedAt?: string | null;
  };
  circuitState?: 'CLOSED' | 'OPEN' | 'HALF_OPEN' | string;
  jobQueue?: {
    pending?: number;
    processed?: number;
    dropped?: number;
  };
  architecture?: {
    targetConcurrency?: number;
    clusterWorkers?: number;
    redisAdapterEnabled?: boolean;
    readReplicaEnabled?: boolean;
    compressionEnabled?: boolean;
  };
  memory?: {
    rssMb?: number;
    heapUsedMb?: number;
    heapTotalMb?: number;
  };
}

function num(value: number | undefined | null, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function SystemHealthPanel() {
  const [data, setData] = useState<SystemHealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchHealth = useCallback(async (isInitial = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (isInitial) setLoading(true);
    else setRefreshing(true);

    try {
      const payload = await webApi.request<SystemHealthPayload>(
        '/api/v1/admin/system-health',
        { method: 'GET', signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setData(payload);
      setError(null);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to poll /api/v1/admin/system-health.',
      );
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchHealth(true);
    if (!polling) {
      return () => abortRef.current?.abort();
    }
    const timer = setInterval(() => {
      void fetchHealth(false);
    }, 5000);
    return () => {
      clearInterval(timer);
      abortRef.current?.abort();
    };
  }, [polling, fetchHealth]);

  const p50 = num(data?.latency?.p50Ms ?? data?.p50Ms);
  const p95 = num(data?.latency?.p95Ms ?? data?.p95Ms);
  const p99 = num(data?.latency?.p99Ms ?? data?.p99Ms);
  const maxMs = num(data?.latency?.maxMs ?? data?.maxMs);
  const slaTargetMs = num(data?.latency?.slaTargetMs, 2000);

  const rawHitRate = data?.cache?.hitRate ?? data?.cacheHitRate ?? 0;
  const hitRatePct = rawHitRate <= 1 ? Math.round(rawHitRate * 1000) / 10 : Math.round(rawHitRate * 10) / 10;

  const inFlight = num(data?.concurrency?.inFlight ?? data?.inFlight);
  const maxInFlight = num(data?.concurrency?.maxInFlight, 1000);
  const shedCount = num(data?.concurrency?.shedCount ?? data?.shedCount);
  const eventLoopLagMs = num(data?.eventLoop?.lagMs ?? data?.eventLoopLagMs);
  const circuitState = (
    data?.circuitBreaker?.state ??
    data?.circuitState ??
    'CLOSED'
  ).toUpperCase();

  const slaHealthy = p95 <= slaTargetMs && circuitState === 'CLOSED';

  const architecturePillars = [
    {
      title: 'L1 LRU + L2 Redis Cache',
      detail: data?.cache?.redisConnected
        ? 'L1 + Redis L2 Active • Stampede Coalesced'
        : 'L1 Bounded LRU Active • Single-Flight Coalesced',
      status: 'ACTIVE',
      icon: Layers,
    },
    {
      title: 'Load Shedder & Event-Loop Guard',
      detail: `In-Flight ${inFlight}/${maxInFlight} • Lag ${eventLoopLagMs.toFixed(1)}ms • Shed ${shedCount}`,
      status: shedCount > 0 ? 'PROTECTING' : 'NOMINAL',
      icon: ShieldCheck,
    },
    {
      title: 'DB Circuit Breaker & Indexes',
      detail: `Breaker: ${circuitState} • Composite Indexes${data?.architecture?.readReplicaEnabled ? ' + Read Replica' : ''}`,
      status: circuitState,
      icon: Database,
    },
    {
      title: 'Async Queue & Compression',
      detail: `Brotli/Gzip + Non-blocking Queue (Pending: ${num(data?.jobQueue?.pending)})`,
      status: 'READY',
      icon: Zap,
    },
  ];

  return (
    <div className="space-y-6">
      {/* HEADER BAR */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
              <Server className="h-3.5 w-3.5" /> 100k-Concurrency Architecture
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold ${
                slaHealthy
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              {slaHealthy ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              SLA &lt; {slaTargetMs}ms {slaHealthy ? 'Compliant' : 'Degraded'}
            </span>
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Live System Health & Scale Telemetry
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Polls <code className="font-mono">/api/v1/admin/system-health</code> every 5s
            {lastUpdated ? ` • Last updated ${lastUpdated}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPolling((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
              polling
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {polling ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {polling ? 'Live Polling (5s)' : 'Paused'}
          </button>
          <button
            type="button"
            onClick={() => void fetchHealth(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchHealth(false)}
            className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          ))}
        </div>
      ) : (
        <>
          {/* LIVE TELEMETRY METRICS GRID */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Latency p50 / p95</span>
                <Gauge className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
                {p50.toFixed(1)}ms <span className="text-slate-400 text-base">/</span>{' '}
                {p95.toFixed(1)}ms
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                p99: <strong className="font-mono">{p99.toFixed(1)}ms</strong> • max:{' '}
                <strong className="font-mono">{maxMs.toFixed(1)}ms</strong>
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Cache Hit Ratio</span>
                <Layers className="h-4 w-4 text-sky-500" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-sky-600 dark:text-sky-400">
                {hitRatePct.toFixed(1)}%
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Hits: {num(data?.cache?.hits)} • Misses: {num(data?.cache?.misses)} • Coalesced:{' '}
                {num(data?.cache?.coalesced)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Active In-Flight & Shed</span>
                <Activity className="h-4 w-4 text-amber-500" />
              </div>
              <div className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
                {inFlight} <span className="text-xs font-normal text-slate-500">/ {maxInFlight}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Load-shed HTTP 503 count:{' '}
                <strong className={shedCount > 0 ? 'text-amber-500 font-mono' : 'font-mono'}>
                  {shedCount}
                </strong>
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Event Loop & Breaker</span>
                {circuitState === 'CLOSED' ? (
                  <Cpu className="h-4 w-4 text-emerald-500" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-rose-500" />
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
                  {eventLoopLagMs.toFixed(1)}ms
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    circuitState === 'CLOSED'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      : circuitState === 'HALF_OPEN'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {circuitState}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Circuit failures: {num(data?.circuitBreaker?.failures)}
                {data?.memory?.heapUsedMb
                  ? ` • Heap: ${Math.round(data.memory.heapUsedMb)}MB`
                  : ''}
              </p>
            </div>
          </div>

          {/* 100K-CONCURRENCY ARCHITECTURE STATUS */}
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  100,000-Concurrent-User Resilience Topology
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Defense-in-depth layers keeping p95 &lt; 2s under traffic spikes without OOM crashes.
                </p>
              </div>
              {data?.uptimeSeconds !== undefined && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  API Uptime: {Math.floor(data.uptimeSeconds / 60)}m {Math.floor(data.uptimeSeconds % 60)}s
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {architecturePillars.map((pillar) => (
                <div
                  key={pillar.title}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 flex items-start gap-3"
                >
                  <div className="h-10 w-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
                    <pillar.icon className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {pillar.title}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 shrink-0">
                        {pillar.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {pillar.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
