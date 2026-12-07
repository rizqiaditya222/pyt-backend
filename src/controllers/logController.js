const logRepository = require('../repositories/logRepository');

function buatLogController({ db }) {
  return {
    /** Satu permintaan = satu batch. Mengembalikan jumlah diterima dan duplikat. */
    kirim: async (req, res) => {
      const { kejadian } = req.body;
      const diterima = await logRepository.simpanBatch(db, req.pengguna.id, kejadian);
      res.json({ diterima, duplikat: kejadian.length - diterima });
    },
  };
}

module.exports = { buatLogController };
