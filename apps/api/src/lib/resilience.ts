import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';
import type { CircuitBreakerState } from '@tutorpulse/shared';
import { env } from '../config/env.js';

export class CircuitOpenError extends Error {
  readonly statusCode = 503;
  readonly code = 'SERVICE_UNAVAILABLE_CIRCUIT_OPEN';
  readonly retryAfterSeconds: number;

  constructor(breakerName: string, retryAfterSeconds: number) {
    super(`Circuit breaker "${breakerName}" is OPEN. Try again in ${retryAfterSeconds}s.`);
    this.name = 'CircuitOpenError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class RequestTimeoutError extends Error {
  readonly statusCode = 504;
  readonly code = 'REQUEST_TIMEOUT';

  constructor(budgetMs: number) {
    super(`Request exceeded latency budget of ${budgetMs}ms.`);
    this.name = 'RequestTimeoutError';
  }
}

const NON_TRANSIENT_PRISMA_CODES = new Set(['P2002', 'P2003', 'P2025']);
const TRANSIENT_PRISMA_CODES = new Set([
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
]);
const TRANSIENT_NET_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

export function isTransientInfraError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as {
    name?: string;
    code?: string;
    isInfraError?: boolean;
    message?: string;
  };
  if (obj.isInfraError === true) return true;
  if (obj.code && NON_TRANSIENT_PRISMA_CODES.has(obj.code)) return false;
  if (obj.code && (TRANSIENT_PRISMA_CODES.has(obj.code) || TRANSIENT_NET_CODES.has(obj.code))) {
    return true;
  }
  if (
    obj.name === 'PrismaClientInitializationError' ||
    obj.name === 'PrismaClientRustPanicError'
  ) {
    return true;
  }
  return false;
}

export interface CircuitBreakerOptions {
  name?: string;
  failureThreshold?: number;
  resetTimeoutMs?: number;
  halfOpenMaxProbes?: number;
  shouldTrip?: (err: unknown) => boolean;
}

export class CircuitBreaker {
  readonly name: string;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly halfOpenMaxProbes: number;
  private readonly defaultShouldTrip: (err: unknown) => boolean;

  private state: CircuitBreakerState = 'CLOSED';
  private failureCount = 0;
  private successCount = 0;
  private halfOpenProbesInFlight = 0;
  private halfOpenSuccesses = 0;
  private openedAt: number | null = null;
  private lastFailureAt: number | null = null;

  constructor(options: CircuitBreakerOptions = {}) {
    this.name = options.name ?? 'database';
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 5);
    this.resetTimeoutMs = Math.max(10, options.resetTimeoutMs ?? 10_000);
    this.halfOpenMaxProbes = Math.max(1, options.halfOpenMaxProbes ?? 2);
    this.defaultShouldTrip = options.shouldTrip ?? isTransientInfraError;
  }

  getState(): CircuitBreakerState {
    if (
      this.state === 'OPEN' &&
      this.openedAt !== null &&
      Date.now() - this.openedAt >= this.resetTimeoutMs
    ) {
      this.state = 'HALF_OPEN';
      this.halfOpenSuccesses = 0;
      this.halfOpenProbesInFlight = 0;
    }
    return this.state;
  }

  async execute<T>(
    fn: () => Promise<T>,
    options?: { shouldTrip?: (err: unknown) => boolean },
  ): Promise<T> {
    const currentState = this.getState();

    if (currentState === 'OPEN') {
      const remainingMs = Math.max(
        1000,
        this.resetTimeoutMs - (Date.now() - (this.openedAt ?? Date.now())),
      );
      throw new CircuitOpenError(this.name, Math.ceil(remainingMs / 1000));
    }

    const isHalfOpenProbe = currentState === 'HALF_OPEN';
    if (isHalfOpenProbe) {
      if (this.halfOpenProbesInFlight >= this.halfOpenMaxProbes) {
        throw new CircuitOpenError(this.name, 1);
      }
      this.halfOpenProbesInFlight += 1;
    }

    try {
      const result = await fn();
      this.onSuccess(isHalfOpenProbe);
      return result;
    } catch (err) {
      const shouldTrip = (options?.shouldTrip ?? this.defaultShouldTrip)(err);
      if (shouldTrip) {
        this.onFailure(isHalfOpenProbe);
      }
      throw err;
    } finally {
      if (isHalfOpenProbe) {
        this.halfOpenProbesInFlight = Math.max(0, this.halfOpenProbesInFlight - 1);
      }
    }
  }

  private onSuccess(wasHalfOpen: boolean): void {
    this.successCount += 1;
    if (wasHalfOpen) {
      this.halfOpenSuccesses += 1;
      if (this.halfOpenSuccesses >= this.halfOpenMaxProbes) {
        this.state = 'CLOSED';
        this.failureCount = 0;
        this.openedAt = null;
        this.halfOpenSuccesses = 0;
      }
    } else if (this.state === 'CLOSED') {
      this.failureCount = 0;
    }
  }

  private onFailure(wasHalfOpen: boolean): void {
    this.lastFailureAt = Date.now();
    this.failureCount += 1;

    if (wasHalfOpen || this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = Date.now();
      this.halfOpenSuccesses = 0;
    }
  }

  reset(): void {
    this.state = 'CLOSED';
    this.failureCount = 0;
    this.successCount = 0;
    this.halfOpenProbesInFlight = 0;
    this.halfOpenSuccesses = 0;
    this.openedAt = null;
    this.lastFailureAt = null;
  }

  getSnapshot() {
    return {
      state: this.getState(),
      failureCount: this.failureCount,
      successCount: this.successCount,
      lastFailureAt: this.lastFailureAt
        ? new Date(this.lastFailureAt).toISOString()
        : null,
      openedAt: this.openedAt ? new Date(this.openedAt).toISOString() : null,
    };
  }
}

export class TelemetryCollector {
  private readonly capacity: number;
  private readonly ring: Float64Array;
  private writeIndex = 0;
  private sampleCount = 0;
  private totalRequests = 0;
  private errorCount = 0;
  private timeoutCount = 0;
  private withinSlaCount = 0;
  private maxMs = 0;
  private sumMs = 0;
  private statusCounts = {
    '2xx': 0,
    '3xx': 0,
    '4xx': 0,
    '5xx': 0,
  };

  constructor(capacity = 2048) {
    this.capacity = capacity;
    this.ring = new Float64Array(capacity);
  }

  record(
    durationMs: number,
    statusCode: number,
    budgetMs: number,
    opts?: { timedOut?: boolean },
  ): void {
    const cleanDuration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    this.ring[this.writeIndex] = cleanDuration;
    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.sampleCount < this.capacity) {
      this.sampleCount += 1;
    }

    this.totalRequests += 1;
    this.sumMs += cleanDuration;
    if (cleanDuration > this.maxMs) {
      this.maxMs = cleanDuration;
    }
    if (cleanDuration <= budgetMs) {
      this.withinSlaCount += 1;
    }
    if (opts?.timedOut || statusCode === 504) {
      this.timeoutCount += 1;
    }
    if (statusCode >= 500) {
      this.errorCount += 1;
      this.statusCounts['5xx'] += 1;
    } else if (statusCode >= 400) {
      this.statusCounts['4xx'] += 1;
    } else if (statusCode >= 300) {
      this.statusCounts['3xx'] += 1;
    } else if (statusCode >= 200) {
      this.statusCounts['2xx'] += 1;
    }
  }

  reset(): void {
    this.ring.fill(0);
    this.writeIndex = 0;
    this.sampleCount = 0;
    this.totalRequests = 0;
    this.errorCount = 0;
    this.timeoutCount = 0;
    this.withinSlaCount = 0;
    this.maxMs = 0;
    this.sumMs = 0;
    this.statusCounts = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
  }

  getSummary() {
    if (this.sampleCount === 0) {
      return {
        p50: 0,
        p95: 0,
        p99: 0,
        maxMs: 0,
        avgMs: 0,
        sampleCount: 0,
        withinSlaCount: this.withinSlaCount,
        totalRequests: this.totalRequests,
        errorCount: this.errorCount,
        timeoutCount: this.timeoutCount,
        statusCounts: { ...this.statusCounts },
      };
    }

    const sorted = Array.from(this.ring.subarray(0, this.sampleCount)).sort(
      (a, b) => a - b,
    );
    const pick = (pct: number) => {
      const idx = Math.min(
        sorted.length - 1,
        Math.max(0, Math.ceil(pct * sorted.length) - 1),
      );
      return Number((sorted[idx] ?? 0).toFixed(2));
    };

    return {
      p50: pick(0.5),
      p95: pick(0.95),
      p99: pick(0.99),
      maxMs: Number(this.maxMs.toFixed(2)),
      avgMs: Number((this.sumMs / this.totalRequests).toFixed(2)),
      sampleCount: this.sampleCount,
      withinSlaCount: this.withinSlaCount,
      totalRequests: this.totalRequests,
      errorCount: this.errorCount,
      timeoutCount: this.timeoutCount,
      statusCounts: { ...this.statusCounts },
    };
  }
}

export class EventLoopMonitor {
  private readonly resolutionMs = 20;
  private histogram: IntervalHistogram | null = null;
  private timer: NodeJS.Timeout | null = null;
  private currentLagMs = 0;
  private overrideLagMs: number | null = null;

  start(): void {
    if (this.timer) return;
    this.histogram = monitorEventLoopDelay({ resolution: this.resolutionMs });
    this.histogram.enable();

    this.timer = setInterval(() => {
      if (!this.histogram) return;
      const p95Ms = this.histogram.percentile(95) / 1e6;
      this.currentLagMs = Math.max(
        0,
        Number((p95Ms - this.resolutionMs).toFixed(2)),
      );
      this.histogram.reset();
    }, 500);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.histogram) {
      this.histogram.disable();
      this.histogram = null;
    }
  }

  setOverrideLagMs(ms: number | null): void {
    this.overrideLagMs = ms;
  }

  getLagMs(): number {
    if (this.overrideLagMs !== null) {
      return this.overrideLagMs;
    }
    return this.currentLagMs;
  }
}

export class ResilienceController {
  readonly telemetry = new TelemetryCollector();
  readonly eventLoopMonitor = new EventLoopMonitor();
  readonly dbBreaker = new CircuitBreaker({
    name: 'database',
    failureThreshold: 5,
    resetTimeoutMs: 10_000,
    halfOpenMaxProbes: 2,
  });

  private inFlight = 0;
  private peakInFlight = 0;
  private shedCount = 0;
  private maxInFlight = env.MAX_IN_FLIGHT_REQUESTS;
  private maxEventLoopLagMs = env.MAX_EVENT_LOOP_LAG_MS;
  private requestTimeoutMs = env.REQUEST_TIMEOUT_MS;

  configure(opts: {
    maxInFlight?: number;
    maxEventLoopLagMs?: number;
    requestTimeoutMs?: number;
  }): void {
    if (opts.maxInFlight !== undefined) this.maxInFlight = opts.maxInFlight;
    if (opts.maxEventLoopLagMs !== undefined) {
      this.maxEventLoopLagMs = opts.maxEventLoopLagMs;
    }
    if (opts.requestTimeoutMs !== undefined) {
      this.requestTimeoutMs = opts.requestTimeoutMs;
    }
  }

  reset(): void {
    this.inFlight = 0;
    this.peakInFlight = 0;
    this.shedCount = 0;
    this.maxInFlight = env.MAX_IN_FLIGHT_REQUESTS;
    this.maxEventLoopLagMs = env.MAX_EVENT_LOOP_LAG_MS;
    this.requestTimeoutMs = env.REQUEST_TIMEOUT_MS;
    this.eventLoopMonitor.setOverrideLagMs(null);
    this.telemetry.reset();
    this.dbBreaker.reset();
  }

  getBudgetMs(): number {
    return this.requestTimeoutMs;
  }

  tryAcquireSlot():
    | { allowed: true }
    | {
        allowed: false;
        reason: 'CONCURRENCY_LIMIT' | 'EVENT_LOOP_SATURATED';
        retryAfterSeconds: number;
      } {
    if (this.inFlight >= this.maxInFlight) {
      this.shedCount += 1;
      return {
        allowed: false,
        reason: 'CONCURRENCY_LIMIT',
        retryAfterSeconds: 2,
      };
    }

    const lagMs = this.eventLoopMonitor.getLagMs();
    if (lagMs > this.maxEventLoopLagMs) {
      this.shedCount += 1;
      return {
        allowed: false,
        reason: 'EVENT_LOOP_SATURATED',
        retryAfterSeconds: 2,
      };
    }

    this.inFlight += 1;
    if (this.inFlight > this.peakInFlight) {
      this.peakInFlight = this.inFlight;
    }
    return { allowed: true };
  }

  releaseSlot(): void {
    this.inFlight = Math.max(0, this.inFlight - 1);
  }

  getSnapshot() {
    const telemetrySummary = this.telemetry.getSummary();
    const dbSnapshot = this.dbBreaker.getSnapshot();
    const lagMs = this.eventLoopMonitor.getLagMs();
    const isDegraded =
      dbSnapshot.state !== 'CLOSED' ||
      lagMs > this.maxEventLoopLagMs ||
      this.inFlight >= this.maxInFlight;

    return {
      isDegraded,
      latency: telemetrySummary,
      resilience: {
        inFlight: this.inFlight,
        peakInFlight: this.peakInFlight,
        maxInFlight: this.maxInFlight,
        shedCount: this.shedCount,
        eventLoopLagMs: lagMs,
        maxEventLoopLagMs: this.maxEventLoopLagMs,
        circuitState: dbSnapshot.state,
        circuitBreakers: {
          database: dbSnapshot,
        },
      },
    };
  }
}

export const resilience = new ResilienceController();
export const dbCircuitBreaker = resilience.dbBreaker;

export function withDbCircuitBreaker<T>(fn: () => Promise<T>): Promise<T> {
  return dbCircuitBreaker.execute(fn);
}
