const { z } = require('zod');

const { TARGET_PILIHAN } = require('./aturan/xp');
const { MAKS_BATCH, MAKS_UKURAN_DATA, JENIS_KEJADIAN } = require('./aturan/logAktivitas');

const HASIL = ['BENAR', 'SALAH', 'GALAT', 'GALAT_AWAL', 'BATAS_LANGKAH'];

// Zona waktu perangkat (K16, nama IANA). Opsional; zona yang tidak dikenal diabaikan server.
const zonaWaktu = z.string().max(64).optional();

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
// bcrypt hanya membaca 72 byte pertama.
const kataSandi = z.string().min(8).refine((s) => Buffer.byteLength(s) <= 72);

const masukEmail = z.object({ email, kataSandi, zonaWaktu });

/** Nama tampilan (Peringkat, Profil). "Ulangi sandi" hanya diperiksa di aplikasi. */
const daftar = z.object({ nama: z.string().trim().min(1).max(40), email, kataSandi, zonaWaktu });

const lupaSandi = z.object({ email });

const aturUlangSandi = z.object({
  email,
  kode: z.string().regex(/^\d{6}$/),
  kataSandiBaru: kataSandi,
  zonaWaktu,
});

const galatMasukEmail = {
  email: { kode: 'EMAIL_TIDAK_VALID', pesan: 'Alamat email belum benar.' },
  kataSandi: { kode: 'SANDI_TIDAK_VALID', pesan: 'Kata sandi minimal 8 karakter.' },
};

const galatDaftar = {
  ...galatMasukEmail,
  nama: { kode: 'NAMA_TIDAK_VALID', pesan: 'Nama diisi 1 sampai 40 karakter.' },
};

const galatAturUlangSandi = {
  email: galatMasukEmail.email,
  kode: { kode: 'KODE_SALAH', pesan: 'Kode terdiri dari 6 angka.' },
  kataSandiBaru: galatMasukEmail.kataSandi,
};

const masukGoogle = z.object({ idToken: z.string().min(1).max(4096), zonaWaktu });

const tokenRefresh = z.object({ tokenRefresh: z.string().min(1).max(2048) });

const hasil = z.object({
  idKlien: z.uuid(),
  zonaWaktu,
  selesai: z.boolean(),
  percobaan: z
    .array(
      z.object({
        puzzleId: z.string().min(1).max(64),
        kunciSusunan: z.string().max(4000),
        hasil: z.enum(HASIL),
        petunjukDipakai: z.number().int().min(0).max(10),
        waktu: z.iso.datetime({ offset: true }),
      }),
    )
    .max(1000),
  // Jawaban soal latihan (docs/06). Opsional agar antrean dari versi aplikasi lama tetap diterima.
  jawabanSoal: z
    .array(
      z.object({
        soalId: z.string().min(1).max(64),
        // Varian soal (docs/05 §Varian soal); tanpa field = soal asli, untuk aplikasi versi lama.
        varian: z.number().int().min(0).max(100).default(0),
        jawaban: z.string().max(4000),
        benar: z.boolean(),
        waktu: z.iso.datetime({ offset: true }),
        durasiMs: z.number().int().min(0).max(86_400_000),
      }),
    )
    .max(1000)
    .default([]),
});

const jawabanSesi = z
  .array(
    z.object({
      soalId: z.string().min(1).max(64),
      varian: z.number().int().min(0).max(100).default(0),
      jawaban: z.string().max(4000),
      benar: z.boolean(),
      waktu: z.iso.datetime({ offset: true }),
      durasiMs: z.number().int().min(0).max(86_400_000),
    }),
  )
  .min(1)
  .max(200);

/** POST /review/hasil (M12). Soal salah diulang sampai benar, jadi satu soal bisa muncul beberapa kali. */
const hasilReview = z.object({ idKlien: z.uuid(), zonaWaktu, jawabanSoal: jawabanSesi });

/** POST /tantangan/hasil (M12). `tanggal` = tanggal tantangan dari GET /tantangan. */
const hasilTantangan = z.object({
  idKlien: z.uuid(),
  zonaWaktu,
  tanggal: z.iso.date(),
  jawabanSoal: jawabanSesi,
  petunjukDipakai: z.number().int().min(0).max(100),
});

/** Query GET /review: saring ke satu bab atau satu konsep (latih per konsep, kartu Kamus). */
const saringReview = z.object({
  bab: z.coerce.number().int().min(1).max(20).optional(),
  konsep: z.string().min(1).max(64).optional(),
});

const targetHarian = z.object({
  targetHarian: z.number().int().refine((n) => TARGET_PILIHAN.includes(n)),
});

/** Foto profil bawaan aplikasi (2026-12-06). */
const FOTO_PROFIL = ['pyt', 'khai', 'mira', 'rin'];

/** PUT /profil/foto. null = kembali ke lingkaran inisial. */
const fotoProfil = z.object({
  fotoProfil: z.enum(FOTO_PROFIL).nullable(),
});

const galatFotoProfil = {
  fotoProfil: { kode: 'FOTO_TIDAK_VALID', pesan: `Foto profil hanya bisa ${FOTO_PROFIL.join(', ')}.` },
};

/** Tur tutorial sorotan (2026-12-06). */
const BAGIAN_TUTORIAL = ['beranda', 'puzzle'];

/** PUT /profil/tutorial: tandai satu tur sudah dilihat. */
const tutorial = z.object({
  bagian: z.enum(BAGIAN_TUTORIAL),
});

const galatTutorial = {
  bagian: { kode: 'TUTORIAL_TIDAK_VALID', pesan: `Bagian tutorial hanya bisa ${BAGIAN_TUTORIAL.join(', ')}.` },
};

/** POST /profil/makan (2026-12-05). Biasanya satu apel per seretan. */
const makanApel = z.object({
  idKlien: z.uuid(),
  jumlah: z.number().int().min(1).max(10).default(1),
});

const galatTargetHarian = {
  targetHarian: { kode: 'TARGET_TIDAK_VALID', pesan: `Target harian hanya bisa ${TARGET_PILIHAN.join(', ')} XP.` },
};


/** POST /log (2026-12-07): kejadian log aktivitas, maksimal MAKS_BATCH per permintaan. id_pengguna dari token. */
const kejadianLog = z.object({
  idKlien: z.uuid(),
  idSesi: z.uuid(),
  urutan: z.number().int().min(0).max(1_000_000),
  jenis: z.string().refine((j) => JENIS_KEJADIAN.has(j)),
  waktuKlien: z.number().int().min(0).max(8_640_000_000_000_000),
  versiApp: z.string().min(1).max(32),
  versiSkema: z.number().int().min(1).max(1000),
  data: z.record(z.string(), z.unknown()).refine((d) => Buffer.byteLength(JSON.stringify(d)) <= MAKS_UKURAN_DATA).default({}),
});

const logBatch = z.object({
  kejadian: z.array(kejadianLog).min(1).max(MAKS_BATCH),
});

const galatLog = {
  kejadian: { kode: 'LOG_TIDAK_VALID', pesan: `Kejadian log harus 1 sampai ${MAKS_BATCH}, dengan jenis dan ukuran data yang dikenal.` },
};

module.exports = {
  masukEmail, galatMasukEmail, daftar, galatDaftar, lupaSandi, aturUlangSandi, galatAturUlangSandi, masukGoogle, tokenRefresh, hasil, targetHarian, galatTargetHarian,
  hasilReview, hasilTantangan, saringReview, makanApel, fotoProfil, galatFotoProfil, FOTO_PROFIL,
  tutorial, galatTutorial, BAGIAN_TUTORIAL, logBatch, galatLog,
};
