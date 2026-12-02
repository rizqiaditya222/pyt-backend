const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { transaksi } = require('./pool');
const { BAB, LEVEL } = require('./katalog');

function bacaJson(berkas) {
  const teks = fs.readFileSync(berkas, 'utf8');
  return { teks, isi: JSON.parse(teks) };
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
    const { isi: spec } = bacaJson(path.join(folderSpec, nama));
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
    const versi = crypto.createHash('sha256').update(teks).digest('hex').slice(0, 16);
    return { id, spec, jejak, versi, ringkas: { id, puzzle: spec.puzzle.length, susunan, jejak: jumlahJejak, versi } };
  });
}

/**
 * Meng-upsert katalog bab dan level, lalu spesifikasi dan jejak setiap level di data/spec
 * (docs/06). Level yang belum punya data tetap ada dengan spesifikasi NULL.
 */
async function seed(pool, dataDir) {
  const data = bacaData(dataDir);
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
  });
  return data.map((d) => d.ringkas);
}

module.exports = { seed, bacaData };
