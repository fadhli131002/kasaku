import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default('0.0.0.0'),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(16),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  GEMINI_API_KEY: z.string().optional().default(''),
  VISION_MODEL: z.string().default('gemini-2.5-flash'),
  RECEIPT_DAILY_LIMIT: z.coerce.number().int().positive().default(30),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default('mailto:admin@keuangan-keluarga.local'),
});

export const config = envSchema.parse(process.env);

export const SESSION_COOKIE_NAME = 'kk_session';
export const SESSION_TTL_DAYS = 30;
export const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
export const SESSION_SLIDING_REFRESH_MS = 24 * 60 * 60 * 1000;

export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_MINUTES = 15;

export const HEALTH_SCORE_CONFIG = {
  weights: {
    savingsRatio: 30,
    emergencyFundMonths: 30,
    debtServiceRatio: 25,
    budgetCompliance: 15,
  },
  thresholds: {
    savingsRatioHealthy: 0.2,
    emergencyFundAdequate: 3,
    emergencyFundHealthy: 6,
    debtServiceHealthyMax: 0.3,
    debtServicePoorMin: 0.5,
  },
  labels: [
    { max: 49, label: 'Kurang' },
    { max: 69, label: 'Cukup' },
    { max: 84, label: 'Baik' },
    { max: 100, label: 'Sangat Baik' },
  ],
} as const;
