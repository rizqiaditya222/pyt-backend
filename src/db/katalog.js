/**
 * Katalog bab dan level (docs/01 §Cerita, data/spec). Level tanpa berkas di
 * data/spec tetap muncul di peta dengan tersedia: false. Sama dengan KatalogLokalRepository
 * di aplikasi Android.
 */
const BAB = [
  { urutan: 1, judul: 'Bukit Sarang', konsep: 'Variabel' },
  { urutan: 2, judul: 'Hutan Jamur', konsep: 'Percabangan' },
  { urutan: 3, judul: 'Sungai Batu', konsep: 'Perulangan for' },
  { urutan: 4, judul: 'Tebing Angin', konsep: 'Perulangan while' },
];

// Perluasan 2026-12-06: 4 bab x 5 level. Sama dengan KatalogLokal di aplikasi Android.
const LEVEL_PER_BAB = 5;

const JUDUL = [
  'Menetas', 'Suara Pertama', 'Hari Kedua', 'Nama Lengkap', 'Salam',
  'Jamur yang Menyala', 'Kiri atau Kanan', 'Siap Melangkah', 'Semak Berduri', 'Tiga Jalan',
  'Menyeberangi Batu', 'Batu Bernomor', 'Hitung Mundur', 'Kumpulkan Kerikil', 'Menghitung Pohon',
  'Belajar Terbang', 'Tenaga Sayap', 'Hitung Kepakan', 'Seru di Langkan', 'Rin di Tebing',
];

const LEVEL = JUDUL.map((judul, i) => ({
  id: `L${String(i + 1).padStart(2, '0')}`,
  bab: Math.floor(i / LEVEL_PER_BAB) + 1,
  urutan: i + 1,
  judul,
}));

module.exports = { BAB, LEVEL };
