/**
 * Kamus kejadian log aktivitas (Prompt-Log-Aktivitas-Pyt.md §1.3). Skema dibekukan sebelum uji:
 * menambah jenis atau mengubah isi `data` berarti menaikkan VERSI_SKEMA.
 */
const VERSI_SKEMA = 1;

/** Maksimal kejadian per permintaan dan ukuran `data` per kejadian (byte, JSON). */
const MAKS_BATCH = 100;
const MAKS_UKURAN_DATA = 2048;

const KELOMPOK_A = [
  'app_dibuka', 'app_ke_latar', 'app_kembali', 'crash_terdeteksi',
  'sesi_mulai', 'sesi_selesai', 'heartbeat', 'layar_dibuka', 'layar_ditutup',
  'notifikasi_diterima', 'notifikasi_dibuka',
  'level_mulai', 'level_selesai', 'jawab_soal', 'jalankan_misi', 'peragaan_selesai', 'buka_petunjuk',
  'blok_diseret_mulai', 'blok_dijatuhkan', 'blok_dihapus', 'susunan_direset',
  'galat_aplikasi', 'antrean_status',
];

const KELOMPOK_B = [
  'ketuk_sia_sia', 'ketuk_beruntun', 'kembali_cepat', 'drop_meleset', 'jawab_diganti',
  'tombol_nonaktif_diketuk', 'waktu_ke_aksi_pertama', 'tidak_aktif', 'soal_ditinggalkan',
  'peragaan_dilewati', 'buka_fitur', 'pengaturan_diubah', 'lencana_diperoleh',
];

const KELOMPOK_C = [
  'konteks_perangkat', 'xp_diterima', 'streak_berubah', 'peringkat_dilihat', 'kartu_kamus_dibuka',
  'ekspresi_pyt_ditampilkan', 'umpan_balik_pengguna',
];

const JENIS_KEJADIAN = new Set([...KELOMPOK_A, ...KELOMPOK_B, ...KELOMPOK_C]);

module.exports = { VERSI_SKEMA, MAKS_BATCH, MAKS_UKURAN_DATA, KELOMPOK_A, KELOMPOK_B, KELOMPOK_C, JENIS_KEJADIAN };
