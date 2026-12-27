#!/usr/bin/env node
/**
 * TutorPulse Zero-Dependency Concurrency & Latency SLA Benchmark (Node 24+)
 *
 * Usage:
 *   node scripts/bench.mjs --api http://127.0.0.1:4000 --web http://127.0.0.1:3000
 *   node scripts/bench.mjs --api http://127.0.0.1:4015 --web http://127.0.0.1:3015 --concurrency 50 --requests 200
 */

import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    api: { type: 'string', default: process.env.API_URL || 'http://127.0.0.1:4000' },
    web: { type: 'string', default: process.env.WEB_URL || 'http://127.0.0.1:3000' },
    concurrency: { type: 'string', default: '50' },
    requests: { type: 'string', default: '200' },
    'sla-ms': { type: 'string', default: '2000' },
    'timeout-ms': { type: 'string', default: '5000' },
    warmup: { type: 'string', default: '5' },
    'skip-api': { type: 'boolean', default: false },
    'skip-web': { type: 'boolean', default: false },
    'allow-shed': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
  strict: true,
});

if (values.help) {
  console.log(`TutorPulse Concurrency & Latency Benchmark
Options:
  --api <url>         API base URL (default: http://127.0.0.1:4000)
  --web <url>         Web base URL (default: http://127.0.0.1:3000)
  --concurrency <n>   Concurrent workers per burst (default: 50)
  --requests <n>      Total requests per endpoint burst (default: 200)
  --sla-ms <n>        Latency SLA ceiling in ms (default: 2000)
  --timeout-ms <n>    Per-request abort timeout in ms (default: 5000)
  --warmup <n>        Warmup requests before timing (default: 5)
  --skip-api          Skip API endpoints
  --skip-web          Skip Web endpoints
  --allow-shed        Do not fail SLA if 429/503 load-shedding occurs
  --json              Emit machine-readable JSON summary
`);
  process.exit(0);
}

const apiBase = values.api.replace(/\/+$/, '');
const webBase = values.web.replace(/\/+$/, '');
const concurrency = Math.max(1, Number.parseInt(values.concurrency, 10) || 50);
const totalRequests = Math.max(1, Number.parseInt(values.requests, 10) || 200);
const slaMs = Math.max(1, Number.parseFloat(values['sla-ms']) || 2000);
const timeoutMs = Math.max(500, Number.parseInt(values['timeout-ms'], 10) || 5000);
const warmupCount = Math.max(0, Number.parseInt(values.warmup, 10) || 5);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  const idx = Math.min(sorted.length - 1, Math.max(0, rank));
  return sorted[idx];
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

async function singleFetch(url) {
  const start = performance.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept-Encoding': 'br, gzip, deflate',
        'Accept': 'application/json, text/html;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    // Consume full body so latency captures end-to-end transfer time
    await res.arrayBuffer();
    const elapsedMs = performance.now() - start;
    return {
      ok: res.status >= 200 && res.status < 400,
      shed: res.status === 429 || res.status === 503,
      status: res.status,
      elapsedMs,
      encoding: res.headers.get('content-encoding') || 'identity',
      responseTimeHeader: res.headers.get('x-response-time-ms'),
      cacheControl: res.headers.get('cache-control'),
    };
  } catch (err) {
    const elapsedMs = performance.now() - start;
    return {
      ok: false,
      shed: false,
      status: 0,
      elapsedMs,
      error: err instanceof Error ? err.message : String(err),
      encoding: 'none',
      responseTimeHeader: null,
      cacheControl: null,
    };
  }
}

async function runPreflightChecks() {
  const checks = [];

  if (!values['skip-api']) {
    // 1. /api/v1/health telemetry check
    try {
      const start = performance.now();
      const res = await fetch(`${apiBase}/api/v1/health`, {
        headers: { 'Accept-Encoding': 'br, gzip' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      const elapsedMs = round2(performance.now() - start);
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
      checks.push({
        name: 'API GET /api/v1/health',
        passed: res.status === 200 && body !== null,
        status: res.status,
        elapsedMs,
        xResponseTimeMs: res.headers.get('x-response-time-ms'),
        contentEncoding: res.headers.get('content-encoding') || 'identity',
        detail: body ? `status=${body.status ?? 'ok'}` : 'Non-JSON response',
      });
    } catch (err) {
      checks.push({
        name: 'API GET /api/v1/health',
        passed: false,
        status: 0,
        elapsedMs: 0,
        detail: err instanceof Error ? err.message : String(err),
      });
    }

    // 2. Unauthenticated admin telemetry guard check (must return 401)
    try {
      const start = performance.now();
      const res = await fetch(`${apiBase}/api/v1/admin/system-health`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      await res.arrayBuffer();
      const elapsedMs = round2(performance.now() - start);
      checks.push({
        name: 'API Auth Guard /api/v1/admin/system-health',
        passed: res.status === 401,
        status: res.status,
        elapsedMs,
        detail: res.status === 401 ? '401 Unauthorized enforced' : `Unexpected HTTP ${res.status}`,
      });
    } catch (err) {
      checks.push({
        name: 'API Auth Guard /api/v1/admin/system-health',
        passed: false,
        status: 0,
        elapsedMs: 0,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return checks;
}

async function runBurst(label, url) {
  for (let i = 0; i < warmupCount; i += 1) {
    await singleFetch(url);
  }

  const latencies = [];
  const statusCounts = new Map();
  const encodings = new Set();
  let okCount = 0;
  let shedCount = 0;
  let errorCount = 0;
  let xResponseTimeSeen = false;
  let nextIndex = 0;

  const burstStart = performance.now();

  const workerCount = Math.min(concurrency, totalRequests);
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const current = nextIndex;
      nextIndex += 1;
      if (current >= totalRequests) break;

      const sample = await singleFetch(url);
      latencies.push(sample.elapsedMs);
      statusCounts.set(sample.status, (statusCounts.get(sample.status) || 0) + 1);
      if (sample.encoding && sample.encoding !== 'none') {
        encodings.add(sample.encoding);
      }
      if (sample.responseTimeHeader !== null) {
        xResponseTimeSeen = true;
      }
      if (sample.ok) {
        okCount += 1;
      } else if (sample.shed) {
        shedCount += 1;
      } else {
        errorCount += 1;
      }
    }
  });

  await Promise.all(workers);
  const totalDurationMs = Math.max(0.01, performance.now() - burstStart);

  latencies.sort((a, b) => a - b);
  const sum = latencies.reduce((acc, v) => acc + v, 0);

  const minMs = round2(latencies[0] ?? 0);
  const p50Ms = round2(percentile(latencies, 50));
  const p95Ms = round2(percentile(latencies, 95));
  const p99Ms = round2(percentile(latencies, 99));
  const maxMs = round2(latencies[latencies.length - 1] ?? 0);
  const avgMs = round2(sum / Math.max(1, latencies.length));
  const rps = round2((totalRequests / totalDurationMs) * 1000);

  const slaLatencyPassed = p95Ms < slaMs && maxMs < slaMs;
  const slaReliabilityPassed = errorCount === 0 && (values['allow-shed'] || shedCount === 0);
  const passed = slaLatencyPassed && slaReliabilityPassed;

  return {
    label,
    url,
    requests: totalRequests,
    concurrency: workerCount,
    durationMs: round2(totalDurationMs),
    rps,
    minMs,
    p50Ms,
    p95Ms,
    p99Ms,
    maxMs,
    avgMs,
    okCount,
    shedCount,
    errorCount,
    encodings: [...encodings],
    xResponseTimeSeen,
    statuses: Object.fromEntries(statusCounts),
    passed,
  };
}

async function main() {
  const targets = [];
  if (!values['skip-api']) {
    targets.push(
      { label: 'API /api/v1/health', url: `${apiBase}/api/v1/health` },
      { label: 'API /api/v1/subjects', url: `${apiBase}/api/v1/subjects` },
      { label: 'API /api/v1/teachers', url: `${apiBase}/api/v1/teachers?limit=12` },
    );
  }
  if (!values['skip-web']) {
    targets.push(
      { label: 'WEB / (Home SSR)', url: `${webBase}/` },
      { label: 'WEB /teachers (Catalog SSR)', url: `${webBase}/teachers` },
      { label: 'WEB /login', url: `${webBase}/login` },
    );
  }

  if (targets.length === 0) {
    console.error('No benchmark targets selected.');
    process.exit(1);
  }

  const preflight = await runPreflightChecks();
  const results = [];
  for (const target of targets) {
    results.push(await runBurst(target.label, target.url));
  }

  const allPreflightPassed = preflight.every((c) => c.passed);
  const allTargetsPassed = results.every((r) => r.passed);
  const overallPassed = allPreflightPassed && allTargetsPassed;

  if (values.json) {
    console.log(
      JSON.stringify(
        {
          config: { apiBase, webBase, concurrency, totalRequests, slaMs, warmupCount },
          preflight,
          results,
          overallPassed,
        },
        null,
        2,
      ),
    );
    process.exit(overallPassed ? 0 : 1);
  }

  console.log('\n=== TutorPulse Latency & Concurrency SLA Benchmark ===');
  console.log(
    `Concurrency: ${concurrency} | Requests/target: ${totalRequests} | Warmup: ${warmupCount} | SLA: < ${slaMs}ms`,
  );

  if (preflight.length > 0) {
    console.log('\nPreflight Checks:');
    for (const check of preflight) {
      const icon = check.passed ? 'PASS' : 'FAIL';
      console.log(
        `  [${icon}] ${check.name} -> HTTP ${check.status} (${check.elapsedMs}ms) | ${check.detail}`,
      );
    }
  }

  console.log('\nConcurrent Burst Results:');
  console.table(
    results.map((r) => ({
      Target: r.label,
      Status: r.passed ? 'PASS' : 'FAIL',
      RPS: r.rps,
      'min(ms)': r.minMs,
      'p50(ms)': r.p50Ms,
      'p95(ms)': r.p95Ms,
      'p99(ms)': r.p99Ms,
      'max(ms)': r.maxMs,
      OK: r.okCount,
      Shed: r.shedCount,
      Err: r.errorCount,
      Encoding: r.encodings.join(',') || 'identity',
    })),
  );

  console.log(
    overallPassed
      ? `\nSLA VERIFIED: All targets passed with 0 errors and p95/max < ${slaMs}ms.\n`
      : `\nSLA FAILED: One or more targets exceeded ${slaMs}ms or returned errors/sheds.\n`,
  );

  process.exit(overallPassed ? 0 : 1);
}

main().catch((err) => {
  console.error('Benchmark crashed:', err);
  process.exit(1);
});
