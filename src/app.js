const express = require('express');
const kesehatan = require('./routes/kesehatan');
const { tidakDitemukan, penanganGalat } = require('./middleware/galat');

/**
 * Membuat aplikasi Express tanpa menyalakan server, agar bisa diuji dengan Supertest.
 * Lapisan: routes -> controllers -> services -> repositories (docs/02).
 */
function buatApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use('/kesehatan', kesehatan);

  app.use(tidakDitemukan);
  app.use(penanganGalat);
  return app;
}

module.exports = { buatApp };
