const { Router } = require('express');
const skema = require('../skema');
const { validasi } = require('../middleware/validasi');

function ruteProfil({ controller, wajibMasuk }) {
  const router = Router();
  router.use(wajibMasuk);
  router.get('/', controller.profil);
  router.post('/peti', controller.bukaPeti);
  router.post('/makan', validasi(skema.makanApel), controller.beriMakan);
  router.put('/target', validasi(skema.targetHarian, skema.galatTargetHarian), controller.aturTarget);
  router.put('/foto', validasi(skema.fotoProfil, skema.galatFotoProfil), controller.aturFoto);
  router.put('/tutorial', validasi(skema.tutorial, skema.galatTutorial), controller.tandaiTutorial);
  return router;
}

function ruteLencana({ controller, wajibMasuk }) {
  const router = Router();
  router.get('/', wajibMasuk, controller.lencana);
  return router;
}

module.exports = { ruteProfil, ruteLencana };
