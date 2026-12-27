import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { hashPassword } from '../src/lib/crypto.js';
import { signAccessToken } from '../src/lib/jwt.js';
import { MultiTierCache, appCache } from '../src/lib/cache.js';
import { BackgroundJobQueue } from '../src/lib/job-queue.js';
import {
  CircuitBreaker,
  CircuitOpenError,
  resilience,
} from '../src/lib/resilience.js';

const mockState = vi.hoisted(() => {
  const users = new Map<string, any>();
  const teachers = [] as any[];
  const subjects = [] as any[];
  const refreshTokens = [] as any[];
  const notifications = [] as any[];
  const auditLogs = [] as any[];
  let teacherFindManyDelayMs = 0;
  let forceInfraErrorOnSubjects = false;

  const prismaMock: any = {
    $disconnect: vi.fn(async () => undefined),
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(prismaMock),
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        const u = where?.id
          ? users.get(where.id)
          : [...users.values()].find((x) => x.email === where?.email);
        return u ? { ...u } : null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const u = users.get(where.id);
        if (!u) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(u, data);
        return { ...u };
      }),
      count: vi.fn(async ({ where }: any = {}) =>
        [...users.values()].filter((u) => !where?.role || u.role === where.role).length,
      ),
    },
    subject: {
      findMany: vi.fn(async () => {
        if (forceInfraErrorOnSubjects) {
          throw Object.assign(new Error('Connection refused'), {
            code: 'ECONNREFUSED',
            isInfraError: true,
          });
        }
        return subjects.filter((s) => s.isActive).map((s) => ({ ...s }));
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        return subjects.find((s) => s.slug === where?.slug || s.id === where?.id) ?? null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `subj_${subjects.length + 1}`, isActive: true, createdAt: new Date(), ...data };
        subjects.push(row);
        return { ...row };
      }),
    },
    teacherProfile: {
      findMany: vi.fn(async () => {
        if (teacherFindManyDelayMs > 0) {
          await new Promise((r) => setTimeout(r, teacherFindManyDelayMs));
        }
        return teachers.map((t) => ({
          ...t,
          user: { id: t.userId, name: t.userName, avatarUrl: null },
          subjects: [{ id: 'ts_1', subjectId: 'subj_1', gradeLevels: ['Class 12'], subject: subjects[0] }],
          availabilityRules: [],
        }));
      }),
      count: vi.fn(async () => teachers.length),
      findUnique: vi.fn(async () => null),
    },
    booking: {
      count: vi.fn(async () => 0),
      aggregate: vi.fn(async () => ({
        _sum: { totalPaidMinor: 0, platformCommissionMinor: 0 },
        _count: { id: 0 },
      })),
      findMany: vi.fn(async () => []),
    },
    dispute: { count: vi.fn(async () => 0) },
    payoutRequest: { count: vi.fn(async () => 0) },
    notification: {
      findMany: vi.fn(async ({ where }: any) =>
        notifications.filter((n) => n.userId === where.userId),
      ),
      count: vi.fn(async ({ where }: any) =>
        notifications.filter((n) => n.userId === where.userId && !n.isRead).length,
      ),
    },
    refreshToken: {
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const rt of refreshTokens) {
          if (rt.userId === where.userId && rt.revokedAt === null) {
            Object.assign(rt, data);
            count++;
          }
        }
        return { count };
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `aud_${auditLogs.length + 1}`, createdAt: new Date(), ...data };
        auditLogs.push(row);
        return row;
      }),
    },
  };

  return {
    users,
    teachers,
    subjects,
    refreshTokens,
    notifications,
    auditLogs,
    setTeacherDelay(ms: number) {
      teacherFindManyDelayMs = ms;
    },
    setForceSubjectInfraError(flag: boolean) {
      forceInfraErrorOnSubjects = flag;
    },
    prismaMock,
  };
});

vi.mock('../src/lib/prisma.js', () => ({
  prisma: mockState.prismaMock,
  prismaRead: mockState.prismaMock,
  disconnectPrisma: vi.fn(async () => undefined),
}));

import { buildApp } from '../src/app.js';

describe('TutorPulse Backend Performance, Caching & 100k-Scale Resilience Suite', () => {
  let app: FastifyInstance;
  let studentToken: string;
  let adminToken: string;
  let passwordHash: string;

  beforeAll(async () => {
    passwordHash = await hashPassword('StrongPass!123');
    app = await buildApp();
    await app.ready();

    studentToken = await signAccessToken({
      sub: 'user_student_perf',
      role: 'STUDENT',
      email: 'student.perf@tutorpulse.local',
      name: 'Perf Student',
    });
    adminToken = await signAccessToken({
      sub: 'user_admin_perf',
      role: 'ADMIN',
      email: 'admin.perf@tutorpulse.local',
      name: 'Perf Admin',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    appCache.clearLocal();
    appCache.resetStats();
    resilience.reset();
    mockState.setTeacherDelay(0);
    mockState.setForceSubjectInfraError(false);

    mockState.users.clear();
    mockState.teachers.length = 0;
    mockState.subjects.length = 0;
    mockState.refreshTokens.length = 0;
    mockState.notifications.length = 0;
    mockState.auditLogs.length = 0;

    mockState.users.set('user_student_perf', {
      id: 'user_student_perf',
      email: 'student.perf@tutorpulse.local',
      name: 'Perf Student',
      role: 'STUDENT',
      status: 'ACTIVE',
      passwordHash,
    });
    mockState.users.set('user_admin_perf', {
      id: 'user_admin_perf',
      email: 'admin.perf@tutorpulse.local',
      name: 'Perf Admin',
      role: 'ADMIN',
      status: 'ACTIVE',
      passwordHash,
    });

    for (let i = 1; i <= 8; i++) {
      mockState.subjects.push({
        id: `subj_${i}`,
        name: `Subject ${i} Extended Title for Payload Sizing`,
        slug: `subject-${i}`,
        category: i % 2 === 0 ? 'STEM' : 'Languages',
        isActive: true,
        createdAt: new Date(),
      });
    }

    for (let i = 1; i <= 4; i++) {
      mockState.teachers.push({
        id: `tp_${i}`,
        userId: `t_user_${i}`,
        userName: `Verified Tutor ${i}`,
        headline: `Senior Mentor ${i} • Mathematics, Physics & Computer Science`,
        bio: 'Experienced tutor helping students master STEM concepts with structured sessions.',
        qualifications: 'PhD STEM',
        yearsExperience: 5 + i,
        hourlyRateMinor: 60000 + i * 5000,
        currency: 'INR',
        teachingMode: 'HYBRID',
        city: 'Bengaluru',
        kycStatus: 'APPROVED',
        isFeatured: i === 1,
        averageRating: 4.9,
        totalReviews: 25,
        totalCompletedHours: 140,
      });
    }
  });

  it('coalesces 100 concurrent stampede calls into 1 origin fetch and enforces LRU eviction + graceful L1 fallback', async () => {
    const brokenRedis: any = {
      status: 'ready',
      get: vi.fn(async () => {
        throw new Error('Redis timeout');
      }),
      pipeline: vi.fn(() => ({
        set: () => undefined,
        sadd: () => undefined,
        pexpire: () => undefined,
        exec: async () => {
          throw new Error('Redis pipeline failed');
        },
      })),
      del: vi.fn(async () => 0),
      publish: vi.fn(async () => 0),
    };

    const cache = new MultiTierCache({
      maxL1Entries: 3,
      keyPrefix: 'test:',
      redisClient: brokenRedis,
    });

    let originCalls = 0;
    const burst = await Promise.all(
      Array.from({ length: 100 }, () =>
        cache.getOrSet(
          'hot:catalog',
          async () => {
            originCalls += 1;
            await new Promise((r) => setTimeout(r, 25));
            return { items: [1, 2, 3], fetchedAt: originCalls };
          },
          { ttlMs: 10_000, tags: ['catalog'] },
        ),
      ),
    );

    expect(originCalls).toBe(1);
    expect(burst.filter((r) => r.source === 'MISS')).toHaveLength(1);
    expect(burst.filter((r) => r.source === 'COALESCED')).toHaveLength(99);
    for (const item of burst) {
      expect(item.value).toEqual({ items: [1, 2, 3], fetchedAt: 1 });
    }

    // Subsequent read hits L1 despite Redis throwing
    const l1Hit = await cache.getOrSet('hot:catalog', async () => {
      originCalls += 1;
      return { items: [], fetchedAt: 2 };
    });
    expect(l1Hit.source).toBe('L1');
    expect(originCalls).toBe(1);

    // LRU bounded eviction check (maxL1Entries = 3)
    await cache.getOrSet('k1', async () => 'v1');
    await cache.getOrSet('k2', async () => 'v2');
    // Touch 'hot:catalog' so 'k1' becomes oldest
    await cache.getOrSet('hot:catalog', async () => ({ items: [], fetchedAt: 0 }));
    await cache.getOrSet('k3', async () => 'v3'); // Evicts k1
    expect(cache.getStats().l1Entries).toBe(3);

    let k1Refetched = false;
    await cache.getOrSet('k1', async () => {
      k1Refetched = true;
      return 'v1-new';
    });
    expect(k1Refetched).toBe(true);

    // End-to-end HTTP burst stampede on GET /api/v1/teachers -> 1 DB fetch
    mockState.setTeacherDelay(30);
    const httpBurst = await Promise.all(
      Array.from({ length: 100 }, () =>
        app.inject({ method: 'GET', url: '/api/v1/teachers' }),
      ),
    );
    expect(httpBurst.every((r) => r.statusCode === 200)).toBe(true);
    expect(mockState.prismaMock.teacherProfile.findMany).toHaveBeenCalledTimes(1);
  });

  it('transitions CircuitBreaker cleanly across CLOSED, OPEN, HALF_OPEN, and back to CLOSED while ignoring domain errors', async () => {
    const breaker = new CircuitBreaker({
      name: 'test-db',
      failureThreshold: 3,
      resetTimeoutMs: 40,
      halfOpenMaxProbes: 2,
    });

    // Domain errors (P2025 / validation) must NOT trip the circuit breaker
    for (let i = 0; i < 5; i++) {
      await expect(
        breaker.execute(async () => {
          throw Object.assign(new Error('Not found'), { code: 'P2025' });
        }),
      ).rejects.toThrow('Not found');
    }
    expect(breaker.getState()).toBe('CLOSED');

    // 3 transient infra failures open the circuit
    for (let i = 0; i < 3; i++) {
      await expect(
        breaker.execute(async () => {
          throw Object.assign(new Error('DB connection lost'), {
            code: 'ECONNREFUSED',
          });
        }),
      ).rejects.toThrow('DB connection lost');
    }
    expect(breaker.getState()).toBe('OPEN');

    // Fast-fail while OPEN without calling underlying function
    let executedWhileOpen = false;
    await expect(
      breaker.execute(async () => {
        executedWhileOpen = true;
        return 'ok';
      }),
    ).rejects.toBeInstanceOf(CircuitOpenError);
    expect(executedWhileOpen).toBe(false);

    // Wait for resetTimeoutMs -> HALF_OPEN
    await new Promise((r) => setTimeout(r, 55));
    expect(breaker.getState()).toBe('HALF_OPEN');

    // 2 successful probes transition HALF_OPEN -> CLOSED
    expect(await breaker.execute(async () => 'probe-1')).toBe('probe-1');
    expect(breaker.getState()).toBe('HALF_OPEN');
    expect(await breaker.execute(async () => 'probe-2')).toBe('probe-2');
    expect(breaker.getState()).toBe('CLOSED');

    // HTTP integration: infra failure trips app dbBreaker and returns fast 503 + Retry-After
    mockState.setForceSubjectInfraError(true);
    for (let i = 0; i < 5; i++) {
      const failRes = await app.inject({ method: 'GET', url: '/api/v1/subjects' });
      expect(failRes.statusCode).toBe(500);
    }
    expect(resilience.dbBreaker.getState()).toBe('OPEN');

    mockState.setForceSubjectInfraError(false);
    const openRes = await app.inject({ method: 'GET', url: '/api/v1/subjects' });
    expect(openRes.statusCode).toBe(503);
    expect(openRes.json().code).toBe('SERVICE_UNAVAILABLE_CIRCUIT_OPEN');
    expect(openRes.headers['retry-after']).toBeDefined();
  });

  it('sheds excess traffic with 503 + Retry-After under concurrency and event-loop lag saturation while preserving /api/v1/health', async () => {
    // 1. Concurrency load shedding
    resilience.configure({ maxInFlight: 2 });
    mockState.setTeacherDelay(60);

    const burst = await Promise.all(
      Array.from({ length: 8 }, () =>
        app.inject({ method: 'GET', url: '/api/v1/teachers' }),
      ),
    );
    const okCount = burst.filter((r) => r.statusCode === 200).length;
    const shedResponses = burst.filter((r) => r.statusCode === 503);
    expect(okCount).toBeGreaterThanOrEqual(1);
    expect(shedResponses.length).toBeGreaterThanOrEqual(1);
    for (const shed of shedResponses) {
      expect(shed.json().code).toBe('SERVER_OVERLOADED');
      expect(shed.headers['retry-after']).toBeDefined();
    }

    // 2. Event-loop lag shedding
    resilience.reset();
    resilience.eventLoopMonitor.setOverrideLagMs(240); // > default 150ms
    const lagShed = await app.inject({ method: 'GET', url: '/api/v1/subjects' });
    expect(lagShed.statusCode).toBe(503);
    expect(lagShed.json().reason).toBe('EVENT_LOOP_SATURATED');
    expect(lagShed.headers['retry-after']).toBeDefined();

    // /api/v1/health stays reachable and reports degraded + live shedCount
    const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('degraded');
    expect(health.json().metrics.shedCount).toBeGreaterThanOrEqual(1);
    expect(health.json().metrics.eventLoopLagMs).toBe(240);

    // Clear simulated lag -> normal traffic resumes
    resilience.eventLoopMonitor.setOverrideLagMs(null);
    const recovered = await app.inject({ method: 'GET', url: '/api/v1/subjects' });
    expect(recovered.statusCode).toBe(200);
  });

  it('caches active user lookups in auth middleware and immediately invalidates on suspension, password change, and logout-all', async () => {
    // 25 sequential authenticated requests -> DB queried ONCE
    for (let i = 0; i < 25; i++) {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/notifications',
        headers: { authorization: `Bearer ${studentToken}` },
      });
      expect(res.statusCode).toBe(200);
    }
    expect(mockState.prismaMock.user.findUnique).toHaveBeenCalledTimes(1);

    // Admin suspends student -> auth cache invalidated immediately!
    const suspendRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/users/user_student_perf',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'SUSPENDED', reason: 'Policy violation check' },
    });
    expect(suspendRes.statusCode).toBe(200);

    // Next request with same valid JWT must immediately fail with 401
    const blockedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(blockedRes.statusCode).toBe(401);

    // Re-activate student and verify logout-all + change-password also invalidate cache
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/users/user_student_perf',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ACTIVE' },
    });

    const activeRes = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(activeRes.statusCode).toBe(200);
    const callsBeforeLogoutAll = mockState.prismaMock.user.findUnique.mock.calls.length;

    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout-all',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {},
    });

    await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(mockState.prismaMock.user.findUnique.mock.calls.length).toBeGreaterThan(
      callsBeforeLogoutAll,
    );

    const callsBeforePw = mockState.prismaMock.user.findUnique.mock.calls.length;
    const changePw = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        currentPassword: 'StrongPass!123',
        newPassword: 'NewStrongPass!456',
      },
    });
    expect(changePw.statusCode).toBe(200);

    await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(mockState.prismaMock.user.findUnique.mock.calls.length).toBeGreaterThan(
      callsBeforePw,
    );
  });

  it('applies Brotli/Gzip compression, ETag 304, Cache-Control, timeout budgets, deterministic invalidation, and sub-50ms warm responses', async () => {
    // 1. Gzip + Brotli compression + HTTP cache headers
    const gzipRes = await app.inject({
      method: 'GET',
      url: '/api/v1/subjects',
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(gzipRes.statusCode).toBe(200);
    expect(gzipRes.headers['content-encoding']).toBe('gzip');
    expect(gzipRes.headers['cache-control']).toBe(
      'public, max-age=15, s-maxage=60, stale-while-revalidate=120',
    );
    expect(gzipRes.headers['etag']).toBeDefined();
    expect(gzipRes.headers['x-response-time-ms']).toBeDefined();
    expect(gzipRes.headers['x-cache']).toBe('MISS');

    const brRes = await app.inject({
      method: 'GET',
      url: '/api/v1/subjects',
      headers: { 'accept-encoding': 'br' },
    });
    expect(brRes.statusCode).toBe(200);
    expect(brRes.headers['content-encoding']).toBe('br');
    expect(brRes.headers['x-cache']).toBe('L1');

    // 2. Conditional ETag -> 304 Not Modified
    const etag = String(gzipRes.headers['etag']);
    const notModified = await app.inject({
      method: 'GET',
      url: '/api/v1/subjects',
      headers: { 'if-none-match': etag },
    });
    expect(notModified.statusCode).toBe(304);

    // 3. Deterministic invalidation on admin subject creation
    const createSubj = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/subjects',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'Linear Algebra',
        slug: 'linear-algebra',
        category: 'STEM',
      },
    });
    expect(createSubj.statusCode).toBe(201);

    const afterMutation = await app.inject({
      method: 'GET',
      url: '/api/v1/subjects',
    });
    expect(afterMutation.statusCode).toBe(200);
    expect(afterMutation.headers['x-cache']).toBe('MISS');
    expect(afterMutation.headers['etag']).not.toBe(etag);
    expect(afterMutation.json().subjects.some((s: any) => s.slug === 'linear-algebra')).toBe(
      true,
    );

    // 4. Warm cached response latency is sub-50ms
    await app.inject({ method: 'GET', url: '/api/v1/teachers' }); // warm cache
    const startNs = process.hrtime.bigint();
    const warmRes = await app.inject({ method: 'GET', url: '/api/v1/teachers' });
    const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    expect(warmRes.statusCode).toBe(200);
    expect(warmRes.headers['x-cache']).toBe('L1');
    expect(elapsedMs).toBeLessThan(50);

    // 5. Per-request timeout budget returns 504
    appCache.clearLocal();
    resilience.configure({ requestTimeoutMs: 80 });
    mockState.setTeacherDelay(220);
    const timeoutRes = await app.inject({ method: 'GET', url: '/api/v1/teachers' });
    expect(timeoutRes.statusCode).toBe(504);
    expect(timeoutRes.json().code).toBe('REQUEST_TIMEOUT');
    expect(timeoutRes.headers['x-response-time-ms']).toBeDefined();
    // Wait for mocked delay to settle cleanly before next test
    await new Promise((r) => setTimeout(r, 170));
  });

  it('executes non-blocking BackgroundJobQueue with retry recovery and bounded overflow shedding, and exposes full telemetry endpoints', async () => {
    const queue = new BackgroundJobQueue({
      maxQueueSize: 3,
      concurrency: 2,
      defaultMaxRetries: 1,
      retryBaseDelayMs: 10,
    });

    let attempts = 0;
    expect(
      queue.enqueue('flaky-email', async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('SMTP temporary glitch');
      }),
    ).toBe(true);

    // Fill bounded queue and verify overflow drops safely without crashing
    expect(queue.enqueue('job-1', async () => { await new Promise((r) => setTimeout(r, 30)); })).toBe(true);
    expect(queue.enqueue('job-2', async () => { await new Promise((r) => setTimeout(r, 30)); })).toBe(true);
    expect(queue.enqueue('job-3', async () => undefined)).toBe(true);
    expect(queue.enqueue('job-overflow', async () => undefined)).toBe(false);

    const drained = await queue.drain(2000);
    expect(drained).toBe(true);
    const qStats = queue.getStats();
    expect(qStats.droppedTotal).toBe(1);
    expect(qStats.processedTotal).toBe(4);
    expect(qStats.failedTotal).toBe(0);

    // Hit a couple of endpoints so telemetry has samples
    await app.inject({ method: 'GET', url: '/api/v1/subjects' });
    await app.inject({ method: 'GET', url: '/api/v1/subjects' });

    // Public health endpoint shape
    const publicHealth = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(publicHealth.statusCode).toBe(200);
    const pubJson = publicHealth.json();
    expect(pubJson.status).toBe('ok');
    expect(typeof pubJson.metrics.p50).toBe('number');
    expect(typeof pubJson.metrics.p95).toBe('number');
    expect(typeof pubJson.metrics.p99).toBe('number');
    expect(typeof pubJson.metrics.maxMs).toBe('number');
    expect(typeof pubJson.metrics.cacheHitRate).toBe('number');
    expect(typeof pubJson.metrics.inFlight).toBe('number');
    expect(typeof pubJson.metrics.shedCount).toBe('number');
    expect(typeof pubJson.metrics.eventLoopLagMs).toBe('number');
    expect(pubJson.metrics.circuitState).toBe('CLOSED');

    // Admin system-health RBAC + full telemetry shape
    const unauthSys = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/system-health',
    });
    expect(unauthSys.statusCode).toBe(401);

    const studentSys = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/system-health',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(studentSys.statusCode).toBe(403);

    const adminSys = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/system-health',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminSys.statusCode).toBe(200);
    const sysJson = adminSys.json();
    expect(sysJson.status).toBe('ok');
    expect(sysJson.latency.budgetMs).toBe(1800);
    expect(sysJson.resilience.circuitBreakers.database.state).toBe('CLOSED');
    expect(sysJson.cache.mode).toBe('l1_only');
    expect(sysJson.cache.l1Hits).toBeGreaterThanOrEqual(1);
    expect(sysJson.architecture.compression).toContain('br');
    expect(typeof sysJson.jobQueue.processedTotal).toBe('number');
  });
});
