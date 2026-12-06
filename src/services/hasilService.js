const { transaksi } = require('../db/pool');
const { GalatApi } = require('../middleware/galat');
const hasilRepository = require('../repositories/hasilRepository');
const levelRepository = require('../repositories/levelRepository');
const progresRepository = require('../repositories/progresRepository');
const { levelTidakAda } = require('./levelService');

function hasilTidakSah(pesan) {
  return new GalatApi(422, 'HASIL_TIDAK_SAH', pesan);
}

/**
 * Percobaan terakhir per puzzle, menurut waktu lalu urutan kiriman.
 */
function percobaanTerakhir(percobaan) {
  const terakhir = new Map();
  percobaan
    .map((p, i) => ({ p, i, t: Date.parse(p.waktu) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .forEach(({ p }) => terakhir.set(p.puzzleId, p));
  return terakhir;
}

/**
 * Memeriksa kiriman terhadap spesifikasi dan jejak level. Bila `selesai`, percobaan terakhir
 * setiap puzzle harus memakai kunci susunan yang jejaknya BENAR (docs/06).
 */
function periksa(spesifikasi, jejak, { selesai, percobaan }) {
  const idPuzzle = new Set(spesifikasi.puzzle.map((p) => p.id));
  for (const p of percobaan) {
    if (!idPuzzle.has(p.puzzleId)) throw hasilTidakSah('Ada percobaan untuk soal yang bukan bagian level ini.');
  }
  if (!selesai) return;
  const terakhir = percobaanTerakhir(percobaan);
  for (const id of idPuzzle) {
    const p = terakhir.get(id);
    const jp = jejak.puzzle[id];
    const idJejak = p && jp.susunan[p.kunciSusunan];
    if (!p || p.hasil !== 'BENAR' || jp.jejak[idJejak]?.hasil !== 'BENAR') {
      throw hasilTidakSah('Level belum bisa ditandai selesai karena susunan terakhirnya belum benar.');
    }
  }
}

/**
 * Menilai ulang satu jawaban latihan dari spesifikasi dan jejak level. Bentuk `jawaban` mengikuti
 * aplikasi: teks pilihan, `true`/`false`, nomor baris, atau kunci susunan (docs/06).
 */
function nilaiJawaban(soal, jawaban, jejak) {
  switch (soal.jenis) {
    case 'tebak_output':
    case 'isi_rumpang':
    case 'lacak_variabel':
      return jawaban === soal.pilihan[soal.jawaban];
    case 'benar_salah':
      return jawaban === String(soal.jawaban);
    case 'cari_bug':
      return jawaban === String(soal.barisSalah);
    case 'susun_blok': {
      const jl = jejak.latihan?.[soal.id];
      const id = jl?.susunan[jawaban];
      return Boolean(id) && jl.jejak[id].hasil === 'BENAR';
    }
    default:
      return null;
  }
}

/**
 * Soal yang dijawab: varian 0 = soal asli di spesifikasi, varian n = `varianSoal[soalId][n-1]`
 * (docs/05 §Varian soal). Mengembalikan null bila soal atau variannya tidak ada.
 */
function soalVarian(spesifikasi, soalId, varian = 0) {
  const asli = (spesifikasi.soal ?? []).find((s) => s.id === soalId && s.jenis !== 'misi');
  if (!asli || !varian) return asli ?? null;
  return spesifikasi.varianSoal?.[soalId]?.[varian - 1] ?? null;
}

/**
 * Jawaban latihan harus milik soal latihan level ini, dan nilai `benar` dari klien harus sama dengan
 * penilaian server. Kelengkapan tidak diwajibkan, karena antrean versi lama tidak membawa jawaban.
 */
function periksaJawabanSoal(spesifikasi, jejak, jawabanSoal) {
  for (const j of jawabanSoal) {
    const s = soalVarian(spesifikasi, j.soalId, j.varian);
    if (!s) throw hasilTidakSah('Ada jawaban untuk soal yang bukan bagian level ini.');
    if (nilaiJawaban(s, j.jawaban, jejak) !== j.benar) {
      throw hasilTidakSah('Penilaian jawaban latihan tidak sesuai dengan kunci.');
    }
  }
}

function buatHasilService({ db, gamifikasi }) {
  async function statusSekarang(client, penggunaId, level) {
    const pertama = await levelRepository.setelah(client, 0);
    const status = (await progresRepository.status(client, penggunaId, level.id))
      ?? (pertama?.id === level.id ? 'TERBUKA' : 'TERKUNCI');
    const berikut = await levelRepository.setelah(client, level.urutan);
    const levelBerikutnya = berikut
      ? { id: berikut.id, status: (await progresRepository.status(client, penggunaId, berikut.id)) ?? 'TERKUNCI' }
      : null;
    return { status, levelBerikutnya };
  }

  async function kirim(penggunaId, levelId, kiriman) {
    return transaksi(db, async (client) => {
      const level = await levelRepository.cari(client, levelId);
      if (!level?.spesifikasi) throw levelTidakAda();

      const baru = await hasilRepository.catatKiriman(client, {
        idKlien: kiriman.idKlien, penggunaId, levelId,
      });
      if (!baru) {
        const lama = await hasilRepository.cariKiriman(client, kiriman.idKlien);
        if (lama.pengguna_id !== penggunaId || lama.level_id !== levelId) {
          throw new GalatApi(409, 'ID_KLIEN_DIPAKAI', 'Kiriman ini bentrok dengan kiriman lain. Coba kirim ulang.');
        }
        return {
          levelId,
          ...(await statusSekarang(client, penggunaId, level)),
          duplikat: true,
          ...(await gamifikasi.hasilKirimanLama(client, penggunaId, kiriman.idKlien)),
        };
      }

      const { status } = await statusSekarang(client, penggunaId, level);
      const sudahSelesai = status === 'SELESAI';
      if (status === 'TERKUNCI') {
        throw new GalatApi(403, 'LEVEL_TERKUNCI', 'Level ini masih terkunci. Selesaikan level sebelumnya dulu.');
      }
      const { isi: jejak } = await levelRepository.jejak(client, levelId);
      periksa(level.spesifikasi, jejak, kiriman);
      periksaJawabanSoal(level.spesifikasi, jejak, kiriman.jawabanSoal);

      await hasilRepository.simpanPercobaan(client, {
        penggunaId, levelId, idKlien: kiriman.idKlien, percobaan: kiriman.percobaan,
      });
      await hasilRepository.simpanJawabanSoal(client, {
        penggunaId, levelId, idKlien: kiriman.idKlien, jawabanSoal: kiriman.jawabanSoal,
      });
      if (kiriman.selesai) {
        await progresRepository.tandaiSelesai(client, penggunaId, levelId);
        const berikut = await levelRepository.setelah(client, level.urutan);
        if (berikut) await progresRepository.buka(client, penggunaId, berikut.id);
      }
      const gamifikasiHasil = await gamifikasi.catatHasilLevel(client, { penggunaId, level, kiriman, sudahSelesai });
      return { levelId, ...(await statusSekarang(client, penggunaId, level)), duplikat: false, ...gamifikasiHasil };
    });
  }

  return { kirim };
}

module.exports = { buatHasilService, periksa, percobaanTerakhir, nilaiJawaban, periksaJawabanSoal, soalVarian };
