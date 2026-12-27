import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  changePasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  totpConfirmSchema,
} from '@tutorpulse/shared';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import {
  buildTotpOtpAuthUri,
  decryptSensitiveText,
  encryptSensitiveText,
  generateRandomToken,
  generateTotpBase32Secret,
  hashPassword,
  sha256Hex,
  verifyPassword,
  verifyTotpCode,
} from '../../lib/crypto.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../lib/jwt.js';
import { writeAuditLog } from '../../lib/audit.js';
import { invalidateAdminCaches } from '../../lib/cache.js';
import {
  COOKIE_NAMES,
  invalidateAuthUserCache,
  requireAuth,
} from '../../middleware/auth.js';
import { enqueueNotificationEmail } from '../../services/mailer.service.js';

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function setAuthCookies(
  reply: FastifyReply,
  accessToken: string,
  refreshToken: string,
  csrfToken: string,
): void {
  const isProd = env.NODE_ENV === 'production';

  reply.setCookie(COOKIE_NAMES.accessToken, accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 15 * 60,
  });

  reply.setCookie(COOKIE_NAMES.refreshToken, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: 7 * 24 * 60 * 60,
  });

  reply.setCookie(COOKIE_NAMES.csrfToken, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  });
}

function clearAuthCookies(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAMES.accessToken, { path: '/' });
  reply.clearCookie(COOKIE_NAMES.refreshToken, { path: '/api/v1/auth' });
  reply.clearCookie(COOKIE_NAMES.csrfToken, { path: '/' });
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/v1/auth/register',
    { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = registerSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid registration data.',
          details: parsed.error.flatten(),
        });
      }

      const data = parsed.data;
      const existing = await prisma.user.findUnique({
        where: { email: data.email },
        select: { id: true },
      });

      if (existing) {
        return reply.code(409).send({
          code: 'EMAIL_EXISTS',
          message: 'An account with this email already exists.',
        });
      }

      const passwordHash = await hashPassword(data.password);
      const currency = data.preferredCurrency ?? 'INR';

      const user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: data.email,
            name: data.name,
            phone: data.phone,
            passwordHash,
            role: data.role,
            preferredCurrency: currency,
          },
        });

        await tx.wallet.create({
          data: { userId: created.id, currency },
        });

        if (data.role === 'STUDENT') {
          await tx.studentProfile.create({
            data: { userId: created.id, city: data.city },
          });
        } else {
          await tx.teacherProfile.create({
            data: {
              userId: created.id,
              city: data.city ?? 'Bengaluru',
              currency,
              kycStatus: 'DRAFT',
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: created.id,
          actorRole: created.role,
          action: 'USER_REGISTERED',
          targetType: 'User',
          targetId: created.id,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
        });

        return created;
      });

      await invalidateAdminCaches();
      enqueueNotificationEmail({
        to: user.email,
        subject: 'Welcome to TutorPulse',
        text: `Hi ${user.name}, your ${user.role.toLowerCase()} account is ready.`,
      });

      return reply.code(201).send({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          preferredCurrency: user.preferredCurrency,
        },
        message: 'Account created successfully. Please sign in.',
      });
    },
  );

  app.post(
    '/api/v1/auth/login',
    { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = loginSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid login payload.',
          details: parsed.error.flatten(),
        });
      }

      const { email, password, totpCode, clientType } = parsed.data;
      const user = await prisma.user.findUnique({
        where: { email },
        include: {
          studentProfile: { select: { id: true, city: true, gradeLevel: true } },
          teacherProfile: {
            select: { id: true, kycStatus: true, city: true, hourlyRateMinor: true },
          },
        },
      });

      if (!user) {
        return reply.code(401).send({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
        });
      }

      if (user.status !== 'ACTIVE') {
        return reply.code(403).send({
          code: 'ACCOUNT_DISABLED',
          message: `Account is currently ${user.status.toLowerCase()}. Contact support.`,
        });
      }

      if (user.lockedUntil && user.lockedUntil > new Date()) {
        return reply.code(429).send({
          code: 'ACCOUNT_LOCKED',
          message: 'Too many failed sign-in attempts. Please try again later.',
        });
      }

      const validPassword = await verifyPassword(user.passwordHash, password);
      if (!validPassword) {
        const nextAttempts = user.failedLoginAttempts + 1;
        const lockMinutes = nextAttempts >= 5 ? Math.min(60, 5 * 2 ** (nextAttempts - 5)) : 0;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: nextAttempts,
            lockedUntil: lockMinutes > 0 ? new Date(Date.now() + lockMinutes * 60 * 1000) : null,
          },
        });
        return reply.code(401).send({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
        });
      }

      if (user.totpEnabled && user.totpSecretEncrypted) {
        if (!totpCode) {
          return reply.code(403).send({
            code: 'TOTP_REQUIRED',
            message: 'Two-factor authentication code is required.',
          });
        }
        const secret = decryptSensitiveText(user.totpSecretEncrypted);
        if (!verifyTotpCode(secret, totpCode)) {
          const nextAttempts = user.failedLoginAttempts + 1;
          const lockMinutes = nextAttempts >= 5 ? Math.min(60, 5 * 2 ** (nextAttempts - 5)) : 0;
          await prisma.user.update({
            where: { id: user.id },
            data: {
              failedLoginAttempts: nextAttempts,
              lockedUntil: lockMinutes > 0 ? new Date(Date.now() + lockMinutes * 60 * 1000) : null,
            },
          });
          return reply.code(401).send({
            code: 'INVALID_TOTP',
            message: 'Invalid two-factor authentication code.',
          });
        }
      }

      const familyId = crypto.randomUUID();
      const jti = crypto.randomUUID();
      const accessToken = await signAccessToken({
        sub: user.id,
        role: user.role,
        email: user.email,
        name: user.name,
      });
      const refreshToken = await signRefreshToken({
        sub: user.id,
        jti,
        fam: familyId,
      });

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
            lastLoginAt: new Date(),
          },
        });

        await tx.refreshToken.create({
          data: {
            userId: user.id,
            tokenHash: sha256Hex(refreshToken),
            tokenFamilyId: familyId,
            deviceLabel: clientType ?? 'web',
            ipAddress: request.ip,
            userAgent: request.headers['user-agent']?.slice(0, 200),
            expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
          },
        });

        await writeAuditLog(tx, {
          actorId: user.id,
          actorRole: user.role,
          action: 'USER_LOGIN',
          targetType: 'User',
          targetId: user.id,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
          metadata: { clientType: clientType ?? 'web' },
        });
      });

      const csrfToken = generateRandomToken(24);
      if (clientType !== 'mobile') {
        setAuthCookies(reply, accessToken, refreshToken, csrfToken);
      }

      return reply.send({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          preferredCurrency: user.preferredCurrency,
          totpEnabled: user.totpEnabled,
          studentProfile: user.studentProfile,
          teacherProfile: user.teacherProfile,
        },
        ...(clientType === 'mobile'
          ? { accessToken, refreshToken }
          : { csrfToken }),
      });
    },
  );

  app.post(
    '/api/v1/auth/refresh',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = refreshSchema.safeParse(request.body ?? {});
      const rawRefresh =
        parsed.success && parsed.data.refreshToken
          ? parsed.data.refreshToken
          : request.cookies?.[COOKIE_NAMES.refreshToken];

      if (!rawRefresh) {
        return reply.code(401).send({
          code: 'NO_REFRESH_TOKEN',
          message: 'Refresh token missing.',
        });
      }

      let claims;
      try {
        claims = await verifyRefreshToken(rawRefresh);
      } catch {
        clearAuthCookies(reply);
        return reply.code(401).send({
          code: 'INVALID_REFRESH_TOKEN',
          message: 'Refresh token is invalid or expired.',
        });
      }

      const tokenHash = sha256Hex(rawRefresh);
      const record = await prisma.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });

      if (!record || record.userId !== claims.sub || record.expiresAt <= new Date()) {
        clearAuthCookies(reply);
        return reply.code(401).send({
          code: 'REFRESH_EXPIRED',
          message: 'Session expired. Please sign in again.',
        });
      }

      // Reuse detection: if a rotated/revoked refresh token is presented again, revoke the entire token family
      if (record.revokedAt !== null) {
        await prisma.$transaction(async (tx) => {
          await tx.refreshToken.updateMany({
            where: { tokenFamilyId: record.tokenFamilyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          await writeAuditLog(tx, {
            actorId: record.userId,
            actorRole: record.user.role,
            action: 'SECURITY_REFRESH_REUSE_DETECTED',
            targetType: 'RefreshTokenFamily',
            targetId: record.tokenFamilyId,
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'],
          });
        });

        clearAuthCookies(reply);
        return reply.code(401).send({
          code: 'TOKEN_REUSE_DETECTED',
          message: 'Security warning: session revoked due to token replay.',
        });
      }

      if (record.user.status !== 'ACTIVE') {
        clearAuthCookies(reply);
        return reply.code(403).send({
          code: 'ACCOUNT_DISABLED',
          message: 'Account is inactive.',
        });
      }

      const newJti = crypto.randomUUID();
      const newAccessToken = await signAccessToken({
        sub: record.user.id,
        role: record.user.role,
        email: record.user.email,
        name: record.user.name,
      });
      const newRefreshToken = await signRefreshToken({
        sub: record.user.id,
        jti: newJti,
        fam: record.tokenFamilyId,
      });

      await prisma.$transaction(async (tx) => {
        const nextRow = await tx.refreshToken.create({
          data: {
            userId: record.userId,
            tokenHash: sha256Hex(newRefreshToken),
            tokenFamilyId: record.tokenFamilyId,
            deviceLabel: record.deviceLabel,
            ipAddress: request.ip,
            userAgent: request.headers['user-agent']?.slice(0, 200),
            expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
          },
        });

        await tx.refreshToken.update({
          where: { id: record.id },
          data: {
            revokedAt: new Date(),
            replacedByTokenId: nextRow.id,
          },
        });
      });

      const isBearerMode = Boolean(parsed.success && parsed.data.refreshToken);
      const csrfToken = generateRandomToken(24);
      if (!isBearerMode) {
        setAuthCookies(reply, newAccessToken, newRefreshToken, csrfToken);
      }

      return reply.send({
        ok: true,
        ...(isBearerMode
          ? { accessToken: newAccessToken, refreshToken: newRefreshToken }
          : { csrfToken }),
      });
    },
  );

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const parsed = refreshSchema.safeParse(request.body ?? {});
    const rawRefresh =
      (parsed.success ? parsed.data.refreshToken : undefined) ??
      request.cookies?.[COOKIE_NAMES.refreshToken];

    if (rawRefresh) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: sha256Hex(rawRefresh), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    clearAuthCookies(reply);
    return reply.send({ ok: true });
  });

  app.get(
    '/api/v1/auth/sessions',
    { preHandler: requireAuth },
    async (request, reply) => {
      const currentCookieToken = request.cookies?.[COOKIE_NAMES.refreshToken];
      const currentTokenHash = currentCookieToken ? sha256Hex(currentCookieToken) : null;

      const rows = await prisma.refreshToken.findMany({
        where: {
          userId: request.authUser!.id,
          expiresAt: { gt: new Date() },
          replacedByTokenId: null,
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          deviceLabel: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
          expiresAt: true,
          revokedAt: true,
          tokenHash: true,
        },
      });

      const sessions = rows.map(({ tokenHash, ...rest }) => ({
        ...rest,
        isCurrent: currentTokenHash ? tokenHash === currentTokenHash : false,
      }));

      return reply.send({ sessions });
    },
  );

  app.delete(
    '/api/v1/auth/sessions/:sessionId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { sessionId } = request.params as { sessionId: string };
      const existing = await prisma.refreshToken.findUnique({
        where: { id: sessionId },
        select: { id: true, userId: true, tokenFamilyId: true, revokedAt: true },
      });

      if (!existing) {
        return reply.code(404).send({
          code: 'SESSION_NOT_FOUND',
          message: 'Session not found.',
        });
      }

      if (existing.userId !== request.authUser!.id) {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: 'You do not have permission to revoke this session.',
        });
      }

      await prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: {
            tokenFamilyId: existing.tokenFamilyId,
            userId: request.authUser!.id,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog(tx, {
          actorId: request.authUser!.id,
          actorRole: request.authUser!.role,
          action: 'USER_SESSION_REVOKED',
          targetType: 'RefreshToken',
          targetId: sessionId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
        });
      });

      return reply.send({ ok: true, sessionId });
    },
  );

  app.post(
    '/api/v1/auth/logout-all',
    { preHandler: requireAuth },
    async (request, reply) => {
      const userId = request.authUser!.id;
      await prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog(tx, {
          actorId: userId,
          actorRole: request.authUser!.role,
          action: 'USER_LOGOUT_ALL_SESSIONS',
          targetType: 'User',
          targetId: userId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
        });
      });

      await invalidateAuthUserCache(userId);
      clearAuthCookies(reply);
      return reply.send({ ok: true, message: 'All active sessions revoked.' });
    },
  );

  app.get(
    '/api/v1/auth/me',
    { preHandler: requireAuth },
    async (request, reply) => {
      const user = await prisma.user.findUnique({
        where: { id: request.authUser!.id },
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          role: true,
          status: true,
          preferredCurrency: true,
          totpEnabled: true,
          createdAt: true,
          studentProfile: true,
          teacherProfile: {
            include: {
              subjects: { include: { subject: true } },
            },
          },
          wallet: true,
        },
      });

      return reply.send({ user });
    },
  );

  app.post(
    '/api/v1/auth/change-password',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = changePasswordSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid password payload.',
          details: parsed.error.flatten(),
        });
      }

      const user = await prisma.user.findUnique({
        where: { id: request.authUser!.id },
      });
      if (!user) return reply.code(404).send({ code: 'NOT_FOUND', message: 'User not found.' });

      const valid = await verifyPassword(user.passwordHash, parsed.data.currentPassword);
      if (!valid) {
        return reply.code(400).send({
          code: 'INVALID_CURRENT_PASSWORD',
          message: 'Current password is incorrect.',
        });
      }

      const nextHash = await hashPassword(parsed.data.newPassword);
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash: nextHash },
        });
        await tx.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog(tx, {
          actorId: user.id,
          actorRole: user.role,
          action: 'USER_PASSWORD_CHANGED',
          targetType: 'User',
          targetId: user.id,
          ipAddress: request.ip,
        });
      });

      await invalidateAuthUserCache(user.id);
      enqueueNotificationEmail({
        to: user.email,
        subject: 'TutorPulse Security Notice: Password Changed',
        text: 'Your TutorPulse password was updated and all active sessions were rotated.',
      });

      return reply.send({ ok: true, message: 'Password updated and sessions rotated.' });
    },
  );

  app.post(
    '/api/v1/auth/totp/setup',
    { preHandler: requireAuth },
    async (request, reply) => {
      const secret = generateTotpBase32Secret();
      const otpauthUri = buildTotpOtpAuthUri(request.authUser!.email, secret);

      await prisma.user.update({
        where: { id: request.authUser!.id },
        data: {
          totpSecretEncrypted: encryptSensitiveText(secret),
          totpEnabled: false,
        },
      });

      return reply.send({ secret, otpauthUri });
    },
  );

  app.post(
    '/api/v1/auth/totp/confirm',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = totpConfirmSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Enter a valid 6-digit TOTP code.',
        });
      }

      const user = await prisma.user.findUnique({
        where: { id: request.authUser!.id },
      });
      if (!user?.totpSecretEncrypted) {
        return reply.code(400).send({
          code: 'TOTP_NOT_INITIALIZED',
          message: 'Run 2FA setup first.',
        });
      }

      const secret = decryptSensitiveText(user.totpSecretEncrypted);
      if (!verifyTotpCode(secret, parsed.data.code)) {
        return reply.code(400).send({
          code: 'INVALID_TOTP',
          message: 'Invalid 6-digit verification code.',
        });
      }

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { totpEnabled: true },
        });
        await writeAuditLog(tx, {
          actorId: user.id,
          actorRole: user.role,
          action: 'USER_TOTP_ENABLED',
          targetType: 'User',
          targetId: user.id,
          ipAddress: request.ip,
        });
      });

      await invalidateAuthUserCache(user.id);
      return reply.send({ ok: true, totpEnabled: true });
    },
  );

  app.post(
    '/api/v1/auth/totp/disable',
    { preHandler: requireAuth },
    async (request, reply) => {
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: request.authUser!.id },
          data: { totpEnabled: false, totpSecretEncrypted: null },
        });
        await writeAuditLog(tx, {
          actorId: request.authUser!.id,
          actorRole: request.authUser!.role,
          action: 'USER_TOTP_DISABLED',
          targetType: 'User',
          targetId: request.authUser!.id,
          ipAddress: request.ip,
        });
      });
      await invalidateAuthUserCache(request.authUser!.id);
      return reply.send({ ok: true, totpEnabled: false });
    },
  );

  app.get('/api/v1/auth/google/status', async (_req, reply) => {
    return reply.send({
      configured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    });
  });

  app.get('/api/v1/auth/google', async (_req, reply) => {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return reply.code(501).send({
        code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
        message: 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in apps/api/.env to enable Google Sign-In.',
      });
    }

    const params = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: env.GOOGLE_CALLBACK_URL,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'offline',
      prompt: 'consent',
    });

    return reply.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });
}
