-- Skema awal (docs/06 §Basis data).

CREATE TABLE pengguna (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text NOT NULL UNIQUE,
  kata_sandi_hash text,
  google_sub      text UNIQUE,
  dibuat_pada     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE token_refresh (
  id           uuid PRIMARY KEY,
  pengguna_id  uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  kedaluwarsa  timestamptz NOT NULL,
  dicabut      boolean NOT NULL DEFAULT false,
  dibuat_pada  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX token_refresh_pengguna ON token_refresh (pengguna_id);

CREATE TABLE bab (
  urutan integer PRIMARY KEY,
  judul  text NOT NULL,
  konsep text NOT NULL
);

-- Baris level ada untuk seluruh katalog. spesifikasi NULL berarti data level belum diimpor.
CREATE TABLE level (
  id           text PRIMARY KEY,
  bab_urutan   integer NOT NULL REFERENCES bab (urutan),
  urutan       integer NOT NULL UNIQUE,
  judul        text NOT NULL,
  spesifikasi  jsonb
);

CREATE TABLE jejak_level (
  level_id text PRIMARY KEY REFERENCES level (id) ON DELETE CASCADE,
  isi      jsonb NOT NULL,
  versi    text NOT NULL
);

CREATE TABLE progres_level (
  pengguna_id  uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  level_id     text NOT NULL REFERENCES level (id),
  status       text NOT NULL CHECK (status IN ('TERBUKA', 'SELESAI')),
  selesai_pada timestamptz,
  PRIMARY KEY (pengguna_id, level_id)
);

CREATE TABLE kiriman_hasil (
  id_klien      uuid PRIMARY KEY,
  pengguna_id   uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  level_id      text NOT NULL REFERENCES level (id),
  diterima_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE percobaan (
  id               bigserial PRIMARY KEY,
  pengguna_id      uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  level_id         text NOT NULL REFERENCES level (id),
  puzzle_id        text NOT NULL,
  kunci_susunan    text NOT NULL,
  hasil            text NOT NULL,
  petunjuk_dipakai integer NOT NULL,
  waktu            timestamptz NOT NULL,
  id_klien         uuid REFERENCES kiriman_hasil (id_klien)
);
CREATE INDEX percobaan_pengguna_level ON percobaan (pengguna_id, level_id);
