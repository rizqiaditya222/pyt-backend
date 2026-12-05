-- M12/M13 (docs/08): kiriman Review dan Tantangan Harian berisi soal dari beberapa level, kartu Kamus,
-- dan indeks untuk peringkat mingguan.
ALTER TABLE kiriman_hasil
  ALTER COLUMN level_id DROP NOT NULL,
  ADD COLUMN jenis text NOT NULL DEFAULT 'LEVEL' CHECK (jenis IN ('LEVEL', 'REVIEW', 'TANTANGAN'));

-- Kiriman yang menyelesaikan tantangan hari itu (XP tantangan hanya sekali per tanggal).
ALTER TABLE tantangan_harian ADD COLUMN id_klien uuid REFERENCES kiriman_hasil (id_klien);

-- Kartu Kamus dari data/kamus/*.json. Terbuka saat level_id selesai.
CREATE TABLE kamus (
  konsep   text PRIMARY KEY,
  urutan   integer NOT NULL,
  level_id text NOT NULL REFERENCES level (id),
  isi      jsonb NOT NULL
);

CREATE INDEX xp_log_tanggal ON xp_log (tanggal);
