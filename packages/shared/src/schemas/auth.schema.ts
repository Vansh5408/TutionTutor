import { z } from 'zod';
import { CURRENCY_CODES } from '../constants/domain.js';

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number')
  .regex(/[^A-Za-z0-9]/, 'Password must include a special character');

export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email().max(180).toLowerCase(),
    password: passwordSchema,
    role: z.enum(['STUDENT', 'TEACHER']),
    phone: z.string().trim().min(7).max(20).optional(),
    city: z.string().trim().min(2).max(80).optional(),
    preferredCurrency: z.enum(CURRENCY_CODES).optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(180).toLowerCase(),
    password: z.string().min(1).max(128),
    totpCode: z.string().trim().regex(/^\d{6}$/).optional(),
    clientType: z.enum(['web', 'mobile']).optional(),
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(10).optional(),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .strict();

export const totpConfirmSchema = z
  .object({
    code: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit code'),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
