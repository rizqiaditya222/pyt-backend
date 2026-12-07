/** Menyimpan kejadian log. Kejadian dengan id_klien yang sudah ada diabaikan (kirim ulang dari antrean luring). */
async function simpanBatch(db, penggunaId, kejadian) {
  const { rowCount } = await db.query(
    `INSERT INTO log_aktivitas (id_klien, id_pengguna, id_sesi, urutan, jenis, waktu_klien, versi_app, versi_skema, data)
     SELECT k.id_klien, $1, k.id_sesi, k.urutan, k.jenis, to_timestamp(k.waktu_klien / 1000.0), k.versi_app, k.versi_skema, k.data
       FROM jsonb_to_recordset($2::jsonb)
         AS k(id_klien uuid, id_sesi uuid, urutan integer, jenis text, waktu_klien double precision,
              versi_app text, versi_skema integer, data jsonb)
     ON CONFLICT (id_klien) DO NOTHING`,
    [
      penggunaId,
      JSON.stringify(kejadian.map((k) => ({
        id_klien: k.idKlien,
        id_sesi: k.idSesi,
        urutan: k.urutan,
        jenis: k.jenis,
        waktu_klien: k.waktuKlien,
        versi_app: k.versiApp,
        versi_skema: k.versiSkema,
        data: k.data,
      }))),
    ],
  );
  return rowCount;
}

module.exports = { simpanBatch };
