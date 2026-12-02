function buatLevelController({ levelService, hasilService }) {
  return {
    peta: async (req, res) => res.json(await levelService.peta(req.pengguna.id)),
    spesifikasi: async (req, res) => res.json(await levelService.spesifikasi(req.params.id)),
    jejak: async (req, res) => {
      const { isi, versi } = await levelService.jejak(req.params.id);
      // Versi = hash berkas jejak, agar aplikasi bisa memakai cache (If-None-Match).
      res.set('ETag', `"${versi}"`);
      if (req.fresh) return res.status(304).end();
      return res.json(isi);
    },
    hasil: async (req, res) => res.json(await hasilService.kirim(req.pengguna.id, req.params.id, req.body)),
  };
}

module.exports = { buatLevelController };
