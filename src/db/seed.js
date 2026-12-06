const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { transaksi } = require('./pool');
const { BAB, LEVEL } = require('./katalog');
const { KONSEP } = require('../aturan/latihan');

function bacaJson(berkas) {
  const teks = fs.readFileSync(berkas, 'utf8');
  return { teks, isi: JSON.parse(teks) };
}

const JENIS_SOAL = new Set(['tebak_output', 'benar_salah', 'isi_rumpang', 'lacak_variabel', 'cari_bug', 'susun_blok', 'misi']);

/**
 * Bentuk soal level (docs/05 §Soal latihan): bila ada, tepat 7 soal Lxx-S1..S7, S7 misi yang
 * merujuk puzzle level itu, dan setiap susun_blok punya jejak latihan dengan susunan BENAR.
 * Isi soal diperiksa tools/verifikasi_soal sebelum data masuk repo.
 */
function periksaSoal(id, spec, jejak) {
  const soal = spec.soal;
  if (soal === undefined) return;
  if (!Array.isArray(soal) || soal.length !== 7) throw new Error(`${id}: soal harus berisi 7 soal.`);
  const puzzle = new Set(spec.puzzle.map((p) => p.id));
  const idSoal = new Set(soal.map((s) => s.id));
  for (const sid of Object.keys(spec.varianSoal ?? {})) {
    if (!idSoal.has(sid)) throw new Error(`${id}.varian.json: soal ${sid} tidak ada di level ini.`);
  }
  soal.forEach((s, i) => {
    const harapan = `${id}-S${i + 1}`;
    if (s.id !== harapan) throw new Error(`${id}: soal ke-${i + 1} ber-id ${s.id}, seharusnya ${harapan}.`);
    if (!JENIS_SOAL.has(s.jenis)) throw new Error(`${s.id}: jenis ${s.jenis} tidak dikenal.`);
    if ((i === 6) !== (s.jenis === 'misi')) throw new Error(`${s.id}: misi harus tepat di S7.`);
    if (s.jenis === 'misi' && !puzzle.has(s.puzzle)) throw new Error(`${s.id}: puzzle ${s.puzzle} tidak ada.`);
    const varian = spec.varianSoal?.[s.id];
    if (varian) {
      if (!['tebak_output', 'isi_rumpang', 'lacak_variabel', 'cari_bug'].includes(s.jenis)) {
        throw new Error(`${s.id}: jenis ${s.jenis} tidak boleh bervarian.`);
      }
      varian.forEach((v, k) => {
        if (v.id !== s.id || v.jenis !== s.jenis || v.varian !== k + 1) {
          throw new Error(`${id}.varian.json: varian ke-${k + 1} ${s.id} tidak cocok (id, jenis, atau nomor varian).`);
        }
      });
    }
    if (s.jenis === 'susun_blok') {
      const jl = jejak.latihan?.[s.id];
      if (!jl) throw new Error(`${id}.jejak.json: latihan ${s.id} tidak ada. Jalankan precompute dulu.`);
      if (!Object.values(jl.jejak).some((j) => j.hasil === 'BENAR')) {
        throw new Error(`${id}.jejak.json: latihan ${s.id} tidak punya jejak BENAR.`);
      }
    }
  });
}

/**
 * Varian soal dari data/generated/Lxx.varian.json (tools/varian_soal) digabung ke spesifikasi sebagai
 * `varianSoal`, sehingga GET /level/:id ikut mengirimnya. `templat` (bahan generator) dibuang dari soal.
 */
function gabungVarian(spec, folderJejak, id) {
  const soal = spec.soal?.map((s) => {
    const salinan = { ...s };
    delete salinan.templat;
    return salinan;
  });
  const berkas = path.join(folderJejak, `${id}.varian.json`);
  if (!fs.existsSync(berkas)) return soal ? { ...spec, soal } : spec;
  const { isi } = bacaJson(berkas);
  if (isi.level !== id) throw new Error(`${id}.varian.json: level ${isi.level} tidak sama.`);
  return { ...spec, soal, varianSoal: isi.soal };
}

/**
 * Membaca semua data/spec/Lxx.json beserta data/generated/Lxx.jejak.json dan memeriksa
 * keduanya cocok dengan katalog. Galat dilempar sebelum basis data disentuh.
 */
function bacaData(dataDir) {
  const folderSpec = path.join(dataDir, 'spec');
  const folderJejak = path.join(dataDir, 'generated');
  const katalog = new Map(LEVEL.map((l) => [l.id, l]));
  const berkas = fs.readdirSync(folderSpec).filter((f) => /^L\d{2}\.json$/.test(f)).sort();

  return berkas.map((nama) => {
    const id = nama.slice(0, 3);
    const spec = gabungVarian(bacaJson(path.join(folderSpec, nama)).isi, folderJejak, id);
    const posisi = katalog.get(id);
    if (!posisi) throw new Error(`${nama}: ${id} tidak ada di katalog.`);
    if (spec.id !== id) throw new Error(`${nama}: id ${spec.id} tidak sama dengan nama berkas.`);
    if (spec.bab !== posisi.bab || spec.urutan !== posisi.urutan) {
      throw new Error(`${nama}: bab/urutan (${spec.bab}/${spec.urutan}) berbeda dari katalog (${posisi.bab}/${posisi.urutan}).`);
    }

    const berkasJejak = path.join(folderJejak, `${id}.jejak.json`);
    if (!fs.existsSync(berkasJejak)) throw new Error(`${id}: ${berkasJejak} tidak ada. Jalankan precompute dulu.`);
    const { teks, isi: jejak } = bacaJson(berkasJejak);
    if (jejak.level !== id) throw new Error(`${id}.jejak.json: level ${jejak.level} tidak sama.`);

    let susunan = 0;
    let jumlahJejak = 0;
    for (const puzzle of spec.puzzle) {
      const jp = jejak.puzzle?.[puzzle.id];
      if (!jp) throw new Error(`${id}.jejak.json: puzzle ${puzzle.id} tidak ada.`);
      const adaBenar = Object.values(jp.jejak).some((j) => j.hasil === 'BENAR');
      if (!adaBenar) throw new Error(`${id}.jejak.json: puzzle ${puzzle.id} tidak punya jejak BENAR.`);
      susunan += Object.keys(jp.susunan).length;
      jumlahJejak += Object.keys(jp.jejak).length;
    }
    periksaSoal(id, spec, jejak);
    const versi = crypto.createHash('sha256').update(teks).digest('hex').slice(0, 16);
    const soal = spec.soal?.length ?? 0;
    return { id, spec, jejak, versi, ringkas: { id, puzzle: spec.puzzle.length, soal, susunan, jejak: jumlahJejak, versi } };
  });
}

/**
 * Kartu Kamus dari data/kamus/<konsep>.json (docs/08 M12), urut daftar konsep. Isi dan contoh kode
 * diperiksa tools/verifikasi_soal; di sini hanya bentuk dan levelnya.
 */
function bacaKamus(dataDir) {
  const folder = path.join(dataDir, 'kamus');
  if (!fs.existsSync(folder)) return [];
  const levelAda = new Set(LEVEL.map((l) => l.id));
  return fs.readdirSync(folder).filter((f) => f.endsWith('.json')).map((nama) => {
    const { isi } = bacaJson(path.join(folder, nama));
    const urutan = KONSEP.indexOf(isi.konsep);
    if (urutan === -1 || nama !== `${isi.konsep}.json`) throw new Error(`kamus/${nama}: konsep ${isi.konsep} tidak dikenal.`);
    if (!levelAda.has(isi.level)) throw new Error(`kamus/${nama}: level ${isi.level} tidak ada di katalog.`);
    for (const f of ['judul', 'ringkas', 'penjelasan', 'contoh', 'ingat']) {
      if (typeof isi[f] !== 'string' || !isi[f].trim()) throw new Error(`kamus/${nama}: ${f} kosong.`);
    }
    return { konsep: isi.konsep, urutan, level: isi.level, isi };
  }).sort((a, b) => a.urutan - b.urutan);
}

/**
 * Meng-upsert katalog bab dan level, lalu spesifikasi dan jejak setiap level di data/spec
 * (docs/06). Level yang belum punya data tetap ada dengan spesifikasi NULL.
 */
async function seed(pool, dataDir) {
  const data = bacaData(dataDir);
  const kamus = bacaKamus(dataDir);
  await transaksi(pool, async (client) => {
    for (const b of BAB) {
      await client.query(
        `INSERT INTO bab (urutan, judul, konsep) VALUES ($1, $2, $3)
         ON CONFLICT (urutan) DO UPDATE SET judul = EXCLUDED.judul, konsep = EXCLUDED.konsep`,
        [b.urutan, b.judul, b.konsep],
      );
    }
    for (const l of LEVEL) {
      await client.query(
        `INSERT INTO level (id, bab_urutan, urutan, judul) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET bab_urutan = EXCLUDED.bab_urutan, urutan = EXCLUDED.urutan, judul = EXCLUDED.judul`,
        [l.id, l.bab, l.urutan, l.judul],
      );
    }
    for (const d of data) {
      await client.query('UPDATE level SET spesifikasi = $2::jsonb, judul = $3 WHERE id = $1', [
        d.id, JSON.stringify(d.spec), d.spec.judul,
      ]);
      await client.query(
        `INSERT INTO jejak_level (level_id, isi, versi) VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (level_id) DO UPDATE SET isi = EXCLUDED.isi, versi = EXCLUDED.versi`,
        [d.id, JSON.stringify(d.jejak), d.versi],
      );
    }
    await client.query('DELETE FROM kamus WHERE NOT (konsep = ANY($1::text[]))', [kamus.map((k) => k.konsep)]);
    for (const k of kamus) {
      await client.query(
        `INSERT INTO kamus (konsep, urutan, level_id, isi) VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (konsep) DO UPDATE SET urutan = EXCLUDED.urutan, level_id = EXCLUDED.level_id, isi = EXCLUDED.isi`,
        [k.konsep, k.urutan, k.level, JSON.stringify(k.isi)],
      );
    }
  });
  return data.map((d) => d.ringkas);
}

module.exports = { seed, bacaData, bacaKamus };
