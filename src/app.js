const express = require('express');
const bawaan = require('./config');
const kesehatan = require('./routes/kesehatan');
const { ruteAuth } = require('./routes/auth');
const { rutePeta, ruteLevel } = require('./routes/level');
const { tidakDitemukan, penanganGalat } = require('./middleware/galat');
const { wajibMasuk } = require('./middleware/auth');
const { buatTokenService } = require('./services/tokenService');
const { buatAuthService } = require('./services/authService');
const { buatLevelService } = require('./services/levelService');
const { buatHasilService } = require('./services/hasilService');
const { buatVerifikasiGoogle } = require('./services/googleVerifier');
const { buatAuthController } = require('./controllers/authController');
const { buatLevelController } = require('./controllers/levelController');

/**
 * Membuat aplikasi Express tanpa menyalakan server, agar bisa diuji dengan Supertest.
 * Lapisan: routes -> controllers -> services -> repositories (docs/02).
 * `db` adalah pg.Pool. Tanpa db hanya /kesehatan yang aktif.
 */
function buatApp({ db, config: timpa = {}, verifikasiGoogle } = {}) {
  const config = { ...bawaan, ...timpa };
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(express.json({ limit: '1mb' }));

  app.use('/kesehatan', kesehatan);

  if (db) {
    if (!config.jwtSecret || !config.jwtRefreshSecret) {
      throw new Error('JWT_SECRET dan JWT_REFRESH_SECRET wajib diisi.');
    }
    const tokenService = buatTokenService(config);
    const authService = buatAuthService({
      db,
      config,
      tokenService,
      verifikasiGoogle: verifikasiGoogle ?? buatVerifikasiGoogle(config.googleClientId),
    });
    const levelController = buatLevelController({
      levelService: buatLevelService({ db }),
      hasilService: buatHasilService({ db }),
    });
    const masuk = wajibMasuk(tokenService);

    app.use('/auth', ruteAuth({ config, controller: buatAuthController(authService), wajibMasuk: masuk }));
    app.use('/peta', rutePeta({ controller: levelController, wajibMasuk: masuk }));
    app.use('/level', ruteLevel({ controller: levelController, wajibMasuk: masuk }));
  }

  app.use(tidakDitemukan);
  app.use(penanganGalat);
  return app;
}

module.exports = { buatApp };
