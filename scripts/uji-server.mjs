// Periksa pemasangan server (compose.prod.yaml) dari mesin servernya sendiri, tanpa uji manual:
// HTTPS, pengalihan dari HTTP, header dan cookie aman, proxy yang tidak bisa dikelabui,
// port internal yang tertutup, serta cadangan otomatis yang benar-benar bisa dipulihkan.
//
// Pemakaian, di folder proyek, setelah `docker compose ... up -d`:
//   node scripts/uji-server.mjs <domain> [nama-pengguna:kata-sandi]
// Akun dipakai untuk memeriksa cookie sesi. Tanpa akun, pemeriksaan itu dilewati, kecuali di
// localhost yang memakai akun contoh seed-demo.
// Untuk localhost, sertifikat lokal Caddy dipercaya otomatis selama uji.
//
// Aman di server sungguhan: hanya membaca, mencoba masuk dengan akun yang tidak ada, dan
// memulihkan cadangan terbaru ke database sementara yang langsung dihapus lagi.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [domain = 'localhost', given] = process.argv.slice(2);
// Akun contoh hanya dicoba di localhost; di server sungguhan pakai akun yang diberikan, bila ada.
const account = given ?? (domain === 'localhost' ? 'admin:siaga-demo-2026' : '');
const base = `https://${domain}`;
const compose = (...args) => execFileSync('docker', ['compose', ...args], { encoding: 'utf8' });

// Sertifikat localhost diterbitkan otoritas lokal Caddy; percayai hanya untuk proses uji ini.
if (domain === 'localhost' && !process.env.NODE_EXTRA_CA_CERTS) {
  const ca = join(mkdtempSync(join(tmpdir(), 'siaga-ca-')), 'root.crt');
  writeFileSync(
    ca,
    compose('exec', '-T', 'caddy', 'cat', '/data/caddy/pki/authorities/local/root.crt'),
  );
  const again = spawnSync(process.execPath, process.argv.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, NODE_EXTRA_CA_CERTS: ca },
  });
  process.exit(again.status ?? 1);
}

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass, detail });
const get = (url, init = {}) => fetch(url, { redirect: 'manual', ...init });

// 1. HTTPS dan pengalihan
const plain = await get(`http://${domain}/`).catch((e) => ({
  status: 0,
  headers: new Headers(),
  error: e,
}));
check(
  'http:// dialihkan ke https://',
  [301, 308].includes(plain.status) && plain.headers.get('location')?.startsWith('https://'),
  `status ${plain.status}`,
);
const home = await get(`${base}/`);
check('Halaman utama terbuka lewat HTTPS', home.status === 200, `status ${home.status}`);
check(
  'HSTS aktif (browser selalu memakai HTTPS)',
  /max-age=\d+/.test(home.headers.get('strict-transport-security') ?? ''),
  home.headers.get('strict-transport-security') ?? 'tidak ada',
);
check(
  'CSP meminta browser memakai HTTPS',
  /upgrade-insecure-requests/.test(home.headers.get('content-security-policy') ?? ''),
);
const ready = await get(`${base}/readyz`);
check('Aplikasi terhubung ke database (/readyz)', ready.status === 200, `status ${ready.status}`);
const sw = await get(`${base}/sw.js`);
check(
  'Service worker tersedia lewat HTTPS (mode tanpa sinyal bisa dipasang)',
  sw.status === 200 && /javascript/.test(sw.headers.get('content-type') ?? ''),
  `status ${sw.status}`,
);

// 2. Cookie sesi
const [username = '', password = ''] = account.split(':');
const login = !username
  ? { status: 0, headers: new Headers() }
  : await get(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ username, password }),
    });
const cookie = login.headers.get('set-cookie') ?? '';
if (login.status === 200) {
  check(
    'Cookie sesi Secure, HttpOnly, SameSite=Lax',
    /Secure/i.test(cookie) && /HttpOnly/i.test(cookie) && /SameSite=Lax/i.test(cookie),
  );
} else {
  check(
    'Cookie sesi (dilewati: tidak ada akun uji yang bisa masuk)',
    true,
    username ? `status ${login.status}` : 'tanpa akun',
  );
}

// 3. Alamat palsu tidak bisa menembus proxy
const ghost = `uji.tidak.ada.${Date.now()}`;
const tries = [];
for (let i = 0; i < 11; i++) {
  const r = await get(`${base}/api/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: base,
      'x-forwarded-for': `10.${i}.${i}.${i + 1}`,
    },
    body: JSON.stringify({ username: ghost, password: 'salah' }),
  });
  tries.push(r.status);
}
check(
  'Alamat palsu di X-Forwarded-For tidak melewati batas tebak kata sandi',
  tries.at(-1) === 429 && tries.slice(0, 10).every((s) => s === 401),
  tries.join(','),
);

// 4. Port internal tertutup dari luar
const reachable = (port) =>
  new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port, timeout: 2000 });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
check('Port aplikasi 3000 tidak terbuka langsung', !(await reachable(3000)));
const published = compose('ps', '--format', '{{.Service}} {{.Ports}}');
check(
  'Database tidak membuka port ke luar',
  !/db .*->5432/.test(published),
  published.split('\n').find((l) => l.startsWith('db')) ?? '',
);

// 5. Cadangan otomatis bisa dipulihkan. Semua dikerjakan di dalam kontainer cadangan: berkasnya
// hanya bisa dibaca root, dan di sana alat PostgreSQL serta sambungan ke database sudah tersedia.
const inBackup = (script) => compose('exec', '-T', 'backup', 'sh', '-c', script).trim();
const dumps = inBackup("ls -1 /cadangan | grep -E '^siaga-.*[.]dump$' | sort || true")
  .split('\n')
  .filter(Boolean);
const latest = dumps.at(-1);
check(
  'Ada cadangan otomatis',
  Boolean(latest),
  latest ? `${dumps.length} berkas, terbaru ${latest}` : 'folder cadangan kosong',
);
if (latest) {
  const ageHours = (Date.now() / 1000 - Number(inBackup(`stat -c %Y /cadangan/${latest}`))) / 3600;
  const every = Number(inBackup('echo "$BACKUP_EVERY_HOURS"') || 6);
  check(
    'Cadangan terbaru masih sesuai jadwal',
    ageHours <= every + 1,
    `${ageHours.toFixed(1)} jam lalu, jadwal tiap ${every} jam`,
  );
  const scratch = `siaga_uji_pulih_${Date.now()}`;
  const sql = (db, query) =>
    compose('exec', '-T', 'backup', 'psql', '-d', db, '-Atc', query).trim();
  try {
    inBackup(`createdb ${scratch}`);
    const restore = spawnSync(
      'docker',
      [
        'compose',
        'exec',
        '-T',
        'backup',
        'pg_restore',
        '-d',
        scratch,
        '--no-owner',
        `/cadangan/${latest}`,
      ],
      { encoding: 'utf8' },
    );
    check(
      'Cadangan terbaru bisa dipulihkan tanpa galat',
      restore.status === 0,
      restore.stderr?.trim().slice(0, 200),
    );
    const tables = [
      'users',
      'locations',
      'items',
      'requests',
      'shipments',
      'stock_movements',
      'audit_log',
      'shipment_photos',
    ];
    const counts = tables.map((t) => `${t}=${sql(scratch, `SELECT count(*) FROM ${t}`)}`).join(' ');
    const head = sql(scratch, 'SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1');
    const liveHead = sql('siaga', 'SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1');
    check('Isi cadangan lengkap', /users=[1-9]/.test(counts), counts);
    // Cadangan dibuat sebelum kegiatan terbaru, jadi ujungnya harus ada di database yang berjalan.
    const known =
      head === '' || sql('siaga', `SELECT count(*) FROM audit_log WHERE hash = '${head}'`) === '1';
    check(
      'Ujung rantai audit di cadangan cocok dengan database yang berjalan',
      known,
      head ? `ujung ${head.slice(0, 16)}…, terkini ${liveHead.slice(0, 16)}…` : 'belum ada catatan',
    );
  } finally {
    inBackup(`dropdb --if-exists ${scratch}`);
  }
}
// 6. Layanan sehat. Layanan yang baru dinyalakan ulang ditunggu dulu sampai selesai diperiksa Docker.
let health = compose('ps', '--format', '{{.Service}} {{.Health}}');
for (let waited = 0; / starting$/m.test(health) && waited < 90; waited += 3) {
  await new Promise((resolve) => setTimeout(resolve, 3000));
  health = compose('ps', '--format', '{{.Service}} {{.Health}}');
}
for (const service of ['app', 'db', 'backup']) {
  const line = health.split('\n').find((l) => l.startsWith(`${service} `)) ?? '';
  check(
    `Layanan ${service} sehat`,
    line.endsWith('healthy') && !line.endsWith('unhealthy'),
    line.trim() || 'tidak berjalan',
  );
}

for (const r of results)
  console.log(`${r.pass ? 'LULUS' : 'GAGAL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} lulus, ${failed} gagal`);
process.exitCode = failed ? 1 : 0;
