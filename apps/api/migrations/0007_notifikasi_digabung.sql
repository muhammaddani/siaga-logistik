-- Kabar sejenis untuk pusat digabung agar HP koordinator tidak kebanjiran saat banyak kejadian
-- datang bersamaan. Yang pertama langsung dikirim; yang menyusul dalam jeda yang sama ditahan dan
-- dikirim sebagai satu ringkasan.
ALTER TABLE notifications
  ADD COLUMN group_key text,
  -- Berapa kejadian yang diwakili notifikasi ini, dan label singkat masing-masing.
  ADD COLUMN merged integer NOT NULL DEFAULT 1,
  ADD COLUMN labels text[] NOT NULL DEFAULT '{}';

-- Kapan terakhir kali seorang pengguna menerima kabar dari satu kelompok.
CREATE TABLE notification_groups (
  user_id      integer NOT NULL REFERENCES users (id),
  group_key    text NOT NULL,
  last_sent_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, group_key)
);
