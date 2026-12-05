const { Router } = require('express');
const skema = require('../skema');
const { validasi } = require('../middleware/validasi');
const { batasLajuAuth } = require('../middleware/batasLaju');

function ruteAuth({ config, controller, wajibMasuk }) {
  const router = Router();
  router.use(batasLajuAuth(config));
  router.post('/masuk', validasi(skema.masukEmail, skema.galatMasukEmail), controller.masuk);
  router.post('/daftar', validasi(skema.daftar, skema.galatDaftar), controller.daftar);
  router.post('/lupa-sandi', validasi(skema.lupaSandi, skema.galatMasukEmail), controller.lupaSandi);
  router.post('/atur-ulang-sandi', validasi(skema.aturUlangSandi, skema.galatAturUlangSandi), controller.aturUlangSandi);
  router.post('/google', validasi(skema.masukGoogle), controller.google);
  router.post('/refresh', validasi(skema.tokenRefresh), controller.refresh);
  router.post('/keluar', wajibMasuk, validasi(skema.tokenRefresh), controller.keluar);
  return router;
}

module.exports = { ruteAuth };
