import { SignJWT, jwtVerify } from 'jose';
import type { UserRole } from '@tutorpulse/shared';
import { env } from '../config/env.js';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  email: string;
  name: string;
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  fam: string;
}

const accessSecretKey = () => new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const refreshSecretKey = () => new TextEncoder().encode(env.JWT_REFRESH_SECRET);

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT({
    role: payload.role,
    email: payload.email,
    name: payload.name,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setIssuer('tutorpulse-api')
    .setAudience('tutorpulse-clients')
    .setExpirationTime('15m')
    .sign(accessSecretKey());
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, accessSecretKey(), {
    algorithms: ['HS256'],
    issuer: 'tutorpulse-api',
    audience: 'tutorpulse-clients',
  });

  if (!payload.sub || !payload.role || !payload.email) {
    throw new Error('Invalid access token claims');
  }

  return {
    sub: payload.sub,
    role: payload.role as UserRole,
    email: String(payload.email),
    name: String(payload.name ?? ''),
  };
}

export async function signRefreshToken(payload: RefreshTokenPayload): Promise<string> {
  return new SignJWT({ fam: payload.fam })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(payload.sub)
    .setJti(payload.jti)
    .setIssuedAt()
    .setIssuer('tutorpulse-api')
    .setAudience('tutorpulse-refresh')
    .setExpirationTime('7d')
    .sign(refreshSecretKey());
}

export async function verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
  const { payload } = await jwtVerify(token, refreshSecretKey(), {
    algorithms: ['HS256'],
    issuer: 'tutorpulse-api',
    audience: 'tutorpulse-refresh',
  });

  if (!payload.sub || !payload.jti || !payload.fam) {
    throw new Error('Invalid refresh token claims');
  }

  return {
    sub: payload.sub,
    jti: payload.jti,
    fam: String(payload.fam),
  };
}
