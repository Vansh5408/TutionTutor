export type CircuitBreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface TelemetryLatencyMetrics {
  p50: number;
  p95: number;
  p99: number;
  maxMs: number;
  avgMs: number;
  sampleCount: number;
}

export interface PublicHealthMetrics {
  p50: number;
  p95: number;
  p99: number;
  maxMs: number;
  cacheHitRate: number;
  inFlight: number;
  shedCount: number;
  eventLoopLagMs: number;
  circuitState: CircuitBreakerState;
  totalRequests: number;
  errorCount: number;
  timeoutCount: number;
}

export interface PublicHealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  timestamp: string;
  uptimeSeconds: number;
  workerPid: number;
  clusterWorkerId: number | null;
  latencyMs: TelemetryLatencyMetrics;
  metrics: PublicHealthMetrics;
}

export interface AdminSystemHealthResponse {
  status: 'ok' | 'degraded';
  timestamp: string;
  uptimeSeconds: number;
  nodeVersion: string;
  process: {
    pid: number;
    clusterWorkerId: number | null;
    memoryUsageMb: {
      rss: number;
      heapUsed: number;
      heapTotal: number;
      external: number;
    };
    cpuLoadAvg1m: number;
  };
  latency: {
    p50: number;
    p95: number;
    p99: number;
    maxMs: number;
    avgMs: number;
    budgetMs: number;
    withinSlaCount: number;
    totalRequests: number;
    errorCount: number;
    timeoutCount: number;
    statusCounts: {
      '2xx': number;
      '3xx': number;
      '4xx': number;
      '5xx': number;
    };
  };
  resilience: {
    inFlight: number;
    peakInFlight: number;
    maxInFlight: number;
    shedCount: number;
    eventLoopLagMs: number;
    maxEventLoopLagMs: number;
    circuitState: CircuitBreakerState;
    circuitBreakers: {
      database: {
        state: CircuitBreakerState;
        failureCount: number;
        successCount: number;
        lastFailureAt: string | null;
        openedAt: string | null;
      };
    };
  };
  cache: {
    mode: 'l1+redis' | 'l1_only';
    redisConnected: boolean;
    l1Entries: number;
    l1MaxEntries: number;
    l1Hits: number;
    l2Hits: number;
    coalescedHits: number;
    misses: number;
    cacheHitRate: number;
    inFlightCoalescedKeys: number;
  };
  jobQueue: {
    pending: number;
    active: number;
    maxQueueSize: number;
    concurrency: number;
    processedTotal: number;
    failedTotal: number;
    droppedTotal: number;
  };
  architecture: {
    compression: string;
    readReplicaEnabled: boolean;
    redisRateLimitEnabled: boolean;
    socketRedisAdapterEnabled: boolean;
    clusterMode: boolean;
  };
}
