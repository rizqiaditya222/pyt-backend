async function status(db, penggunaId, levelId) {
  const { rows } = await db.query(
    'SELECT status FROM progres_level WHERE pengguna_id = $1 AND level_id = $2',
    [penggunaId, levelId],
  );
  return rows[0]?.status ?? null;
}

/** Waktu selesai pertama dipertahankan bila level diulang. */
async function tandaiSelesai(db, penggunaId, levelId) {
  await db.query(
    `INSERT INTO progres_level (pengguna_id, level_id, status, selesai_pada) VALUES ($1, $2, 'SELESAI', now())
     ON CONFLICT (pengguna_id, level_id)
     DO UPDATE SET status = 'SELESAI', selesai_pada = COALESCE(progres_level.selesai_pada, now())`,
    [penggunaId, levelId],
  );
}

/** Tidak menurunkan level yang sudah SELESAI. */
async function buka(db, penggunaId, levelId) {
  await db.query(
    `INSERT INTO progres_level (pengguna_id, level_id, status) VALUES ($1, $2, 'TERBUKA')
     ON CONFLICT (pengguna_id, level_id) DO NOTHING`,
    [penggunaId, levelId],
  );
}

module.exports = { status, tandaiSelesai, buka };
