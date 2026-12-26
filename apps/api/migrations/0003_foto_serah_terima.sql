-- Foto bukti serah terima. Disimpan di database agar ikut tercadangkan bersama data lain,
-- dan hanya bisa ditambah: bukti yang sudah tercatat tidak bisa diganti atau dihapus.
CREATE TABLE shipment_photos (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shipment_id  integer NOT NULL REFERENCES shipments (id),
  uploaded_by  integer NOT NULL REFERENCES users (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  sha256       bytea NOT NULL CHECK (length(sha256) = 32),
  bytes        bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 1048576),
  -- Foto yang sama dikirim dua kali (misalnya setelah sinyal putus) tetap tercatat sekali.
  UNIQUE (shipment_id, sha256)
);

CREATE TRIGGER shipment_photos_hanya_tambah
  BEFORE UPDATE OR DELETE OR TRUNCATE ON shipment_photos
  FOR EACH STATEMENT EXECUTE FUNCTION tolak_perubahan();
