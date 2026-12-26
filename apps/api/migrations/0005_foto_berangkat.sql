-- Foto bukti juga diambil gudang saat barang berangkat, bukan hanya posko saat barang tiba.
-- Foto yang sudah ada adalah foto saat tiba.
ALTER TABLE shipment_photos
  ADD COLUMN stage text NOT NULL DEFAULT 'TIBA' CHECK (stage IN ('BERANGKAT', 'TIBA'));
