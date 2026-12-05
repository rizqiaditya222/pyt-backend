const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('./db');

const baca = (...bagian) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, ...bagian), 'utf8'));
const spec = (id) => baca('spec', `${id}.json`);
const jejak = (id) => baca('generated', `${id}.jejak.json`);

/** Jawaban benar (atau salah) untuk satu soal latihan, dalam bentuk yang dinilai server (docs/06). */
function jawabanUntuk(levelId, soal, benar) {
  switch (soal.jenis) {
    case 'tebak_output':
    case 'isi_rumpang':
    case 'lacak_variabel':
      return soal.pilihan[benar ? soal.jawaban : (soal.jawaban + 1) % soal.pilihan.length];
    case 'benar_salah':
      return String(benar ? soal.jawaban : !soal.jawaban);
    case 'cari_bug':
      return String(benar ? soal.barisSalah : (soal.barisSalah % soal.kode.split('\n').length) + 1);
    case 'susun_blok': {
      const jl = jejak(levelId).latihan[soal.id];
      return Object.keys(jl.susunan).find((k) => (jl.jejak[jl.susunan[k]].hasil === 'BENAR') === benar);
    }
    default:
      throw new Error(soal.jenis);
  }
}

function kunciMisi(levelId, benar) {
  const { puzzle } = jejak(levelId);
  return Object.entries(puzzle).map(([puzzleId, p]) => ({
    puzzleId,
    kunciSusunan: Object.keys(p.susunan).find((k) => (p.jejak[p.susunan[k]].hasil === 'BENAR') === benar),
  }));
}

/**
 * Satu sesi level penuh mulai `mulai` (ISO), satu jawaban per menit. `salah` = id soal latihan yang
 * dijawab salah dulu lalu diulang benar; `misiSalahDulu` = percobaan misi pertama gagal.
 */
function sesi(levelId, mulai, { salah = [], misiSalahDulu = false, zonaWaktu } = {}) {
  let menit = 0;
  const waktu = () => new Date(Date.parse(mulai) + 60_000 * menit++).toISOString();
  const latihan = spec(levelId).soal.filter((s) => s.jenis !== 'misi');
  const jawabanSoal = [];
  for (const s of latihan) {
    const benar = !salah.includes(s.id);
    jawabanSoal.push({ soalId: s.id, jawaban: jawabanUntuk(levelId, s, benar), benar, waktu: waktu(), durasiMs: 5000 });
  }
  for (const s of latihan.filter((x) => salah.includes(x.id))) {
    jawabanSoal.push({ soalId: s.id, jawaban: jawabanUntuk(levelId, s, true), benar: true, waktu: waktu(), durasiMs: 5000 });
  }
  const percobaan = [];
  if (misiSalahDulu) {
    percobaan.push(...kunciMisi(levelId, false).map((p) => ({ ...p, hasil: 'SALAH', petunjukDipakai: 0, waktu: waktu() })));
  }
  percobaan.push(...kunciMisi(levelId, true).map((p) => ({ ...p, hasil: 'BENAR', petunjukDipakai: 0, waktu: waktu() })));
  return { idKlien: crypto.randomUUID(), selesai: true, percobaan, jawabanSoal, ...(zonaWaktu && { zonaWaktu }) };
}

module.exports = { baca, spec, jejak, jawabanUntuk, kunciMisi, sesi };
