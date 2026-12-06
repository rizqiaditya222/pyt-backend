/** Data Review, Tantangan Harian, Kamus, dan Peringkat (docs/08 M12, M13). */

/** Semua soal latihan (tanpa misi) dari spesifikasi level yang sudah diimpor. */
async function katalogSoal(db) {
  const { rows } = await db.query(
    `SELECT l.id AS level_id, l.urutan, l.bab_urutan AS bab, s->>'id' AS soal_id, s->>'konsep' AS konsep, s->>'jenis' AS jenis,
            COALESCE(jsonb_array_length(l.spesifikasi->'varianSoal'->(s->>'id')), 0) AS jumlah_varian
       FROM level l, jsonb_array_elements(COALESCE(l.spesifikasi->'soal', '[]'::jsonb)) s
      WHERE s->>'jenis' <> 'misi'
      ORDER BY l.urutan, s->>'id'`,
  );
  return rows.map((r) => ({
    soalId: r.soal_id, levelId: r.level_id, levelUrutan: r.urutan, bab: r.bab, konsep: r.konsep, jenis: r.jenis,
    jumlahVarian: r.jumlah_varian,
  }));
}

/** Jawaban soal latihan pengguna, urut waktu, beserta jenis kiriman asalnya. */
async function riwayat(db, penggunaId) {
  const { rows } = await db.query(
    `SELECT ps.soal_id, ps.benar, ps.waktu, COALESCE(k.jenis, 'LEVEL') AS jenis
       FROM percobaan_soal ps LEFT JOIN kiriman_hasil k ON k.id_klien = ps.id_klien
      WHERE ps.pengguna_id = $1
      ORDER BY ps.waktu, ps.id`,
    [penggunaId],
  );
  return rows.map((r) => ({ soalId: r.soal_id, benar: r.benar, waktu: r.waktu, jenis: r.jenis }));
}

async function catatKiriman(db, { idKlien, penggunaId, jenis }) {
  const { rowCount } = await db.query(
    `INSERT INTO kiriman_hasil (id_klien, pengguna_id, jenis) VALUES ($1, $2, $3)
     ON CONFLICT (id_klien) DO NOTHING`,
    [idKlien, penggunaId, jenis],
  );
  return rowCount === 1;
}

/** Jawaban sesi Review atau Tantangan; setiap baris membawa levelnya sendiri. */
async function simpanJawaban(db, { penggunaId, idKlien, jawaban }) {
  if (jawaban.length === 0) return;
  await db.query(
    `INSERT INTO percobaan_soal (pengguna_id, level_id, id_klien, soal_id, varian, jawaban, benar, waktu, durasi_ms)
     SELECT $1, j.level_id, $2, j.soal_id, j.varian, j.jawaban, j.benar, j.waktu, j.durasi_ms
       FROM jsonb_to_recordset($3::jsonb)
         AS j(level_id text, soal_id text, varian smallint, jawaban text, benar boolean, waktu timestamptz, durasi_ms integer)`,
    [
      penggunaId,
      idKlien,
      JSON.stringify(jawaban.map((j) => ({
        level_id: j.levelId, soal_id: j.soalId, varian: j.varian ?? 0, jawaban: j.jawaban, benar: j.benar, waktu: j.waktu, durasi_ms: j.durasiMs,
      }))),
    ],
  );
}

async function tantangan(db, penggunaId, tanggal) {
  const { rows } = await db.query(
    `SELECT to_char(tanggal, 'YYYY-MM-DD') AS tanggal, soal_id, selesai FROM tantangan_harian
      WHERE pengguna_id = $1 AND tanggal = $2`,
    [penggunaId, tanggal],
  );
  return rows[0] ?? null;
}

/** Membuat tantangan hari itu bila belum ada (permintaan bersamaan mendapat baris yang sama). */
async function buatTantangan(db, penggunaId, tanggal, soalId) {
  await db.query(
    `INSERT INTO tantangan_harian (pengguna_id, tanggal, soal_id) VALUES ($1, $2, $3)
     ON CONFLICT (pengguna_id, tanggal) DO NOTHING`,
    [penggunaId, tanggal, soalId],
  );
  return tantangan(db, penggunaId, tanggal);
}

/** Mengembalikan true bila tantangan baru ditandai selesai oleh kiriman ini. */
async function selesaikanTantangan(db, { penggunaId, tanggal, idKlien }) {
  const { rowCount } = await db.query(
    `UPDATE tantangan_harian SET selesai = true, id_klien = $3
      WHERE pengguna_id = $1 AND tanggal = $2 AND NOT selesai`,
    [penggunaId, tanggal, idKlien],
  );
  return rowCount === 1;
}

async function tanggalTantanganSelesai(db, penggunaId, dari, sampai) {
  const { rows } = await db.query(
    `SELECT to_char(tanggal, 'YYYY-MM-DD') AS tanggal FROM tantangan_harian
      WHERE pengguna_id = $1 AND selesai AND tanggal BETWEEN $2 AND $3`,
    [penggunaId, dari, sampai],
  );
  return new Set(rows.map((r) => r.tanggal));
}

async function kamus(db) {
  const { rows } = await db.query('SELECT level_id, isi FROM kamus ORDER BY urutan');
  return rows;
}

/** XP setiap pengguna dalam rentang tanggal (tanggal lokal masing-masing), terbanyak dulu. */
async function xpPekan(db, dari, sampai) {
  const { rows } = await db.query(
    `SELECT p.id, p.email, p.nama, p.foto_profil, COALESCE(SUM(x.jumlah), 0)::int AS xp
       FROM pengguna p
       LEFT JOIN xp_log x ON x.pengguna_id = p.id AND x.tanggal BETWEEN $1 AND $2
      GROUP BY p.id, p.email, p.nama, p.foto_profil, p.dibuat_pada
      ORDER BY xp DESC, p.dibuat_pada`,
    [dari, sampai],
  );
  return rows;
}

module.exports = {
  katalogSoal,
  riwayat,
  catatKiriman,
  simpanJawaban,
  tantangan,
  buatTantangan,
  selesaikanTantangan,
  tanggalTantanganSelesai,
  kamus,
  xpPekan,
};
