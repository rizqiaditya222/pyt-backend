const { transaksi } = require('../db/pool');
const { GalatApi } = require('../middleware/galat');
const repo = require('../repositories/latihanRepository');
const gamifikasiRepository = require('../repositories/gamifikasiRepository');
const levelRepository = require('../repositories/levelRepository');
const { nilaiJawaban, soalVarian } = require('./hasilService');
const { XP, hitungXpReview, hitungXpTantangan } = require('../aturan/xp');
const { geserHari } = require('../aturan/hari');
const {
  pilihReview, ringkasanReview, pilihTantangan, pekan, namaTampilan, denganVarian,
} = require('../aturan/latihan');

/** Level yang harus selesai sebelum Tantangan Harian terbuka (docs/08 M12). */
const LEVEL_PEMBUKA_TANTANGAN = 'L01';
/** Batas baris papan peringkat (pengguna sendiri selalu ikut). */
const BATAS_PERINGKAT = 50;

const hasilTidakSah = (pesan) => new GalatApi(422, 'HASIL_TIDAK_SAH', pesan);

function buatLatihanService({ db, gamifikasi }) {
  /**
   * Menilai ulang jawaban sesi dari spesifikasi (dan jejak, hanya untuk susun blok) setiap levelnya.
   * Mengembalikan jawaban dengan levelId, siap disimpan.
   */
  async function nilaiSesi(client, katalog, jawabanSoal, bolehSoal) {
    const info = new Map(katalog.map((s) => [s.soalId, s]));
    const spesifikasi = new Map();
    const jejak = new Map();
    const hasil = [];
    for (const j of jawabanSoal) {
      const s = info.get(j.soalId);
      if (!s || !bolehSoal(j.soalId)) throw hasilTidakSah('Ada jawaban untuk soal yang bukan bagian sesi ini.');
      if (!spesifikasi.has(s.levelId)) spesifikasi.set(s.levelId, (await levelRepository.cari(client, s.levelId)).spesifikasi);
      const soal = soalVarian(spesifikasi.get(s.levelId), j.soalId, j.varian);
      if (!soal) throw hasilTidakSah('Varian soal tidak ada.');
      if (soal.jenis === 'susun_blok' && !jejak.has(s.levelId)) {
        jejak.set(s.levelId, (await levelRepository.jejak(client, s.levelId)).isi);
      }
      if (nilaiJawaban(soal, j.jawaban, jejak.get(s.levelId)) !== j.benar) {
        throw hasilTidakSah('Penilaian jawaban tidak sesuai dengan kunci.');
      }
      hasil.push({ ...j, levelId: s.levelId });
    }
    return hasil;
  }

  /** Setiap soal sesi akhirnya dijawab benar. */
  const lengkap = (idSoal, jawaban) => idSoal.length > 0
    && idSoal.every((id) => jawaban.some((j) => j.soalId === id && j.benar));

  /** Kiriman yang sudah pernah diterima: kembalikan XP yang dulu diberikan. */
  async function kirimanLama(client, penggunaId, idKlien, jenis) {
    const { rows } = await client.query('SELECT pengguna_id, jenis FROM kiriman_hasil WHERE id_klien = $1', [idKlien]);
    if (rows[0].pengguna_id !== penggunaId || rows[0].jenis !== jenis) {
      throw new GalatApi(409, 'ID_KLIEN_DIPAKAI', 'Kiriman ini bentrok dengan kiriman lain. Coba kirim ulang.');
    }
    return { duplikat: true, ...(await gamifikasi.hasilKirimanLama(client, penggunaId, idKlien)) };
  }

  async function review(penggunaId, saring = {}) {
    return transaksi(db, async (client) => {
      const katalog = await repo.katalogSoal(client);
      const riwayat = await repo.riwayat(client, penggunaId);
      return {
        // Varian acak setiap sesi Review (docs/05 §Varian soal); server tetap menilai ulang variannya.
        soal: denganVarian(pilihReview(riwayat, katalog, saring), katalog, `${penggunaId}|${new Date().toISOString()}`),
        ...ringkasanReview(riwayat, katalog),
        xp: XP.REVIEW,
      };
    });
  }

  async function kirimReview(penggunaId, kiriman) {
    return transaksi(db, async (client) => {
      if (!(await repo.catatKiriman(client, { idKlien: kiriman.idKlien, penggunaId, jenis: 'REVIEW' }))) {
        return kirimanLama(client, penggunaId, kiriman.idKlien, 'REVIEW');
      }
      const katalog = await repo.katalogSoal(client);
      const pernah = new Set((await repo.riwayat(client, penggunaId)).map((r) => r.soalId));
      const jawaban = await nilaiSesi(client, katalog, kiriman.jawabanSoal, (id) => pernah.has(id));
      await repo.simpanJawaban(client, { penggunaId, idKlien: kiriman.idKlien, jawaban });
      const p = await gamifikasi.penggunaKiriman(client, penggunaId, kiriman.zonaWaktu);
      const idSoal = [...new Set(jawaban.map((j) => j.soalId))];
      const rincian = hitungXpReview({ lengkap: lengkap(idSoal, jawaban) });
      return { duplikat: false, ...(await gamifikasi.catatHasilSesi(client, { p, kiriman, rincian })) };
    });
  }

  /** Senin–Minggu pekan ini: apakah tantangan tiap hari selesai (mockup 09 "Minggu ini"). */
  async function pekanTantangan(client, penggunaId, tanggal) {
    const { senin, minggu } = pekan(tanggal);
    const selesai = await repo.tanggalTantanganSelesai(client, penggunaId, senin, minggu);
    return Array.from({ length: 7 }, (_, i) => {
      const t = geserHari(senin, i);
      return { tanggal: t, selesai: selesai.has(t) };
    });
  }

  async function tantangan(penggunaId) {
    return transaksi(db, async (client) => {
      const p = await gamifikasiRepository.pengguna(client, penggunaId);
      const tanggal = gamifikasi.hariIni(p);
      const levelSelesai = await gamifikasiRepository.levelSelesai(client, penggunaId);
      const xp = { selesai: XP.TANTANGAN, tanpaPetunjuk: XP.TANTANGAN_TANPA_PETUNJUK };
      if (!levelSelesai.has(LEVEL_PEMBUKA_TANTANGAN)) {
        return { terkunci: true, tanggal, soal: [], selesai: false, pekan: [], xp };
      }
      const katalog = await repo.katalogSoal(client);
      const info = new Map(katalog.map((s) => [s.soalId, s]));
      const baris = (await repo.tantangan(client, penggunaId, tanggal))
        ?? (await repo.buatTantangan(
          client, penggunaId, tanggal,
          pilihTantangan(katalog, levelSelesai, `${penggunaId}|${tanggal}`).map((s) => s.soalId),
        ));
      return {
        terkunci: false,
        tanggal,
        // Varian tetap untuk pengguna dan tanggal yang sama, jadi tidak perlu disimpan.
        soal: denganVarian(
          baris.soal_id.filter((id) => info.has(id)).map((id) => ({ levelId: info.get(id).levelId, soalId: id })),
          katalog,
          `${penggunaId}|${tanggal}`,
        ),
        selesai: baris.selesai,
        pekan: await pekanTantangan(client, penggunaId, tanggal),
        xp,
      };
    });
  }

  async function kirimTantangan(penggunaId, kiriman) {
    return transaksi(db, async (client) => {
      if (!(await repo.catatKiriman(client, { idKlien: kiriman.idKlien, penggunaId, jenis: 'TANTANGAN' }))) {
        return kirimanLama(client, penggunaId, kiriman.idKlien, 'TANTANGAN');
      }
      const p = await gamifikasi.penggunaKiriman(client, penggunaId, kiriman.zonaWaktu);
      // Tantangan kemarin masih diterima, agar sesi yang melewati tengah malam tidak hilang.
      const hariIni = gamifikasi.hariIni(p);
      const baris = [hariIni, geserHari(hariIni, -1)].includes(kiriman.tanggal)
        && (await repo.tantangan(client, penggunaId, kiriman.tanggal));
      if (!baris) {
        throw new GalatApi(422, 'TANTANGAN_TIDAK_ADA', 'Tantangan tanggal itu sudah berakhir. Coba tantangan hari ini.');
      }
      const katalog = await repo.katalogSoal(client);
      const jawaban = await nilaiSesi(client, katalog, kiriman.jawabanSoal, (id) => baris.soal_id.includes(id));
      await repo.simpanJawaban(client, { penggunaId, idKlien: kiriman.idKlien, jawaban });
      const selesaiSekarang = lengkap(baris.soal_id, jawaban)
        && (await repo.selesaikanTantangan(client, { penggunaId, tanggal: kiriman.tanggal, idKlien: kiriman.idKlien }));
      const rincian = hitungXpTantangan({
        lengkap: selesaiSekarang, sudahSelesai: baris.selesai, petunjukDipakai: kiriman.petunjukDipakai,
      });
      return {
        duplikat: false,
        selesai: baris.selesai || selesaiSekarang,
        ...(await gamifikasi.catatHasilSesi(client, { p, kiriman, rincian })),
      };
    });
  }

  async function kamus(penggunaId) {
    return transaksi(db, async (client) => {
      const levelSelesai = await gamifikasiRepository.levelSelesai(client, penggunaId);
      const kartu = await repo.kamus(client);
      return { kartu: kartu.map((k) => ({ ...k.isi, terbuka: levelSelesai.has(k.level_id) })) };
    });
  }

  /**
   * Peringkat pekan ini (K23, M13): satu liga untuk semua pengguna, XP Senin–Minggu menurut tanggal lokal
   * masing-masing, tanpa naik/turun liga. Papan selalu tampil (keputusan pemilik proyek 2026-12-05).
   */
  async function peringkat(penggunaId) {
    return transaksi(db, async (client) => {
      const p = await gamifikasiRepository.pengguna(client, penggunaId);
      const hariIni = gamifikasi.hariIni(p);
      const { senin, minggu } = pekan(hariIni);
      const semua = (await repo.xpPekan(client, senin, minggu)).map((r, i) => ({
        peringkat: i + 1, nama: r.nama ?? namaTampilan(r.email), fotoProfil: r.foto_profil, xp: r.xp, kamu: r.id === penggunaId,
      }));
      return {
        mulai: senin,
        akhir: minggu,
        sisaHari: Math.round((Date.parse(minggu) - Date.parse(hariIni)) / 86_400_000),
        peserta: semua.filter((r) => r.peringkat <= BATAS_PERINGKAT || r.kamu),
      };
    });
  }

  return { review, kirimReview, tantangan, kirimTantangan, kamus, peringkat };
}

module.exports = { buatLatihanService, LEVEL_PEMBUKA_TANTANGAN };
