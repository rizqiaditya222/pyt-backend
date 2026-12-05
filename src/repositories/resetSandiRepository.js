/** Kode reset sandi (migrasi 005). Kode baru menonaktifkan kode lama yang belum dipakai. */
async function buat(db, { penggunaId, kodeHash, kedaluwarsa }) {
  await db.query('UPDATE reset_sandi SET dipakai = true WHERE pengguna_id = $1 AND NOT dipakai', [penggunaId]);
  await db.query(
    'INSERT INTO reset_sandi (pengguna_id, kode_hash, kedaluwarsa) VALUES ($1, $2, $3)',
    [penggunaId, kodeHash, kedaluwarsa],
  );
}

/** Waktu kode terakhir dibuat untuk pengguna ini (untuk jeda kirim ulang), atau null. */
async function terakhirDibuat(db, penggunaId) {
  const { rows } = await db.query(
    'SELECT dibuat_pada FROM reset_sandi WHERE pengguna_id = $1 ORDER BY dibuat_pada DESC LIMIT 1',
    [penggunaId],
  );
  return rows[0]?.dibuat_pada ?? null;
}

/** Kode aktif terbaru, dikunci untuk diubah dalam transaksi. */
async function aktifUntukDiubah(db, penggunaId) {
  const { rows } = await db.query(
    `SELECT * FROM reset_sandi WHERE pengguna_id = $1 AND NOT dipakai
      ORDER BY dibuat_pada DESC LIMIT 1 FOR UPDATE`,
    [penggunaId],
  );
  return rows[0] ?? null;
}

async function tambahPercobaan(db, id) {
  await db.query('UPDATE reset_sandi SET percobaan = percobaan + 1 WHERE id = $1', [id]);
}

async function tandaiDipakai(db, id) {
  await db.query('UPDATE reset_sandi SET dipakai = true WHERE id = $1', [id]);
}

module.exports = { buat, terakhirDibuat, aktifUntukDiubah, tambahPercobaan, tandaiDipakai };
