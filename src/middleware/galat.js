/**
 * Galat aplikasi dengan kode dan pesan yang aman ditampilkan ke pengguna (docs/06).
 */
class GalatApi extends Error {
  constructor(status, kode, pesan) {
    super(pesan);
    this.status = status;
    this.kode = kode;
  }
}

function tidakDitemukan(req, res, next) {
  next(new GalatApi(404, 'TIDAK_DITEMUKAN', 'Alamat yang kamu cari tidak ada.'));
}

// eslint-disable-next-line no-unused-vars
function penanganGalat(err, req, res, next) {
  if (err instanceof GalatApi) {
    return res.status(err.status).json({ galat: { kode: err.kode, pesan: err.message } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ galat: { kode: 'PERMINTAAN_TIDAK_VALID', pesan: 'Data yang dikirim tidak bisa dibaca.' } });
  }
  console.error(err);
  return res.status(500).json({ galat: { kode: 'GALAT_SERVER', pesan: 'Ada masalah di server. Coba lagi nanti.' } });
}

module.exports = { GalatApi, tidakDitemukan, penanganGalat };
