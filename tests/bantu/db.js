const crypto = require('node:crypto');
const path = require('node:path');
const { buatApp } = require('../../src/app');
const { buatPool } = require('../../src/db/pool');
const { migrasi } = require('../../src/db/migrasi');
const { seed } = require('../../src/db/seed');

require('dotenv').config({ quiet: true });

const DATA_DIR = path.resolve(__dirname, '..', '..', '..', 'data');

const CONFIG_UJI = {
  jwtSecret: 'rahasia-akses-uji',
  jwtRefreshSecret: 'rahasia-refresh-uji',
  bcryptCost: 4,
  batasLajuAuth: 1000,
};

/**
 * Setiap berkas test memakai skema sendiri di TEST_DATABASE_URL: dimigrasi, di-seed dengan
 * data asli (data/spec + data/generated), lalu dihapus di akhir.
 */
async function siapkanDb({ denganSeed = true } = {}) {
  const skema = `uji_${crypto.randomBytes(6).toString('hex')}`;
  const admin = buatPool(process.env.TEST_DATABASE_URL);
  await admin.query(`CREATE SCHEMA ${skema}`);
  const db = buatPool(process.env.TEST_DATABASE_URL, { skema });
  await migrasi(db);
  if (denganSeed) await seed(db, DATA_DIR);

  async function bersihkan() {
    await db.end();
    await admin.query(`DROP SCHEMA ${skema} CASCADE`);
    await admin.end();
  }
  return { db, skema, bersihkan };
}

function buatAppUji(db, { config = {}, verifikasiGoogle, kirimEmail = null, jam } = {}) {
  return buatApp({ db, config: { ...CONFIG_UJI, ...config }, verifikasiGoogle, kirimEmail, jam });
}

module.exports = { siapkanDb, buatAppUji, DATA_DIR, CONFIG_UJI };
