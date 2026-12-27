import { describe, expect, it } from 'vitest';
import { parseCsv, readImport, templateCsv } from './csv.ts';

describe('parseCsv', () => {
  it('mengenali titik koma ala Excel Indonesia, kutip, dan BOM', () => {
    const text = '﻿nama;alamat\r\n"Posko ""A""";"Jl. Satu; No. 2"\r\nPosko B;Jl. Dua\r\n\r\n';
    expect(parseCsv(text)).toEqual([
      ['nama', 'alamat'],
      ['Posko "A"', 'Jl. Satu; No. 2'],
      ['Posko B', 'Jl. Dua'],
    ]);
  });

  it('mengenali koma, dan baris baru di dalam kutip', () => {
    expect(parseCsv('a,b\n"satu\ndua",3')).toEqual([
      ['a', 'b'],
      ['satu\ndua', '3'],
    ]);
  });
});

describe('readImport', () => {
  it('membaca angka dan tanggal gaya Indonesia, urutan kolom bebas', () => {
    const text = [
      'tanggal_kedaluwarsa;jumlah;kode_barang;lokasi;asal',
      '31/12/2027;1.000;brs;Gudang A;Donatur',
      ';25;SELIMUT;Gudang A;Donatur',
    ].join('\n');
    expect(readImport('stok', text)).toEqual({
      missing: [],
      rows: [
        {
          location: 'Gudang A',
          sku: 'BRS',
          quantity: 1000,
          expiresOn: '2027-12-31',
          source: 'Donatur',
        },
        { location: 'Gudang A', sku: 'SELIMUT', quantity: 25, expiresOn: null, source: 'Donatur' },
      ],
    });
  });

  it('koordinat dengan koma desimal, dan ya/tidak', () => {
    const lokasi = readImport(
      'lokasi',
      'jenis;nama;alamat;lintang;bujur;pengungsi;rentan\nposko;P;J;-0,9471;100.4172;1.250;300',
    );
    expect(lokasi.rows[0]).toMatchObject({
      type: 'POSKO',
      lat: -0.9471,
      lng: 100.4172,
      population: 1250,
    });
    const barang = readImport(
      'barang',
      'kode;nama;satuan;kebutuhan_per_orang_per_hari;kedaluwarsa\nAIR;Air;liter;2,5;Ya',
    );
    expect(barang.rows[0]).toMatchObject({ perPersonPerDay: 2.5, tracksExpiry: true });
  });

  it('nilai yang tidak terbaca dikirim apa adanya agar server menyebut barisnya', () => {
    const { rows } = readImport(
      'stok',
      'lokasi;kode_barang;jumlah;tanggal_kedaluwarsa;asal\nG;X;dua belas;besok;A',
    );
    expect(rows[0]).toMatchObject({ quantity: 'dua belas', expiresOn: 'besok' });
  });

  it('melaporkan kolom wajib yang tidak ada', () => {
    expect(readImport('pengguna', 'nama_pengguna;nama\nbudi;Budi').missing).toEqual([
      'peran',
      'lokasi',
    ]);
  });

  it('berkas contoh bisa dibaca kembali tanpa kolom yang hilang', () => {
    for (const kind of ['lokasi', 'barang', 'stok', 'pengguna'] as const) {
      const parsed = readImport(kind, templateCsv(kind));
      expect(parsed.missing).toEqual([]);
      expect(parsed.rows).toHaveLength(1);
    }
  });
});
