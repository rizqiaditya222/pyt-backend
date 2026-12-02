const { Pool } = require('pg');

/**
 * Membuat pool PostgreSQL. `skema` dipakai test agar setiap berkas test punya skema sendiri.
 */
function buatPool(url, { skema } = {}) {
  if (!url) throw new Error('DATABASE_URL belum diisi.');
  const opsi = { connectionString: url, max: 10 };
  if (skema) opsi.options = `-c search_path=${skema}`;
  return new Pool(opsi);
}

/** Menjalankan fn(client) dalam satu transaksi. */
async function transaksi(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const hasil = await fn(client);
    await client.query('COMMIT');
    return hasil;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { buatPool, transaksi };
