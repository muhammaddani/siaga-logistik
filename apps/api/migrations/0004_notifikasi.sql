-- Notifikasi ke HP lewat Web Push.

-- Satu baris per perangkat yang mengaktifkan notifikasi.
CREATE TABLE push_subscriptions (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users (id),
  endpoint   text NOT NULL UNIQUE CHECK (length(endpoint) <= 1000),
  p256dh     text NOT NULL CHECK (length(p256dh) <= 200),
  auth       text NOT NULL CHECK (length(auth) <= 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

-- Antrean notifikasi. Diisi dalam transaksi yang sama dengan kejadiannya, jadi kejadian yang
-- batal tidak pernah memberi tahu siapa pun. Dikirim setelah tersimpan, dan dicoba ulang bila
-- layanan push sedang bermasalah.
CREATE TABLE notifications (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         integer NOT NULL REFERENCES users (id),
  title           text NOT NULL,
  body            text NOT NULL,
  url             text NOT NULL,
  tag             text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_due ON notifications (next_attempt_at);

-- Pengaturan yang dibuat aplikasi sendiri, misalnya kunci VAPID. Ikut tercadangkan.
CREATE TABLE app_settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);
