const { GalatApi } = require('../middleware/galat');
const levelRepository = require('../repositories/levelRepository');

function levelTidakAda() {
  return new GalatApi(404, 'LEVEL_TIDAK_ADA', 'Level ini belum tersedia.');
}

/**
 * Status level untuk pengguna. Level pertama selalu terbuka. Level tanpa baris progres
 * terkunci (docs/06).
 */
function statusLevel(baris, urutanPertama) {
  if (baris.status) return baris.status;
  return baris.urutan === urutanPertama ? 'TERBUKA' : 'TERKUNCI';
}

function buatLevelService({ db }) {
  async function peta(penggunaId) {
    const [bab, level] = await Promise.all([
      levelRepository.semuaBab(db),
      levelRepository.semuaLevelDenganProgres(db, penggunaId),
    ]);
    const urutanPertama = level[0]?.urutan;
    const daftar = level.map((l) => ({
      id: l.id,
      bab: l.bab_urutan,
      urutan: l.urutan,
      judul: l.judul,
      status: statusLevel(l, urutanPertama),
      tersedia: l.tersedia,
    }));
    return {
      bab: bab.map((b) => {
        const milikBab = daftar.filter((l) => l.bab === b.urutan);
        return {
          urutan: b.urutan,
          judul: b.judul,
          konsep: b.konsep,
          levelSelesai: milikBab.filter((l) => l.status === 'SELESAI').length,
          jumlahLevel: milikBab.length,
        };
      }),
      level: daftar,
    };
  }

  async function spesifikasi(id) {
    const level = await levelRepository.cari(db, id);
    if (!level?.spesifikasi) throw levelTidakAda();
    return level.spesifikasi;
  }

  async function jejak(id) {
    const baris = await levelRepository.jejak(db, id);
    if (!baris) throw levelTidakAda();
    return baris;
  }

  return { peta, spesifikasi, jejak };
}

module.exports = { buatLevelService, statusLevel, levelTidakAda };
