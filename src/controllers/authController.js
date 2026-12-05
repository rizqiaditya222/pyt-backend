function buatAuthController(authService) {
  return {
    masuk: async (req, res) => res.json(await authService.masukEmail(req.body)),
    daftar: async (req, res) => res.status(201).json(await authService.daftar(req.body)),
    lupaSandi: async (req, res) => {
      await authService.lupaSandi(req.body);
      res.status(202).json({});
    },
    aturUlangSandi: async (req, res) => res.json(await authService.aturUlangSandi(req.body)),
    google: async (req, res) => res.json(await authService.masukGoogle(req.body)),
    refresh: async (req, res) => res.json(await authService.refresh(req.body)),
    keluar: async (req, res) => {
      await authService.keluar(req.pengguna.id, req.body);
      res.status(204).end();
    },
  };
}

module.exports = { buatAuthController };
