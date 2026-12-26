import { defineConfig } from 'vitest/config';

// Semua berkas tes memakai satu database, jadi dijalankan bergantian.
export default defineConfig({ test: { fileParallelism: false, testTimeout: 20_000 } });
