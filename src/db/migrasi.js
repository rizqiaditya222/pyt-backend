const fs = require('node:fs');
const path = require('node:path');
const { transaksi } = require('./pool');

const FOLDER = path.resolve(__dirname, '..', '..', 'migrations');

/**
 * Menjalankan berkas SQL di migrations/ yang belum tercatat, berurutan menurut nama.
 * Setiap berkas berjalan dalam transaksinya sendiri.
 */
async function migrasi(pool, { log = () => {} } = {}) {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS migrasi (nama text PRIMARY KEY, dijalankan_pada timestamptz NOT NULL DEFAULT now())',
  );
  const { rows } = await pool.query('SELECT nama FROM migrasi');
  const sudah = new Set(rows.map((r) => r.nama));
  const berkas = fs.readdirSync(FOLDER).filter((f) => f.endsWith('.sql')).sort();
  const dijalankan = [];
  for (const nama of berkas) {
    if (sudah.has(nama)) continue;
    const sql = fs.readFileSync(path.join(FOLDER, nama), 'utf8');
    await transaksi(pool, async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO migrasi (nama) VALUES ($1)', [nama]);
    });
    log(`migrasi ${nama}`);
    dijalankan.push(nama);
  }
  return dijalankan;
}

module.exports = { migrasi };
