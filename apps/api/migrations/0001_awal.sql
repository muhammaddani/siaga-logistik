CREATE TABLE locations (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type        text NOT NULL CHECK (type IN ('GUDANG', 'POSKO')),
  name        text NOT NULL UNIQUE,
  address     text NOT NULL,
  lat         double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng         double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  population  integer NOT NULL DEFAULT 0 CHECK (population >= 0),
  vulnerable  integer NOT NULL DEFAULT 0 CHECK (vulnerable BETWEEN 0 AND population)
);

CREATE TABLE users (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username       text NOT NULL UNIQUE CHECK (username = lower(username)),
  name           text NOT NULL,
  password_hash  text NOT NULL,
  role           text NOT NULL CHECK (role IN ('ADMIN', 'KOORDINATOR', 'GUDANG', 'POSKO')),
  location_id    integer REFERENCES locations (id),
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((role IN ('GUDANG', 'POSKO')) = (location_id IS NOT NULL))
);

-- Hanya hash token yang disimpan; isi tabel ini tidak bisa dipakai untuk masuk.
CREATE TABLE sessions (
  token_hash  bytea PRIMARY KEY,
  user_id     integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE items (
  id                  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku                 text NOT NULL UNIQUE,
  name                text NOT NULL,
  unit                text NOT NULL,
  per_person_per_day  numeric(10, 4) CHECK (per_person_per_day > 0)
);

-- Saldo adalah ringkasan dari stock_movements. CHECK di sini adalah pertahanan terakhir:
-- stok tidak bisa minus dan tidak bisa dijanjikan melebihi yang ada, apa pun kode aplikasinya.
CREATE TABLE stock_balances (
  location_id  integer NOT NULL REFERENCES locations (id),
  item_id      integer NOT NULL REFERENCES items (id),
  on_hand      integer NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved     integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  PRIMARY KEY (location_id, item_id),
  CHECK (reserved <= on_hand)
);

CREATE TABLE requests (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  posko_id    integer NOT NULL REFERENCES locations (id),
  urgency     text NOT NULL CHECK (urgency IN ('RENDAH', 'SEDANG', 'KRITIS')),
  status      text NOT NULL DEFAULT 'TERBUKA' CHECK (status IN ('TERBUKA', 'TERPENUHI', 'DIBATALKAN')),
  note        text NOT NULL DEFAULT '',
  created_by  integer NOT NULL REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX requests_posko_idx ON requests (posko_id, id DESC);
CREATE INDEX requests_open_idx ON requests (id) WHERE status = 'TERBUKA';

CREATE TABLE request_lines (
  request_id  integer NOT NULL REFERENCES requests (id),
  item_id     integer NOT NULL REFERENCES items (id),
  quantity    integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (request_id, item_id)
);

CREATE TABLE shipments (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id     integer NOT NULL REFERENCES requests (id),
  warehouse_id   integer NOT NULL REFERENCES locations (id),
  posko_id       integer NOT NULL REFERENCES locations (id),
  status         text NOT NULL DEFAULT 'DISIAPKAN'
                 CHECK (status IN ('DISIAPKAN', 'DI_JALAN', 'DITERIMA', 'DIBATALKAN')),
  driver_name    text,
  vehicle        text,
  receiver_name  text,
  receipt_note   text,
  created_by     integer NOT NULL REFERENCES users (id),
  dispatched_by  integer REFERENCES users (id),
  received_by    integer REFERENCES users (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  dispatched_at  timestamptz,
  received_at    timestamptz,
  CHECK (warehouse_id <> posko_id),
  CHECK ((status IN ('DI_JALAN', 'DITERIMA')) = (dispatched_at IS NOT NULL)),
  CHECK ((status = 'DITERIMA') = (received_at IS NOT NULL)),
  -- Pemisahan tugas: yang memberangkatkan tidak boleh menyatakan barangnya sudah diterima.
  CHECK (received_by IS NULL OR received_by <> dispatched_by)
);
CREATE INDEX shipments_request_idx ON shipments (request_id);
CREATE INDEX shipments_warehouse_idx ON shipments (warehouse_id, id DESC);
CREATE INDEX shipments_posko_idx ON shipments (posko_id, id DESC);

CREATE TABLE shipment_lines (
  shipment_id  integer NOT NULL REFERENCES shipments (id),
  item_id      integer NOT NULL REFERENCES items (id),
  quantity     integer NOT NULL CHECK (quantity > 0),
  received     integer CHECK (received BETWEEN 0 AND quantity),
  PRIMARY KEY (shipment_id, item_id)
);

CREATE TABLE stock_movements (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  location_id  integer NOT NULL REFERENCES locations (id),
  item_id      integer NOT NULL REFERENCES items (id),
  kind         text NOT NULL CHECK (kind IN
               ('PENERIMAAN', 'PENGIRIMAN', 'SERAH_TERIMA', 'DISTRIBUSI', 'PENYESUAIAN')),
  quantity     integer NOT NULL CHECK (quantity <> 0),
  note         text NOT NULL DEFAULT '',
  shipment_id  integer REFERENCES shipments (id),
  actor_id     integer NOT NULL REFERENCES users (id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_location_idx ON stock_movements (location_id, id DESC);

CREATE TABLE idempotency_keys (
  user_id      integer NOT NULL REFERENCES users (id),
  key          uuid NOT NULL,
  fingerprint  bytea NOT NULL,
  response     json,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
CREATE INDEX idempotency_keys_age_idx ON idempotency_keys (created_at);

-- `detail` bertipe json (bukan jsonb) agar teks aslinya utuh saat hash dihitung ulang.
CREATE TABLE audit_log (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    integer NOT NULL REFERENCES users (id),
  action      text NOT NULL,
  entity      text NOT NULL,
  entity_id   text NOT NULL,
  detail      json NOT NULL,
  created_at  timestamptz NOT NULL,
  prev_hash   text NOT NULL,
  hash        text NOT NULL UNIQUE
);

CREATE FUNCTION tolak_perubahan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tabel % hanya boleh ditambah', TG_TABLE_NAME;
END $$;

CREATE TRIGGER audit_log_hanya_tambah
  BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION tolak_perubahan();
CREATE TRIGGER stock_movements_hanya_tambah
  BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION tolak_perubahan();
