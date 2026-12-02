const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { siapkanDb, buatAppUji, DATA_DIR } = require('./bantu/db');

let uji;
let app;
let token;

const baca = (...bagian) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, ...bagian), 'utf8'));
const LEVEL_ADA = fs.readdirSync(path.join(DATA_DIR, 'spec')).filter((f) => /^L\d{2}\.json$/.test(f)).map((f) => f.slice(0, 3));

beforeAll(async () => {
  uji = await siapkanDb();
  app = buatAppUji(uji.db);
  const res = await request(app).post('/auth/masuk').send({ email: 'peta@contoh.id', kataSandi: 'rahasia123' });
  token = res.body.tokenAkses;
});
afterAll(() => uji.bersihkan());

const get = (alamat) => request(app).get(alamat).set('Authorization', `Bearer ${token}`);

describe('GET /peta', () => {
  it('pengguna baru: L01 terbuka, sisanya terkunci, telur 0', async () => {
    const res = await get('/peta');
    expect(res.status).toBe(200);
    expect(res.body.bab).toEqual([
      { urutan: 1, judul: 'Bukit Sarang', konsep: 'Variabel', levelSelesai: 0, jumlahLevel: 3 },
      { urutan: 2, judul: 'Hutan Jamur', konsep: 'Percabangan', levelSelesai: 0, jumlahLevel: 3 },
      { urutan: 3, judul: 'Sungai Batu', konsep: 'Perulangan for', levelSelesai: 0, jumlahLevel: 3 },
      { urutan: 4, judul: 'Tebing Angin', konsep: 'Perulangan while', levelSelesai: 0, jumlahLevel: 3 },
    ]);
    expect(res.body.level).toHaveLength(12);
    expect(res.body.level[0]).toEqual({ id: 'L01', bab: 1, urutan: 1, judul: 'Menetas', status: 'TERBUKA', tersedia: true });
    expect(res.body.level.slice(1).every((l) => l.status === 'TERKUNCI')).toBe(true);
  });

  it('tersedia hanya untuk level yang datanya sudah diimpor', async () => {
    const { body } = await get('/peta');
    for (const l of body.level) {
      expect(l.tersedia).toBe(LEVEL_ADA.includes(l.id));
    }
    expect(body.level.find((l) => l.id === 'L12')).toMatchObject({ bab: 4, urutan: 12, tersedia: false });
  });
});

describe('GET /level/:id dan /level/:id/jejak', () => {
  it.each(LEVEL_ADA)('%s: isi sama dengan data/spec dan data/generated', async (id) => {
    const spec = await get(`/level/${id}`);
    expect(spec.status).toBe(200);
    expect(spec.body).toEqual(baca('spec', `${id}.json`));
    const jejak = await get(`/level/${id}/jejak`);
    expect(jejak.status).toBe(200);
    expect(jejak.body).toEqual(baca('generated', `${id}.jejak.json`));
  });

  it('jejak memakai ETag sehingga bisa di-cache', async () => {
    const pertama = await get('/level/L01/jejak');
    expect(pertama.headers.etag).toMatch(/^"[0-9a-f]{16}"$/);
    const kedua = await get('/level/L01/jejak').set('If-None-Match', pertama.headers.etag);
    expect(kedua.status).toBe(304);
  });

  it('level yang belum diimpor atau tidak dikenal menjawab 404', async () => {
    for (const alamat of ['/level/L12', '/level/L12/jejak', '/level/X99']) {
      const res = await get(alamat);
      expect(res.status).toBe(404);
      expect(res.body.galat.kode).toBe('LEVEL_TIDAK_ADA');
    }
  });

  it('butuh token akses', async () => {
    expect((await request(app).get('/level/L01')).status).toBe(401);
  });
});
