const { rateLimit } = require('express-rate-limit');
const { GalatApi } = require('./galat');

/** Batas laju untuk /auth/* (docs/06). Penyimpanan di memori, satu per instance aplikasi. */
function batasLajuAuth(config) {
  return rateLimit({
    windowMs: config.jendelaLajuAuthMs,
    limit: config.batasLajuAuth,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new GalatApi(429, 'TERLALU_SERING', 'Terlalu banyak percobaan. Tunggu sebentar, lalu coba lagi.')),
  });
}

module.exports = { batasLajuAuth };
