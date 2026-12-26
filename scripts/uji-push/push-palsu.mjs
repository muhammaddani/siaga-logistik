// Layanan push palsu untuk uji beban notifikasi. Hanya untuk jaringan Docker uji.
//
// Menerima kiriman Web Push seperti fcm.googleapis.com, membuka enkripsinya (RFC 8291) dengan
// kunci HP uji yang didaftarkan skrip uji, lalu mencatatnya. Perilaku menurut nama perangkat:
//   hilang-*  selalu dijawab 410 (aplikasi dihapus dari HP)
//   sibuk-*   pesan yang baru pertama kali datang dijawab 503, kiriman ulangnya diterima
// Setiap jawaban ditunda PUSH_LATENCY_MS milidetik, seperti layanan push sungguhan.
import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto';
import { createServer } from 'node:http';

const LATENCY = Number(process.env.PUSH_LATENCY_MS ?? 150);
const keys = new Map(); // perangkat -> { privateKey, publicKey, auth }
const seenBusy = new Set(); // perangkat sibuk + isi yang sudah pernah ditolak sekali
let records = [];

const info = (label, context = Buffer.alloc(0)) =>
  Buffer.concat([Buffer.from(`${label}\0`, 'latin1'), context]);

/** Buka isi aes128gcm untuk satu perangkat (RFC 8188 dan RFC 8291, satu rekaman). */
function decrypt(device, body) {
  const key = keys.get(device);
  if (!key) throw new Error('kunci perangkat tidak terdaftar');
  const salt = body.subarray(0, 16);
  const idLength = body[20];
  const senderKey = body.subarray(21, 21 + idLength);
  const ciphertext = body.subarray(21 + idLength);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(key.privateKey);
  const shared = ecdh.computeSecret(senderKey);
  const ikm = Buffer.from(
    hkdfSync(
      'sha256',
      shared,
      key.auth,
      info('WebPush: info', Buffer.concat([key.publicKey, senderKey])),
      32,
    ),
  );
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, info('Content-Encoding: aes128gcm'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, info('Content-Encoding: nonce'), 12));
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(-16));
  const padded = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
  const end = padded.lastIndexOf(2); // pembatas akhir rekaman, setelahnya hanya nol
  return JSON.parse(padded.subarray(0, end).toString('utf8'));
}

const read = (request) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    request.on('data', (c) => chunks.push(c));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
const reply = (response, status, body = '') => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(typeof body === 'string' ? body : JSON.stringify(body));
};

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://palsu');
  try {
    if (url.pathname === '/sehat') return reply(response, 200, { ok: true });
    if (url.pathname === '/kunci' && request.method === 'POST') {
      for (const k of JSON.parse((await read(request)).toString())) {
        keys.set(k.id, {
          privateKey: Buffer.from(k.privateKey, 'base64url'),
          publicKey: Buffer.from(k.publicKey, 'base64url'),
          auth: Buffer.from(k.auth, 'base64url'),
        });
      }
      return reply(response, 200, { perangkat: keys.size });
    }
    if (url.pathname === '/catatan' && request.method === 'GET')
      return reply(response, 200, records);
    if (url.pathname === '/catatan' && request.method === 'DELETE') {
      records = [];
      seenBusy.clear();
      return reply(response, 200, { ok: true });
    }
    const match = url.pathname.match(/^\/fcm\/send\/(.+)$/);
    if (match && request.method === 'POST') {
      const device = decodeURIComponent(match[1]);
      const body = await read(request);
      const receivedAt = Date.now();
      await new Promise((resolve) => setTimeout(resolve, LATENCY));
      const record = {
        device,
        receivedAt,
        ttl: request.headers.ttl,
        urgency: request.headers.urgency,
        topic: request.headers.topic,
        vapid: /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/.test(
          request.headers.authorization ?? '',
        ),
        encoding: request.headers['content-encoding'],
      };
      if (device.startsWith('hilang-')) {
        records.push({ ...record, status: 410 });
        return reply(response, 410);
      }
      try {
        record.payload = decrypt(device, body);
      } catch (error) {
        record.error = String(error.message);
      }
      const identity = `${device}|${JSON.stringify(record.payload)}`;
      if (device.startsWith('sibuk-') && !seenBusy.has(identity)) {
        seenBusy.add(identity);
        records.push({ ...record, status: 503 });
        return reply(response, 503);
      }
      records.push({ ...record, status: 201 });
      return reply(response, 201);
    }
    return reply(response, 404);
  } catch (error) {
    return reply(response, 500, { error: String(error) });
  }
}).listen(4000, () => console.log(`push palsu siap, jeda ${LATENCY} ms`));
