-- Log aktivitas untuk uji pengguna (2026-12-07). Kejadian mentah dari aplikasi; metrik dihitung belakangan.
-- Skema dibekukan sebelum uji dimulai (versi_skema = 1). Tidak ada data pribadi di kolom data.
ALTER TABLE pengguna ADD COLUMN kode_responden text UNIQUE;
ALTER TABLE pengguna ADD COLUMN is_uji boolean NOT NULL DEFAULT false;

CREATE TABLE log_aktivitas (
  id           bigserial PRIMARY KEY,
  id_klien     uuid NOT NULL UNIQUE,
  id_pengguna  uuid NOT NULL REFERENCES pengguna (id),
  id_sesi      uuid NOT NULL,
  urutan       integer NOT NULL CHECK (urutan >= 0),
  jenis        text NOT NULL,
  waktu_klien  timestamptz NOT NULL,
  waktu_server timestamptz NOT NULL DEFAULT now(),
  versi_app    text NOT NULL,
  versi_skema  integer NOT NULL,
  data         jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX log_aktivitas_pengguna_waktu ON log_aktivitas (id_pengguna, waktu_klien);
CREATE INDEX log_aktivitas_sesi_urutan ON log_aktivitas (id_sesi, urutan);
CREATE INDEX log_aktivitas_jenis ON log_aktivitas (jenis);
