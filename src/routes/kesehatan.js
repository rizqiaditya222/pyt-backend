const { Router } = require('express');
const { cekKesehatan } = require('../controllers/kesehatanController');

const router = Router();
router.get('/', cekKesehatan);

module.exports = router;
