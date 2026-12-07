-- Audit log aktivitas. Jalankan: psql "$DATABASE_URL" -f scripts/audit-log.sql
-- Akun uji (is_uji) tidak ikut dihitung.

\echo '== 1. Jumlah kejadian per jenis per responden =='
SELECT p.kode_responden, l.jenis, count(*) AS jumlah
  FROM log_aktivitas l JOIN pengguna p ON p.id = l.id_pengguna
 WHERE NOT p.is_uji
 GROUP BY p.kode_responden, l.jenis
 ORDER BY p.kode_responden, l.jenis;

\echo '== 2. Jenis kejadian yang belum muncul sama sekali (bandingkan dengan kamus) =='
SELECT jenis, count(*) AS jumlah, count(DISTINCT id_pengguna) AS responden
  FROM log_aktivitas l JOIN pengguna p ON p.id = l.id_pengguna
 WHERE NOT p.is_uji
 GROUP BY jenis ORDER BY jenis;

\echo '== 3. Celah pada urutan per sesi (kejadian hilang) =='
-- Urutan per sesi mulai dari 1 dan naik 1 tiap kejadian. Celah = jumlah kejadian kurang dari urutan terbesar.
SELECT p.kode_responden, l.id_sesi, min(l.urutan) AS urutan_awal, max(l.urutan) AS urutan_akhir,
       count(*) AS tercatat, max(l.urutan) - min(l.urutan) + 1 - count(*) AS hilang
  FROM log_aktivitas l JOIN pengguna p ON p.id = l.id_pengguna
 WHERE NOT p.is_uji
 GROUP BY p.kode_responden, l.id_sesi
HAVING max(l.urutan) - min(l.urutan) + 1 <> count(*) OR min(l.urutan) <> 1
 ORDER BY p.kode_responden, min(l.waktu_klien);

\echo '== 4. Sesi tanpa sesi_selesai (putus karena crash atau ditutup paksa) =='
SELECT p.kode_responden, l.id_sesi, min(l.waktu_klien) AS mulai, max(l.waktu_klien) AS kejadian_terakhir
  FROM log_aktivitas l JOIN pengguna p ON p.id = l.id_pengguna
 WHERE NOT p.is_uji
 GROUP BY p.kode_responden, l.id_sesi
HAVING bool_or(l.jenis = 'sesi_selesai') IS NOT TRUE
 ORDER BY p.kode_responden, min(l.waktu_klien);

\echo '== 5. Selisih jam HP dan server (menit, rata-rata per responden) =='
SELECT p.kode_responden,
       round(avg(extract(epoch FROM (l.waktu_server - l.waktu_klien)) / 60)::numeric, 1) AS selisih_menit_rata2
  FROM log_aktivitas l JOIN pengguna p ON p.id = l.id_pengguna
 WHERE NOT p.is_uji
 GROUP BY p.kode_responden ORDER BY p.kode_responden;
