/**
 * Katalog bab dan level (docs/01 §Cerita, docs/Alur 12 Level.md). Level tanpa berkas di
 * data/spec tetap muncul di peta dengan tersedia: false. Sama dengan KatalogLokalRepository
 * di aplikasi Android.
 */
const BAB = [
  { urutan: 1, judul: 'Bukit Sarang', konsep: 'Variabel' },
  { urutan: 2, judul: 'Hutan Jamur', konsep: 'Percabangan' },
  { urutan: 3, judul: 'Sungai Batu', konsep: 'Perulangan for' },
  { urutan: 4, judul: 'Tebing Angin', konsep: 'Perulangan while' },
];

const LEVEL_PER_BAB = 3;

const JUDUL = [
  'Menetas', 'Suara Pertama', 'Salam',
  'Jamur yang Menyala', 'Kiri atau Kanan', 'Tiga Jalan',
  'Menyeberangi Batu', 'Batu Bernomor', 'Menghitung Pohon',
  'Belajar Terbang', 'Tenaga Sayap', 'Rin di Tebing',
];

const LEVEL = JUDUL.map((judul, i) => ({
  id: `L${String(i + 1).padStart(2, '0')}`,
  bab: Math.floor(i / LEVEL_PER_BAB) + 1,
  urutan: i + 1,
  judul,
}));

module.exports = { BAB, LEVEL };
