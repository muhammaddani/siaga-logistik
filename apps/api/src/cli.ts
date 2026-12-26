import { CreateUserInput } from '@siaga/shared';
import { loadConfig } from './config.ts';
import { hashPassword } from './lib/auth.ts';
import { createPool, migrate } from './lib/db.ts';
import { DEMO_PASSWORD, seedDemo } from './seed.ts';

const config = loadConfig();
const pool = createPool(config.databaseUrl, config.timezone);
const [command, username, name] = process.argv.slice(2);

try {
  const applied = await migrate(pool, config.migrationsDir);
  if (applied.length > 0) console.log(`Migrasi dijalankan: ${applied.join(', ')}`);

  if (command === 'migrate') {
    console.log('Skema sudah terbaru.');
  } else if (command === 'seed-demo') {
    await seedDemo(pool);
    console.log(`Data contoh dibuat. Kata sandi semua akun: ${DEMO_PASSWORD}`);
  } else if (command === 'create-admin') {
    const admin = CreateUserInput.parse({
      username,
      name,
      password: process.env.ADMIN_PASSWORD,
      role: 'ADMIN',
      locationId: null,
    });
    await pool.query(
      `INSERT INTO users (username, name, role, password_hash) VALUES ($1, $2, 'ADMIN', $3)`,
      [admin.username, admin.name, await hashPassword(admin.password)],
    );
    console.log(`Admin ${admin.username} dibuat.`);
  } else {
    throw new Error(
      'Perintah: migrate | seed-demo | create-admin <username> <nama> (kata sandi dari ADMIN_PASSWORD)',
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
