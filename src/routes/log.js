const { Router } = require('express');
const skema = require('../skema');
const { validasi } = require('../middleware/validasi');

/** Log aktivitas uji pengguna. Wajib masuk. */
function ruteLog({ controller, wajibMasuk }) {
  const router = Router();
  router.post('/', wajibMasuk, validasi(skema.logBatch, skema.galatLog), controller.kirim);
  return router;
}

module.exports = { ruteLog };
