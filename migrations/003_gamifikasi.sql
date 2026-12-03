-- Gamifikasi (docs/08 M10): zona waktu dan target harian pengguna, log XP, lencana, tantangan harian.
-- Riwayat jawaban per soal untuk Review memakai percobaan_soal (migrasi 002), tidak dibuat tabel baru.

-- K16: hari dihitung di zona perangkat (nama IANA). Bawaan WIB sampai perangkat mengirim zonanya.
ALTER TABLE pengguna
  ADD COLUMN zona_waktu    text    NOT NULL DEFAULT 'Asia/Jakarta',
  ADD COLUMN target_harian integer NOT NULL DEFAULT 20 CHECK (target_harian IN (10, 20, 30, 50));

-- Satu baris per sumber XP per kiriman. `tanggal` = hari lokal pengguna saat XP didapat, disimpan
-- agar streak dan bonus target tidak bergeser bila zona pengguna berubah kemudian.
CREATE TABLE xp_log (
  id          bigserial PRIMARY KEY,
  pengguna_id uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  sumber      text NOT NULL,
  jumlah      integer NOT NULL CHECK (jumlah >= 0),
  waktu       timestamptz NOT NULL,
  tanggal     date NOT NULL,
  level_id    text REFERENCES level (id),
  id_klien    uuid REFERENCES kiriman_hasil (id_klien)
);
CREATE INDEX xp_log_pengguna_tanggal ON xp_log (pengguna_id, tanggal);
-- Idempoten: satu sumber hanya sekali per kiriman, dan bonus target sekali per hari.
CREATE UNIQUE INDEX xp_log_kiriman_sumber ON xp_log (id_klien, sumber) WHERE id_klien IS NOT NULL;
CREATE UNIQUE INDEX xp_log_target_harian ON xp_log (pengguna_id, tanggal) WHERE sumber = 'TARGET_HARIAN';

CREATE TABLE lencana_pengguna (
  pengguna_id uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  kode        text NOT NULL,
  waktu       timestamptz NOT NULL DEFAULT now(),
  id_klien    uuid REFERENCES kiriman_hasil (id_klien),
  PRIMARY KEY (pengguna_id, kode)
);

-- Diisi di M12. Dibuat sekarang agar skema gamifikasi lengkap dalam satu migrasi.
CREATE TABLE tantangan_harian (
  pengguna_id uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  tanggal     date NOT NULL,
  soal_id     text[] NOT NULL,
  selesai     boolean NOT NULL DEFAULT false,
  PRIMARY KEY (pengguna_id, tanggal)
);
