import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_ORIGIN: z.string().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:8081'),
  DATABASE_URL: z.string().min(1).default('postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require'),
  DIRECT_URL: z.string().optional(),
  READ_REPLICA_URL: z.string().optional().default(''),
  REDIS_URL: z.string().optional().default(''),
  DB_POOL_LIMIT: z.coerce.number().int().min(1).max(200).optional(),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(1800),
  MAX_IN_FLIGHT_REQUESTS: z.coerce.number().int().min(1).max(100000).default(1000),
  MAX_EVENT_LOOP_LAG_MS: z.coerce.number().min(5).max(5000).default(150),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).max(1000000).default(5000),
  CLUSTER_WORKERS: z.coerce.number().int().min(0).max(64).default(0),
  JWT_ACCESS_SECRET: z.string().min(16).default('tp_dev_access_9f3c2a7e1b4d8f0c6e5a2d1b9c8f7e6a'),
  JWT_REFRESH_SECRET: z.string().min(16).default('tp_dev_refresh_4a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d'),
  COOKIE_SECRET: z.string().min(16).default('tp_dev_cookie_7e6d5c4b3a2f1e0d9c8b7a6f5e4d3c2b'),
  TOTP_ENCRYPTION_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .default('9f8e7d6c5b4a392817263544536271809f8e7d6c5b4a39281726354453627180'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  STRIPE_SECRET_KEY: z.string().optional().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(''),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_CALLBACK_URL: z.string().optional().default('http://localhost:4000/api/v1/auth/google/callback'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional().default('TutorPulse <noreply@tutorpulse.local>'),
  UPLOAD_DIR: z.string().default('./uploads'),
});

export type AppEnv = z.infer<typeof envSchema>;

export const env: AppEnv = envSchema.parse(process.env);

if (
  env.NODE_ENV === 'production' &&
  (env.JWT_ACCESS_SECRET.startsWith('tp_dev_') ||
    env.JWT_REFRESH_SECRET.startsWith('tp_dev_') ||
    env.COOKIE_SECRET.startsWith('tp_dev_') ||
    env.JWT_ACCESS_SECRET.startsWith('change-me-') ||
    env.JWT_REFRESH_SECRET.startsWith('change-me-'))
) {
  throw new Error(
    'Production deployment cannot boot with default development JWT/cookie secrets.',
  );
}

export const allowedCorsOrigins = env.CORS_ORIGINS.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
