const request = require('supertest');
const jwt = require('jsonwebtoken');
const { siapkanDb, buatAppUji, CONFIG_UJI } = require('./bantu/db');

let uji;
let app;

// Verifikasi Google palsu: ID token berbentuk "google:<sub>:<email>[:belum]".
async function googlePalsu(idToken) {
  const [awal, sub, email, status] = idToken.split(':');
  if (awal !== 'google') throw new Error('token rusak');
  return { sub, email, email_verified: status !== 'belum' };
}

beforeAll(async () => {
  uji = await siapkanDb({ denganSeed: false });
  app = buatAppUji(uji.db, { verifikasiGoogle: googlePalsu });
});
afterAll(() => uji.bersihkan());

const masuk = (email, kataSandi) => request(app).post('/auth/masuk').send({ email, kataSandi });

describe('POST /auth/masuk', () => {
  it('email baru langsung dibuatkan akun', async () => {
    const res = await masuk('baru@contoh.id', 'rahasia123');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      tokenAkses: expect.any(String),
      tokenRefresh: expect.any(String),
      pengguna: { id: expect.any(String), email: 'baru@contoh.id', baru: true },
    });
    const { rows } = await uji.db.query('SELECT kata_sandi_hash FROM pengguna WHERE email = $1', ['baru@contoh.id']);
    expect(rows[0].kata_sandi_hash).toMatch(/^\$2[aby]\$/);
    expect(rows[0].kata_sandi_hash).not.toContain('rahasia123');
  });

  it('email lama dengan sandi benar masuk ke akun yang sama', async () => {
    const pertama = await masuk('lama@contoh.id', 'rahasia123');
    const kedua = await masuk('  LAMA@contoh.id ', 'rahasia123');
    expect(kedua.status).toBe(200);
    expect(kedua.body.pengguna).toEqual({ id: pertama.body.pengguna.id, email: 'lama@contoh.id', baru: false });
  });

  it('sandi salah untuk email yang sudah ada menjawab 401 SANDI_SALAH', async () => {
    await masuk('salah@contoh.id', 'rahasia123');
    const res = await masuk('salah@contoh.id', 'rahasia124');
    expect(res.status).toBe(401);
    expect(res.body.galat.kode).toBe('SANDI_SALAH');
  });

  it('sandi kurang dari 8 karakter menjawab 400', async () => {
    const res = await masuk('pendek@contoh.id', '1234567');
    expect(res.status).toBe(400);
    expect(res.body.galat.kode).toBe('SANDI_TIDAK_VALID');
  });

  it('email tidak valid menjawab 400 EMAIL_TIDAK_VALID', async () => {
    const res = await masuk('bukan-email', 'rahasia123');
    expect(res.status).toBe(400);
    expect(res.body.galat).toEqual({ kode: 'EMAIL_TIDAK_VALID', pesan: expect.any(String) });
  });

  it('akun Google saja tidak bisa masuk dengan sandi', async () => {
    await request(app).post('/auth/google').send({ idToken: 'google:sub-g1:hanyagoogle@contoh.id' });
    const res = await masuk('hanyagoogle@contoh.id', 'rahasia123');
    expect(res.status).toBe(401);
    expect(res.body.galat.kode).toBe('MASUK_DENGAN_GOOGLE');
  });
});

describe('POST /auth/google', () => {
  it('membuat akun baru, lalu masuk ke akun yang sama', async () => {
    const pertama = await request(app).post('/auth/google').send({ idToken: 'google:sub-a:a@contoh.id' });
    expect(pertama.status).toBe(200);
    expect(pertama.body.pengguna).toMatchObject({ email: 'a@contoh.id', baru: true });
    const kedua = await request(app).post('/auth/google').send({ idToken: 'google:sub-a:a@contoh.id' });
    expect(kedua.body.pengguna).toEqual({ ...pertama.body.pengguna, baru: false });
  });

  it('menautkan akun email yang sudah ada dengan email Google yang sama', async () => {
    const email = await masuk('tautan@contoh.id', 'rahasia123');
    const google = await request(app).post('/auth/google').send({ idToken: 'google:sub-t:tautan@contoh.id' });
    expect(google.body.pengguna).toEqual({ id: email.body.pengguna.id, email: 'tautan@contoh.id', baru: false });
    expect((await masuk('tautan@contoh.id', 'rahasia123')).status).toBe(200);
  });

  it('menolak token yang gagal diverifikasi atau email belum terverifikasi', async () => {
    const rusak = await request(app).post('/auth/google').send({ idToken: 'palsu' });
    expect(rusak.status).toBe(401);
    expect(rusak.body.galat.kode).toBe('TOKEN_GOOGLE_TIDAK_VALID');
    const belum = await request(app).post('/auth/google').send({ idToken: 'google:sub-b:b@contoh.id:belum' });
    expect(belum.status).toBe(401);
  });
});

describe('POST /auth/refresh', () => {
  it('menukar token refresh dengan pasangan baru dan menolak token lama', async () => {
    const { body: awal } = await masuk('refresh@contoh.id', 'rahasia123');
    const res = await request(app).post('/auth/refresh').send({ tokenRefresh: awal.tokenRefresh });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tokenAkses: expect.any(String), tokenRefresh: expect.any(String) });
    expect(res.body.tokenRefresh).not.toBe(awal.tokenRefresh);

    const peta = await request(app).get('/peta').set('Authorization', `Bearer ${res.body.tokenAkses}`);
    expect(peta.status).toBe(200);

    const ulang = await request(app).post('/auth/refresh').send({ tokenRefresh: awal.tokenRefresh });
    expect(ulang.status).toBe(401);
    expect(ulang.body.galat.kode).toBe('TOKEN_TIDAK_VALID');
  });

  it('token lama yang dipakai ulang mencabut semua sesi pengguna itu', async () => {
    const { body: awal } = await masuk('bocor@contoh.id', 'rahasia123');
    const { body: baru } = await request(app).post('/auth/refresh').send({ tokenRefresh: awal.tokenRefresh });
    await request(app).post('/auth/refresh').send({ tokenRefresh: awal.tokenRefresh });
    const res = await request(app).post('/auth/refresh').send({ tokenRefresh: baru.tokenRefresh });
    expect(res.status).toBe(401);
  });

  it('token akses tidak bisa dipakai sebagai token refresh, dan sebaliknya', async () => {
    const { body } = await masuk('tukar@contoh.id', 'rahasia123');
    expect((await request(app).post('/auth/refresh').send({ tokenRefresh: body.tokenAkses })).status).toBe(401);
    expect((await request(app).get('/peta').set('Authorization', `Bearer ${body.tokenRefresh}`)).status).toBe(401);
  });
});

describe('POST /auth/keluar', () => {
  it('mencabut token refresh', async () => {
    const { body } = await masuk('keluar@contoh.id', 'rahasia123');
    const res = await request(app)
      .post('/auth/keluar')
      .set('Authorization', `Bearer ${body.tokenAkses}`)
      .send({ tokenRefresh: body.tokenRefresh });
    expect(res.status).toBe(204);
    const refresh = await request(app).post('/auth/refresh').send({ tokenRefresh: body.tokenRefresh });
    expect(refresh.status).toBe(401);
  });

  it('butuh token akses', async () => {
    const { body } = await masuk('keluar2@contoh.id', 'rahasia123');
    const res = await request(app).post('/auth/keluar').send({ tokenRefresh: body.tokenRefresh });
    expect(res.status).toBe(401);
  });

  it('tidak bisa mencabut token milik pengguna lain', async () => {
    const { body: a } = await masuk('keluar-a@contoh.id', 'rahasia123');
    const { body: b } = await masuk('keluar-b@contoh.id', 'rahasia123');
    const res = await request(app)
      .post('/auth/keluar')
      .set('Authorization', `Bearer ${a.tokenAkses}`)
      .send({ tokenRefresh: b.tokenRefresh });
    expect(res.status).toBe(401);
    expect((await request(app).post('/auth/refresh').send({ tokenRefresh: b.tokenRefresh })).status).toBe(200);
  });
});

describe('middleware JWT', () => {
  it('menolak tanpa token, token rusak, dan token kedaluwarsa', async () => {
    expect((await request(app).get('/peta')).body.galat.kode).toBe('TOKEN_TIDAK_VALID');
    expect((await request(app).get('/peta').set('Authorization', 'Bearer abc')).status).toBe(401);
    const { body } = await masuk('kedaluwarsa@contoh.id', 'rahasia123');
    const lama = jwt.sign(
      { typ: 'akses', exp: Math.floor(Date.now() / 1000) - 10 },
      CONFIG_UJI.jwtSecret,
      { subject: body.pengguna.id },
    );
    const res = await request(app).get('/peta').set('Authorization', `Bearer ${lama}`);
    expect(res.status).toBe(401);
    expect(res.body.galat.kode).toBe('TOKEN_KEDALUWARSA');
  });
});

describe('batas laju /auth/*', () => {
  it('menjawab 429 setelah batas terlampaui', async () => {
    const appKetat = buatAppUji(uji.db, { config: { batasLajuAuth: 3 }, verifikasiGoogle: googlePalsu });
    const kode = [];
    for (let i = 0; i < 4; i += 1) {
      kode.push((await request(appKetat).post('/auth/masuk').send({ email: 'x', kataSandi: 'y' })).status);
    }
    expect(kode).toEqual([400, 400, 400, 429]);
    const res = await request(appKetat).post('/auth/refresh').send({ tokenRefresh: 'x' });
    expect(res.body.galat.kode).toBe('TERLALU_SERING');
  });
});
