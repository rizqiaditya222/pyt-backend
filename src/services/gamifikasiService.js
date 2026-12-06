const { transaksi } = require('../db/pool');
const repo = require('../repositories/gamifikasiRepository');
const penggunaRepository = require('../repositories/penggunaRepository');
const { XP, SUMBER, hitungXpLevel, hitungApel, apelBaru } = require('../aturan/xp');
const { GalatApi } = require('../middleware/galat');
const { zonaSah, tanggalLokal, geserHari, hitungStreak } = require('../aturan/hari');
const { LENCANA, nilaiLencana } = require('../aturan/lencana');

const NAMA_LENCANA = new Map(LENCANA.map((l) => [l.kode, l.nama]));
const bentukLencana = (kode) => ({ kode, nama: NAMA_LENCANA.get(kode) });

/**
 * Waktu XP = waktu jawaban terakhir di kiriman (saat dimainkan, juga untuk antrean luring),
 * tidak lebih dari waktu server. Tanpa jawaban: waktu server.
 */
function waktuKiriman(kiriman, sekarang) {
  const semua = [...kiriman.percobaan, ...kiriman.jawabanSoal].map((x) => Date.parse(x.waktu));
  const terakhir = semua.length ? Math.max(...semua) : sekarang.getTime();
  return new Date(Math.min(terakhir, sekarang.getTime()));
}

/** `jam` dapat ditimpa di test untuk menguji pergantian hari. */
function buatGamifikasiService({ db, jam = () => new Date() }) {
  async function streakDan(client, p) {
    const hariIni = tanggalLokal(jam(), p.zona_waktu);
    const streak = hitungStreak(await repo.tanggalBerXp(client, p.id), hariIni);
    const xpHariIni = await repo.xpTanggal(client, p.id, hariIni);
    const petiDibuka = await repo.bonusTargetAda(client, p.id, hariIni);
    return {
      streak, hariIni, targetHarian: { target: p.target_harian, xpHariIni, tercapai: xpHariIni >= p.target_harian, petiDibuka },
    };
  }

  async function faktaLencana(client, penggunaId, streakTerbaik, tanpaSalahSekarang = false) {
    return {
      levelSelesai: await repo.levelSelesai(client, penggunaId),
      levelPerBab: await repo.levelPerBab(client),
      streakTerbaik,
      pernahTanpaSalah: tanpaSalahSekarang || (await repo.pernahTanpaSalah(client, penggunaId)),
    };
  }

  /**
   * Mencatat rincian XP satu kiriman, bonus target harian, dan lencana baru, lalu meringkasnya.
   * `waktu` = saat kiriman dimainkan. Dipakai hasil level, Review, dan Tantangan Harian.
   */
  async function catatXpKiriman(client, { p, levelId = null, idKlien, waktu, rincian, tanpaSalah = false }) {
    const tanggal = tanggalLokal(waktu, p.zona_waktu);
    await repo.catatXp(client, { penggunaId: p.id, levelId, idKlien, waktu, tanggal, rincian });

    // Target tercapai oleh kiriman ini (pada hari jawaban dimainkan). Bonusnya tidak lagi otomatis: pemain membuka
    // peti lewat POST /profil/peti pada hari yang sama (keputusan pemilik proyek 2026-12-07).
    const xpSesudah = await repo.xpTanggal(client, p.id, tanggal);
    const xpKiriman = rincian.reduce((s, r) => s + r.jumlah, 0);
    const targetTercapai = rincian.length > 0 && xpSesudah >= p.target_harian && xpSesudah - xpKiriman < p.target_harian;

    const keadaan = await streakDan(client, p);
    const fakta = await faktaLencana(client, p.id, keadaan.streak.terbaik, tanpaSalah);
    const terpenuhi = nilaiLencana(fakta).filter((l) => l.terpenuhi).map((l) => l.kode);
    const lencanaBaru = await repo.beriLencana(client, { penggunaId: p.id, idKlien, kode: terpenuhi });

    return ringkas(await repo.xpKiriman(client, idKlien), keadaan, targetTercapai, lencanaBaru, await keadaanApel(client, p.id));
  }

  /** Zona waktu terbaru dari kiriman (K16), lalu baris pengguna. */
  async function penggunaKiriman(client, penggunaId, zonaWaktu) {
    if (zonaSah(zonaWaktu)) await penggunaRepository.aturZona(client, penggunaId, zonaWaktu);
    return repo.pengguna(client, penggunaId);
  }

  /**
   * Dipanggil di dalam transaksi hasil level, sesudah progres diperbarui.
   * `sudahSelesai` = level sudah SELESAI sebelum kiriman ini (aturan mengulang level).
   */
  async function catatHasilLevel(client, { penggunaId, level, kiriman, sudahSelesai }) {
    const p = await penggunaKiriman(client, penggunaId, kiriman.zonaWaktu);
    const soal = level.spesifikasi.soal ?? [];
    const { rincian, tanpaSalah } = hitungXpLevel({
      idSoalLatihan: soal.filter((s) => s.jenis !== 'misi').map((s) => s.id),
      idPuzzle: level.spesifikasi.puzzle.map((pz) => pz.id),
      kiriman,
      sudahSelesai,
    });
    return catatXpKiriman(client, {
      p, levelId: level.id, idKlien: kiriman.idKlien, waktu: waktuKiriman(kiriman, jam()), rincian, tanpaSalah,
    });
  }

  /** XP sesi Review atau Tantangan Harian (di dalam transaksi kirimannya). */
  async function catatHasilSesi(client, { p, kiriman, rincian }) {
    return catatXpKiriman(client, {
      p, idKlien: kiriman.idKlien, waktu: waktuKiriman({ percobaan: [], ...kiriman }, jam()), rincian,
    });
  }

  /** Tanggal lokal pengguna sekarang. */
  function hariIni(p) {
    return tanggalLokal(jam(), p.zona_waktu);
  }

  /** Respons ulang untuk kiriman duplikat: XP dan lencana yang dulu diberikan, keadaan terkini. */
  async function hasilKirimanLama(client, penggunaId, idKlien) {
    const p = await repo.pengguna(client, penggunaId);
    const xp = await repo.xpKiriman(client, idKlien);
    // Kiriman lama (sebelum 2026-12-07) membawa bonus target sendiri; kiriman baru dihitung ulang dari xp_log.
    const { sebelum, jumlah } = await repo.xpSebelumKiriman(client, penggunaId, idKlien);
    const tercapai = jumlah > 0 && sebelum < p.target_harian && sebelum + jumlah >= p.target_harian;
    return ringkas(
      xp,
      await streakDan(client, p),
      tercapai || xp.some((r) => r.sumber === SUMBER.TARGET_HARIAN),
      await repo.lencanaKiriman(client, idKlien),
      await keadaanApel(client, penggunaId),
    );
  }

  /** Poin belajar total (xp_log) dan apel pengguna. */
  async function keadaanApel(client, penggunaId) {
    const poin = await repo.totalXp(client, penggunaId);
    return { poin, ...hitungApel(poin, await repo.apelDimakan(client, penggunaId)) };
  }

  function ringkas(rincian, { streak, targetHarian }, targetTercapai, lencanaBaru, apel) {
    const xpDidapat = rincian.reduce((s, r) => s + r.jumlah, 0);
    return {
      xpDidapat,
      // Poin kiriman ini menjadi apel (2026-12-05). Untuk kiriman duplikat dihitung dari poin terkini.
      apelDidapat: apelBaru(apel.poin - xpDidapat, apel.poin),
      apel: apel.apel,
      poinApel: apel.poinApel,
      rincianXp: rincian,
      streak,
      targetHarian,
      targetTercapai,
      lencanaBaru: LENCANA.filter((l) => lencanaBaru.includes(l.kode)).map((l) => bentukLencana(l.kode)),
    };
  }

  async function profil(penggunaId) {
    return transaksi(db, async (client) => {
      const p = await repo.pengguna(client, penggunaId);
      const { streak, hariIni, targetHarian } = await streakDan(client, p);
      const dari = geserHari(hariIni, -6);
      const perTanggal = await repo.xpPerTanggal(client, penggunaId, dari, hariIni);
      const apel = await keadaanApel(client, penggunaId);
      return {
        email: p.email,
        nama: p.nama,
        fotoProfil: p.foto_profil,
        tutorialDilihat: p.tutorial_dilihat,
        bergabung: p.dibuat_pada,
        // XP = apel yang sudah dimakan Pyt (2026-12-05). Poin belajar ada di `poin`.
        totalXp: apel.apelDimakan * XP.PER_APEL,
        poin: apel.poin,
        apel: apel.apel,
        apelDimakan: apel.apelDimakan,
        poinApel: apel.poinApel,
        streak,
        targetHarian,
        zonaWaktu: p.zona_waktu,
        levelSelesai: (await repo.levelSelesai(client, penggunaId)).size,
        akurasi: await repo.akurasi(client, penggunaId),
        xp7Hari: Array.from({ length: 7 }, (_, i) => {
          const tanggal = geserHari(dari, i);
          return { tanggal, xp: perTanggal.get(tanggal) ?? 0 };
        }),
        penguasaan: (await repo.penguasaan(client, penggunaId)).map((r) => ({
          bab: r.bab,
          konsep: r.konsep,
          persen: r.jumlah === 0 ? null : Math.round((r.benar * 100) / r.jumlah),
        })),
      };
    });
  }

  /**
   * Memberi makan Pyt [jumlah] apel. Idempoten per [idKlien]: kiriman ulang menjawab keadaan terkini
   * tanpa memakan apel lagi.
   */
  async function beriMakan(penggunaId, { idKlien, jumlah }) {
    return transaksi(db, async (client) => {
      await repo.kunciPengguna(client, penggunaId);
      const lama = await repo.makanKiriman(client, idKlien);
      if (lama && lama.pengguna_id !== penggunaId) {
        throw new GalatApi(409, 'ID_KLIEN_DIPAKAI', 'Permintaan ini sudah dipakai akun lain.');
      }
      let dimakan = 0;
      if (!lama) {
        const sebelum = await keadaanApel(client, penggunaId);
        if (sebelum.apel < jumlah) throw new GalatApi(409, 'APEL_KURANG', 'Apelmu belum cukup. Selesaikan level dulu, ya.');
        await repo.catatMakan(client, { penggunaId, idKlien, jumlah });
        dimakan = jumlah;
      }
      const sesudah = await keadaanApel(client, penggunaId);
      return {
        xpDidapat: (lama ? lama.jumlah : dimakan) * XP.PER_APEL,
        duplikat: Boolean(lama),
        totalXp: sesudah.apelDimakan * XP.PER_APEL,
        apel: sesudah.apel,
        apelDimakan: sesudah.apelDimakan,
        poinApel: sesudah.poinApel,
      };
    });
  }

  /**
   * Buka peti target harian hari ini: bonus TARGET_HARIAN dicatat sekali per hari, hanya bila target hari ini sudah
   * tercapai. Peti yang tidak dibuka sampai tengah malam hangus. Membuka ulang menjawab keadaan yang sama (`baru` false).
   */
  async function bukaPeti(penggunaId) {
    return transaksi(db, async (client) => {
      await repo.kunciPengguna(client, penggunaId);
      const p = await repo.pengguna(client, penggunaId);
      const tanggal = hariIni(p);
      if ((await repo.xpTanggal(client, p.id, tanggal)) < p.target_harian) {
        throw new GalatApi(409, 'PETI_BELUM_PENUH', 'Penuhi target harian dulu untuk membuka peti.');
      }
      const sebelum = await keadaanApel(client, penggunaId);
      const baru = await repo.catatBonusTarget(client, {
        penggunaId, idKlien: null, waktu: jam(), tanggal, jumlah: XP.TARGET_HARIAN,
      });
      const sesudah = await keadaanApel(client, penggunaId);
      return {
        baru,
        bonus: XP.TARGET_HARIAN,
        apelDidapat: apelBaru(sebelum.poin, sesudah.poin),
        poin: sesudah.poin,
        apel: sesudah.apel,
        poinApel: sesudah.poinApel,
        targetHarian: (await streakDan(client, p)).targetHarian,
      };
    });
  }

  async function aturTarget(penggunaId, target) {
    await repo.aturTarget(db, penggunaId, target);
    return { targetHarian: target };
  }

  async function aturFoto(penggunaId, foto) {
    await repo.aturFoto(db, penggunaId, foto);
    return { fotoProfil: foto };
  }

  async function tandaiTutorial(penggunaId, bagian) {
    return { tutorialDilihat: await repo.tandaiTutorial(db, penggunaId, bagian) };
  }

  async function lencana(penggunaId) {
    return transaksi(db, async (client) => {
      const p = await repo.pengguna(client, penggunaId);
      const { streak } = await streakDan(client, p);
      const dimiliki = await repo.lencana(client, penggunaId);
      const fakta = await faktaLencana(client, penggunaId, streak.terbaik);
      return {
        lencana: nilaiLencana(fakta).map(({ kode, nama, syarat, progres }) => ({
          kode,
          nama,
          syarat,
          terbuka: dimiliki.has(kode),
          waktu: dimiliki.get(kode) ?? null,
          // Lencana yang sudah dimiliki tetap penuh walau faktanya berubah (mis. streak terputus).
          progres: dimiliki.has(kode) ? { nilai: progres.target, target: progres.target } : progres,
        })),
      };
    });
  }

  return {
    catatHasilLevel, catatHasilSesi, penggunaKiriman, hariIni, hasilKirimanLama, profil, aturTarget, aturFoto, tandaiTutorial, bukaPeti, lencana, beriMakan,
  };
}

module.exports = { buatGamifikasiService, waktuKiriman };
