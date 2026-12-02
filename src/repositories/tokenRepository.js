async function simpan(db, { id, penggunaId, tokenHash, kedaluwarsa }) {
  await db.query(
    'INSERT INTO token_refresh (id, pengguna_id, token_hash, kedaluwarsa) VALUES ($1, $2, $3, $4)',
    [id, penggunaId, tokenHash, kedaluwarsa],
  );
}

/** Mengunci baris agar dua refresh bersamaan tidak sama-sama lolos. */
async function cariUntukDiubah(db, id) {
  const { rows } = await db.query('SELECT * FROM token_refresh WHERE id = $1 FOR UPDATE', [id]);
  return rows[0] ?? null;
}

async function cabut(db, id) {
  await db.query('UPDATE token_refresh SET dicabut = true WHERE id = $1', [id]);
}

async function cabutSemua(db, penggunaId) {
  await db.query('UPDATE token_refresh SET dicabut = true WHERE pengguna_id = $1 AND NOT dicabut', [penggunaId]);
}

module.exports = { simpan, cariUntukDiubah, cabut, cabutSemua };
