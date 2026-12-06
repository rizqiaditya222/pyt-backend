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
    expect(jumlah.rows[0]).toEqual({ bab: 4, level: 20 });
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

  describe('soal latihan', () => {
    const salinLevel = (folder, id, ubahSpec = (s) => s, ubahJejak = (j) => j) => {
      const spec = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'spec', `${id}.json`), 'utf8'));
      const jejak = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'generated', `${id}.jejak.json`), 'utf8'));
      fs.writeFileSync(path.join(folder, 'spec', `${id}.json`), JSON.stringify(ubahSpec(spec)));
      fs.writeFileSync(path.join(folder, 'generated', `${id}.jejak.json`), JSON.stringify(ubahJejak(jejak)));
    };
    const denganFolder = (isi) => {
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pyt-soal-'));
      try {
        fs.mkdirSync(path.join(folder, 'spec'));
        fs.mkdirSync(path.join(folder, 'generated'));
        isi(folder);
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    };

    it('L01-L20 masing-masing berisi 7 soal dan ikut tersimpan di spesifikasi', async () => {
      const ringkas = bacaData(DATA_DIR).map((d) => d.ringkas);
      for (const id of Array.from({ length: 20 }, (_, i) => `L${String(i + 1).padStart(2, '0')}`)) {
        expect(ringkas.find((l) => l.id === id)).toMatchObject({ soal: 7 });
      }
      await seed(uji.db, DATA_DIR);
      const { rows } = await uji.db.query(`SELECT spesifikasi FROM level WHERE id = 'L02'`);
      const soal = rows[0].spesifikasi.soal;
      expect(soal.map((s) => s.id)).toEqual(['L02-S1', 'L02-S2', 'L02-S3', 'L02-S4', 'L02-S5', 'L02-S6', 'L02-S7']);
      expect(soal[6]).toEqual({ id: 'L02-S7', jenis: 'misi', puzzle: 'L02-P1' });
    });

    it('varian soal digabung ke spesifikasi tanpa templat', async () => {
      await seed(uji.db, DATA_DIR);
      const { rows } = await uji.db.query(`SELECT spesifikasi FROM level WHERE id = 'L12'`);
      const { soal, varianSoal } = rows[0].spesifikasi;
      expect(Object.keys(varianSoal).sort()).toEqual(['L12-S1', 'L12-S2', 'L12-S4', 'L12-S5']);
      expect(varianSoal['L12-S1'].map((v) => v.varian)).toEqual([1, 2, 3]);
      expect(soal.some((s) => 'templat' in s)).toBe(false);
      // Benar/salah dan susun blok tidak bervarian.
      const { rows: l02 } = await uji.db.query(`SELECT spesifikasi FROM level WHERE id = 'L02'`);
      expect(Object.keys(l02[0].spesifikasi.varianSoal).sort()).toEqual(['L02-S1', 'L02-S2', 'L02-S3', 'L02-S4']);
    }, 60000); // seed penuh lewat tunnel bisa lebih dari 30 detik

    it('menolak varian yang tidak cocok dengan soalnya', () => denganFolder((folder) => {
      salinLevel(folder, 'L12', (s) => s);
      const isi = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'generated', 'L12.varian.json'), 'utf8'));
      isi.soal['L12-S1'][0].jenis = 'benar_salah';
      fs.writeFileSync(path.join(folder, 'generated', 'L12.varian.json'), JSON.stringify(isi));
      expect(() => bacaData(folder)).toThrow(/varian ke-1 L12-S1/);
    }));

    it('menolak id soal yang tidak berurutan', () => denganFolder((folder) => {
      salinLevel(folder, 'L01', (s) => { s.soal[2].id = 'L01-S9'; return s; });
      expect(() => bacaData(folder)).toThrow(/seharusnya L01-S3/);
    }));

    it('menolak misi yang tidak di S7 atau merujuk puzzle yang tidak ada', () => denganFolder((folder) => {
      salinLevel(folder, 'L01', (s) => { s.soal[6].puzzle = 'L01-P9'; return s; });
      expect(() => bacaData(folder)).toThrow(/L01-P9 tidak ada/);
      salinLevel(folder, 'L01', (s) => { s.soal[6].jenis = 'tebak_output'; return s; });
      expect(() => bacaData(folder)).toThrow(/misi harus tepat di S7/);
    }));

    it('menolak susun_blok tanpa jejak latihan BENAR', () => denganFolder((folder) => {
      salinLevel(folder, 'L02', (s) => s, (j) => { delete j.latihan; return j; });
      expect(() => bacaData(folder)).toThrow(/latihan L02-S5 tidak ada/);
      salinLevel(folder, 'L02', (s) => s, (j) => {
        Object.values(j.latihan['L02-S5'].jejak).forEach((x) => { x.hasil = 'SALAH'; });
        return j;
      });
      expect(() => bacaData(folder)).toThrow(/tidak punya jejak BENAR/);
    }));
  });
});
