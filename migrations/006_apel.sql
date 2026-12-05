-- Apel untuk memberi makan Pyt (2026-12-05, permintaan pemilik proyek).
-- Poin belajar tetap dicatat di xp_log (streak, target harian, dan peringkat tetap memakainya).
-- Setiap 10 poin menjadi 1 apel. XP pengguna = apel yang sudah dimakan Pyt x 10.
CREATE TABLE makan_apel (
  id          bigserial PRIMARY KEY,
  pengguna_id uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  -- Idempoten: aplikasi mengirim ulang id yang sama bila jawaban sebelumnya tidak sampai.
  id_klien    uuid NOT NULL UNIQUE,
  jumlah      integer NOT NULL CHECK (jumlah > 0),
  waktu       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX makan_apel_pengguna ON makan_apel (pengguna_id);
