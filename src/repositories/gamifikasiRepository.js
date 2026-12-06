const { SUMBER } = require('../aturan/xp');

async function pengguna(db, id) {
  const { rows } = await db.query(
    'SELECT id, email, nama, foto_profil, tutorial_dilihat, dibuat_pada, zona_waktu, target_harian FROM pengguna WHERE id = $1',
    [id],
  );
  return rows[0] ?? null;
}

async function aturTarget(db, id, target) {
  await db.query('UPDATE pengguna SET target_harian = $2 WHERE id = $1', [id, target]);
}

async function aturFoto(db, id, foto) {
  await db.query('UPDATE pengguna SET foto_profil = $2 WHERE id = $1', [id, foto]);
}

/** Tambah `bagian` ke tutorial yang sudah dilihat (idempoten). Mengembalikan daftar terbaru. */
async function tandaiTutorial(db, id, bagian) {
  const { rows } = await db.query(
    `UPDATE pengguna
        SET tutorial_dilihat = CASE WHEN $2 = ANY(tutorial_dilihat) THEN tutorial_dilihat
                                    ELSE array_append(tutorial_dilihat, $2) END
      WHERE id = $1
      RETURNING tutorial_dilihat`,
    [id, bagian],
  );
  return rows[0]?.tutorial_dilihat ?? [];
}

async function catatXp(db, { penggunaId, levelId = null, idKlien = null, waktu, tanggal, rincian }) {
  for (const { sumber, jumlah } of rincian) {
    await db.query(
      `INSERT INTO xp_log (pengguna_id, level_id, id_klien, sumber, jumlah, waktu, tanggal)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
      [penggunaId, levelId, idKlien, sumber, jumlah, waktu, tanggal],
    );
  }
}

/** Mengembalikan true bila bonus target hari itu baru dicatat sekarang. */
async function catatBonusTarget(db, { penggunaId, idKlien, waktu, tanggal, jumlah }) {
  const { rowCount } = await db.query(
    `INSERT INTO xp_log (pengguna_id, id_klien, sumber, jumlah, waktu, tanggal)
     VALUES ($1, $2, '${SUMBER.TARGET_HARIAN}', $3, $4, $5) ON CONFLICT DO NOTHING`,
    [penggunaId, idKlien, jumlah, waktu, tanggal],
  );
  return rowCount === 1;
}

/** XP kiriman [idKlien] (tanpa bonus target) dan XP hari yang sama sebelum kiriman itu dicatat. */
async function xpSebelumKiriman(db, penggunaId, idKlien) {
  const { rows } = await db.query(
    `WITH k AS (
       SELECT min(id) AS id, min(tanggal) AS tanggal, COALESCE(sum(jumlah), 0)::int AS jumlah
         FROM xp_log WHERE id_klien = $2 AND sumber <> '${SUMBER.TARGET_HARIAN}'
     )
     SELECT k.jumlah,
            (SELECT COALESCE(sum(x.jumlah), 0)::int FROM xp_log x
              WHERE x.pengguna_id = $1 AND x.tanggal = k.tanggal AND x.id < k.id
                AND x.sumber <> '${SUMBER.TARGET_HARIAN}') AS sebelum
       FROM k`,
    [penggunaId, idKlien],
  );
  return rows[0] ?? { jumlah: 0, sebelum: 0 };
}

/** Peti (bonus target) tanggal itu sudah dibuka. */
async function bonusTargetAda(db, penggunaId, tanggal) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM xp_log WHERE pengguna_id = $1 AND tanggal = $2 AND sumber = '${SUMBER.TARGET_HARIAN}'`,
    [penggunaId, tanggal],
  );
  return rowCount > 0;
}

async function xpKiriman(db, idKlien) {
  const { rows } = await db.query(
    'SELECT sumber, jumlah FROM xp_log WHERE id_klien = $1 ORDER BY id',
    [idKlien],
  );
  return rows;
}

/** XP hari itu, tanpa bonus target (bonus tidak ikut menghitung tercapainya target). */
async function xpTanggal(db, penggunaId, tanggal) {
  const { rows } = await db.query(
    `SELECT COALESCE(SUM(jumlah), 0)::int AS xp FROM xp_log
      WHERE pengguna_id = $1 AND tanggal = $2 AND sumber <> '${SUMBER.TARGET_HARIAN}'`,
    [penggunaId, tanggal],
  );
  return rows[0].xp;
}

async function totalXp(db, penggunaId) {
  const { rows } = await db.query(
    'SELECT COALESCE(SUM(jumlah), 0)::int AS xp FROM xp_log WHERE pengguna_id = $1',
    [penggunaId],
  );
  return rows[0].xp;
}

/** XP per tanggal dalam rentang [dari, sampai] (termasuk bonus target). */
async function xpPerTanggal(db, penggunaId, dari, sampai) {
  const { rows } = await db.query(
    `SELECT to_char(tanggal, 'YYYY-MM-DD') AS tanggal, SUM(jumlah)::int AS xp FROM xp_log
      WHERE pengguna_id = $1 AND tanggal BETWEEN $2 AND $3 GROUP BY tanggal`,
    [penggunaId, dari, sampai],
  );
  return new Map(rows.map((r) => [r.tanggal, r.xp]));
}

async function tanggalBerXp(db, penggunaId) {
  const { rows } = await db.query(
    `SELECT DISTINCT to_char(tanggal, 'YYYY-MM-DD') AS tanggal FROM xp_log
      WHERE pengguna_id = $1 AND jumlah > 0`,
    [penggunaId],
  );
  return rows.map((r) => r.tanggal);
}

async function pernahTanpaSalah(db, penggunaId) {
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM xp_log WHERE pengguna_id = $1 AND sumber = '${SUMBER.TANPA_SALAH}') AS ada`,
    [penggunaId],
  );
  return rows[0].ada;
}

/** Jumlah apel yang sudah dimakan Pyt. */
async function apelDimakan(db, penggunaId) {
  const { rows } = await db.query(
    'SELECT COALESCE(SUM(jumlah), 0)::int AS jumlah FROM makan_apel WHERE pengguna_id = $1',
    [penggunaId],
  );
  return rows[0].jumlah;
}

/** Mengembalikan true bila baru dicatat (false: id_klien sudah pernah dipakai). */
async function catatMakan(db, { penggunaId, idKlien, jumlah }) {
  const { rowCount } = await db.query(
    'INSERT INTO makan_apel (pengguna_id, id_klien, jumlah) VALUES ($1, $2, $3) ON CONFLICT (id_klien) DO NOTHING',
    [penggunaId, idKlien, jumlah],
  );
  return rowCount === 1;
}

async function makanKiriman(db, idKlien) {
  const { rows } = await db.query('SELECT pengguna_id, jumlah FROM makan_apel WHERE id_klien = $1', [idKlien]);
  return rows[0] ?? null;
}

/** Mengunci baris pengguna agar dua permintaan makan tidak memakai apel yang sama. */
async function kunciPengguna(db, penggunaId) {
  await db.query('SELECT 1 FROM pengguna WHERE id = $1 FOR UPDATE', [penggunaId]);
}

async function levelSelesai(db, penggunaId) {
  const { rows } = await db.query(
    "SELECT level_id FROM progres_level WHERE pengguna_id = $1 AND status = 'SELESAI'",
    [penggunaId],
  );
  return new Set(rows.map((r) => r.level_id));
}

async function levelPerBab(db) {
  const { rows } = await db.query('SELECT id, bab_urutan FROM level ORDER BY urutan');
  const hasil = new Map();
  for (const r of rows) hasil.set(r.bab_urutan, [...(hasil.get(r.bab_urutan) ?? []), r.id]);
  return hasil;
}

async function lencana(db, penggunaId) {
  const { rows } = await db.query('SELECT kode, waktu FROM lencana_pengguna WHERE pengguna_id = $1', [penggunaId]);
  return new Map(rows.map((r) => [r.kode, r.waktu]));
}

/** Mengembalikan kode yang baru diberikan (yang sudah dimiliki dilewati). */
async function beriLencana(db, { penggunaId, idKlien, kode }) {
  if (kode.length === 0) return [];
  const { rows } = await db.query(
    `INSERT INTO lencana_pengguna (pengguna_id, id_klien, kode)
     SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING RETURNING kode`,
    [penggunaId, idKlien, kode],
  );
  return rows.map((r) => r.kode);
}

async function lencanaKiriman(db, idKlien) {
  const { rows } = await db.query('SELECT kode FROM lencana_pengguna WHERE id_klien = $1', [idKlien]);
  return rows.map((r) => r.kode);
}

/** Akurasi seluruh jawaban latihan, atau null bila belum ada jawaban. */
async function akurasi(db, penggunaId) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE benar)::int AS benar
       FROM percobaan_soal WHERE pengguna_id = $1`,
    [penggunaId],
  );
  const { total, benar } = rows[0];
  return total === 0 ? null : Math.round((benar * 100) / total);
}

/**
 * Penguasaan per bab: soal latihan bab itu yang pernah dijawab benar, dibanding semua soal latihan
 * bab itu yang datanya sudah diimpor.
 */
async function penguasaan(db, penggunaId) {
  const { rows } = await db.query(
    `WITH soal AS (
       SELECT l.bab_urutan AS bab, s->>'id' AS soal_id
         FROM level l, jsonb_array_elements(COALESCE(l.spesifikasi->'soal', '[]'::jsonb)) s
        WHERE s->>'jenis' <> 'misi'
     ), dikuasai AS (
       SELECT DISTINCT soal_id FROM percobaan_soal WHERE pengguna_id = $1 AND benar
     )
     SELECT b.urutan AS bab, b.konsep, count(soal.soal_id)::int AS jumlah,
            count(dikuasai.soal_id)::int AS benar
       FROM bab b
       LEFT JOIN soal ON soal.bab = b.urutan
       LEFT JOIN dikuasai ON dikuasai.soal_id = soal.soal_id
      GROUP BY b.urutan, b.konsep ORDER BY b.urutan`,
    [penggunaId],
  );
  return rows;
}

module.exports = {
  pengguna,
  aturTarget,
  aturFoto,
  tandaiTutorial,
  catatXp,
  catatBonusTarget,
  bonusTargetAda,
  xpSebelumKiriman,
  xpKiriman,
  xpTanggal,
  totalXp,
  xpPerTanggal,
  tanggalBerXp,
  pernahTanpaSalah,
  apelDimakan,
  catatMakan,
  makanKiriman,
  kunciPengguna,
  levelSelesai,
  levelPerBab,
  lencana,
  beriLencana,
  lencanaKiriman,
  akurasi,
  penguasaan,
};
