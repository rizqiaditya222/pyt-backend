const { Router } = require('express');
const skema = require('../skema');
const { validasi } = require('../middleware/validasi');

function rutePeta({ controller, wajibMasuk }) {
  const router = Router();
  router.get('/', wajibMasuk, controller.peta);
  return router;
}

function ruteLevel({ controller, wajibMasuk }) {
  const router = Router();
  router.use(wajibMasuk);
  router.get('/:id', controller.spesifikasi);
  router.get('/:id/jejak', controller.jejak);
  router.post('/:id/hasil', validasi(skema.hasil), controller.hasil);
  return router;
}

module.exports = { rutePeta, ruteLevel };
