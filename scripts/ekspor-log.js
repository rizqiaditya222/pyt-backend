// Ekspor log aktivitas ke CSV, tanpa akun uji (is_uji). Pemakaian: node scripts/ekspor-log.js [berkas.csv]
// Tanpa argumen, CSV ditulis ke stdout. Baca DATABASE_URL dari .env. Kolom pengguna diganti kode_responden.
const fs = require('node:fs');
const config = require('../src/config');
const { buatPool } = require('../src/db/pool');

const KOLOM = ['id', 'id_klien', 'kode_responden', 'id_sesi', 'urutan', 'jenis', 'waktu_klien', 'waktu_server', 'versi_app', 'versi_skema', 'data'];

function sel(nilai) {
  if (nilai === null || nilai === undefined) return '';
  const teks = nilai instanceof Date ? nilai.toISOString() : typeof nilai === 'object' ? JSON.stringify(nilai) : String(nilai);
  return /[",\n\r]/.test(teks) ? `"${teks.replaceAll('"', '""')}"` : teks;
}

async function utama(tujuan) {
  const pool = buatPool(config.databaseUrl);
  try {
    const { rows } = await pool.query(
      `SELECT l.id, l.id_klien, p.kode_responden, l.id_sesi, l.urutan, l.jenis, l.waktu_klien, l.waktu_server,
              l.versi_app, l.versi_skema, l.data
         FROM log_aktivitas l JOIN pengguna p ON p.id = l.id_pengguna
        WHERE NOT p.is_uji
        ORDER BY l.id_pengguna, l.waktu_klien, l.id_sesi, l.urutan`,
    );
    const baris = [KOLOM.join(','), ...rows.map((r) => KOLOM.map((k) => sel(r[k])).join(','))].join('\n') + '\n';
    if (tujuan) fs.writeFileSync(tujuan, baris);
    else process.stdout.write(baris);
    console.error(`${rows.length} kejadian diekspor`);
  } finally {
    await pool.end();
  }
}

utama(process.argv[2]).catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
