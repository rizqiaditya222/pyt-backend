-- Perluasan 20 level (2026-12-06, keputusan pemilik proyek): 4 bab x 5 level. Level lama dinomori ulang,
-- jadi progres, percobaan, XP, dan soal pengguna ikut dipindah ke id barunya. Isi level (judul, spesifikasi,
-- jejak) diperbarui oleh `npm run seed` setelah migrasi ini.
--   L03->L05 L04->L06 L05->L07 L06->L10 L07->L11 L08->L12 L09->L15 L10->L16 L11->L17 L12->L20
-- Dipindah dari id terbesar ke terkecil agar id tujuan tidak pernah masih dipakai id lama.

-- Baris level baru dibutuhkan lebih dulu oleh kunci asing. Judul sementara, seed menimpanya. Di basis data
-- yang belum pernah di-seed (bab kosong) tidak ada yang perlu dipindah, jadi langkah ini dilewati.
INSERT INTO level (id, bab_urutan, urutan, judul)
SELECT 'L' || lpad(n::text, 2, '0'), (n - 1) / 5 + 1, n, 'Level ' || n
FROM generate_series(13, 20) AS n
JOIN bab ON bab.urutan = (n - 1) / 5 + 1
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  peta text[][] := ARRAY[
    ['L12', 'L20'], ['L11', 'L17'], ['L10', 'L16'], ['L09', 'L15'], ['L08', 'L12'],
    ['L07', 'L11'], ['L06', 'L10'], ['L05', 'L07'], ['L04', 'L06'], ['L03', 'L05']
  ];
  i int;
  lama text;
  baru text;
BEGIN
  FOR i IN 1 .. array_length(peta, 1) LOOP
    lama := peta[i][1];
    baru := peta[i][2];
    UPDATE progres_level SET level_id = baru WHERE level_id = lama;
    UPDATE kiriman_hasil SET level_id = baru WHERE level_id = lama;
    UPDATE percobaan SET level_id = baru WHERE level_id = lama;
    UPDATE percobaan_soal SET level_id = baru WHERE level_id = lama;
    UPDATE xp_log SET level_id = baru WHERE level_id = lama;
    UPDATE kamus SET level_id = baru WHERE level_id = lama;
    UPDATE jejak_level SET level_id = baru WHERE level_id = lama;
    UPDATE percobaan_soal SET soal_id = baru || substr(soal_id, 4) WHERE soal_id LIKE lama || '-%';
    UPDATE tantangan_harian
      SET soal_id = ARRAY(
        SELECT CASE WHEN s LIKE lama || '-%' THEN baru || substr(s, 4) ELSE s END FROM unnest(soal_id) WITH ORDINALITY AS t(s, k) ORDER BY k
      )
      WHERE EXISTS (SELECT 1 FROM unnest(soal_id) AS s WHERE s LIKE lama || '-%');
  END LOOP;
END $$;

-- Pengguna yang sudah menyelesaikan level sebelum sebuah level baru kini berhadapan dengan level baru yang
-- terkunci di tengah. Level baru di antara level selesai dibuka (TERBUKA) agar mereka bisa memainkannya,
-- tanpa mengunci ulang apa pun.
INSERT INTO progres_level (pengguna_id, level_id, status)
SELECT p.pengguna_id, l.id, 'TERBUKA'
FROM (SELECT pengguna_id, max(lv.urutan) AS terjauh
      FROM progres_level pl JOIN level lv ON lv.id = pl.level_id GROUP BY pengguna_id) p
JOIN level l ON l.id IN ('L03', 'L04', 'L08', 'L09', 'L13', 'L14', 'L18', 'L19') AND l.urutan < p.terjauh
ON CONFLICT (pengguna_id, level_id) DO NOTHING;
