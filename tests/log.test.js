const crypto = require('node:crypto');
const request = require('supertest');
const { siapkanDb, buatAppUji } = require('./bantu/db');
const { MAKS_BATCH, VERSI_SKEMA, JENIS_KEJADIAN } = require('../src/aturan/logAktivitas');

let uji;
let app;
let token;
let penggunaId;
const idSesi = crypto.randomUUID();

const kejadian = (urutan, tambahan = {}) => ({
  idKlien: crypto.randomUUID(),
  idSesi,
  urutan,
  jenis: 'layar_dibuka',
  waktuKlien: Date.UTC(2026, 11, 8, 3, 0, urutan),
  versiApp: '0.1.0',
  versiSkema: VERSI_SKEMA,
  data: { layar: 'beranda' },
  ...tambahan,
});

const kirim = (isi, t = token) => request(app).post('/log').set('Authorization', `Bearer ${t}`).send(isi);
const hitung = async () => Number((await uji.db.query('SELECT count(*) FROM log_aktivitas')).rows[0].count);

beforeAll(async () => {
  uji = await siapkanDb({ denganSeed: false });
  app = buatAppUji(uji.db);
  const res = await request(app).post('/auth/daftar').send({ nama: 'Uji', email: 'log@contoh.id', kataSandi: 'rahasia123' });
  token = res.body.tokenAkses;
  penggunaId = res.body.pengguna.id;
});
afterAll(() => uji.bersihkan());

describe('POST /log', () => {
  it('menolak tanpa token', async () => {
    const res = await request(app).post('/log').send({ kejadian: [kejadian(1)] });
    expect(res.status).toBe(401);
  });

  it('menyimpan batch dan memakai id pengguna dari token', async () => {
    const res = await kirim({ kejadian: [kejadian(1), kejadian(2, { jenis: 'jawab_soal', data: { benar: true } })] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ diterima: 2, duplikat: 0 });
    const { rows } = await uji.db.query('SELECT * FROM log_aktivitas ORDER BY urutan');
    expect(rows).toHaveLength(2);
    expect(rows[0].id_pengguna).toBe(penggunaId);
    expect(rows[1].data).toEqual({ benar: true });
    expect(rows[0].waktu_klien.toISOString()).toBe('2026-12-08T03:00:01.000Z');
    expect(rows[0].waktu_server).toBeInstanceOf(Date);
  });

  it('tidak menduplikasi kejadian yang dikirim ulang', async () => {
    const k = kejadian(10);
    const awal = await hitung();
    expect((await kirim({ kejadian: [k] })).body).toEqual({ diterima: 1, duplikat: 0 });
    expect((await kirim({ kejadian: [k, kejadian(11)] })).body).toEqual({ diterima: 1, duplikat: 1 });
    expect(await hitung()).toBe(awal + 2);
  });

  it('menolak jenis yang tidak dikenal tanpa menyimpan apa pun', async () => {
    const awal = await hitung();
    const res = await kirim({ kejadian: [kejadian(20), kejadian(21, { jenis: 'jenis_ngawur' })] });
    expect(res.status).toBe(400);
    expect(res.body.galat.kode).toBe('LOG_TIDAK_VALID');
    expect(await hitung()).toBe(awal);
  });

  it('menolak batch terlalu besar, batch kosong, dan data terlalu besar', async () => {
    const awal = await hitung();
    const besar = Array.from({ length: MAKS_BATCH + 1 }, (_, i) => kejadian(100 + i));
    expect((await kirim({ kejadian: besar })).status).toBe(400);
    expect((await kirim({ kejadian: [] })).status).toBe(400);
    expect((await kirim({ kejadian: [kejadian(30, { data: { pesan: 'x'.repeat(5000) } })] })).status).toBe(400);
    expect(await hitung()).toBe(awal);
  });

  it('menerima batch sebesar batas', async () => {
    const pas = Array.from({ length: MAKS_BATCH }, (_, i) => kejadian(200 + i));
    expect((await kirim({ kejadian: pas })).body).toEqual({ diterima: MAKS_BATCH, duplikat: 0 });
  });

  it('kamus berisi semua jenis kelompok A, B, dan C tanpa ganda', () => {
    expect(JENIS_KEJADIAN.size).toBe(23 + 13 + 7);
  });

  it('pengguna punya kode_responden (kosong) dan is_uji (false) bawaan', async () => {
    const { rows } = await uji.db.query('SELECT kode_responden, is_uji FROM pengguna WHERE id = $1', [penggunaId]);
    expect(rows[0]).toEqual({ kode_responden: null, is_uji: false });
  });
});
