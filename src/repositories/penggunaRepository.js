async function cariDenganEmail(db, email) {
  const { rows } = await db.query('SELECT * FROM pengguna WHERE email = $1', [email]);
  return rows[0] ?? null;
}

async function cariDenganGoogleSub(db, sub) {
  const { rows } = await db.query('SELECT * FROM pengguna WHERE google_sub = $1', [sub]);
  return rows[0] ?? null;
}

/** Mengembalikan null bila email sudah dipakai (dibuat bersamaan oleh permintaan lain). */
async function buat(db, { email, kataSandiHash = null, googleSub = null }) {
  const { rows } = await db.query(
    `INSERT INTO pengguna (email, kata_sandi_hash, google_sub) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    [email, kataSandiHash, googleSub],
  );
  return rows[0] ?? null;
}

async function tautkanGoogle(db, id, sub) {
  const { rows } = await db.query('UPDATE pengguna SET google_sub = $2 WHERE id = $1 RETURNING *', [id, sub]);
  return rows[0];
}

async function aturZona(db, id, zona) {
  await db.query('UPDATE pengguna SET zona_waktu = $2 WHERE id = $1', [id, zona]);
}

module.exports = { cariDenganEmail, cariDenganGoogleSub, buat, tautkanGoogle, aturZona };
