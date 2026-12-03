const bcrypt = require('bcrypt');
const { transaksi } = require('../db/pool');
const { GalatApi } = require('../middleware/galat');
const penggunaRepository = require('../repositories/penggunaRepository');
const tokenRepository = require('../repositories/tokenRepository');
const { tokenTidakValid } = require('./tokenService');
const { zonaSah } = require('../aturan/hari');

function bentukPengguna(baris, baru) {
  return { id: baris.id, email: baris.email, baru };
}

function buatAuthService({ db, config, tokenService, verifikasiGoogle }) {
  async function berhasilMasuk(pengguna, baru) {
    const token = await tokenService.buatPasangan(db, pengguna.id);
    return { ...token, pengguna: bentukPengguna(pengguna, baru) };
  }

  /** Email belum terdaftar langsung dibuatkan akun (docs/06). */
  async function masukEmail({ email, kataSandi }) {
    let pengguna = await penggunaRepository.cariDenganEmail(db, email);
    if (!pengguna) {
      const hash = await bcrypt.hash(kataSandi, config.bcryptCost);
      const baru = await penggunaRepository.buat(db, { email, kataSandiHash: hash });
      if (baru) return berhasilMasuk(baru, true);
      // Akun yang sama baru saja dibuat oleh permintaan lain: periksa sandinya seperti biasa.
      pengguna = await penggunaRepository.cariDenganEmail(db, email);
    }
    if (!pengguna.kata_sandi_hash) {
      throw new GalatApi(401, 'MASUK_DENGAN_GOOGLE', 'Akun ini dibuat dengan Google. Masuk dengan Google, ya.');
    }
    if (!(await bcrypt.compare(kataSandi, pengguna.kata_sandi_hash))) {
      throw new GalatApi(401, 'SANDI_SALAH', 'Kata sandi salah. Coba lagi.');
    }
    return berhasilMasuk(pengguna, false);
  }

  async function masukGoogle({ idToken }) {
    let isi;
    try {
      isi = await verifikasiGoogle(idToken);
    } catch (err) {
      if (err instanceof GalatApi) throw err;
      isi = null;
    }
    if (!isi?.sub || !isi.email || isi.email_verified !== true) {
      throw new GalatApi(401, 'TOKEN_GOOGLE_TIDAK_VALID', 'Masuk dengan Google gagal. Coba lagi.');
    }
    const email = isi.email.trim().toLowerCase();

    const lama = await penggunaRepository.cariDenganGoogleSub(db, isi.sub);
    if (lama) return berhasilMasuk(lama, false);

    const denganEmail = await penggunaRepository.cariDenganEmail(db, email);
    if (denganEmail) {
      // Email sudah terverifikasi Google, jadi akun email yang sama ditautkan.
      if (denganEmail.google_sub && denganEmail.google_sub !== isi.sub) {
        throw new GalatApi(409, 'AKUN_BENTROK', 'Email ini sudah terhubung dengan akun Google lain.');
      }
      return berhasilMasuk(await penggunaRepository.tautkanGoogle(db, denganEmail.id, isi.sub), false);
    }

    const baru = await penggunaRepository.buat(db, { email, googleSub: isi.sub });
    if (!baru) return masukGoogle({ idToken });
    return berhasilMasuk(baru, true);
  }

  /**
   * Rotasi: token lama dicabut dan diganti pasangan baru. Token yang sudah dicabut tapi
   * dipakai lagi dianggap bocor, jadi semua sesi pengguna itu dicabut.
   */
  async function refresh({ tokenRefresh }) {
    const { penggunaId, id } = tokenService.bacaRefresh(tokenRefresh);
    const hasil = await transaksi(db, async (client) => {
      const baris = await tokenRepository.cariUntukDiubah(client, id);
      if (!baris || baris.pengguna_id !== penggunaId || baris.token_hash !== tokenService.hashToken(tokenRefresh)) {
        return { galat: true };
      }
      if (baris.dicabut) {
        await tokenRepository.cabutSemua(client, penggunaId);
        return { galat: true };
      }
      await tokenRepository.cabut(client, id);
      return { token: await tokenService.buatPasangan(client, penggunaId) };
    });
    if (hasil.galat) throw tokenTidakValid();
    return hasil.token;
  }

  async function keluar(penggunaId, { tokenRefresh }) {
    const isi = tokenService.bacaRefresh(tokenRefresh, { abaikanKedaluwarsa: true });
    if (isi.penggunaId !== penggunaId) throw tokenTidakValid();
    await tokenRepository.cabut(db, isi.id);
  }

  /** Zona waktu perangkat (K16) disimpan setiap kali masuk. Zona yang tidak dikenal diabaikan. */
  async function simpanZona(hasil, zonaWaktu) {
    if (zonaSah(zonaWaktu)) await penggunaRepository.aturZona(db, hasil.pengguna.id, zonaWaktu);
    return hasil;
  }

  return {
    masukEmail: async (isi) => simpanZona(await masukEmail(isi), isi.zonaWaktu),
    masukGoogle: async (isi) => simpanZona(await masukGoogle(isi), isi.zonaWaktu),
    refresh,
    keluar,
  };
}

module.exports = { buatAuthService };
