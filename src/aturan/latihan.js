/**
 * Aturan Review, Tantangan Harian, dan Peringkat (docs/08 M12, M13). Fungsi murni, diuji tanpa basis data.
 *
 * `riwayat`: jawaban soal latihan pengguna, urut waktu: `{ soalId, benar, waktu, jenis }`, dengan `jenis`
 * = jenis kiriman (LEVEL, REVIEW, TANTANGAN).
 * `katalog`: soal latihan yang ada di server: `{ soalId, levelId, levelUrutan, bab, konsep, jenis }`.
 */
const crypto = require('node:crypto');
const { geserHari } = require('./hari');

const JUMLAH_SOAL = 5;

/** Urutan tetap kode konsep (docs/05 §Konsep), sama dengan KONSEP di tools/verifikasi_soal. */
const KONSEP = [
  'print', 'teks', 'variabel', 'urutan', 'ganti-nilai', 'gabung-teks', 'huruf-besar-kecil',
  'perintah-pyt', 'boolean', 'if', 'indentasi', 'perbandingan', 'else', 'elif', 'for-range',
  'variabel-perulangan', 'range-awal-akhir', 'akumulator', 'while', 'if-dalam-perulangan',
];

/**
 * Keadaan per soal. Soal "menunggu" bila pernah salah dan belum dijawab benar di Review atau Tantangan
 * sesudah salah itu. Di dalam level, soal salah selalu diulang sampai benar (K20), jadi jawaban benar di
 * level tidak menghapus status menunggu.
 */
function statistikSoal(riwayat) {
  const per = new Map();
  for (const r of riwayat) {
    const s = per.get(r.soalId) ?? { soalId: r.soalId, total: 0, salah: 0, menunggu: false, salahTerakhir: null, terakhir: null };
    s.total += 1;
    s.terakhir = r.waktu;
    if (!r.benar) {
      s.salah += 1;
      s.menunggu = true;
      s.salahTerakhir = r.waktu;
    } else if (r.jenis !== 'LEVEL') {
      s.menunggu = false;
    }
    per.set(r.soalId, s);
  }
  return per;
}

/** Akurasi (0–100) per kunci dari baris riwayat, mis. per konsep atau per bab. */
function akurasiPer(riwayat, kunci) {
  const hitung = new Map();
  for (const r of riwayat) {
    const k = kunci(r);
    if (k == null) continue;
    const h = hitung.get(k) ?? { benar: 0, total: 0 };
    h.total += 1;
    if (r.benar) h.benar += 1;
    hitung.set(k, h);
  }
  return new Map([...hitung].map(([k, h]) => [k, Math.round((h.benar * 100) / h.total)]));
}

const waktuMs = (w) => (w == null ? 0 : new Date(w).getTime());

/**
 * Lima soal Review: hanya soal yang pernah dikerjakan. Urutan prioritas: soal menunggu (yang paling
 * baru salah lebih dulu), lalu konsep dengan akurasi terendah, lalu soal yang paling lama tidak muncul.
 * `saring` membatasi ke satu bab atau satu konsep (latih per konsep, kartu Kamus).
 */
function pilihReview(riwayat, katalog, { bab, konsep, jumlah = JUMLAH_SOAL } = {}) {
  const info = new Map(katalog.map((s) => [s.soalId, s]));
  const dikenal = riwayat.filter((r) => info.has(r.soalId));
  const stat = statistikSoal(dikenal);
  const akurasiKonsep = akurasiPer(dikenal, (r) => info.get(r.soalId).konsep);
  return [...stat.values()]
    .filter((s) => {
      const i = info.get(s.soalId);
      return (bab == null || i.bab === bab) && (konsep == null || i.konsep === konsep);
    })
    .sort((a, b) => (
      Number(b.menunggu) - Number(a.menunggu)
      || (a.menunggu ? waktuMs(b.salahTerakhir) - waktuMs(a.salahTerakhir) : 0)
      || (akurasiKonsep.get(info.get(a.soalId).konsep) ?? 100) - (akurasiKonsep.get(info.get(b.soalId).konsep) ?? 100)
      || waktuMs(a.terakhir) - waktuMs(b.terakhir)
      || a.soalId.localeCompare(b.soalId)
    ))
    .slice(0, jumlah)
    .map((s) => ({ levelId: info.get(s.soalId).levelId, soalId: s.soalId }));
}

/** Label kekuatan per bab di layar Review (mockup 08): empat segmen. */
function kekuatan(akurasi) {
  const label = akurasi >= 80 ? 'KUAT' : akurasi >= 50 ? 'SEDANG' : 'PERLU_LATIHAN';
  return { akurasi, kekuatan: label, segmen: Math.min(4, Math.max(1, Math.round(akurasi / 25))) };
}

/** Ringkasan layar Review: jumlah soal menunggu, kekuatan per bab, dan soal yang paling sering salah. */
function ringkasanReview(riwayat, katalog) {
  const info = new Map(katalog.map((s) => [s.soalId, s]));
  const dikenal = riwayat.filter((r) => info.has(r.soalId));
  const stat = [...statistikSoal(dikenal).values()];
  const perBab = [...akurasiPer(dikenal, (r) => info.get(r.soalId).bab)]
    .sort(([a], [b]) => a - b)
    .map(([bab, akurasi]) => ({ bab, ...kekuatan(akurasi) }));
  const keliru = stat
    .filter((s) => s.salah > 0)
    .sort((a, b) => b.salah - a.salah || waktuMs(b.salahTerakhir) - waktuMs(a.salahTerakhir))[0];
  return {
    menunggu: stat.filter((s) => s.menunggu).length,
    dikerjakan: stat.length,
    perBab,
    seringKeliru: keliru ? { levelId: info.get(keliru.soalId).levelId, soalId: keliru.soalId, salah: keliru.salah } : null,
  };
}

/** Bilangan acak 0..1 yang tetap untuk satu benih (mulberry32). */
function acakTetap(benih) {
  let a = crypto.createHash('sha256').update(benih).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lima soal Tantangan Harian dari level yang sudah selesai, berbobot ke level terbaru: level ke-r dari
 * yang selesai (urut peta) berbobot r. Tetap untuk pengguna dan tanggal yang sama.
 */
function pilihTantangan(katalog, levelSelesai, benih, jumlah = JUMLAH_SOAL) {
  const urut = [...new Set(katalog.filter((s) => levelSelesai.has(s.levelId)).map((s) => s.levelUrutan))].sort((a, b) => a - b);
  const bobotLevel = new Map(urut.map((u, i) => [u, i + 1]));
  const kolam = katalog
    .filter((s) => bobotLevel.has(s.levelUrutan))
    .sort((a, b) => a.soalId.localeCompare(b.soalId))
    .map((s) => ({ s, bobot: bobotLevel.get(s.levelUrutan) }));
  const acak = acakTetap(benih);
  const dipilih = [];
  while (dipilih.length < jumlah && kolam.length > 0) {
    const total = kolam.reduce((n, k) => n + k.bobot, 0);
    let titik = acak() * total;
    const i = kolam.findIndex((k) => (titik -= k.bobot) < 0);
    dipilih.push(kolam.splice(i === -1 ? kolam.length - 1 : i, 1)[0].s);
  }
  return dipilih.map((s) => ({ levelId: s.levelId, soalId: s.soalId }));
}

/**
 * Menambahkan nomor `varian` ke setiap soal sesi: 0 = soal asli, 1..n = varian dari templat
 * (docs/05 §Varian soal). Undian per soal dengan benih `${benih}|${soalId}`, jadi tetap untuk benih yang sama.
 */
function denganVarian(soal, katalog, benih) {
  const jumlah = new Map(katalog.map((s) => [s.soalId, s.jumlahVarian ?? 0]));
  return soal.map((s) => {
    const n = jumlah.get(s.soalId) ?? 0;
    return { ...s, varian: n === 0 ? 0 : Math.floor(acakTetap(`${benih}|${s.soalId}`)() * (n + 1)) };
  });
}

/** Senin dan Minggu pekan yang memuat `tanggal` ('YYYY-MM-DD'). */
function pekan(tanggal) {
  const hari = new Date(`${tanggal}T00:00:00Z`).getUTCDay();
  const senin = geserHari(tanggal, -((hari + 6) % 7));
  return { senin, minggu: geserHari(senin, 6) };
}

/**
 * Nama di papan peringkat, dari bagian lokal email (akun belum punya nama tampilan). Sama dengan
 * AturanGamifikasi.namaTampilan di aplikasi. Email tidak pernah dikirim ke pengguna lain.
 */
function namaTampilan(email) {
  const lokal = email.split('@')[0];
  const huruf = (lokal.match(/^\p{L}+/u) ?? [lokal])[0];
  return huruf.charAt(0).toUpperCase() + huruf.slice(1);
}

module.exports = {
  JUMLAH_SOAL, KONSEP, statistikSoal, pilihReview, ringkasanReview, kekuatan, pilihTantangan, acakTetap, pekan, namaTampilan,
  denganVarian,
};
