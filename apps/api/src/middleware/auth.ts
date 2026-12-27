import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AccountStatus, UserRole } from '@tutorpulse/shared';
import { prismaRead } from '../lib/db.js';
import { appCache } from '../lib/cache.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { timingSafeEqualString } from '../lib/crypto.js';
import { withDbCircuitBreaker } from '../lib/resilience.js';

export const COOKIE_NAMES = {
  accessToken: 'tp_access_token',
  refreshToken: 'tp_refresh_token',
  csrfToken: 'tp_csrf_token',
} as const;

export const AUTH_USER_CACHE_TTL_MS = 30_000;

export interface CachedAuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: AccountStatus;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  authMode: 'cookie' | 'bearer';
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthenticatedUser;
  }
}

function authCacheKey(userId: string): string {
  return `auth:user:${userId}`;
}

export async function getCachedAuthUser(
  userId: string,
): Promise<CachedAuthUser | null> {
  return appCache.getOrSetValue<CachedAuthUser | null>(
    authCacheKey(userId),
    async () => {
      const dbUser = await withDbCircuitBreaker(() =>
        prismaRead.user.findUnique({
          where: { id: userId },
          select: { id: true, email: true, name: true, role: true, status: true },
        }),
      );
      if (!dbUser) return null;
      return {
        id: dbUser.id,
        email: dbUser.email,
        name: dbUser.name,
        role: dbUser.role as UserRole,
        status: dbUser.status as AccountStatus,
      };
    },
    {
      ttlMs: AUTH_USER_CACHE_TTL_MS,
      l1TtlMs: AUTH_USER_CACHE_TTL_MS,
      tags: ['auth', authCacheKey(userId)],
    },
  );
}

export async function invalidateAuthUserCache(userId: string): Promise<void> {
  await appCache.invalidateKey(authCacheKey(userId));
}

export function extractBearerToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export async function authenticateOptional(request: FastifyRequest): Promise<void> {
  const bearer = extractBearerToken(request);
  const cookieToken = request.cookies?.[COOKIE_NAMES.accessToken];
  const rawToken = bearer ?? cookieToken;
  if (!rawToken) return;

  try {
    const claims = await verifyAccessToken(rawToken);
    const cachedUser = await getCachedAuthUser(claims.sub);

    if (!cachedUser || cachedUser.status !== 'ACTIVE') {
      return;
    }

    request.authUser = {
      id: cachedUser.id,
      email: cachedUser.email,
      name: cachedUser.name,
      role: cachedUser.role,
      authMode: bearer ? 'bearer' : 'cookie',
    };
  } catch {
    // Invalid or expired token leaves request.authUser unset
  }
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  await authenticateOptional(request);
  if (!request.authUser) {
    return reply.code(401).send({
      code: 'UNAUTHORIZED',
      message: 'Authentication required or account is inactive.',
    });
  }
}

export function requireRoles(...roles: UserRole[]) {
  return async function roleGuard(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    await requireAuth(request, reply);
    if (reply.sent || !request.authUser) return;

    if (!roles.includes(request.authUser.role)) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action.',
      });
    }
  };
}

/**
 * Double-submit CSRF protection for cookie-authenticated state-changing requests.
 * Bearer-token clients (React Native mobile app) do not send cookies automatically and are exempt.
 */
export async function csrfGuard(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const method = request.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return;

  const pathname = request.url.split('?')[0] ?? request.url;
  if (pathname.startsWith('/api/v1/webhooks/')) return;
  if (
    pathname === '/api/v1/auth/login' ||
    pathname === '/api/v1/auth/register' ||
    pathname === '/api/v1/auth/refresh'
  ) {
    return;
  }

  const hasBearer = Boolean(extractBearerToken(request));
  if (hasBearer) return;

  const hasAuthCookie = Boolean(
    request.cookies?.[COOKIE_NAMES.accessToken] ||
      request.cookies?.[COOKIE_NAMES.refreshToken],
  );
  if (!hasAuthCookie) return;

  const cookieCsrf = request.cookies?.[COOKIE_NAMES.csrfToken];
  const headerCsrf = request.headers['x-csrf-token'];
  const headerValue = Array.isArray(headerCsrf) ? headerCsrf[0] : headerCsrf;

  if (
    !cookieCsrf ||
    !headerValue ||
    !timingSafeEqualString(cookieCsrf, headerValue)
  ) {
    return reply.code(403).send({
      code: 'CSRF_INVALID',
      message: 'Missing or invalid CSRF token.',
    });
  }
}
