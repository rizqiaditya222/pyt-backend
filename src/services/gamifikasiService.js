const { transaksi } = require('../db/pool');
const repo = require('../repositories/gamifikasiRepository');
const penggunaRepository = require('../repositories/penggunaRepository');
const { XP, SUMBER, hitungXpLevel } = require('../aturan/xp');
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
    return { streak, hariIni, targetHarian: { target: p.target_harian, xpHariIni, tercapai: xpHariIni >= p.target_harian } };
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
   * Dipanggil di dalam transaksi hasil level, sesudah progres diperbarui.
   * `sudahSelesai` = level sudah SELESAI sebelum kiriman ini (aturan mengulang level).
   */
  async function catatHasilLevel(client, { penggunaId, level, kiriman, sudahSelesai }) {
    if (zonaSah(kiriman.zonaWaktu)) await penggunaRepository.aturZona(client, penggunaId, kiriman.zonaWaktu);
    const p = await repo.pengguna(client, penggunaId);

    const soal = level.spesifikasi.soal ?? [];
    const { rincian, tanpaSalah } = hitungXpLevel({
      idSoalLatihan: soal.filter((s) => s.jenis !== 'misi').map((s) => s.id),
      idPuzzle: level.spesifikasi.puzzle.map((pz) => pz.id),
      kiriman,
      sudahSelesai,
    });
    const waktu = waktuKiriman(kiriman, jam());
    const tanggal = tanggalLokal(waktu, p.zona_waktu);
    await repo.catatXp(client, { penggunaId, levelId: level.id, idKlien: kiriman.idKlien, waktu, tanggal, rincian });

    // Bonus target dihitung pada hari jawaban dimainkan, sekali per hari.
    let targetTercapai = false;
    if (rincian.length > 0 && (await repo.xpTanggal(client, penggunaId, tanggal)) >= p.target_harian) {
      targetTercapai = await repo.catatBonusTarget(client, {
        penggunaId, idKlien: kiriman.idKlien, waktu, tanggal, jumlah: XP.TARGET_HARIAN,
      });
    }

    const keadaan = await streakDan(client, p);
    const fakta = await faktaLencana(client, penggunaId, keadaan.streak.terbaik, tanpaSalah);
    const terpenuhi = nilaiLencana(fakta).filter((l) => l.terpenuhi).map((l) => l.kode);
    const lencanaBaru = await repo.beriLencana(client, { penggunaId, idKlien: kiriman.idKlien, kode: terpenuhi });

    return ringkas(await repo.xpKiriman(client, kiriman.idKlien), keadaan, targetTercapai, lencanaBaru);
  }

  /** Respons ulang untuk kiriman duplikat: XP dan lencana yang dulu diberikan, keadaan terkini. */
  async function hasilKirimanLama(client, penggunaId, idKlien) {
    const p = await repo.pengguna(client, penggunaId);
    const xp = await repo.xpKiriman(client, idKlien);
    return ringkas(
      xp,
      await streakDan(client, p),
      xp.some((r) => r.sumber === SUMBER.TARGET_HARIAN),
      await repo.lencanaKiriman(client, idKlien),
    );
  }

  function ringkas(rincian, { streak, targetHarian }, targetTercapai, lencanaBaru) {
    return {
      xpDidapat: rincian.reduce((s, r) => s + r.jumlah, 0),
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
      return {
        email: p.email,
        bergabung: p.dibuat_pada,
        totalXp: await repo.totalXp(client, penggunaId),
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

  async function aturTarget(penggunaId, target) {
    await repo.aturTarget(db, penggunaId, target);
    return { targetHarian: target };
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

  return { catatHasilLevel, hasilKirimanLama, profil, aturTarget, lencana };
}

module.exports = { buatGamifikasiService, waktuKiriman };
