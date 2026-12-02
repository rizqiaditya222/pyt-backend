function buatAuthController(authService) {
  return {
    masuk: async (req, res) => res.json(await authService.masukEmail(req.body)),
    google: async (req, res) => res.json(await authService.masukGoogle(req.body)),
    refresh: async (req, res) => res.json(await authService.refresh(req.body)),
    keluar: async (req, res) => {
      await authService.keluar(req.pengguna.id, req.body);
      res.status(204).end();
    },
  };
}

module.exports = { buatAuthController };
