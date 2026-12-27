import { createHash } from 'node:crypto';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import Fastify from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Config } from './config.ts';
import { SESSION_COOKIE } from './lib/auth.ts';
import type { Pool } from './lib/db.ts';
import { AppError, forbidden, tooMany } from './lib/errors.ts';
import { allocationRoutes } from './modules/allocation.ts';
import { auditRoutes } from './modules/audit.ts';
import { authRoutes } from './modules/auth.ts';
import { importRoutes } from './modules/import.ts';
import { masterRoutes } from './modules/master.ts';
import { photoRoutes } from './modules/photos.ts';
import { pushRoutes } from './modules/push.ts';
import { reportRoutes } from './modules/reports.ts';
import { requestRoutes } from './modules/requests.ts';
import { routeRoutes } from './modules/routes.ts';
import { shipmentRoutes } from './modules/shipments.ts';
import { stockRoutes } from './modules/stock.ts';
import { systemRoutes } from './modules/system.ts';

/** Kesalahan data yang wajar dari PostgreSQL, diterjemahkan agar tidak menjadi galat 500. */
const PG_ERRORS: Record<string, [status: number, code: string, message: string]> = {
  '23503': [422, 'TIDAK_VALID', 'Data yang dirujuk tidak ditemukan'],
  '23505': [409, 'KONFLIK', 'Data dengan nama atau kode itu sudah ada'],
  '22003': [422, 'TIDAK_VALID', 'Angka terlalu besar'],
};

// Pesan validasi dibaca petugas lapangan, jadi pakai bahasa Indonesia.
z.config(z.locales.id());

export async function buildApp(config: Config, pool: Pool) {
  const app = Fastify({
    logger: { level: config.logLevel },
    trustProxy: config.trustedProxies || false,
    bodyLimit: 256 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('user', null);

  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, request, reply) => {
    const send = (status: number, code: string, message: string) =>
      reply.code(status).send({ code, message });
    if (error instanceof AppError) return send(error.statusCode, error.code, error.message);
    if (hasZodFastifySchemaValidationErrors(error)) {
      const issue = error.validation[0];
      const field = issue?.instancePath.replace(/^\//, '').replaceAll('/', '.');
      return send(400, 'TIDAK_VALID', [field, issue?.message].filter(Boolean).join(': '));
    }
    const known = error.code ? PG_ERRORS[error.code] : undefined;
    if (known) return send(...known);
    if (error.statusCode === 429) {
      const { code, message } = tooMany();
      return send(429, code, message);
    }
    if (error.statusCode && error.statusCode < 500) {
      return send(error.statusCode, 'PERMINTAAN_SALAH', error.message);
    }
    request.log.error(error);
    return send(500, 'GALAT_SERVER', 'Terjadi kesalahan di server');
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // wasm-unsafe-eval: pembaca kode batang (WebAssembly) di browser tanpa BarcodeDetector.
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        // blob: untuk pratinjau foto bukti yang baru dipilih, sebelum dikirim.
        imgSrc: ["'self'", 'data:', 'blob:'],
        // Jangan paksa HTTPS saat aplikasi memang dicoba lewat http://localhost.
        upgradeInsecureRequests: config.cookieSecure ? [] : null,
      },
    },
    strictTransportSecurity: config.cookieSecure,
  });
  // Penting di jaringan lemah: daftar stok besar menyusut lebih dari 90%.
  await app.register(compress, { encodings: ['br', 'gzip'] });
  await app.register(cookie);
  // Per alamat hanya batas atas penyalahgunaan: satu kantor atau proxy tanpa TRUSTED_PROXIES
  // bisa membawa ratusan petugas. Aplikasi yang terbuka menyegarkan data sekitar 12 kali semenit.
  await app.register(rateLimit, { max: 10_000, timeWindow: '1 minute' });
  // Jatah sebenarnya dihitung per perangkat yang masuk, sehingga satu perangkat yang berulah
  // tidak menghabiskan jatah rekan satu jaringan.
  const perSession = app.createRateLimit({
    max: 600,
    timeWindow: '1 minute',
    keyGenerator: (request) =>
      `sesi:${createHash('sha256')
        .update(request.cookies[SESSION_COOKIE] ?? '')
        .digest('base64url')}`,
  });
  app.addHook('onRequest', async (request) => {
    if (!request.cookies[SESSION_COOKIE]) return;
    const limit = await perSession(request);
    if (!limit.isAllowed && limit.isExceeded) throw tooMany();
  });
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'Siaga Logistik API', version: '0.7.0' },
    },
    transform: jsonSchemaTransform,
  });

  // CSRF: cookie sesi SameSite=Lax, ditambah penolakan permintaan tulis dari origin lain.
  app.addHook('onRequest', async (request) => {
    const { origin } = request.headers;
    const writes = request.method !== 'GET' && request.method !== 'HEAD';
    if (writes && origin !== undefined && origin !== config.appOrigin) {
      throw forbidden('Origin tidak diizinkan');
    }
  });

  app.get('/healthz', { schema: { hide: true } }, async () => ({ ok: true }));
  app.get('/readyz', { schema: { hide: true } }, async () => {
    await pool.query('SELECT 1');
    return { ok: true };
  });

  await app.register(
    async (instance) => {
      const api = instance.withTypeProvider<ZodTypeProvider>();
      api.addHook('onSend', async (_request, reply) => {
        reply.header('Cache-Control', 'no-store');
      });
      const context = { pool, config };
      authRoutes(api, context);
      masterRoutes(api, context);
      importRoutes(api, context);
      stockRoutes(api, context);
      requestRoutes(api, context);
      allocationRoutes(api, context);
      routeRoutes(api, context);
      shipmentRoutes(api, context);
      photoRoutes(api, context);
      pushRoutes(api, context);
      reportRoutes(api, context);
      auditRoutes(api, context);
      systemRoutes(api, context);
      api.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());
    },
    { prefix: '/api' },
  );

  if (config.webDir) {
    await app.register(fastifyStatic, {
      root: config.webDir,
      setHeaders: (reply, path) => {
        reply.header(
          'Cache-Control',
          path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    // Rute halaman diurus aplikasi web; alamat API atau berkas yang salah tetap 404.
    const isPage = request.method === 'GET' && !/^\/api(\/|$)|\.\w+$/.test(request.url);
    if (config.webDir && isPage) return reply.sendFile('index.html');
    return reply.code(404).send({ code: 'TIDAK_DITEMUKAN', message: 'Alamat tidak ditemukan' });
  });

  return app;
}
