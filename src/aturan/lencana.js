/**
 * Lencana P1 (Aset_Visual.md §6). Kode = nama berkas tanpa awalan `badge_`.
 * Setiap lencana punya progres `{ nilai, target }` untuk tampilan "hampir terbuka" (M11).
 */
const LENCANA = [
  { kode: 'baru_menetas', nama: 'Baru Menetas', syarat: 'Selesaikan Level 1', progres: (f) => [f.levelSelesai.has('L01') ? 1 : 0, 1] },
  { kode: 'bab1', nama: 'Penjaga Sarang', syarat: 'Selesaikan Bab 1', progres: (f) => progresBab(f, 1) },
  { kode: 'bab2', nama: 'Penjelajah Hutan', syarat: 'Selesaikan Bab 2 (sapa Mira)', progres: (f) => progresBab(f, 2) },
  { kode: 'bab3', nama: 'Penyeberang Sungai', syarat: 'Selesaikan Bab 3 (sapa Kai)', progres: (f) => progresBab(f, 3) },
  { kode: 'bab4', nama: 'Penakluk Tebing', syarat: 'Selesaikan Bab 4 (sapa Rin)', progres: (f) => progresBab(f, 4) },
  {
    kode: 'reuni',
    nama: 'Reuni Keluarga',
    syarat: 'Sapa Mira, Kai, dan Rin',
    progres: (f) => [[2, 3, 4].filter((b) => babLengkap(f, b)).length, 3],
  },
  { kode: 'streak3', nama: 'Percikan', syarat: 'Streak 3 hari', progres: (f) => [Math.min(f.streakTerbaik, 3), 3] },
  { kode: 'streak7', nama: 'Api Kecil', syarat: 'Streak 7 hari', progres: (f) => [Math.min(f.streakTerbaik, 7), 7] },
  { kode: 'tanpa_cela', nama: 'Tanpa Cela', syarat: 'Satu level tanpa salah', progres: (f) => [f.pernahTanpaSalah ? 1 : 0, 1] },
];

/** `f.levelPerBab`: Map bab -> daftar id level (katalog lengkap, termasuk yang belum tersedia). */
function progresBab(f, bab) {
  const level = f.levelPerBab.get(bab) ?? [];
  return [level.filter((id) => f.levelSelesai.has(id)).length, level.length];
}

function babLengkap(f, bab) {
  const [nilai, target] = progresBab(f, bab);
  return target > 0 && nilai === target;
}

/**
 * Status semua lencana dari fakta pengguna:
 * `{ levelSelesai: Set, levelPerBab: Map, streakTerbaik: number, pernahTanpaSalah: boolean }`.
 */
function nilaiLencana(fakta) {
  return LENCANA.map(({ kode, nama, syarat, progres }) => {
    const [nilai, target] = progres(fakta);
    return { kode, nama, syarat, terpenuhi: nilai >= target, progres: { nilai, target } };
  });
}

module.exports = { LENCANA, nilaiLencana };
