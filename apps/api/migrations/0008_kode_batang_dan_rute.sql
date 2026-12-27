-- Kode batang kemasan. Satu barang bisa punya banyak kode: merek dan ukuran kemasan berbeda.
-- Satu kode hanya boleh menunjuk satu barang, agar hasil pindai tidak pernah ragu.
CREATE TABLE item_barcodes (
  code     text PRIMARY KEY CHECK (code ~ '^[!-~]{3,64}$'),
  item_id  integer NOT NULL REFERENCES items (id)
);
CREATE INDEX item_barcodes_item_idx ON item_barcodes (item_id);

-- Kondisi jalan dari gudang ke posko yang ditandai koordinator. Tanpa baris berarti jalan biasa
-- dan jaraknya garis lurus. `blocked`: rute tidak bisa dilewati. `road_km`: jarak tempuh nyata.
CREATE TABLE route_conditions (
  warehouse_id  integer NOT NULL REFERENCES locations (id),
  posko_id      integer NOT NULL REFERENCES locations (id),
  blocked       boolean NOT NULL,
  road_km       numeric(7, 1) CHECK (road_km > 0),
  note          text NOT NULL,
  updated_by    integer NOT NULL REFERENCES users (id),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (warehouse_id, posko_id),
  CHECK (warehouse_id <> posko_id),
  CHECK (blocked OR road_km IS NOT NULL)
);
