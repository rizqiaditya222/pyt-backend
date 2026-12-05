/**
 * Aturan XP (docs/08 M10, keputusan K17: dihitung server). Semua angka XP hanya ada di sini.
 * Perkiraan di aplikasi (AturanXp.kt) memakai definisi latihan, misi, dan tanpa salah yang sama.
 */
const XP = {
  LATIHAN_BENAR: 1, // per soal latihan yang jawaban pertamanya benar
  MISI: 10, // level selesai (misi berhasil)
  TANPA_SALAH: 5, // semua latihan benar pada jawaban pertama dan misi berhasil pada percobaan pertama
  COMBO_SETELAH: 3, // combo berlaku setelah 3 jawaban benar berturut-turut
  COMBO_PER_SOAL: 1,
  COMBO_MAKS: 5,
  ULANG_LEVEL_MAKS: 5, // mengulang level yang sudah selesai: paling banyak 5 per kali ulang
  REVIEW: 5, // M12
  TANTANGAN: 10, // M12
  TANTANGAN_TANPA_PETUNJUK: 10, // M12
  TARGET_HARIAN: 10, // sekali sehari, saat XP hari itu mencapai target
  PER_APEL: 10, // 2026-12-05: setiap 10 poin belajar menjadi 1 apel; 1 apel dimakan Pyt = 10 XP
};

/** Apel dari poin belajar: dimiliki = terkumpul - dimakan, [poinApel] = progres ke apel berikutnya. */
function hitungApel(poin, dimakan) {
  const terkumpul = Math.floor(poin / XP.PER_APEL);
  return { apel: Math.max(0, terkumpul - dimakan), apelDimakan: dimakan, poinApel: poin % XP.PER_APEL };
}

/** Apel baru yang didapat ketika poin naik dari [sebelum] ke [sesudah]. */
function apelBaru(sebelum, sesudah) {
  return Math.floor(sesudah / XP.PER_APEL) - Math.floor(Math.max(0, sebelum) / XP.PER_APEL);
}

/** Pilihan target harian (Onboarding: Santai 10, Biasa 20, Serius 30, Intens 50). */
const TARGET_PILIHAN = [10, 20, 30, 50];
const TARGET_BAWAAN = 20;

const SUMBER = {
  LATIHAN: 'LATIHAN',
  MISI: 'MISI',
  TANPA_SALAH: 'TANPA_SALAH',
  COMBO: 'COMBO',
  ULANG_LEVEL: 'ULANG_LEVEL',
  TARGET_HARIAN: 'TARGET_HARIAN',
  REVIEW: 'REVIEW',
  TANTANGAN: 'TANTANGAN',
  TANTANGAN_TANPA_PETUNJUK: 'TANTANGAN_TANPA_PETUNJUK',
};

/** Urut menurut waktu, lalu urutan dalam kiriman. */
function urutWaktu(daftar) {
  return daftar
    .map((x, i) => ({ x, i, t: Date.parse(x.waktu) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map(({ x }) => x);
}

/** Jawaban pertama per soal (benar/salah). */
function jawabanPertama(jawabanSoal) {
  const pertama = new Map();
  for (const j of urutWaktu(jawabanSoal)) if (!pertama.has(j.soalId)) pertama.set(j.soalId, j.benar);
  return pertama;
}

/** Bonus combo dari urutan semua jawaban (latihan dan percobaan misi), maks. COMBO_MAKS. */
function bonusCombo(jawabanSoal, percobaan) {
  const kejadian = urutWaktu([
    ...jawabanSoal.map((j) => ({ waktu: j.waktu, benar: j.benar })),
    ...percobaan.map((p) => ({ waktu: p.waktu, benar: p.hasil === 'BENAR' })),
  ]);
  let beruntun = 0;
  let bonus = 0;
  for (const k of kejadian) {
    if (!k.benar) {
      beruntun = 0;
    } else {
      if (beruntun >= XP.COMBO_SETELAH) bonus += XP.COMBO_PER_SOAL;
      beruntun += 1;
    }
  }
  return Math.min(bonus, XP.COMBO_MAKS);
}

/**
 * XP satu kiriman hasil level. `idSoalLatihan` = soal latihan level (tanpa misi), `idPuzzle` = puzzle
 * misi. Kiriman sudah diperiksa (bila `selesai`, percobaan terakhir tiap puzzle BENAR).
 * Mengembalikan rincian per sumber (hanya yang > 0) dan apakah level dimainkan tanpa salah.
 */
function hitungXpLevel({ idSoalLatihan, idPuzzle, kiriman, sudahSelesai }) {
  const { selesai, percobaan, jawabanSoal } = kiriman;
  const pertama = jawabanPertama(jawabanSoal);
  const latihanBenar = idSoalLatihan.filter((id) => pertama.get(id) === true).length;

  const percobaanPertama = new Map();
  for (const p of urutWaktu(percobaan)) if (!percobaanPertama.has(p.puzzleId)) percobaanPertama.set(p.puzzleId, p.hasil);
  const tanpaSalah = selesai
    && latihanBenar === idSoalLatihan.length
    && idPuzzle.every((id) => percobaanPertama.get(id) === 'BENAR');

  const rincian = [
    { sumber: SUMBER.LATIHAN, jumlah: latihanBenar * XP.LATIHAN_BENAR },
    { sumber: SUMBER.MISI, jumlah: selesai ? XP.MISI : 0 },
    { sumber: SUMBER.TANPA_SALAH, jumlah: tanpaSalah ? XP.TANPA_SALAH : 0 },
    { sumber: SUMBER.COMBO, jumlah: bonusCombo(jawabanSoal, percobaan) },
  ].filter((r) => r.jumlah > 0);

  if (sudahSelesai) {
    const total = rincian.reduce((s, r) => s + r.jumlah, 0);
    const dibatasi = Math.min(total, XP.ULANG_LEVEL_MAKS);
    return { rincian: dibatasi > 0 ? [{ sumber: SUMBER.ULANG_LEVEL, jumlah: dibatasi }] : [], tanpaSalah };
  }
  return { rincian, tanpaSalah };
}

/** XP sesi Review: diberikan bila setiap soal sesi akhirnya dijawab benar (soal salah diulang, K20). */
function hitungXpReview({ lengkap }) {
  return lengkap ? [{ sumber: SUMBER.REVIEW, jumlah: XP.REVIEW }] : [];
}

/**
 * XP Tantangan Harian: sekali per tanggal, saat kelima soal selesai. Bonus bila tidak membuka petunjuk
 * ("bonus ganda", mockup 09).
 */
function hitungXpTantangan({ lengkap, sudahSelesai, petunjukDipakai }) {
  if (!lengkap || sudahSelesai) return [];
  return [
    { sumber: SUMBER.TANTANGAN, jumlah: XP.TANTANGAN },
    ...(petunjukDipakai === 0 ? [{ sumber: SUMBER.TANTANGAN_TANPA_PETUNJUK, jumlah: XP.TANTANGAN_TANPA_PETUNJUK }] : []),
  ];
}

module.exports = {
  XP, SUMBER, TARGET_PILIHAN, TARGET_BAWAAN, hitungApel, apelBaru, hitungXpLevel, bonusCombo, jawabanPertama, hitungXpReview, hitungXpTantangan,
};
