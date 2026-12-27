/**
 * TutorPulse 100,000-Concurrent-User k6 Load Test Plan
 *
 * Models 100k virtual users split across realistic marketplace traffic:
 *   - 45,000 VUs: Next.js SSR browsing (/, /teachers, /login)
 *   - 45,000 VUs: API catalog & slot discovery (/api/v1/subjects, /api/v1/teachers, /api/v1/health)
 *   - 10,000 VUs: Live classroom Socket.IO WebSocket connections
 *
 * Local smoke run (500 peak VUs):
 *   k6 run -e BASE_URL=http://127.0.0.1 -e SCALE_FACTOR=0.005 infra/loadtest/k6-100k-plan.js
 *
 * Distributed 100k VU run (k6-operator / multi-runner cluster):
 *   k6 run -e BASE_URL=https://tutorpulse.example.com -e SCALE_FACTOR=1 infra/loadtest/k6-100k-plan.js
 */

import http from 'k6/http';
import ws from 'k6/ws';
import { check, group, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1').replace(/\/+$/, '');
const API_URL = (__ENV.API_URL || BASE_URL).replace(/\/+$/, '');
const WEB_URL = (__ENV.WEB_URL || BASE_URL).replace(/\/+$/, '');
const WS_URL = API_URL.replace(/^http/i, 'ws');
const SCALE = Math.max(0.0005, Number(__ENV.SCALE_FACTOR || '1'));

function scaled(target) {
  return Math.max(1, Math.round(target * SCALE));
}

// Custom observability metrics separating graceful load-shedding (503/429) from unhandled 5xx errors
const sub2sCompliance = new Rate('tutorpulse_sub2s_ok');
const shedResponses = new Counter('tutorpulse_shed_responses');
const unexpected5xx = new Counter('tutorpulse_unexpected_5xx');
const catalogLatency = new Trend('tutorpulse_catalog_ms', true);
const ssrLatency = new Trend('tutorpulse_ssr_ms', true);

http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 429, 503));

export const options = {
  discardResponseBodies: true,
  noConnectionReuse: false,
  scenarios: {
    web_ssr_browsing: {
      executor: 'ramping-vus',
      exec: 'webSsrFlow',
      startVUs: scaled(500),
      stages: [
        { duration: '2m', target: scaled(10000) },
        { duration: '3m', target: scaled(25000) },
        { duration: '5m', target: scaled(45000) },
        { duration: '5m', target: scaled(45000) },
        { duration: '2m', target: 0 },
      ],
      gracefulRampDown: '30s',
      tags: { tier: 'web' },
    },
    api_catalog_reads: {
      executor: 'ramping-vus',
      exec: 'apiCatalogFlow',
      startVUs: scaled(500),
      stages: [
        { duration: '2m', target: scaled(10000) },
        { duration: '3m', target: scaled(25000) },
        { duration: '5m', target: scaled(45000) },
        { duration: '5m', target: scaled(45000) },
        { duration: '2m', target: 0 },
      ],
      gracefulRampDown: '30s',
      tags: { tier: 'api' },
    },
    ws_classroom_sessions: {
      executor: 'ramping-vus',
      exec: 'classroomWsFlow',
      startVUs: scaled(100),
      stages: [
        { duration: '2m', target: scaled(2500) },
        { duration: '3m', target: scaled(6000) },
        { duration: '5m', target: scaled(10000) },
        { duration: '5m', target: scaled(10000) },
        { duration: '2m', target: 0 },
      ],
      gracefulRampDown: '30s',
      tags: { tier: 'ws' },
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<2000', 'p(99)<2500'],
    'http_req_duration{tier:api}': ['p(95)<500', 'p(99)<1200'],
    'http_req_duration{tier:web}': ['p(95)<1500', 'p(99)<2000'],
    tutorpulse_sub2s_ok: ['rate>0.99'],
    tutorpulse_unexpected_5xx: ['count==0'],
  },
};

function recordResponse(res, trendMetric) {
  trendMetric.add(res.timings.duration);
  sub2sCompliance.add(res.timings.duration < 2000);

  if (res.status === 429 || res.status === 503) {
    shedResponses.add(1);
  } else if (res.status >= 500 || res.status === 0) {
    unexpected5xx.add(1);
  }
}

export function webSsrFlow() {
  const headers = { 'Accept-Encoding': 'br, gzip, deflate' };

  group('Web SSR Browsing', () => {
    const home = http.get(`${WEB_URL}/`, { headers, timeout: '4s' });
    recordResponse(home, ssrLatency);
    check(home, {
      'home SSR status 200/503': (r) => r.status === 200 || r.status === 503,
      'home SSR < 2000ms': (r) => r.timings.duration < 2000,
    });

    sleep(1 + Math.random() * 2);

    const teachers = http.get(`${WEB_URL}/teachers`, { headers, timeout: '4s' });
    recordResponse(teachers, ssrLatency);
    check(teachers, {
      'teachers SSR status 200/503': (r) => r.status === 200 || r.status === 503,
      'teachers SSR < 2000ms': (r) => r.timings.duration < 2000,
    });

    sleep(1 + Math.random() * 2);
  });
}

export function apiCatalogFlow() {
  const headers = {
    'Accept-Encoding': 'br, gzip, deflate',
    Accept: 'application/json',
  };

  group('API Catalog & Health', () => {
    const health = http.get(`${API_URL}/api/v1/health`, { headers, timeout: '3s' });
    recordResponse(health, catalogLatency);
    check(health, {
      'health 200 or 503 shed': (r) => r.status === 200 || r.status === 503,
    });

    const subjects = http.get(`${API_URL}/api/v1/subjects`, { headers, timeout: '3s' });
    recordResponse(subjects, catalogLatency);
    check(subjects, {
      'subjects status ok/shed': (r) => r.status === 200 || r.status === 429 || r.status === 503,
      'subjects < 2000ms': (r) => r.timings.duration < 2000,
    });

    const teachers = http.get(`${API_URL}/api/v1/teachers?limit=12`, { headers, timeout: '3s' });
    recordResponse(teachers, catalogLatency);
    check(teachers, {
      'teachers status ok/shed': (r) => r.status === 200 || r.status === 429 || r.status === 503,
      'teachers < 2000ms': (r) => r.timings.duration < 2000,
    });

    sleep(1 + Math.random() * 2);
  });
}

export function classroomWsFlow() {
  // Simulates Socket.IO / Engine.IO v4 WebSocket upgrade checks (unauthenticated peers are rejected cleanly with 400/401 or close)
  const url = `${WS_URL}/socket.io/?EIO=4&transport=websocket`;
  ws.connect(url, { headers: { Origin: WEB_URL } }, (socket) => {
    socket.on('open', () => {
      socket.setTimeout(() => socket.close(), 3000);
    });
    socket.on('error', () => {
      // Unauthenticated handshake rejections are expected in anonymous load probes
    });
  });
  sleep(2);
}
