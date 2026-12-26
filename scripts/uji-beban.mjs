// Uji banyak pengguna sekaligus, lalu periksa apakah angka stok tetap benar.
//
// Pemakaian, terhadap aplikasi yang baru diisi `seed-demo`:
//   node scripts/uji-beban.mjs [alamat] [detik] [jumlah-posko] [jumlah-gudang]
// Bawaannya http://localhost:3000, 60 detik, 40 posko, dan 10 gudang.
//
// Skrip ini MENGUBAH data: membuat lokasi, akun, stok, permintaan, dan pengiriman uji.
// Jangan pernah dijalankan terhadap data sungguhan; skrip menolak bila akun contoh tidak ada.
//
// Setiap pengguna maya mengaku punya alamat sendiri lewat X-Forwarded-For. Agar itu dipercaya,
// jalankan aplikasi dengan TRUSTED_PROXIES berisi jaringan Docker, misalnya
// TRUSTED_PROXIES=172.16.0.0/12,192.168.0.0/16. Tanpa itu, semua pengguna maya berbagi satu alamat.
import { randomBytes } from 'node:crypto';

const [base = 'http://localhost:3000', seconds = '60', poskoCount = '40', gudangCount = '10'] =
  process.argv.slice(2);
const DURATION = Number(seconds) * 1000;
const DEMO = 'siaga-demo-2026';
const NEW_PASSWORD = 'uji-beban-2026';

const stats = new Map(); // nama -> { n, ms[], status{} }
const record = (name, ms, status) => {
  const s = stats.get(name) ?? { ms: [], status: {} };
  s.ms.push(ms);
  s.status[status] = (s.status[status] ?? 0) + 1;
  stats.set(name, s);
};

let ipCounter = 10;
class Client {
  constructor(label) {
    this.label = label;
    this.ip = `10.${(ipCounter >> 8) & 255}.${ipCounter & 255}.${(ipCounter++ % 250) + 1}`;
    this.cookie = '';
  }
  async call(name, path, body, key = body ? crypto.randomUUID() : undefined) {
    const started = performance.now();
    const response = await fetch(`${base}/api${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        'x-forwarded-for': this.ip,
        origin: base,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(body
          ? {
              'content-type': Buffer.isBuffer(body) ? 'image/jpeg' : 'application/json',
              'idempotency-key': key,
            }
          : {}),
      },
      ...(body ? { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    record(name, performance.now() - started, response.status);
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const data = text ? JSON.parse(text) : null;
    return { status: response.status, data };
  }
  async ok(name, path, body, key) {
    const r = await this.call(name, path, body, key);
    if (r.status >= 300)
      throw new Error(`${this.label} ${path}: ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  }
  async login(username, password) {
    const r = await this.call('masuk', '/auth/login', { username, password });
    if (r.status !== 200)
      throw new Error(`masuk ${username}: ${r.status} ${JSON.stringify(r.data)}`);
    return this;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const today = new Date();
const inDays = (d) => new Date(today.getTime() + d * 86_400_000).toISOString().slice(0, 10);

// ---------- Persiapan lewat API, seperti admin sungguhan ----------
console.log('Persiapan data...');
const admin = await new Client('admin').login('admin', DEMO);
const period = `from=${inDays(-1)}&to=${inDays(1)}`;
const requestsBefore = (await admin.ok('baca', `/reports/summary?${period}`)).requests.created;
const items = await admin.ok('baca', '/items');
const poskos = [];
const gudangs = [];
for (let i = 0; i < Number(gudangCount); i++) {
  const r = await admin.ok('siapkan', '/locations', {
    type: 'GUDANG',
    name: `Gudang Uji ${i + 1}`,
    address: 'Uji beban',
    lat: -0.9 - i * 0.05,
    lng: 100.3 + i * 0.05,
    population: 0,
    vulnerable: 0,
  });
  gudangs.push(r.id);
}
for (let i = 0; i < Number(poskoCount); i++) {
  const population = 100 + ((i * 37) % 400);
  const r = await admin.ok('siapkan', '/locations', {
    type: 'POSKO',
    name: `Posko Uji ${i + 1}`,
    address: 'Uji beban',
    lat: -0.8 - (i % 10) * 0.04,
    lng: 100.2 + Math.floor(i / 10) * 0.06,
    population,
    vulnerable: Math.floor(population * 0.3),
  });
  poskos.push(r.id);
}
const makeUser = async (username, role, locationId) => {
  await admin.ok('siapkan', '/users', {
    username,
    name: username,
    password: DEMO,
    role,
    locationId,
  });
  const c = await new Client(username).login(username, DEMO);
  await c.ok('ganti sandi', '/auth/password', { currentPassword: DEMO, newPassword: NEW_PASSWORD });
  return c;
};
const gudangUsers = await Promise.all(
  gudangs.map((id, i) => makeUser(`uji.gudang${i + 1}`, 'GUDANG', id).then((c) => ({ c, id }))),
);
const poskoUsers = await Promise.all(
  poskos.map((id, i) => makeUser(`uji.posko${i + 1}`, 'POSKO', id).then((c) => ({ c, id }))),
);
const coordinators = await Promise.all(
  [1, 2, 3].map((n) => makeUser(`uji.koordinator${n}`, 'KOORDINATOR', null)),
);

for (const { c, id } of gudangUsers) {
  await c.ok('bantuan masuk', '/stock/receipts', {
    locationId: id,
    source: 'Stok awal uji',
    note: '',
    lines: items.map((it) => ({
      itemId: it.id,
      quantity: 3000,
      expiresOn: it.tracksExpiry ? inDays(120) : null,
    })),
  });
}
console.log(
  `Siap: ${poskos.length} posko, ${gudangs.length} gudang, ${poskoUsers.length + gudangUsers.length + 3} akun.`,
);

// ---------- Beban ----------
const end = Date.now() + DURATION;
const tally = {
  photos: 0,
  requests: 0,
  approvals: 0,
  approvalConflicts: 0,
  dispatched: 0,
  received: 0,
  distributed: 0,
  duplicateSends: 0,
  errors: [],
};
const createdRequestKeys = new Set();
const think = () => sleep(500 + Math.random() * 1500);

async function loop(fn) {
  while (Date.now() < end) {
    try {
      await fn();
    } catch (e) {
      tally.errors.push(String(e.message).slice(0, 200));
    }
    await think();
  }
}

const poskoLoop = ({ c, id }) =>
  loop(async () => {
    await Promise.all([
      c.call('baca', '/auth/me'),
      c.call('baca', '/stock'),
      c.call('baca', '/requests'),
    ]);
    const shipments = (await c.ok('baca', '/shipments')).filter((s) => s.status === 'DI_JALAN');
    for (const s of shipments) {
      const short = Math.random() < 0.2;
      const body = {
        receiverName: 'Penerima Uji',
        note: short ? 'Kurang 1, rusak' : '',
        lines: s.lines.map((l, i) => ({
          itemId: l.itemId,
          expiresOn: l.expiresOn,
          received: short && i === 0 ? l.quantity - 1 : l.quantity,
        })),
      };
      // Sepertiga penerimaan disertai foto bukti sekitar 250 KB, seperti foto HP yang dikecilkan.
      if (Math.random() < 0.33) {
        const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(250_000)]);
        const up = await c.call('foto bukti', `/shipments/${s.id}/photos`, photo);
        if (up.status < 300) tally.photos++;
      }
      // Sinyal putus: sepertiga penerimaan dikirim dua kali bersamaan dengan kunci yang sama.
      const key = crypto.randomUUID();
      const sends = Math.random() < 0.33 ? 2 : 1;
      if (sends === 2) tally.duplicateSends++;
      const results = await Promise.all(
        Array.from({ length: sends }, () =>
          c.call('terima kiriman', `/shipments/${s.id}/receive`, body, key),
        ),
      );
      if (results.some((r) => r.status < 300)) tally.received++;
    }
    if (Math.random() < 0.35) {
      const key = crypto.randomUUID();
      const body = {
        poskoId: id,
        urgency: pick(['RENDAH', 'SEDANG', 'KRITIS']),
        note: 'uji',
        lines: [pick(items), pick(items)]
          .filter((v, i, a) => a.indexOf(v) === i)
          .map((it) => ({ itemId: it.id, quantity: 20 + Math.floor(Math.random() * 200) })),
      };
      const sends = Math.random() < 0.33 ? 2 : 1;
      if (sends === 2) tally.duplicateSends++;
      const results = await Promise.all(
        Array.from({ length: sends }, () => c.call('buat permintaan', '/requests', body, key)),
      );
      if (results.some((r) => r.status < 300)) {
        tally.requests++;
        createdRequestKeys.add(key);
      }
    }
    const stock = (await c.ok('baca', '/stock')).filter((s) => s.usable > 5);
    if (stock.length && Math.random() < 0.5) {
      const row = pick(stock);
      const r = await c.call('bagikan', '/stock/distributions', {
        locationId: id,
        note: 'uji',
        lines: [{ itemId: row.itemId, quantity: Math.min(5, row.usable) }],
      });
      if (r.status < 300) tally.distributed++;
    }
  });

const gudangLoop = ({ c, id }) =>
  loop(async () => {
    await c.call('baca', '/stock');
    const shipments = (await c.ok('baca', '/shipments')).filter(
      (s) => s.status === 'DISIAPKAN' && s.warehouseId === id,
    );
    for (const s of shipments) {
      const r = await c.call('berangkatkan', `/shipments/${s.id}/dispatch`, {
        driverName: 'Sopir Uji',
        vehicle: 'BA 0000 UJ',
      });
      if (r.status < 300) tally.dispatched++;
    }
  });

const coordinatorLoop = (c) =>
  loop(async () => {
    await Promise.all([
      c.call('baca', '/requests'),
      c.call('baca', '/shipments'),
      c.call('baca', '/stock'),
    ]);
    const plan = await c.call('usulan alokasi', '/allocation/plan');
    if (plan.status !== 200 || plan.data.lines.length === 0) return;
    const lines = plan.data.lines.map(({ requestId, warehouseId, itemId, quantity }) => ({
      requestId,
      warehouseId,
      itemId,
      quantity,
    }));
    const r = await c.call('setujui alokasi', '/allocation/approve', { lines });
    if (r.status < 300) tally.approvals++;
    else if (r.status === 409) tally.approvalConflicts++;
    else
      tally.errors.push(
        `setujui ${r.status} (${lines.length} baris): ${JSON.stringify(r.data).slice(0, 150)}`,
      );
    await sleep(3000);
  });

console.log(
  `Menjalankan ${poskoUsers.length + gudangUsers.length + 3} pengguna bersamaan selama ${seconds} detik...`,
);
const started = Date.now();
await Promise.all([
  ...poskoUsers.map(poskoLoop),
  ...gudangUsers.map(gudangLoop),
  ...coordinators.map(coordinatorLoop),
]);
const elapsed = (Date.now() - started) / 1000;

// ---------- Laporan ----------
const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
let total = 0;
let failures = 0;
console.log('\nOperasi            jumlah   median    p95     maks   status');
for (const [name, s] of [...stats].sort()) {
  total += s.ms.length;
  failures += Object.entries(s.status)
    .filter(([k]) => Number(k) >= 500)
    .reduce((a, [, v]) => a + v, 0);
  console.log(
    `${name.padEnd(18)} ${String(s.ms.length).padStart(6)} ${pct(s.ms, 50).toFixed(0).padStart(6)}ms ${pct(s.ms, 95).toFixed(0).padStart(6)}ms ${Math.max(
      ...s.ms,
    )
      .toFixed(0)
      .padStart(6)}ms   ${JSON.stringify(s.status)}`,
  );
}
console.log(
  `\nTotal ${total} permintaan dalam ${elapsed.toFixed(0)} detik (${(total / elapsed).toFixed(1)} per detik), galat server (5xx): ${failures}`,
);
console.log(JSON.stringify({ ...tally, errors: tally.errors.length }, null, 0));
if (tally.errors.length) console.log('Contoh galat:', [...new Set(tally.errors)].slice(0, 8));

// ---------- Pemeriksaan kebenaran lewat API ----------
const coord = coordinators[0];
const [stock, requests, shipments, audit] = await Promise.all([
  coord.ok('periksa', '/stock'),
  coord.ok('periksa', '/requests'),
  coord.ok('periksa', '/shipments'),
  coord.ok('periksa', '/audit/verify'),
]);
const problems = [];
for (const s of stock) {
  if (s.onHand < 0 || s.reserved < 0 || s.reserved > s.onHand)
    problems.push(`stok tidak wajar ${JSON.stringify(s)}`);
  const batchSum = s.batches.reduce((a, b) => a + b.onHand, 0);
  if (batchSum !== s.onHand)
    problems.push(`jumlah per tanggal â‰  total di lokasi ${s.locationId} barang ${s.itemId}`);
}
const reservedExpected = new Map();
for (const sh of shipments.filter((x) => x.status === 'DISIAPKAN'))
  for (const l of sh.lines)
    reservedExpected.set(
      `${sh.warehouseId}:${l.itemId}`,
      (reservedExpected.get(`${sh.warehouseId}:${l.itemId}`) ?? 0) + l.quantity,
    );
for (const s of stock) {
  const expected = reservedExpected.get(`${s.locationId}:${s.itemId}`) ?? 0;
  if (gudangs.includes(s.locationId) || expected)
    if (s.reserved !== expected)
      problems.push(
        `dikunci ${s.reserved} â‰  kiriman disiapkan ${expected} di ${s.locationId}/${s.itemId}`,
      );
}
for (const r of requests)
  for (const l of r.lines)
    if (l.inProgress + l.received > l.requested)
      problems.push(`permintaan #${r.id} dialokasikan melebihi yang diminta`);
// Daftar permintaan hanya memuat 200 yang selesai terakhir, jadi hitung lewat laporan.
const requestsAfter = (await coord.ok('periksa', `/reports/summary?${period}`)).requests.created;
if (requestsAfter - requestsBefore !== tally.requests)
  problems.push(
    `permintaan tercatat ${requestsAfter - requestsBefore}, yang berhasil dikirim ${tally.requests} (kiriman ganda tercatat dua kali?)`,
  );
if (!audit.valid) problems.push(`rantai audit rusak di #${audit.brokenAt}`);
console.log(
  `\nPemeriksaan kebenaran: ${problems.length === 0 ? 'SEMUA BENAR' : `${problems.length} MASALAH`}`,
);
console.log(
  `  ${stock.length} baris stok, ${requests.length} permintaan, ${shipments.length} pengiriman, ${audit.checked} catatan audit (utuh: ${audit.valid})`,
);
for (const p of problems.slice(0, 15)) console.log('  -', p);
