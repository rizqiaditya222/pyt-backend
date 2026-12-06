-- Varian soal latihan (2026-12-06, docs/05 §Varian soal). 0 = soal asli di spesifikasi, n = varianSoal[soalId][n-1].
-- Statistik Review tetap per soal_id dasar, jadi varian tidak memecah riwayat soal.
ALTER TABLE percobaan_soal ADD COLUMN varian smallint NOT NULL DEFAULT 0 CHECK (varian >= 0);
