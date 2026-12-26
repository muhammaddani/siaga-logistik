-- Stok dipisah per tanggal kedaluwarsa. 'infinity' berarti tidak kedaluwarsa; nilainya terurut
-- paling akhir sehingga "yang lebih dulu kedaluwarsa keluar lebih dulu" cukup dengan ORDER BY.
ALTER TABLE items ADD COLUMN tracks_expiry boolean NOT NULL DEFAULT false;

ALTER TABLE stock_balances
  ADD COLUMN expires_on date NOT NULL DEFAULT 'infinity',
  DROP CONSTRAINT stock_balances_pkey,
  ADD PRIMARY KEY (location_id, item_id, expires_on);
ALTER TABLE shipment_lines
  ADD COLUMN expires_on date NOT NULL DEFAULT 'infinity',
  DROP CONSTRAINT shipment_lines_pkey,
  ADD PRIMARY KEY (shipment_id, item_id, expires_on);
ALTER TABLE stock_movements
  ADD COLUMN expires_on date NOT NULL DEFAULT 'infinity',
  DROP CONSTRAINT stock_movements_kind_check,
  ADD CONSTRAINT stock_movements_kind_check CHECK (kind IN
    ('PENERIMAAN', 'PENGIRIMAN', 'SERAH_TERIMA', 'DISTRIBUSI', 'PENYESUAIAN', 'PEMUSNAHAN'));
CREATE INDEX stock_movements_time_idx ON stock_movements (created_at);
CREATE INDEX shipments_time_idx ON shipments (created_at);
CREATE INDEX shipments_active_idx ON shipments (posko_id) WHERE status IN ('DISIAPKAN', 'DI_JALAN');

-- Lokasi yang sudah ditutup tetap ada untuk riwayat, tetapi tidak menerima kegiatan baru.
ALTER TABLE locations ADD COLUMN active boolean NOT NULL DEFAULT true;

-- Kata sandi yang dibuatkan orang lain harus diganti pemiliknya sebelum dipakai bekerja.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
