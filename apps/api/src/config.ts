import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const Env = z.object({
  DATABASE_URL: z.string().min(1).default('postgres://siaga:siaga@localhost:5432/siaga'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().default(3000),
  APP_ORIGIN: z.url().default('http://localhost:5173'),
  /** Alamat/CIDR reverse proxy, dipisah koma. Kosong = abaikan X-Forwarded-For. */
  TRUSTED_PROXIES: z.string().default(''),
  /** Menentukan pergantian hari untuk kedaluwarsa dan laporan. */
  APP_TIMEZONE: z.enum(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']).default('Asia/Jakarta'),
  LOG_LEVEL: z.string().default('info'),
  WEB_DIR: z.string().optional(),
  MIGRATIONS_DIR: z.string().default(fileURLToPath(new URL('../migrations', import.meta.url))),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Env.parse(env);
  const appOrigin = new URL(parsed.APP_ORIGIN);
  return {
    databaseUrl: parsed.DATABASE_URL,
    host: parsed.HOST,
    port: parsed.PORT,
    appOrigin: appOrigin.origin,
    /** Cookie sesi hanya boleh lewat HTTPS, kecuali saat aplikasi memang dibuka lewat http. */
    cookieSecure: appOrigin.protocol === 'https:',
    trustedProxies: parsed.TRUSTED_PROXIES,
    timezone: parsed.APP_TIMEZONE,
    logLevel: parsed.LOG_LEVEL,
    webDir: parsed.WEB_DIR,
    migrationsDir: parsed.MIGRATIONS_DIR,
  };
}
export type Config = ReturnType<typeof loadConfig>;
