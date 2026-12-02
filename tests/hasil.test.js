const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { siapkanDb, buatAppUji, DATA_DIR } = require('./bantu/db');
const { periksa } = require('../src/services/hasilService');

let uji;
let app;

const baca = (...bagian) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, ...bagian), 'utf8'));
const LEVEL_ADA = fs.readdirSync(path.join(DATA_DIR, 'spec')).filter((f) => /^L\d{2}\.json$/.test(f)).map((f) => f.slice(0, 3));

/** Kunci susunan pertama per puzzle yang jejaknya berhasil (atau tidak) menurut berkas jejak. */
function kunci(id, benar) {
  const { puzzle } = baca('generated', `${id}.jejak.json`);
  return Object.fromEntries(
    Object.entries(puzzle).map(([pid, p]) => [
      pid,
      Object.keys(p.susunan).find((k) => (p.jejak[p.susunan[k]].hasil === 'BENAR') === benar),
    ]),
  );
}

function kirimanBenar(id, waktu = '2026-12-02T06:00:00Z') {
  return {
    idKlien: crypto.randomUUID(),
    selesai: true,
    percobaan: Object.entries(kunci(id, true)).map(([puzzleId, kunciSusunan]) => ({
      puzzleId, kunciSusunan, hasil: 'BENAR', petunjukDipakai: 0, waktu,
    })),
  };
}

async function penggunaBaru() {
  const email = `p${crypto.randomBytes(4).toString('hex')}@contoh.id`;
  const res = await request(app).post('/auth/masuk').send({ email, kataSandi: 'rahasia123' });
  return { token: res.body.tokenAkses, id: res.body.pengguna.id };
}

const kirim = (token, id, isi) =>
  request(app).post(`/level/${id}/hasil`).set('Authorization', `Bearer ${token}`).send(isi);

async function statusPeta(token) {
  const { body } = await request(app).get('/peta').set('Authorization', `Bearer ${token}`);
  return { level: Object.fromEntries(body.level.map((l) => [l.id, l.status])), bab: body.bab };
}

beforeAll(async () => {
  uji = await siapkanDb();
  app = buatAppUji(uji.db);
});
afterAll(() => uji.bersihkan());

describe('POST /level/:id/hasil', () => {
  it('L01 selesai membuka L02, percobaan tersimpan, telur bab bertambah', async () => {
    const { token, id } = await penggunaBaru();
    const isi = kirimanBenar('L01');
    isi.percobaan.unshift({
      puzzleId: 'L01-P1', kunciSusunan: 'b1:0|d1:0', hasil: 'SALAH', petunjukDipakai: 1, waktu: '2026-12-02T05:59:00Z',
    });
    const res = await kirim(token, 'L01', isi);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      levelId: 'L01', status: 'SELESAI', levelBerikutnya: { id: 'L02', status: 'TERBUKA' }, duplikat: false,
    });

    const peta = await statusPeta(token);
    expect(peta.level).toMatchObject({ L01: 'SELESAI', L02: 'TERBUKA', L03: 'TERKUNCI' });
    expect(peta.bab[0].levelSelesai).toBe(1);

    const { rows } = await uji.db.query(
      'SELECT kunci_susunan, hasil, petunjuk_dipakai FROM percobaan WHERE pengguna_id = $1 ORDER BY waktu', [id],
    );
    expect(rows).toEqual([
      { kunci_susunan: 'b1:0|d1:0', hasil: 'SALAH', petunjuk_dipakai: 1 },
      { kunci_susunan: 'b1:0|b2:0', hasil: 'BENAR', petunjuk_dipakai: 0 },
    ]);
  });

  it('idKlien yang sama tidak diproses dua kali', async () => {
    const { token, id } = await penggunaBaru();
    const isi = kirimanBenar('L01');
    const pertama = await kirim(token, 'L01', isi);
    const kedua = await kirim(token, 'L01', isi);
    expect(kedua.status).toBe(200);
    expect(kedua.body).toEqual({ ...pertama.body, duplikat: true });
    const { rows } = await uji.db.query('SELECT count(*)::int AS n FROM percobaan WHERE pengguna_id = $1', [id]);
    expect(rows[0].n).toBe(1);
  });

  it('idKlien milik pengguna lain ditolak 409', async () => {
    const a = await penggunaBaru();
    const b = await penggunaBaru();
    const isi = kirimanBenar('L01');
    await kirim(a.token, 'L01', isi);
    const res = await kirim(b.token, 'L01', isi);
    expect(res.status).toBe(409);
    expect((await statusPeta(b.token)).level.L01).toBe('TERBUKA');
  });

  it('menolak selesai bila kunci susunan terakhir bukan jejak BENAR', async () => {
    const { token } = await penggunaBaru();
    const salah = kunci('L01', false)['L01-P1'];
    const isi = kirimanBenar('L01');
    isi.percobaan[0].kunciSusunan = salah;
    const res = await kirim(token, 'L01', isi);
    expect(res.status).toBe(422);
    expect(res.body.galat.kode).toBe('HASIL_TIDAK_SAH');
    expect((await statusPeta(token)).level).toMatchObject({ L01: 'TERBUKA', L02: 'TERKUNCI' });
  });

  it('menolak selesai bila percobaan BENAR bukan yang terakhir menurut waktu', async () => {
    const { token } = await penggunaBaru();
    const isi = kirimanBenar('L01', '2026-12-02T06:00:00Z');
    isi.percobaan.push({
      puzzleId: 'L01-P1', kunciSusunan: kunci('L01', false)['L01-P1'], hasil: 'SALAH', petunjukDipakai: 0,
      waktu: '2026-12-02T06:05:00Z',
    });
    expect((await kirim(token, 'L01', isi)).status).toBe(422);
  });

  it('kiriman yang ditolak bisa dikirim ulang dengan idKlien yang sama setelah diperbaiki', async () => {
    const { token } = await penggunaBaru();
    const isi = kirimanBenar('L01');
    const benar = isi.percobaan[0].kunciSusunan;
    isi.percobaan[0].kunciSusunan = 'tidak-ada';
    expect((await kirim(token, 'L01', isi)).status).toBe(422);
    isi.percobaan[0].kunciSusunan = benar;
    expect((await kirim(token, 'L01', isi)).body.duplikat).toBe(false);
  });

  it('menolak level yang masih terkunci', async () => {
    const { token } = await penggunaBaru();
    const res = await kirim(token, 'L02', kirimanBenar('L02'));
    expect(res.status).toBe(403);
    expect(res.body.galat.kode).toBe('LEVEL_TERKUNCI');
  });

  it('menolak puzzle yang bukan bagian level dan level yang tidak ada', async () => {
    const { token } = await penggunaBaru();
    const isi = kirimanBenar('L01');
    isi.percobaan[0].puzzleId = 'L02-P1';
    expect((await kirim(token, 'L01', isi)).status).toBe(422);
    expect((await kirim(token, 'L12', kirimanBenar('L01'))).status).toBe(404);
  });

  it('selesai: false hanya menyimpan percobaan', async () => {
    const { token, id } = await penggunaBaru();
    const isi = { ...kirimanBenar('L01'), selesai: false };
    isi.percobaan[0].hasil = 'SALAH';
    const res = await kirim(token, 'L01', isi);
    expect(res.body).toMatchObject({ status: 'TERBUKA', levelBerikutnya: { id: 'L02', status: 'TERKUNCI' } });
    const { rows } = await uji.db.query('SELECT count(*)::int AS n FROM percobaan WHERE pengguna_id = $1', [id]);
    expect(rows[0].n).toBe(1);
  });

  it('validasi bentuk kiriman', async () => {
    const { token } = await penggunaBaru();
    const isi = kirimanBenar('L01');
    for (const rusak of [
      { ...isi, idKlien: 'bukan-uuid' },
      { ...isi, selesai: 'ya' },
      { ...isi, percobaan: [{ ...isi.percobaan[0], hasil: 'MENANG' }] },
      { ...isi, percobaan: [{ ...isi.percobaan[0], waktu: 'kemarin' }] },
    ]) {
      const res = await kirim(token, 'L01', rusak);
      expect(res.status).toBe(400);
      expect(res.body.galat.kode).toBe('PERMINTAAN_TIDAK_VALID');
    }
  });

  it('mengulang level yang sudah selesai tidak mengubah status', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, 'L01', kirimanBenar('L01'));
    await kirim(token, 'L02', kirimanBenar('L02'));
    const res = await kirim(token, 'L01', kirimanBenar('L01'));
    expect(res.body).toMatchObject({ status: 'SELESAI', levelBerikutnya: { id: 'L02', status: 'SELESAI' } });
  });

  it('semua level berurutan: L03 membuka L04 di bab berikutnya, level terakhir yang ada membuka "Segera"', async () => {
    const { token } = await penggunaBaru();
    for (const id of LEVEL_ADA) {
      const res = await kirim(token, id, kirimanBenar(id));
      expect(res.status).toBe(200);
    }
    const peta = await statusPeta(token);
    for (const id of LEVEL_ADA) expect(peta.level[id]).toBe('SELESAI');
    expect(peta.bab.map((b) => b.levelSelesai)).toEqual([3, 3, 2, 0]);
    expect(peta.level.L09).toBe('TERBUKA');
    expect(peta.level.L10).toBe('TERKUNCI');
  });
});

describe('periksa (pencocokan kunci susunan ke jejak BENAR)', () => {
  it.each(LEVEL_ADA)('%s: setiap susunan diterima tepat bila jejaknya BENAR', (id) => {
    const spesifikasi = baca('spec', `${id}.json`);
    const jejak = baca('generated', `${id}.jejak.json`);
    for (const puzzle of spesifikasi.puzzle) {
      const jp = jejak.puzzle[puzzle.id];
      for (const [kunciSusunan, idJejak] of Object.entries(jp.susunan)) {
        const percobaan = spesifikasi.puzzle.map((p) => ({
          puzzleId: p.id,
          kunciSusunan: p.id === puzzle.id ? kunciSusunan : kunci(id, true)[p.id],
          hasil: 'BENAR',
          petunjukDipakai: 0,
          waktu: '2026-12-02T06:00:00Z',
        }));
        const lolos = () => periksa(spesifikasi, jejak, { selesai: true, percobaan });
        if (jp.jejak[idJejak].hasil === 'BENAR') expect(lolos).not.toThrow();
        else expect(lolos).toThrow(expect.objectContaining({ kode: 'HASIL_TIDAK_SAH' }));
      }
    }
  });
});
