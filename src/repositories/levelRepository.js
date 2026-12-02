async function semuaBab(db) {
  const { rows } = await db.query('SELECT urutan, judul, konsep FROM bab ORDER BY urutan');
  return rows;
}

/** Semua level dengan status pengguna (null bila belum ada baris progres). */
async function semuaLevelDenganProgres(db, penggunaId) {
  const { rows } = await db.query(
    `SELECT l.id, l.bab_urutan, l.urutan, l.judul,
            (l.spesifikasi IS NOT NULL AND j.level_id IS NOT NULL) AS tersedia,
            p.status
       FROM level l
       LEFT JOIN jejak_level j ON j.level_id = l.id
       LEFT JOIN progres_level p ON p.level_id = l.id AND p.pengguna_id = $1
      ORDER BY l.urutan`,
    [penggunaId],
  );
  return rows;
}

async function cari(db, id) {
  const { rows } = await db.query('SELECT id, urutan, spesifikasi FROM level WHERE id = $1', [id]);
  return rows[0] ?? null;
}

async function jejak(db, levelId) {
  const { rows } = await db.query('SELECT isi, versi FROM jejak_level WHERE level_id = $1', [levelId]);
  return rows[0] ?? null;
}

async function setelah(db, urutan) {
  const { rows } = await db.query('SELECT id FROM level WHERE urutan > $1 ORDER BY urutan LIMIT 1', [urutan]);
  return rows[0] ?? null;
}

module.exports = { semuaBab, semuaLevelDenganProgres, cari, jejak, setelah };
