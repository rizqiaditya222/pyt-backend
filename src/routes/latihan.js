const { Router } = require('express');
const skema = require('../skema');
const { validasi } = require('../middleware/validasi');

/** Review, Tantangan Harian, Kamus (M12) dan Peringkat (M13). Semua wajib masuk. */
function ruteLatihan({ controller, wajibMasuk }) {
  const router = Router();
  // wajibMasuk per rute, bukan router.use: router ini dipasang di '/', jadi rute lain tetap 404.
  router.get('/review', wajibMasuk, controller.review);
  router.post('/review/hasil', wajibMasuk, validasi(skema.hasilReview), controller.kirimReview);
  router.get('/tantangan', wajibMasuk, controller.tantangan);
  router.post('/tantangan/hasil', wajibMasuk, validasi(skema.hasilTantangan), controller.kirimTantangan);
  router.get('/kamus', wajibMasuk, controller.kamus);
  router.get('/peringkat', wajibMasuk, controller.peringkat);
  return router;
}

module.exports = { ruteLatihan };
