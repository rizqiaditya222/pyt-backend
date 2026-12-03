-- Jawaban soal latihan (docs/06 §Hasil level, docs/08 M8). Satu baris per jawaban, termasuk ulangan.
-- `benar` dihitung ulang server dari spesifikasi level, bukan dipercaya dari klien.
CREATE TABLE percobaan_soal (
  id          bigserial PRIMARY KEY,
  pengguna_id uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  level_id    text NOT NULL REFERENCES level (id),
  soal_id     text NOT NULL,
  jawaban     text NOT NULL,
  benar       boolean NOT NULL,
  waktu       timestamptz NOT NULL,
  durasi_ms   integer NOT NULL,
  id_klien    uuid REFERENCES kiriman_hasil (id_klien)
);
CREATE INDEX percobaan_soal_pengguna ON percobaan_soal (pengguna_id, soal_id);
