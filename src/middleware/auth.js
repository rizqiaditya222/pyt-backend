const { tokenTidakValid } = require('../services/tokenService');

/** Membaca `Authorization: Bearer <token akses>` dan mengisi req.pengguna. */
function wajibMasuk(tokenService) {
  return function (req, res, next) {
    const [skema, token] = (req.get('authorization') || '').split(' ');
    if (skema !== 'Bearer' || !token) return next(tokenTidakValid());
    try {
      req.pengguna = tokenService.periksaAkses(token);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = { wajibMasuk };
