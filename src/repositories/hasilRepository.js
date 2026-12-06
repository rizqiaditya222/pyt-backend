/** Mengembalikan false bila idKlien sudah pernah diterima. */
async function catatKiriman(db, { idKlien, penggunaId, levelId }) {
  const { rowCount } = await db.query(
    `INSERT INTO kiriman_hasil (id_klien, pengguna_id, level_id) VALUES ($1, $2, $3)
     ON CONFLICT (id_klien) DO NOTHING`,
    [idKlien, penggunaId, levelId],
  );
  return rowCount === 1;
}

async function cariKiriman(db, idKlien) {
  const { rows } = await db.query('SELECT * FROM kiriman_hasil WHERE id_klien = $1', [idKlien]);
  return rows[0] ?? null;
}

async function simpanPercobaan(db, { penggunaId, levelId, idKlien, percobaan }) {
  if (percobaan.length === 0) return;
  await db.query(
    `INSERT INTO percobaan (pengguna_id, level_id, id_klien, puzzle_id, kunci_susunan, hasil, petunjuk_dipakai, waktu)
     SELECT $1, $2, $3, p.puzzle_id, p.kunci_susunan, p.hasil, p.petunjuk_dipakai, p.waktu
       FROM jsonb_to_recordset($4::jsonb)
         AS p(puzzle_id text, kunci_susunan text, hasil text, petunjuk_dipakai integer, waktu timestamptz)`,
    [
      penggunaId,
      levelId,
      idKlien,
      JSON.stringify(percobaan.map((p) => ({
        puzzle_id: p.puzzleId,
        kunci_susunan: p.kunciSusunan,
        hasil: p.hasil,
        petunjuk_dipakai: p.petunjukDipakai,
        waktu: p.waktu,
      }))),
    ],
  );
}

async function simpanJawabanSoal(db, { penggunaId, levelId, idKlien, jawabanSoal }) {
  if (jawabanSoal.length === 0) return;
  await db.query(
    `INSERT INTO percobaan_soal (pengguna_id, level_id, id_klien, soal_id, varian, jawaban, benar, waktu, durasi_ms)
     SELECT $1, $2, $3, j.soal_id, j.varian, j.jawaban, j.benar, j.waktu, j.durasi_ms
       FROM jsonb_to_recordset($4::jsonb)
         AS j(soal_id text, varian smallint, jawaban text, benar boolean, waktu timestamptz, durasi_ms integer)`,
    [
      penggunaId,
      levelId,
      idKlien,
      JSON.stringify(jawabanSoal.map((j) => ({
        soal_id: j.soalId,
        varian: j.varian ?? 0,
        jawaban: j.jawaban,
        benar: j.benar,
        waktu: j.waktu,
        durasi_ms: j.durasiMs,
      }))),
    ],
  );
}

module.exports = { catatKiriman, cariKiriman, simpanPercobaan, simpanJawabanSoal };
