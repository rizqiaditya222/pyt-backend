const zlib = require('node:zlib');

function buatLevelController({ levelService, hasilService }) {
  // Jejak L09–L12 berukuran megabita (K22): dikompres gzip sekali per versi, disimpan di memori.
  const gzipPerLevel = new Map();

  function gzipJejak(id, versi, isi) {
    const ada = gzipPerLevel.get(id);
    if (ada?.versi === versi) return ada.isi;
    const baru = zlib.gzipSync(JSON.stringify(isi));
    gzipPerLevel.set(id, { versi, isi: baru });
    return baru;
  }

  return {
    peta: async (req, res) => res.json(await levelService.peta(req.pengguna.id)),
    spesifikasi: async (req, res) => res.json(await levelService.spesifikasi(req.params.id)),
    jejak: async (req, res) => {
      const { isi, versi } = await levelService.jejak(req.params.id);
      // Versi = hash berkas jejak, agar aplikasi bisa memakai cache (If-None-Match).
      res.set('ETag', `"${versi}"`);
      res.vary('Accept-Encoding');
      if (req.fresh) return res.status(304).end();
      if (req.acceptsEncodings('gzip', 'identity') === 'gzip') {
        res.set('Content-Encoding', 'gzip');
        return res.type('json').send(gzipJejak(req.params.id, versi, isi));
      }
      return res.json(isi);
    },
    hasil: async (req, res) => res.json(await hasilService.kirim(req.pengguna.id, req.params.id, req.body)),
  };
}

module.exports = { buatLevelController };
