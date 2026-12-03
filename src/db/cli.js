// Dipakai oleh npm run migrate dan npm run seed.
const config = require('../config');
const { buatPool } = require('./pool');
const { migrasi } = require('./migrasi');
const { seed } = require('./seed');

async function utama(perintah) {
  const pool = buatPool(config.databaseUrl);
  try {
    await migrasi(pool, { log: console.log });
    if (perintah === 'seed') {
      const ringkas = await seed(pool, config.dataDir);
      for (const l of ringkas) {
        console.log(`${l.id}: ${l.puzzle} puzzle, ${l.soal} soal, ${l.susunan} susunan, ${l.jejak} jejak, versi ${l.versi}`);
      }
      console.log(`${ringkas.length} level diimpor dari ${config.dataDir}`);
    }
  } finally {
    await pool.end();
  }
}

utama(process.argv[2]).catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
