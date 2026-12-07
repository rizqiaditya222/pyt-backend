const express = require('express');
const bawaan = require('./config');
const kesehatan = require('./routes/kesehatan');
const { ruteAuth } = require('./routes/auth');
const { rutePeta, ruteLevel } = require('./routes/level');
const { ruteProfil, ruteLencana } = require('./routes/profil');
const { ruteLatihan } = require('./routes/latihan');
const { ruteLog } = require('./routes/log');
const { tidakDitemukan, penanganGalat } = require('./middleware/galat');
const { wajibMasuk } = require('./middleware/auth');
const { buatTokenService } = require('./services/tokenService');
const { buatAuthService } = require('./services/authService');
const { buatLevelService } = require('./services/levelService');
const { buatHasilService } = require('./services/hasilService');
const { buatGamifikasiService } = require('./services/gamifikasiService');
const { buatLatihanService } = require('./services/latihanService');
const { buatVerifikasiGoogle } = require('./services/googleVerifier');
const { buatPengirimEmail } = require('./services/pengirimEmail');
const { buatAuthController } = require('./controllers/authController');
const { buatLevelController } = require('./controllers/levelController');
const { buatProfilController } = require('./controllers/profilController');
const { buatLatihanController } = require('./controllers/latihanController');
const { buatLogController } = require('./controllers/logController');

/**
 * Membuat aplikasi Express tanpa menyalakan server, agar bisa diuji dengan Supertest.
 * Lapisan: routes -> controllers -> services -> repositories (docs/02).
 * `db` adalah pg.Pool. Tanpa db hanya /kesehatan yang aktif. `jam` menimpa waktu server di test
 * (hari untuk streak dan target harian).
 */
function buatApp({ db, config: timpa = {}, verifikasiGoogle, kirimEmail, jam } = {}) {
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
      kirimEmail: kirimEmail === undefined ? buatPengirimEmail(config) : kirimEmail,
    });
    const gamifikasi = buatGamifikasiService({ db, jam });
    const levelController = buatLevelController({
      levelService: buatLevelService({ db }),
      hasilService: buatHasilService({ db, gamifikasi }),
    });
    const profilController = buatProfilController(gamifikasi);
    const masuk = wajibMasuk(tokenService);

    app.use('/auth', ruteAuth({ config, controller: buatAuthController(authService), wajibMasuk: masuk }));
    app.use('/peta', rutePeta({ controller: levelController, wajibMasuk: masuk }));
    app.use('/level', ruteLevel({ controller: levelController, wajibMasuk: masuk }));
    app.use('/profil', ruteProfil({ controller: profilController, wajibMasuk: masuk }));
    app.use('/lencana', ruteLencana({ controller: profilController, wajibMasuk: masuk }));
    app.use('/log', ruteLog({ controller: buatLogController({ db }), wajibMasuk: masuk }));
    app.use('/', ruteLatihan({
      controller: buatLatihanController(buatLatihanService({ db, gamifikasi })),
      wajibMasuk: masuk,
    }));
  }

  app.use(tidakDitemukan);
  app.use(penanganGalat);
  return app;
}

module.exports = { buatApp };
