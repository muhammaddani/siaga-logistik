// Uji beberapa operasi di satu server lewat gerbang bersama (scripts/operasi.sh).
//
// Pemakaian: setelah dua operasi dibuat dengan domain *.localhost, operasi pertama diisi
// `seed-demo`, dan operasi kedua punya admin `admin.b` dengan kata sandi di ADMIN_PASSWORD:
//   node scripts/uji-operasi.mjs <operasi-a> <domain-a> <operasi-b> <domain-b>
// Contoh lengkap ada di .github/workflows/ci.yml, langkah "Uji beberapa operasi".
import { execFileSync } from 'node:child_process';
import { request } from 'node:https';

const [opA, domainA, opB, domainB] = process.argv.slice(2);
if (!domainB) {
  console.error(
    'Pemakaian: node scripts/uji-operasi.mjs <operasi-a> <domain-a> <operasi-b> <domain-b>',
  );
  process.exit(2);
}
const adminPassword = process.env.ADMIN_PASSWORD ?? '';
const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
// Sertifikat *.localhost diterbitkan otoritas lokal gerbang; dipercaya hanya untuk uji ini.
const ca = sh('docker', [
  'compose',
  '-p',
  'siaga-gerbang',
  '-f',
  'compose.gerbang.yaml',
  'exec',
  '-T',
  'caddy',
  'cat',
  '/data/caddy/pki/authorities/local/root.crt',
]);

/** Permintaan HTTPS ke domain uji yang selalu diarahkan ke 127.0.0.1 (gerbang). */
function call(domain, path, { method = 'GET', body, cookie, origin, plain = false } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : undefined;
    const lookup = (_host, options, callback) =>
      options?.all
        ? callback(null, [{ address: '127.0.0.1', family: 4 }])
        : callback(null, '127.0.0.1', 4);
    const send = plain ? import('node:http').then((m) => m.request) : Promise.resolve(request);
    send.then((make) => {
      const req = make(
        {
          hostname: domain,
          port: plain ? 80 : 443,
          path,
          method,
          lookup,
          ca,
          servername: domain,
          headers: {
            ...(payload ? { 'content-type': 'application/json' } : {}),
            ...(cookie ? { cookie } : {}),
            origin: origin ?? `https://${domain}`,
          },
        },
        (res) => {
          let text = '';
          res.on('data', (c) => {
            text += c;
          });
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
        },
      );
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  });
}

const login = async (domain, username, password) => {
  const res = await call(domain, '/api/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  const cookie = (res.headers['set-cookie'] ?? [])[0]?.split(';')[0];
  return { status: res.status, cookie };
};

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass, detail });

for (const domain of [domainA, domainB]) {
  const ready = await call(domain, '/readyz');
  check(`${domain} menyala lewat gerbang HTTPS`, ready.status === 200, `status ${ready.status}`);
  const plain = await call(domain, '/', { plain: true });
  check(
    `${domain}: http:// dialihkan ke https://`,
    [301, 308].includes(plain.status) && plain.headers.location?.startsWith('https://'),
    `status ${plain.status}`,
  );
}

const demoA = await login(domainA, 'admin', 'siaga-demo-2026');
const demoB = await login(domainB, 'admin', 'siaga-demo-2026');
check('Akun contoh operasi A bisa masuk di A', demoA.status === 200, `status ${demoA.status}`);
check('Akun operasi A tidak berlaku di operasi B', demoB.status === 401, `status ${demoB.status}`);
const adminB = await login(domainB, 'admin.b', adminPassword);
const adminBinA = await login(domainA, 'admin.b', adminPassword);
check('Admin pertama operasi B bisa masuk di B', adminB.status === 200, `status ${adminB.status}`);
check(
  'Admin operasi B tidak berlaku di operasi A',
  adminBinA.status === 401,
  `status ${adminBinA.status}`,
);

const placesA = JSON.parse((await call(domainA, '/api/locations', { cookie: demoA.cookie })).text);
const placesB = JSON.parse((await call(domainB, '/api/locations', { cookie: adminB.cookie })).text);
check('Data operasi A ada di A', placesA.length > 0, `${placesA.length} lokasi`);
check('Data operasi A tidak terlihat di B', placesB.length === 0, `${placesB.length} lokasi`);

const crossOrigin = await call(domainA, '/api/auth/logout', {
  method: 'POST',
  cookie: demoA.cookie,
  origin: `https://${domainB}`,
});
check(
  'Operasi A menolak permintaan tulis dari halaman operasi B',
  crossOrigin.status === 403,
  `status ${crossOrigin.status}`,
);

for (const op of [opA, opB]) {
  const ports = sh('docker', ['port', `siaga-${op}-app-1`]);
  check(`Aplikasi ${op} tidak membuka port sendiri`, ports === '', ports || 'tidak ada');
  const volume = sh('docker', ['volume', 'ls', '-q', '--filter', `name=^siaga-${op}_data$`]);
  check(
    `Database ${op} di volume tersendiri`,
    volume === `siaga-${op}_data`,
    volume || 'tidak ada',
  );
}

// Cadangan otomatis tiap operasi: tunggu sampai sehat (cadangan pertama dibuat saat menyala).
for (const op of [opA, opB]) {
  let health = '';
  for (let i = 0; i < 45 && health !== 'healthy'; i++) {
    health = sh('docker', ['inspect', '-f', '{{.State.Health.Status}}', `siaga-${op}-backup-1`]);
    if (health !== 'healthy') await new Promise((r) => setTimeout(r, 2000));
  }
  check(`Cadangan otomatis ${op} sehat`, health === 'healthy', health);
}

for (const r of results) console.log(`${r.pass ? 'LULUS' : 'GAGAL'}  ${r.name}  (${r.detail})`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} lulus, ${failed} gagal`);
process.exit(failed ? 1 : 0);
