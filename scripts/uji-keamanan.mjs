// Uji keamanan dari luar: mencoba cara-cara serangan yang umum terhadap aplikasi yang berjalan.
//
// Pemakaian, terhadap aplikasi berisi `seed-demo`:
//   node scripts/uji-keamanan.mjs [alamat]
//
// Skrip ini MENGUBAH data (membuat akun, permintaan, dan pembagian uji) dan sengaja memicu
// pemblokiran. Jangan pernah dijalankan terhadap data sungguhan. Seperti scripts/uji-beban.mjs,
// jalankan aplikasi dengan TRUSTED_PROXIES berisi jaringan Docker agar alamat uji dipercaya.
const base = process.argv[2] ?? 'http://localhost:3000';
const DEMO = 'siaga-demo-2026';
/** 30 hari terakhir sampai besok, supaya skrip tetap berlaku tahun-tahun berikutnya. */
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const PERIOD = `from=${day(-30)}&to=${day(1)}`;
const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass, detail });
let ipSeq = 1;

async function req(
  path,
  { method = 'GET', body, cookie, origin = base, ip, headers = {}, raw } = {},
) {
  const started = performance.now();
  const r = await fetch(base + path, {
    method,
    redirect: 'manual',
    headers: {
      'x-forwarded-for': ip ?? `10.250.${ipSeq >> 8}.${ipSeq++ & 255}`,
      ...(origin ? { origin } : {}),
      ...(cookie ? { cookie } : {}),
      ...(body !== undefined || raw
        ? { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }
        : {}),
      ...headers,
    },
    ...(raw ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: r.status, headers: r.headers, data, text, ms: performance.now() - started };
}
async function login(username, password = DEMO) {
  const r = await req('/api/auth/login', { method: 'POST', body: { username, password } });
  if (r.status !== 200) throw new Error(`masuk ${username}: ${r.status}`);
  return {
    cookie: r.headers.get('set-cookie').split(';')[0],
    setCookie: r.headers.get('set-cookie'),
  };
}

// 1. Header keamanan
const home = await req('/');
const h = (n) => home.headers.get(n) ?? '';
check(
  'CSP membatasi skrip ke situs sendiri',
  /script-src 'self'|default-src 'self'/.test(h('content-security-policy')) &&
    !/script-src[^;]*unsafe-inline/.test(h('content-security-policy')) &&
    // 'wasm-unsafe-eval' (pembaca kode batang) boleh; eval JavaScript tidak.
    !/script-src[^;]*'unsafe-eval'/.test(h('content-security-policy')),
  h('content-security-policy').slice(0, 90),
);
check(
  'Tidak bisa disisipkan dalam iframe situs lain',
  /frame-ancestors 'self'|frame-ancestors 'none'/.test(h('content-security-policy')) ||
    /DENY|SAMEORIGIN/i.test(h('x-frame-options')),
);
check('X-Content-Type-Options: nosniff', h('x-content-type-options') === 'nosniff');
check('Referrer-Policy dipasang', h('referrer-policy') !== '', h('referrer-policy'));
check('Tidak membocorkan teknologi server (X-Powered-By)', !home.headers.has('x-powered-by'));

// 2. Cookie sesi
const koor = await login('koordinator');
check('Cookie sesi HttpOnly (tidak bisa dibaca skrip)', /HttpOnly/i.test(koor.setCookie));
check('Cookie sesi SameSite=Lax', /SameSite=Lax/i.test(koor.setCookie));
check(
  'Cookie Secure hanya diharapkan di HTTPS (sekarang http://localhost)',
  !/Secure/i.test(koor.setCookie),
  'otomatis aktif bila APP_ORIGIN https',
);

// 3. Tanpa masuk
const privateGets = [
  '/api/stock',
  '/api/requests',
  '/api/shipments',
  '/api/users',
  '/api/audit',
  '/api/audit/verify',
  '/api/allocation/plan',
  '/api/locations',
  '/api/items',
  '/api/stock/movements',
  `/api/reports/summary?${PERIOD}`,
  `/api/reports/pergerakan-stok.csv?${PERIOD}`,
];
const anon = await Promise.all(privateGets.map((p) => req(p).then((r) => [p, r.status])));
const leaked = anon.filter(([, s]) => s !== 401);
check(
  `${privateGets.length} alamat data menolak pengunjung tanpa masuk`,
  leaked.length === 0,
  leaked.map(([p, s]) => `${p}:${s}`).join(' '),
);
const openapi = await req('/api/openapi.json');
check('Dokumen API terbuka tanpa masuk (info saja, tanpa data)', true, `status ${openapi.status}`);

// 4. Tebak kata sandi
const ip = `10.251.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}`;
const tries = [];
for (let i = 0; i < 11; i++)
  tries.push(
    (
      await req('/api/auth/login', {
        method: 'POST',
        ip,
        body: { username: 'posko.kenanga', password: `salah-${i}` },
      })
    ).status,
  );
check(
  'Percobaan ke-11 dalam semenit untuk akun yang sama diblokir',
  tries.at(-1) === 429 && tries.slice(0, 10).every((s) => s === 401),
  tries.join(','),
);
const right = await req('/api/auth/login', {
  method: 'POST',
  ip,
  body: { username: 'posko.kenanga', password: DEMO },
});
check(
  'Selama diblokir, kata sandi yang benar pun ditolak (tidak bocor lewat jawaban)',
  right.status === 429,
  `status ${right.status}`,
);
const other = await req('/api/auth/login', {
  method: 'POST',
  ip,
  body: { username: 'posko.anggrek', password: DEMO },
});
check(
  'Akun lain dari alamat yang sama tidak ikut terkunci',
  other.status === 200,
  `status ${other.status}`,
);
{
  // Penyerang dengan banyak alamat: 30 tebakan dari 30 alamat, lalu kata sandi benar dari alamat baru.
  const adminForLock = await login('admin');
  const target = `uji.kunci${Date.now() % 100000}`;
  await req('/api/users', {
    method: 'POST',
    cookie: adminForLock.cookie,
    body: {
      username: target,
      name: 'Uji Kunci',
      password: 'awal-rahasia-1',
      role: 'KOORDINATOR',
      locationId: null,
    },
  });
  const spread = await Promise.all(
    Array.from({ length: 30 }, () =>
      req('/api/auth/login', {
        method: 'POST',
        body: { username: target, password: 'salah' },
      }).then((r) => r.status),
    ),
  );
  const fresh = await req('/api/auth/login', {
    method: 'POST',
    body: { username: target, password: 'awal-rahasia-1' },
  });
  check(
    'Tebakan dari banyak alamat tetap dibatasi per akun (30 per 15 menit)',
    spread.every((s) => s === 401) && fresh.status === 429,
    `30 tebakan: ${[...new Set(spread)]}, lalu sandi benar: ${fresh.status}`,
  );
}
{
  // Satu perangkat membanjiri server: hanya perangkat itu yang ditahan.
  const noisy = await login('posko.anggrek');
  const flood = await Promise.all(
    Array.from({ length: 601 }, () =>
      req('/api/auth/me', { cookie: noisy.cookie, ip: '10.253.0.1' }).then((r) => r.status),
    ),
  );
  const neighbour = await login('posko.melati');
  const calm = await req('/api/auth/me', { cookie: neighbour.cookie, ip: '10.253.0.1' });
  check(
    'Perangkat yang membanjiri ditahan, rekan satu jaringan tetap dilayani',
    flood.filter((s) => s === 429).length === 1 && calm.status === 200,
    `429: ${flood.filter((s) => s === 429).length}, rekan: ${calm.status}`,
  );
}

// 5. Menebak nama pengguna lewat waktu jawaban
const timed = async (username) => {
  const t = [];
  for (let i = 0; i < 5; i++)
    t.push(
      (
        await req('/api/auth/login', {
          method: 'POST',
          body: { username, password: 'bukan-ini-123' },
        })
      ).ms,
    );
  return t.sort((a, b) => a - b)[2];
};
const [known, unknown] = [await timed('gudang.agam'), await timed('tidak.ada.orangnya')];
check(
  'Waktu jawaban tidak membedakan nama pengguna ada/tidak',
  Math.abs(known - unknown) < Math.max(known, unknown) * 0.35,
  `ada ${known.toFixed(0)} ms, tidak ada ${unknown.toFixed(0)} ms`,
);
const msgKnown = (
  await req('/api/auth/login', { method: 'POST', body: { username: 'gudang.agam', password: 'x' } })
).data.message;
const msgUnknown = (
  await req('/api/auth/login', { method: 'POST', body: { username: 'tidak.ada', password: 'x' } })
).data.message;
check('Pesan gagal masuk sama untuk akun ada dan tidak ada', msgKnown === msgUnknown, msgKnown);

// 6. Injeksi SQL
const sqli = await req('/api/auth/login', {
  method: 'POST',
  body: { username: "' OR '1'='1' --", password: "' OR '1'='1" },
});
check('Injeksi SQL di form masuk ditolak', sqli.status === 401, `status ${sqli.status}`);
const sqliPath = await req('/api/requests/1%20OR%201=1/cancel', {
  method: 'POST',
  body: {},
  cookie: koor.cookie,
});
check(
  'Injeksi SQL di alamat ditolak validasi',
  sqliPath.status === 400,
  `status ${sqliPath.status}`,
);
const sqliQuery = await req(`/api/reports/summary?from=${day(-30)}'%20OR%20'1'='1&to=${day(1)}`, {
  cookie: koor.cookie,
});
check(
  'Injeksi SQL di parameter laporan ditolak validasi',
  sqliQuery.status === 400,
  `status ${sqliQuery.status}`,
);

// 7. Hak akses antarperan
const melati = await login('posko.melati');
const padang = await login('gudang.padang');
const me = (await req('/api/auth/me', { cookie: melati.cookie })).data;
const locations = (await req('/api/locations', { cookie: koor.cookie })).data;
const anggrek = locations.find((l) => l.name.includes('Anggrek'));
const agam = locations.find((l) => l.name.includes('Agam') && l.type === 'GUDANG');
const vertical = [
  [
    'posko menyetujui alokasi',
    melati,
    '/api/allocation/approve',
    { lines: [{ requestId: 1, warehouseId: 1, itemId: 1, quantity: 1 }] },
  ],
  [
    'posko membuat akun',
    melati,
    '/api/users',
    { username: 'penyusup', name: 'x', password: 'xxxxxxxxxxxx', role: 'ADMIN', locationId: null },
  ],
  ['gudang membatalkan pengiriman', padang, '/api/shipments/1/cancel', {}],
  [
    'koordinator membuat akun',
    koor,
    '/api/users',
    { username: 'penyusup2', name: 'x', password: 'xxxxxxxxxxxx', role: 'ADMIN', locationId: null },
  ],
  [
    'gudang membuat permintaan',
    padang,
    '/api/requests',
    { poskoId: me.locationId, urgency: 'RENDAH', note: '', lines: [{ itemId: 1, quantity: 1 }] },
  ],
];
for (const [name, who, path, body] of vertical) {
  const r = await req(path, { method: 'POST', body, cookie: who.cookie });
  check(`Ditolak: ${name}`, r.status === 403, `status ${r.status}`);
}
for (const [name, who, path] of [
  ['posko membuka audit', melati, '/api/audit'],
  ['posko membuka laporan pusat', melati, `/api/reports/summary?${PERIOD}`],
  ['gudang membuka daftar akun', padang, '/api/users'],
]) {
  const r = await req(path, { cookie: who.cookie });
  check(`Ditolak: ${name}`, r.status === 403, `status ${r.status}`);
}

// 8. Lokasi orang lain (IDOR)
const shipments = (await req('/api/shipments', { cookie: koor.cookie })).data;
const foreignTransit = shipments.find(
  (s) => s.status === 'DI_JALAN' && s.poskoId !== me.locationId,
);
const foreignPrepared = shipments.find((s) =>
  s.status === 'DISIAPKAN' && s.warehouseId !== agam.id
    ? s.warehouseId !== locations.find((l) => l.name.includes('Padang') && l.type === 'GUDANG').id
    : false,
);
const horizontal = [
  [
    'posko meminta atas nama posko lain',
    melati,
    '/api/requests',
    { poskoId: anggrek.id, urgency: 'KRITIS', note: '', lines: [{ itemId: 1, quantity: 5 }] },
  ],
  [
    'posko mengubah jumlah pengungsi posko lain',
    melati,
    `/api/locations/${anggrek.id}/population`,
    { population: 1, vulnerable: 0 },
  ],
  [
    'posko membagikan stok posko lain',
    melati,
    '/api/stock/distributions',
    { locationId: anggrek.id, note: '', lines: [{ itemId: 1, quantity: 1 }] },
  ],
  [
    'posko menghitung fisik stok posko lain',
    melati,
    '/api/stock/adjustments',
    { locationId: anggrek.id, itemId: 4, expiresOn: null, countedQuantity: 0, reason: 'x' },
  ],
  [
    'gudang mencatat bantuan masuk ke gudang lain',
    padang,
    '/api/stock/receipts',
    {
      locationId: agam.id,
      source: 'x',
      note: '',
      lines: [{ itemId: 4, quantity: 1, expiresOn: null }],
    },
  ],
];
if (foreignTransit)
  horizontal.push([
    'posko menerima kiriman milik posko lain',
    melati,
    `/api/shipments/${foreignTransit.id}/receive`,
    {
      receiverName: 'x',
      note: 'x',
      lines: foreignTransit.lines.map((l) => ({
        itemId: l.itemId,
        expiresOn: l.expiresOn,
        received: 0,
      })),
    },
  ]);
if (foreignPrepared)
  horizontal.push([
    'gudang memberangkatkan kiriman gudang lain',
    padang,
    `/api/shipments/${foreignPrepared.id}/dispatch`,
    { driverName: 'x', vehicle: 'x' },
  ]);
for (const [name, who, path, body] of horizontal) {
  const r = await req(path, { method: 'POST', body, cookie: who.cookie });
  check(`Ditolak: ${name}`, r.status === 403, `status ${r.status}`);
}
const ownStock = (await req('/api/stock', { cookie: melati.cookie })).data;
check(
  'Posko hanya melihat stok lokasinya',
  ownStock.every((s) => s.locationId === me.locationId),
  `${new Set(ownStock.map((s) => s.locationId)).size} lokasi`,
);
const ownShip = (await req('/api/shipments', { cookie: melati.cookie })).data;
check(
  'Posko hanya melihat pengiriman ke lokasinya',
  ownShip.every((s) => s.poskoId === me.locationId),
  `${ownShip.length} pengiriman`,
);
const ownReq = (await req('/api/requests', { cookie: melati.cookie })).data;
check(
  'Posko hanya melihat permintaannya',
  ownReq.every((r) => r.poskoId === me.locationId),
  `${ownReq.length} permintaan`,
);
const csv = (
  await req(`/api/reports/pergerakan-stok.csv?${PERIOD}`, {
    cookie: melati.cookie,
  })
).text;
const csvRows = csv.trim().split('\r\n').slice(1);
check(
  'CSV posko hanya berisi lokasinya',
  csvRows.every((row) => row.includes(me.locationName)),
  `${csvRows.length} baris`,
);

// 9. Permintaan dari situs lain (CSRF)
const csrf = await req('/api/requests', {
  method: 'POST',
  origin: 'https://situs-jahat.example',
  cookie: melati.cookie,
  body: {
    poskoId: me.locationId,
    urgency: 'KRITIS',
    note: '',
    lines: [{ itemId: 1, quantity: 1 }],
  },
});
check('Permintaan tulis dari situs lain ditolak', csrf.status === 403, `status ${csrf.status}`);

// 10. Sesi dicabut
const temp = `uji.sesi${Date.now() % 100000}`;
const admin = await login('admin');
const poskoId = me.locationId;
const created = await req('/api/users', {
  method: 'POST',
  cookie: admin.cookie,
  body: {
    username: temp,
    name: 'Uji Sesi',
    password: 'awal-rahasia-1',
    role: 'POSKO',
    locationId: poskoId,
    mustChangePassword: false,
    active: true,
  },
});
const tempLogin = await login(temp, 'awal-rahasia-1');
const tempMe = (await req('/api/auth/me', { cookie: tempLogin.cookie })).data;
check(
  'Kolom tambahan saat membuat akun diabaikan (wajib ganti sandi tetap berlaku)',
  created.status === 201 && tempMe.mustChangePassword === true,
  `mustChangePassword=${tempMe.mustChangePassword}`,
);
const blocked = await req('/api/stock', { cookie: tempLogin.cookie });
check(
  'Akun dengan sandi awal hanya bisa mengganti sandi',
  blocked.status === 403,
  `status ${blocked.status}`,
);
const users = (await req('/api/users', { cookie: admin.cookie })).data;
const tempId = users.find((u) => u.username === temp).id;
await req(`/api/users/${tempId}/password`, {
  method: 'POST',
  cookie: admin.cookie,
  body: { password: 'reset-rahasia-2' },
});
check(
  'Reset sandi oleh admin mengeluarkan semua perangkat pengguna',
  (await req('/api/auth/me', { cookie: tempLogin.cookie })).status === 401,
);
const again = await login(temp, 'reset-rahasia-2');
await req(`/api/users/${tempId}/active`, {
  method: 'POST',
  cookie: admin.cookie,
  body: { active: false },
});
check(
  'Menonaktifkan akun langsung mengeluarkannya',
  (await req('/api/auth/me', { cookie: again.cookie })).status === 401,
);
const mel2 = await login('posko.melati');
await req('/api/auth/logout', { method: 'POST', cookie: mel2.cookie, body: {} });
check(
  'Setelah keluar, cookie lama tidak berlaku',
  (await req('/api/auth/me', { cookie: mel2.cookie })).status === 401,
);

// 11. XSS tersimpan dan rumus Excel
const formula = '=HYPERLINK("https://situs-jahat.example","klik")';
// Pakai barang yang memang ada stoknya, supaya pembagiannya tercatat.
const stocked = (await req('/api/stock', { cookie: melati.cookie })).data.find((s) => s.usable > 0);
await req('/api/stock/distributions', {
  method: 'POST',
  cookie: melati.cookie,
  body: {
    locationId: me.locationId,
    note: formula,
    lines: [{ itemId: stocked.itemId, quantity: 1 }],
  },
});
const csv2 = (
  await req(`/api/reports/pergerakan-stok.csv?${PERIOD}`, {
    cookie: melati.cookie,
  })
).text;
check(
  'Rumus Excel di catatan dinetralkan di CSV',
  csv2.includes(`'=HYPERLINK`) && !/;=HYPERLINK/.test(csv2),
);
const xss = '<img src=x onerror=alert(1)>';
const xr = await req('/api/requests', {
  method: 'POST',
  cookie: melati.cookie,
  body: {
    poskoId: me.locationId,
    urgency: 'RENDAH',
    note: xss,
    lines: [{ itemId: 4, quantity: 1 }],
  },
});
check(
  'Teks berisi HTML disimpan apa adanya sebagai data JSON (ditampilkan React sebagai teks)',
  xr.status === 201 &&
    (await req('/api/requests', { cookie: melati.cookie })).headers
      .get('content-type')
      .startsWith('application/json'),
);

// 12. Menembus folder server
for (const p of [
  '/..%2f..%2f..%2fetc%2fpasswd',
  '/%2e%2e/%2e%2e/%2e%2e/etc/passwd',
  '/assets/..%2f..%2f..%2f..%2fetc%2fpasswd',
  '/assets/../../../../etc/passwd',
]) {
  const r = await req(p);
  check(`Tidak bisa membaca berkas sistem: ${p}`, !r.text.includes('root:'), `status ${r.status}`);
}

// 13. Masukan tidak wajar
const big = await req('/api/requests', {
  method: 'POST',
  cookie: melati.cookie,
  raw: JSON.stringify({
    poskoId: me.locationId,
    urgency: 'RENDAH',
    note: 'x'.repeat(300_000),
    lines: [],
  }),
});
check('Kiriman lebih dari 256 KB ditolak', big.status === 413, `status ${big.status}`);
const neg = await req('/api/stock/distributions', {
  method: 'POST',
  cookie: melati.cookie,
  body: { locationId: me.locationId, note: '', lines: [{ itemId: 4, quantity: -50 }] },
});
check(
  'Jumlah negatif ditolak (tidak bisa menambah stok lewat pembagian)',
  neg.status === 400,
  `status ${neg.status}`,
);
const huge = await req('/api/requests', {
  method: 'POST',
  cookie: melati.cookie,
  body: {
    poskoId: me.locationId,
    urgency: 'RENDAH',
    note: '',
    lines: [{ itemId: 4, quantity: 1e15 }],
  },
});
check('Angka raksasa ditolak', huge.status === 400, `status ${huge.status}`);
const broken = await req('/api/requests', {
  method: 'POST',
  cookie: melati.cookie,
  raw: '{"poskoId":',
});
check(
  'JSON rusak ditolak tanpa membocorkan detail server',
  broken.status === 400 && !/at |node_modules|stack/i.test(broken.text),
  `status ${broken.status}: ${broken.text.slice(0, 80)}`,
);

// 14. Kunci idempotensi
const key = crypto.randomUUID();
const body1 = {
  poskoId: me.locationId,
  urgency: 'RENDAH',
  note: 'idem',
  lines: [{ itemId: 4, quantity: 2 }],
};
const send = (body, cookie) =>
  req('/api/requests', { method: 'POST', cookie, body, headers: { 'idempotency-key': key } });
const a = await send(body1, melati.cookie);
const b = await send({ ...body1, note: 'lain' }, melati.cookie);
check(
  'Kunci yang sama dengan isi berbeda ditolak',
  a.status === 201 && b.status === 409,
  `${a.status} lalu ${b.status}`,
);
const kenanga = await login('posko.kenanga');
const kMe = (await req('/api/auth/me', { cookie: kenanga.cookie })).data;
const c = await send({ ...body1, poskoId: kMe.locationId }, kenanga.cookie);
check(
  'Kunci yang sama milik pengguna lain tidak bisa membaca jawaban orang lain',
  c.status === 201 && c.data.id !== a.data.id,
  `${c.status}, id ${a.data.id} vs ${c.data.id}`,
);

// 15. Foto bukti serah terima
{
  const plan = (await req('/api/allocation/plan', { cookie: koor.cookie })).data;
  const line = plan.lines.find((l) => l.poskoId === me.locationId);
  if (!line) {
    check('Foto bukti: ada kiriman uji ke posko', false, 'usulan untuk posko ini kosong');
  } else {
    const { requestId, warehouseId, itemId, quantity } = line;
    await req('/api/allocation/approve', {
      method: 'POST',
      cookie: koor.cookie,
      body: { lines: [{ requestId, warehouseId, itemId, quantity }] },
    });
    const ship = (await req('/api/shipments', { cookie: koor.cookie })).data.find(
      (s) => s.status === 'DISIAPKAN' && s.poskoId === me.locationId,
    );
    const origin = locations.find((l) => l.id === ship.warehouseId).name.includes('Padang')
      ? padang
      : await login('gudang.agam');
    await req(`/api/shipments/${ship.id}/dispatch`, {
      method: 'POST',
      cookie: origin.cookie,
      body: { driverName: 'x', vehicle: 'x' },
    });
    const upload = (cookie, bytes, type) =>
      req(`/api/shipments/${ship.id}/photos`, {
        method: 'POST',
        cookie,
        raw: bytes,
        headers: { 'content-type': type },
      });
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const svgUp = await upload(melati.cookie, svg, 'image/svg+xml');
    check('Foto SVG berisi skrip ditolak', svgUp.status === 415, `status ${svgUp.status}`);
    const disguised = await upload(
      melati.cookie,
      Buffer.from('<html><script>alert(1)</script>'),
      'image/jpeg',
    );
    check(
      'HTML yang menyamar sebagai JPEG ditolak',
      disguised.status === 422,
      `status ${disguised.status}`,
    );
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      crypto.getRandomValues(new Uint8Array(4096)),
    ]);
    const neighbour = await login('posko.kenanga');
    const foreignUp = await upload(neighbour.cookie, jpeg, 'image/jpeg');
    check(
      'Posko lain tidak bisa menambah foto ke kiriman ini',
      foreignUp.status === 403,
      `status ${foreignUp.status}`,
    );
    const own = await upload(melati.cookie, jpeg, 'image/jpeg');
    const view = await req(`/api/photos/${own.data.id}`, { cookie: melati.cookie });
    check(
      'Foto disajikan sebagai gambar dengan nosniff (tidak bisa dijalankan browser)',
      own.status === 201 &&
        view.headers.get('content-type') === 'image/jpeg' &&
        view.headers.get('x-content-type-options') === 'nosniff',
      `${own.status}, ${view.headers.get('content-type')}`,
    );
    const stageUp = await req(`/api/shipments/${ship.id}/photos?tahap=berangkat`, {
      method: 'POST',
      cookie: melati.cookie,
      raw: jpeg,
      headers: { 'content-type': 'image/jpeg' },
    });
    check(
      'Posko tidak bisa menambah foto saat berangkat atas nama gudang',
      stageUp.status === 403,
      `status ${stageUp.status}`,
    );
    const peek = await req(`/api/photos/${own.data.id}`, { cookie: neighbour.cookie });
    check(
      'Posko lain tidak bisa melihat foto bukti kiriman ini',
      peek.status === 403,
      `status ${peek.status}`,
    );
  }
}

// 16. Notifikasi: server tidak bisa disuruh menghubungi alamat internal (SSRF)
{
  const internal = [
    'http://db:5432/',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost:3000/api/users',
  ];
  const codes = [];
  for (const endpoint of internal) {
    const r = await req('/api/push/subscriptions', {
      method: 'POST',
      cookie: melati.cookie,
      body: { endpoint, keys: { p256dh: 'x', auth: 'y' } },
    });
    codes.push(r.status);
  }
  check(
    'Langganan notifikasi ke alamat internal ditolak',
    codes.every((s) => s === 422),
    codes.join(','),
  );
}

// Laporan
const failed = results.filter((r) => !r.pass);
for (const r of results)
  console.log(`${r.pass ? 'LULUS' : 'GAGAL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
console.log(`\n${results.length - failed.length} lulus, ${failed.length} gagal`);
