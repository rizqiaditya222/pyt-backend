const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const { transaksi } = require('../db/pool');
const { GalatApi } = require('../middleware/galat');
const penggunaRepository = require('../repositories/penggunaRepository');
const tokenRepository = require('../repositories/tokenRepository');
const resetSandiRepository = require('../repositories/resetSandiRepository');
const { tokenTidakValid } = require('./tokenService');
const { zonaSah } = require('../aturan/hari');

function bentukPengguna(baris, baru) {
  return { id: baris.id, email: baris.email, nama: baris.nama ?? null, baru };
}

/** Nama dari profil Google, dipotong ke batas nama tampilan. */
function namaGoogle(isi) {
  const nama = typeof isi.name === 'string' ? isi.name.trim().slice(0, 40) : '';
  return nama || null;
}

const hashKode = (penggunaId, kode) => crypto.createHash('sha256').update(`${penggunaId}:${kode}`).digest('hex');

function kodeSalah() {
  return new GalatApi(400, 'KODE_SALAH', 'Kodenya belum cocok. Cek lagi email dari Pyt, ya.');
}

function buatAuthService({ db, config, tokenService, verifikasiGoogle, kirimEmail }) {
  async function berhasilMasuk(pengguna, baru) {
    const token = await tokenService.buatPasangan(db, pengguna.id);
    return { ...token, pengguna: bentukPengguna(pengguna, baru) };
  }

  /** Akun dibuat lewat POST /auth/daftar. Email yang belum terdaftar tidak lagi dibuatkan akun. */
  async function masukEmail({ email, kataSandi }) {
    const pengguna = await penggunaRepository.cariDenganEmail(db, email);
    if (!pengguna) {
      throw new GalatApi(401, 'AKUN_TIDAK_ADA', 'Email ini belum terdaftar. Daftar dulu, ya.');
    }
    if (!pengguna.kata_sandi_hash) {
      throw new GalatApi(401, 'MASUK_DENGAN_GOOGLE', 'Akun ini dibuat dengan Google. Masuk dengan Google, ya.');
    }
    if (!(await bcrypt.compare(kataSandi, pengguna.kata_sandi_hash))) {
      throw new GalatApi(401, 'SANDI_SALAH', 'Kata sandi salah. Coba lagi.');
    }
    return berhasilMasuk(pengguna, false);
  }

  async function daftar({ nama, email, kataSandi }) {
    const hash = await bcrypt.hash(kataSandi, config.bcryptCost);
    const baru = await penggunaRepository.buat(db, { email, kataSandiHash: hash, nama });
    if (!baru) {
      const lama = await penggunaRepository.cariDenganEmail(db, email);
      if (lama && !lama.kata_sandi_hash) {
        throw new GalatApi(409, 'MASUK_DENGAN_GOOGLE', 'Email ini sudah terdaftar lewat Google. Masuk dengan Google, ya.');
      }
      throw new GalatApi(409, 'EMAIL_TERDAFTAR', 'Email ini sudah terdaftar. Masuk saja, ya.');
    }
    return berhasilMasuk(baru, true);
  }

  /**
   * Mengirim kode 6 digit ke email. Selalu menjawab sama, terdaftar atau tidak, agar alamat email
   * tidak bisa ditebak. Kode diminta ulang paling cepat setiap `jedaKirimReset` detik.
   */
  async function lupaSandi({ email }) {
    if (!kirimEmail) {
      throw new GalatApi(503, 'LUPA_SANDI_BELUM_SIAP', 'Atur ulang sandi belum tersedia. Hubungi pengelola Pyt, ya.');
    }
    const pengguna = await penggunaRepository.cariDenganEmail(db, email);
    if (!pengguna) return;
    const terakhir = await resetSandiRepository.terakhirDibuat(db, pengguna.id);
    if (terakhir && Date.now() - terakhir.getTime() < config.jedaKirimReset * 1000) return;

    const kode = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    await resetSandiRepository.buat(db, {
      penggunaId: pengguna.id,
      kodeHash: hashKode(pengguna.id, kode),
      kedaluwarsa: new Date(Date.now() + config.umurKodeReset * 1000),
    });
    const menit = Math.round(config.umurKodeReset / 60);
    try {
      await kirimEmail({
        ke: pengguna.email,
        judul: `Kode atur ulang sandi Pyt: ${kode}`,
        teks: `Halo! Kode untuk mengatur ulang sandi Pyt kamu: ${kode}\n\n`
          + `Kode berlaku ${menit} menit. Kalau kamu tidak memintanya, abaikan saja email ini.`,
        html: `<p>Halo!</p><p>Kode untuk mengatur ulang sandi Pyt kamu:</p>`
          + `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${kode}</p>`
          + `<p>Kode berlaku ${menit} menit. Kalau kamu tidak memintanya, abaikan saja email ini.</p>`,
      });
    } catch (err) {
      console.error('Email kode reset gagal dikirim:', err.message);
      throw new GalatApi(503, 'EMAIL_GAGAL', 'Email belum bisa dikirim. Coba lagi sebentar lagi, ya.');
    }
  }

  /**
   * Kode benar: sandi diganti, semua sesi lama dicabut, lalu langsung masuk. Kode salah menambah
   * hitungan percobaan; setelah `batasPercobaanReset` kali, kode tidak bisa dipakai lagi.
   */
  async function aturUlangSandi({ email, kode, kataSandiBaru }) {
    const pengguna = await penggunaRepository.cariDenganEmail(db, email);
    if (!pengguna) throw kodeSalah();
    const hash = await bcrypt.hash(kataSandiBaru, config.bcryptCost);
    const hasil = await transaksi(db, async (client) => {
      const baris = await resetSandiRepository.aktifUntukDiubah(client, pengguna.id);
      if (!baris || baris.kedaluwarsa < new Date() || baris.percobaan >= config.batasPercobaanReset) {
        return { galat: 'KEDALUWARSA' };
      }
      const cocok = crypto.timingSafeEqual(Buffer.from(baris.kode_hash), Buffer.from(hashKode(pengguna.id, kode)));
      if (!cocok) {
        await resetSandiRepository.tambahPercobaan(client, baris.id);
        return { galat: 'SALAH' };
      }
      await resetSandiRepository.tandaiDipakai(client, baris.id);
      await penggunaRepository.aturSandi(client, pengguna.id, hash);
      await tokenRepository.cabutSemua(client, pengguna.id);
      return { galat: null };
    });
    if (hasil.galat === 'KEDALUWARSA') {
      throw new GalatApi(400, 'KODE_KEDALUWARSA', 'Kodenya sudah tidak berlaku. Minta kode baru, ya.');
    }
    if (hasil.galat === 'SALAH') throw kodeSalah();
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
      const tertaut = await penggunaRepository.tautkanGoogle(db, denganEmail.id, isi.sub, namaGoogle(isi));
      return berhasilMasuk(tertaut, false);
    }

    const baru = await penggunaRepository.buat(db, { email, googleSub: isi.sub, nama: namaGoogle(isi) });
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
    daftar: async (isi) => simpanZona(await daftar(isi), isi.zonaWaktu),
    lupaSandi,
    aturUlangSandi: async (isi) => simpanZona(await aturUlangSandi(isi), isi.zonaWaktu),
    refresh,
    keluar,
  };
}

module.exports = { buatAuthService };
