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

function buatHasilService({ db }) {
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
        return { levelId, ...(await statusSekarang(client, penggunaId, level)), duplikat: true };
      }

      const { status } = await statusSekarang(client, penggunaId, level);
      if (status === 'TERKUNCI') {
        throw new GalatApi(403, 'LEVEL_TERKUNCI', 'Level ini masih terkunci. Selesaikan level sebelumnya dulu.');
      }
      const { isi: jejak } = await levelRepository.jejak(client, levelId);
      periksa(level.spesifikasi, jejak, kiriman);

      await hasilRepository.simpanPercobaan(client, {
        penggunaId, levelId, idKlien: kiriman.idKlien, percobaan: kiriman.percobaan,
      });
      if (kiriman.selesai) {
        await progresRepository.tandaiSelesai(client, penggunaId, levelId);
        const berikut = await levelRepository.setelah(client, level.urutan);
        if (berikut) await progresRepository.buka(client, penggunaId, berikut.id);
      }
      return { levelId, ...(await statusSekarang(client, penggunaId, level)), duplikat: false };
    });
  }

  return { kirim };
}

module.exports = { buatHasilService, periksa, percobaanTerakhir };
