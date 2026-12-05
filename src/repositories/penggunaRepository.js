async function cariDenganEmail(db, email) {
  const { rows } = await db.query('SELECT * FROM pengguna WHERE email = $1', [email]);
  return rows[0] ?? null;
}

async function cariDenganGoogleSub(db, sub) {
  const { rows } = await db.query('SELECT * FROM pengguna WHERE google_sub = $1', [sub]);
  return rows[0] ?? null;
}

/** Mengembalikan null bila email sudah dipakai (dibuat bersamaan oleh permintaan lain). */
async function buat(db, { email, kataSandiHash = null, googleSub = null, nama = null }) {
  const { rows } = await db.query(
    `INSERT INTO pengguna (email, kata_sandi_hash, google_sub, nama) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    [email, kataSandiHash, googleSub, nama],
  );
  return rows[0] ?? null;
}

/** Nama dari Google hanya mengisi nama yang masih kosong. */
async function tautkanGoogle(db, id, sub, nama = null) {
  const { rows } = await db.query(
    'UPDATE pengguna SET google_sub = $2, nama = COALESCE(nama, $3) WHERE id = $1 RETURNING *',
    [id, sub, nama],
  );
  return rows[0];
}

async function aturSandi(db, id, kataSandiHash) {
  await db.query('UPDATE pengguna SET kata_sandi_hash = $2 WHERE id = $1', [id, kataSandiHash]);
}

async function aturZona(db, id, zona) {
  await db.query('UPDATE pengguna SET zona_waktu = $2 WHERE id = $1', [id, zona]);
}

module.exports = { cariDenganEmail, cariDenganGoogleSub, buat, tautkanGoogle, aturSandi, aturZona };
