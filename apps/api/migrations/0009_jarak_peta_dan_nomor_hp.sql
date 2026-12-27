-- Jarak lewat jalan dari layanan peta (OSRM). Disimpan agar usulan alokasi tidak menunggu peta
-- setiap kali dihitung. Koordinat saat dihitung ikut disimpan: lokasi yang dipindah dihitung ulang.
CREATE TABLE road_distances (
  warehouse_id   integer NOT NULL REFERENCES locations (id),
  posko_id       integer NOT NULL REFERENCES locations (id),
  -- null: peta tidak menemukan jalan (misalnya beda pulau); usulan memakai garis lurus.
  km             numeric(8, 1),
  warehouse_lat  double precision NOT NULL,
  warehouse_lng  double precision NOT NULL,
  posko_lat      double precision NOT NULL,
  posko_lng      double precision NOT NULL,
  computed_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (warehouse_id, posko_id)
);

-- Nomor HP untuk kabar lewat WhatsApp atau SMS, dalam bentuk internasional tanpa tanda plus
-- (628123456789). Kosong berarti hanya notifikasi di aplikasi.
ALTER TABLE users ADD COLUMN phone text CHECK (phone ~ '^[1-9][0-9]{7,14}$');
