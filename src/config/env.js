require('dotenv').config();
const { z } = require('zod');

const schema = z.object({
  PORT: z.coerce.number().default(5000),
  MONGODB_URI: z.string().min(1),
  GOOGLE_CLIENT_ID: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  FRONTEND_URL: z.string().url(),
  REDIS_URL: z.string().trim().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  EXTRA_ORIGINS: z.string().optional(),
  JWT_EXPIRES_HOURS: z.coerce.number().positive().default(8),
  // ALLOWED_EMAIL_DOMAIN: z.string().default('navgurukul.org'),
  ALLOWED_EMAIL_DOMAIN: z.string().default(''),
  REQUIRE_HOSTED_DOMAIN: z.enum(['true', 'false']).default('false'),
  COOKIE_SAME_SITE: z.enum(['none', 'lax', 'strict']).optional(),
  UPLOAD_DIR: z.string().default('./uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(5),
  UTC_OFFSET_MINUTES: z.coerce.number().default(330),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  parsed.error.issues.forEach((i) => console.error(` - ${i.path.join('.')}: ${i.message}`));
  process.exit(1);
}
const e = parsed.data;
const origins = [e.FRONTEND_URL, ...(e.EXTRA_ORIGINS ? e.EXTRA_ORIGINS.split(',') : [])]
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

module.exports = {
  ...e,
  isProd: e.NODE_ENV === 'production',
  ALLOWED_ORIGINS: origins,
  REQUIRE_HOSTED_DOMAIN: e.REQUIRE_HOSTED_DOMAIN === 'true',
  COOKIE_NAME: 'goaltrack_token',
};
