const skema = require('../skema');
const { GalatApi } = require('../middleware/galat');

function buatLatihanController(latihan) {
  return {
    review: async (req, res) => {
      const saring = skema.saringReview.safeParse(req.query);
      if (!saring.success) throw new GalatApi(400, 'PERMINTAAN_TIDAK_VALID', 'Saringan review tidak sesuai.');
      res.json(await latihan.review(req.pengguna.id, saring.data));
    },
    kirimReview: async (req, res) => res.json(await latihan.kirimReview(req.pengguna.id, req.body)),
    tantangan: async (req, res) => res.json(await latihan.tantangan(req.pengguna.id)),
    kirimTantangan: async (req, res) => res.json(await latihan.kirimTantangan(req.pengguna.id, req.body)),
    kamus: async (req, res) => res.json(await latihan.kamus(req.pengguna.id)),
    peringkat: async (req, res) => res.json(await latihan.peringkat(req.pengguna.id)),
  };
}

module.exports = { buatLatihanController };
