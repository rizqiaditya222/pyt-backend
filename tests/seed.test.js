const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { siapkanDb, DATA_DIR } = require('./bantu/db');
const { seed, bacaData } = require('../src/db/seed');
const { migrasi } = require('../src/db/migrasi');

let uji;

beforeAll(async () => {
  uji = await siapkanDb({ denganSeed: false });
});
afterAll(() => uji.bersihkan());

describe('seed', () => {
  it('mengimpor L01 dan L02 (dan level lain di data/spec) beserta jejaknya', async () => {
    const ringkas = await seed(uji.db, DATA_DIR);
    const id = ringkas.map((l) => l.id);
    expect(id).toEqual(expect.arrayContaining(['L01', 'L02']));
    expect(ringkas.find((l) => l.id === 'L01')).toMatchObject({ puzzle: 1, susunan: 6, jejak: 5 });
    expect(ringkas.find((l) => l.id === 'L02')).toMatchObject({ puzzle: 1, susunan: 12, jejak: 7 });

    const { rows } = await uji.db.query(
      `SELECT l.id FROM level l JOIN jejak_level j ON j.level_id = l.id WHERE l.spesifikasi IS NOT NULL ORDER BY l.id`,
    );
    expect(rows.map((r) => r.id)).toEqual(id);
    const jumlah = await uji.db.query('SELECT (SELECT count(*) FROM bab)::int AS bab, (SELECT count(*) FROM level)::int AS level');
    expect(jumlah.rows[0]).toEqual({ bab: 4, level: 12 });
  });

  it('bisa dijalankan ulang tanpa menggandakan data', async () => {
    await seed(uji.db, DATA_DIR);
    const { rows } = await uji.db.query('SELECT count(*)::int AS n FROM jejak_level');
    expect(rows[0].n).toBe(bacaData(DATA_DIR).length);
  });

  it('migrasi yang sudah dijalankan tidak diulang', async () => {
    expect(await migrasi(uji.db)).toEqual([]);
  });

  it('gagal sebelum menyentuh basis data bila jejak tidak ada', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pyt-seed-'));
    try {
      fs.mkdirSync(path.join(folder, 'spec'));
      fs.mkdirSync(path.join(folder, 'generated'));
      fs.copyFileSync(path.join(DATA_DIR, 'spec', 'L01.json'), path.join(folder, 'spec', 'L01.json'));
      expect(() => bacaData(folder)).toThrow(/precompute/);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});
