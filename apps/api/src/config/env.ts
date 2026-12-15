import { z } from 'zod';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: new URL('../../../../.env', import.meta.url) });

const optionalEmail = z.union([z.literal(''), z.email()]).optional();

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /// How many proxies stand between the browser and the API. In the Docker setup that is two
  /// (Caddy, then the portal's nginx), and the right number is what makes req.ip the person's own
  /// address. With one, every person looked like Caddy, so the whole office shared one sign-in and
  /// one global rate-limit bucket.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  WEB_ORIGIN: z.url().default('http://localhost:5173'),
  DATABASE_URL: z.url().startsWith('postgresql://'),
  SESSION_SECRET: z.string().min(32),
  SESSION_COOKIE_NAME: z.string().default('kode.sid'),
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(30),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().positive().default(12),
  INITIAL_ADMIN_EMAIL: z.email().default('admin@kode.local'),
  INITIAL_ADMIN_PASSWORD: z.string().min(6).default('ChangeMeAdminPassword!2026'),
  INITIAL_ADMIN_NAME: z.string().min(2).default('Portal Administrator'),
  /// The password every new account starts with when the Admin leaves the password box empty.
  /// The person is made to choose their own the first time they sign in, so this only has to get
  /// them through the door once. Set your own in .env; never use the built-in one in production.
  DEFAULT_USER_PASSWORD: z.string().min(6).max(200).default('Kode@2026'),
  UPLOAD_DIR: z.string().default('./uploads'),
  // 25 MB. The old 8 MB turned away ordinary phone photos, which the owner hit in use.
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(26_214_400),
  PUBLIC_BASE_URL: z.url().default('http://localhost'),
  INTERNAL_BASE_URL: z.url().default('http://api:3000'),
  PORTAL_WEBHOOK_SECRET: z.string().min(24),
  PORTAL_INTERNAL_KEY: z.string().min(24),
  INTERNAL_ALLOWED_CIDRS: z.string().default('127.0.0.1/32,::1/128,172.16.0.0/12'),
  N8N_BASE_URL: z.url().default('http://localhost:5678'),
  /// Fallback recipient addresses, one per stage, for a deployment that has not filled them in
  /// through the Admin console yet (addendum v2, section 4). The Admin values always win.
  MAIL_TO_HR: optionalEmail,
  MAIL_TO_MARKETING: optionalEmail,
  MAIL_TO_IT: optionalEmail,
  MAIL_TO_ADMIN: optionalEmail,
  /// The shared mailbox every portal email is sent from.
  MAIL_FROM: optionalEmail,
  GOTENBERG_URL: z.url().default('http://localhost:3000'),
  /// How long one on-demand card PDF may take before the request is given up on.
  CARD_PDF_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(300_000).default(60_000),
  // Rate limits (architecture 6.3). Kept in configuration so the pilot can tune them and so the
  // test suite can run many logins without being throttled.
  RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().positive().default(300),
  /// How long the sign-in window is. Both sign-in limits below count inside this one window, and
  /// a throttled caller is told to wait exactly this long.
  RATE_LIMIT_LOGIN_WINDOW_MINUTES: z.coerce.number().int().positive().default(5),
  /// Failed sign-ins allowed for ONE account in that window, whatever address they come from.
  /// This is the limit that actually stops password guessing, so it is deliberately tight.
  RATE_LIMIT_LOGIN_PER_ACCOUNT: z.coerce.number().int().positive().default(5),
  /// Failed sign-ins allowed from ONE address in that window, across all accounts. A whole office
  /// shares one address, so this is much higher: it is a safety net against a flood from a single
  /// machine, not the anti-guessing limit.
  RATE_LIMIT_LOGIN_PER_IP: z.coerce.number().int().positive().default(50),
  /// How long an account stays locked in the database after too many wrong passwords.
  ACCOUNT_LOCK_MINUTES: z.coerce.number().int().positive().default(5),
  RATE_LIMIT_UPLOADS_PER_HOUR: z.coerce.number().int().positive().default(20),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /// Human-readable, coloured log lines for local development (needs the pino-pretty dev
  /// dependency). Leave it off in Docker/production so logs stay one JSON object per line.
  LOG_PRETTY: z.stringbool().default(false),
});

// .env.example ships with every value empty. An empty variable means "not set", so the default below
// applies (and a required one fails clearly) instead of an empty string being read as a value.
const configured = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== ''));
const parsed = envSchema.safeParse(configured);
if (!parsed.success) {
  console.error('Invalid environment configuration:', z.treeifyError(parsed.error));
  process.exit(1);
}

if (parsed.data.NODE_ENV === 'production' && parsed.data.INITIAL_ADMIN_PASSWORD === 'ChangeMeAdminPassword!2026') {
  console.error('INITIAL_ADMIN_PASSWORD must be changed before production startup.');
  process.exit(1);
}

export const env = parsed.data;
