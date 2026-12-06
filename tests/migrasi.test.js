const { siapkanDb } = require('./bantu/db');
const { migrasi } = require('../src/db/migrasi');

/**
 * Migrasi 008 (perluasan 20 level, 2026-12-06) memindahkan data pengguna dari nomor level lama
 * (12 level, 3 per bab) ke nomor baru. Basis data uji lain dimigrasi kosong, jadi pemindahannya diuji di sini
 * dengan katalog lama yang disusun manual.
 */
describe('migrasi 008: nomor level 12 -> 20', () => {
  let uji;
  beforeAll(async () => {
    uji = await siapkanDb({ denganSeed: false });
  });
  afterAll(() => uji.bersihkan());

  it('memindahkan progres, jawaban, dan tantangan ke id baru, lalu membuka level baru yang terlewati', async () => {
    const { db } = uji;
    await db.query("DELETE FROM migrasi WHERE nama = '008_level_20.sql'");
    await db.query("INSERT INTO bab (urutan, judul, konsep) SELECT n, 'Bab ' || n, 'k' FROM generate_series(1, 4) n");
    await db.query(`INSERT INTO level (id, bab_urutan, urutan, judul)
      SELECT 'L' || lpad(n::text, 2, '0'), (n - 1) / 3 + 1, n, 'Lama ' || n FROM generate_series(1, 12) n`);
    const { rows: [p] } = await db.query("INSERT INTO pengguna (email) VALUES ('lama@uji.id') RETURNING id");
    // Pengguna lama menyelesaikan L01-L03 (Salam) dan sedang di L04 (Jamur).
    for (const [id, status] of [['L01', 'SELESAI'], ['L02', 'SELESAI'], ['L03', 'SELESAI'], ['L04', 'TERBUKA']]) {
      await db.query('INSERT INTO progres_level (pengguna_id, level_id, status) VALUES ($1, $2, $3)', [p.id, id, status]);
    }
    await db.query(`INSERT INTO percobaan_soal (pengguna_id, level_id, soal_id, jawaban, benar, waktu, durasi_ms)
      VALUES ($1, 'L03', 'L03-S2', '0', true, now(), 1000), ($1, 'L12', 'L12-S1', '0', false, now(), 1000)`, [p.id]);
    await db.query(`INSERT INTO tantangan_harian (pengguna_id, tanggal, soal_id)
      VALUES ($1, '2026-12-05', ARRAY['L01-S1', 'L03-S4', 'L08-S2'])`, [p.id]);
    await db.query(`INSERT INTO kamus (konsep, urutan, level_id, isi) VALUES ('perulangan', 1, 'L09', '{}')`);

    expect(await migrasi(db)).toEqual(['008_level_20.sql']);

    const { rows: progres } = await db.query(
      'SELECT level_id, status FROM progres_level WHERE pengguna_id = $1 ORDER BY level_id', [p.id],
    );
    expect(progres).toEqual([
      { level_id: 'L01', status: 'SELESAI' }, { level_id: 'L02', status: 'SELESAI' },
      { level_id: 'L03', status: 'TERBUKA' }, { level_id: 'L04', status: 'TERBUKA' },
      { level_id: 'L05', status: 'SELESAI' }, { level_id: 'L06', status: 'TERBUKA' },
    ]);
    const { rows: soal } = await db.query('SELECT level_id, soal_id FROM percobaan_soal ORDER BY id');
    expect(soal).toEqual([{ level_id: 'L05', soal_id: 'L05-S2' }, { level_id: 'L20', soal_id: 'L20-S1' }]);
    const { rows: [t] } = await db.query('SELECT soal_id FROM tantangan_harian');
    expect(t.soal_id).toEqual(['L01-S1', 'L05-S4', 'L12-S2']);
    const { rows: [k] } = await db.query('SELECT level_id FROM kamus');
    expect(k.level_id).toBe('L15');
  });
});
