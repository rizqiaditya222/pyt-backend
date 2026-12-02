const { Client } = require('pg');

require('dotenv').config({ quiet: true });

/** Memastikan basis data uji bisa dihubungi sebelum test dijalankan. */
module.exports = async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL belum diisi di .env (lihat .env.example).');
  }
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(
      `Basis data uji tidak bisa dihubungi (${err.message}). Untuk PostgreSQL di pyt-server, buka tunnel: ` +
        'ssh -N -L 5433:127.0.0.1:5433 pyt-server',
    );
  } finally {
    await client.end().catch(() => {});
  }
};
