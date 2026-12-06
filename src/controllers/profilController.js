function buatProfilController(gamifikasi) {
  return {
    profil: async (req, res) => res.json(await gamifikasi.profil(req.pengguna.id)),
    aturTarget: async (req, res) => res.json(await gamifikasi.aturTarget(req.pengguna.id, req.body.targetHarian)),
    aturFoto: async (req, res) => res.json(await gamifikasi.aturFoto(req.pengguna.id, req.body.fotoProfil)),
    tandaiTutorial: async (req, res) => res.json(await gamifikasi.tandaiTutorial(req.pengguna.id, req.body.bagian)),
    bukaPeti: async (req, res) => res.json(await gamifikasi.bukaPeti(req.pengguna.id)),
    beriMakan: async (req, res) => res.json(await gamifikasi.beriMakan(req.pengguna.id, req.body)),
    lencana: async (req, res) => res.json(await gamifikasi.lencana(req.pengguna.id)),
  };
}

module.exports = { buatProfilController };
