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
  /** off: notifikasi tetap diantrekan tetapi tidak dikirim ke layanan push. Untuk uji. */
  PUSH_DELIVERY: z.enum(['on', 'off']).default('on'),
  /** Kontak operator untuk layanan push (https: atau mailto:). Bawaannya APP_ORIGIN bila HTTPS. */
  PUSH_CONTACT: z.string().optional(),
  WEB_DIR: z.string().optional(),
  /** Kabar cadangan lewat WhatsApp atau SMS untuk HP tanpa notifikasi aplikasi. */
  MESSAGE_CHANNEL: z.enum(['off', 'whatsapp', 'sms']).default('off'),
  WHATSAPP_API_URL: z.url().default('https://graph.facebook.com/v23.0'),
  WHATSAPP_TOKEN: z.string().default(''),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(''),
  WHATSAPP_TEMPLATE: z.string().default('kabar_siaga'),
  WHATSAPP_LANGUAGE: z.string().default('id'),
  SMS_API_URL: z.url().default('https://api.twilio.com/2010-04-01'),
  SMS_ACCOUNT_SID: z.string().default(''),
  SMS_AUTH_TOKEN: z.string().default(''),
  SMS_FROM: z.string().default(''),
  /** Layanan peta kompatibel OSRM untuk jarak lewat jalan, misalnya http://osrm:5000. */
  ROUTING_URL: z.url().optional(),
  /** Folder di disk yang sama dengan database, untuk membaca sisa ruangnya. */
  STORAGE_PATH: z.string().default('/'),
  MIGRATIONS_DIR: z.string().default(fileURLToPath(new URL('../migrations', import.meta.url))),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  // Isian kosong di .env (misalnya ROUTING_URL=) berarti tidak diatur, bukan nilai kosong.
  const parsed = Env.parse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== '')));
  // Lebih baik gagal menyala daripada diam-diam tidak mengirim kabar yang diandalkan petugas.
  const required = {
    off: [],
    whatsapp: ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'],
    sms: ['SMS_ACCOUNT_SID', 'SMS_AUTH_TOKEN', 'SMS_FROM'],
  } as const;
  const missing = required[parsed.MESSAGE_CHANNEL].filter((name) => !parsed[name]);
  if (missing.length > 0) {
    throw new Error(`MESSAGE_CHANNEL=${parsed.MESSAGE_CHANNEL} butuh ${missing.join(', ')}`);
  }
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
    pushDelivery: parsed.PUSH_DELIVERY === 'on',
    pushContact:
      parsed.PUSH_CONTACT ??
      (appOrigin.protocol === 'https:' ? appOrigin.origin : 'mailto:operator@siaga.invalid'),
    webDir: parsed.WEB_DIR,
    storagePath: parsed.STORAGE_PATH,
    routingUrl: parsed.ROUTING_URL,
    messaging: {
      channel: { off: null, whatsapp: 'WHATSAPP', sms: 'SMS' }[parsed.MESSAGE_CHANNEL] as
        | 'WHATSAPP'
        | 'SMS'
        | null,
      whatsapp: {
        apiUrl: parsed.WHATSAPP_API_URL.replace(/\/$/, ''),
        token: parsed.WHATSAPP_TOKEN,
        phoneNumberId: parsed.WHATSAPP_PHONE_NUMBER_ID,
        template: parsed.WHATSAPP_TEMPLATE,
        language: parsed.WHATSAPP_LANGUAGE,
      },
      sms: {
        apiUrl: parsed.SMS_API_URL.replace(/\/$/, ''),
        accountSid: parsed.SMS_ACCOUNT_SID,
        authToken: parsed.SMS_AUTH_TOKEN,
        from: parsed.SMS_FROM,
      },
    },
    migrationsDir: parsed.MIGRATIONS_DIR,
  };
}
export type Config = ReturnType<typeof loadConfig>;
