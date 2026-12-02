const { GalatApi } = require('./galat');

/**
 * Memvalidasi req.body dengan skema zod dan menggantinya dengan hasil parse.
 * `kodeGalat` memetakan nama bidang ke {kode, pesan} khusus. Selain itu PERMINTAAN_TIDAK_VALID.
 */
function validasi(skema, kodeGalat = {}) {
  return function (req, res, next) {
    const hasil = skema.safeParse(req.body ?? {});
    if (hasil.success) {
      req.body = hasil.data;
      return next();
    }
    const bidang = hasil.error.issues[0]?.path[0];
    const khusus = kodeGalat[bidang];
    if (khusus) return next(new GalatApi(400, khusus.kode, khusus.pesan));
    return next(new GalatApi(400, 'PERMINTAAN_TIDAK_VALID', 'Data yang dikirim belum lengkap atau tidak sesuai.'));
  };
}

module.exports = { validasi };
