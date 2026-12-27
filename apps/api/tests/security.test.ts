import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildTotpOtpAuthUri,
  computeTotpCode,
  decryptSensitiveText,
  encryptSensitiveText,
  generateTotpBase32Secret,
  hashPassword,
  verifyPassword,
  verifyTotpCode,
} from '../src/lib/crypto.js';
import { signAccessToken, verifyAccessToken } from '../src/lib/jwt.js';
import { detectVerifiedMime, resolveSafeUploadPath } from '../src/lib/upload.js';
import {
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
} from '../src/services/payment.service.js';
import { env } from '../src/config/env.js';

vi.mock('../src/lib/prisma.js', () => {
  return {
    prisma: {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => {
          if (where.id === 'student_1') {
            return {
              id: 'student_1',
              email: 'student@test.local',
              name: 'Test Student',
              role: 'STUDENT',
              status: 'ACTIVE',
            };
          }
          if (where.id === 'teacher_1') {
            return {
              id: 'teacher_1',
              email: 'teacher@test.local',
              name: 'Test Teacher',
              role: 'TEACHER',
              status: 'ACTIVE',
            };
          }
          return null;
        }),
      },
      $disconnect: vi.fn(async () => undefined),
    },
  };
});

import { buildApp } from '../src/app.js';

describe('TutorPulse API Security & RBAC Verification', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('hashes and verifies passwords with Argon2id', async () => {
    const hash = await hashPassword('StrongPass!2026');
    expect(hash).toContain('$argon2id$');
    expect(await verifyPassword(hash, 'StrongPass!2026')).toBe(true);
    expect(await verifyPassword(hash, 'WrongPass!2026')).toBe(false);
  });

  it('signs and verifies HS256 JWTs and rejects tampered tokens', async () => {
    const token = await signAccessToken({
      sub: 'student_1',
      role: 'STUDENT',
      email: 'student@test.local',
      name: 'Test Student',
    });
    const decoded = await verifyAccessToken(token);
    expect(decoded.sub).toBe('student_1');
    expect(decoded.role).toBe('STUDENT');

    await expect(verifyAccessToken(`${token}tamper`)).rejects.toThrow();
  });

  it('encrypts TOTP secrets with AES-256-GCM and verifies RFC 6238 6-digit codes', () => {
    const secret = generateTotpBase32Secret();
    const encrypted = encryptSensitiveText(secret);
    expect(decryptSensitiveText(encrypted)).toBe(secret);

    const uri = buildTotpOtpAuthUri('admin@tutorpulse.local', secret);
    expect(uri).toContain('otpauth://totp/');

    const nowMs = Date.now();
    const counter = Math.floor(nowMs / 1000 / 30);
    const code = computeTotpCode(secret, counter);
    expect(verifyTotpCode(secret, code, 1, nowMs)).toBe(true);
    expect(verifyTotpCode(secret, '000000', 0, nowMs)).toBe(false);
  });

  it('blocks spoofed upload files via magic-byte verification and prevents path traversal', () => {
    const fakePngHtml = Buffer.from('<html><script>alert(1)</script></html>');
    expect(detectVerifiedMime(fakePngHtml)).toBeNull();

    const realPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(detectVerifiedMime(realPng)).toBe('image/png');

    const realPdf = Buffer.from('%PDF-1.7\n...');
    expect(detectVerifiedMime(realPdf)).toBe('application/pdf');

    expect(() => resolveSafeUploadPath('../../etc/passwd')).toThrow();
  });

  it('verifies Razorpay and Stripe HMAC-SHA256 webhook signatures securely', () => {
    const rzpPrev = env.RAZORPAY_WEBHOOK_SECRET;
    const stripePrev = env.STRIPE_WEBHOOK_SECRET;
    env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_secret_123';
    env.STRIPE_WEBHOOK_SECRET = 'whsec_test_123';

    const payload = JSON.stringify({ event: 'payment.captured' });
    const rzpSig = crypto
      .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
      .update(payload)
      .digest('hex');

    expect(verifyRazorpayWebhookSignature(payload, rzpSig)).toBe(true);
    expect(verifyRazorpayWebhookSignature(payload, 'forged_sig')).toBe(false);

    const ts = Math.floor(Date.now() / 1000);
    const stripeSig = crypto
      .createHmac('sha256', env.STRIPE_WEBHOOK_SECRET)
      .update(`${ts}.${payload}`)
      .digest('hex');

    expect(
      verifyStripeWebhookSignature(payload, `t=${ts},v1=${stripeSig}`),
    ).toBe(true);
    expect(
      verifyStripeWebhookSignature(payload, `t=${ts},v1=deadbeef`),
    ).toBe(false);

    env.RAZORPAY_WEBHOOK_SECRET = rzpPrev;
    env.STRIPE_WEBHOOK_SECRET = stripePrev;
  });

  it('blocks unauthenticated requests and prevents privilege escalation in registration', async () => {
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);

    const adminAttempt = await app.inject({ method: 'GET', url: '/api/v1/admin/overview' });
    expect(adminAttempt.statusCode).toBe(401);

    const registerAdmin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Rogue User',
        email: 'rogue@example.com',
        password: 'StrongPassword!1',
        role: 'ADMIN',
      },
    });
    expect(registerAdmin.statusCode).toBe(400);
  });

  it('enforces RBAC role boundaries and CSRF protection for cookie sessions', async () => {
    const studentToken = await signAccessToken({
      sub: 'student_1',
      role: 'STUDENT',
      email: 'student@test.local',
      name: 'Test Student',
    });

    // Student cannot access Admin endpoints
    const studentAdminCall = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(studentAdminCall.statusCode).toBe(403);

    // Student cannot access Teacher payout endpoints
    const studentTeacherCall = await app.inject({
      method: 'GET',
      url: '/api/v1/teacher/earnings',
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(studentTeacherCall.statusCode).toBe(403);

    // Cookie-authenticated mutation without CSRF token must be blocked
    const cookieNoCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      cookies: {
        tp_access_token: studentToken,
        tp_csrf_token: 'expected_csrf_token',
      },
      payload: {},
    });
    expect(cookieNoCsrf.statusCode).toBe(403);
    expect(cookieNoCsrf.json().code).toBe('CSRF_INVALID');
  });
});
