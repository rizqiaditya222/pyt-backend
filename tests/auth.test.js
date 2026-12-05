const request = require('supertest');
const jwt = require('jsonwebtoken');
const { siapkanDb, buatAppUji, CONFIG_UJI } = require('./bantu/db');

let uji;
let app;

// Verifikasi Google palsu: ID token berbentuk "google:<sub>:<email>[:belum]".
async function googlePalsu(idToken) {
  const [awal, sub, email, status, name] = idToken.split(':');
  if (awal !== 'google') throw new Error('token rusak');
  return { sub, email, email_verified: status !== 'belum', name };
}

// Pengirim email palsu: menyimpan email terakhir per alamat.
const kotakMasuk = new Map();
async function kirimEmailPalsu(surat) {
  kotakMasuk.set(surat.ke, surat);
}
const kodeTerakhir = (email) => kotakMasuk.get(email)?.teks.match(/\d{6}/)[0];

beforeAll(async () => {
  uji = await siapkanDb({ denganSeed: false });
  app = buatAppUji(uji.db, { verifikasiGoogle: googlePalsu, kirimEmail: kirimEmailPalsu });
});
afterAll(() => uji.bersihkan());

const masuk = (email, kataSandi) => request(app).post('/auth/masuk').send({ email, kataSandi });
const daftar = (email, kataSandi, nama = 'Uji') => request(app).post('/auth/daftar').send({ nama, email, kataSandi });

describe('POST /auth/daftar', () => {
  it('membuat akun dengan nama dan sandi ter-hash', async () => {
    const res = await daftar('baru@contoh.id', 'rahasia123', '  Ayu  ');
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      tokenAkses: expect.any(String),
      tokenRefresh: expect.any(String),
      pengguna: { id: expect.any(String), email: 'baru@contoh.id', nama: 'Ayu', baru: true },
    });
    const { rows } = await uji.db.query('SELECT kata_sandi_hash FROM pengguna WHERE email = $1', ['baru@contoh.id']);
    expect(rows[0].kata_sandi_hash).toMatch(/^\$2[aby]\$/);
    expect(rows[0].kata_sandi_hash).not.toContain('rahasia123');
  });

  it('email yang sudah terdaftar menjawab 409 EMAIL_TERDAFTAR', async () => {
    await daftar('ganda@contoh.id', 'rahasia123');
    const res = await daftar(' GANDA@contoh.id', 'lainlain123');
    expect(res.status).toBe(409);
    expect(res.body.galat.kode).toBe('EMAIL_TERDAFTAR');
  });

  it('email akun Google menjawab 409 MASUK_DENGAN_GOOGLE', async () => {
    await request(app).post('/auth/google').send({ idToken: 'google:sub-d1:dgoogle@contoh.id' });
    const res = await daftar('dgoogle@contoh.id', 'rahasia123');
    expect(res.status).toBe(409);
    expect(res.body.galat.kode).toBe('MASUK_DENGAN_GOOGLE');
  });

  it('nama kosong atau terlalu panjang menjawab 400 NAMA_TIDAK_VALID', async () => {
    for (const nama of ['   ', 'x'.repeat(41)]) {
      const res = await daftar('nama@contoh.id', 'rahasia123', nama);
      expect(res.status).toBe(400);
      expect(res.body.galat.kode).toBe('NAMA_TIDAK_VALID');
    }
  });

  it('sandi pendek dan email tidak valid ditolak', async () => {
    expect((await daftar('pendek@contoh.id', '1234567')).body.galat.kode).toBe('SANDI_TIDAK_VALID');
    expect((await daftar('bukan-email', 'rahasia123')).body.galat.kode).toBe('EMAIL_TIDAK_VALID');
  });
});

describe('POST /auth/masuk', () => {
  it('email yang belum terdaftar menjawab 401 AKUN_TIDAK_ADA tanpa membuat akun', async () => {
    const res = await masuk('belumada@contoh.id', 'rahasia123');
    expect(res.status).toBe(401);
    expect(res.body.galat.kode).toBe('AKUN_TIDAK_ADA');
    const { rows } = await uji.db.query('SELECT 1 FROM pengguna WHERE email = $1', ['belumada@contoh.id']);
    expect(rows).toHaveLength(0);
  });

  it('email terdaftar dengan sandi benar masuk ke akun yang sama', async () => {
    const pertama = await daftar('lama@contoh.id', 'rahasia123', 'Lama');
    const kedua = await masuk('  LAMA@contoh.id ', 'rahasia123');
    expect(kedua.status).toBe(200);
    expect(kedua.body.pengguna).toEqual({ id: pertama.body.pengguna.id, email: 'lama@contoh.id', nama: 'Lama', baru: false });
  });

  it('sandi salah menjawab 401 SANDI_SALAH', async () => {
    await daftar('salah@contoh.id', 'rahasia123');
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

describe('lupa sandi', () => {
  const lupa = (email) => request(app).post('/auth/lupa-sandi').send({ email });
  const aturUlang = (email, kode, kataSandiBaru = 'sandibaru123') =>
    request(app).post('/auth/atur-ulang-sandi').send({ email, kode, kataSandiBaru });
  const salahDari = (kode) => String((Number(kode) + 1) % 1_000_000).padStart(6, '0');

  it('mengirim kode 6 digit, lalu kode itu mengganti sandi, masuk, dan mencabut sesi lama', async () => {
    const { body: lama } = await daftar('lupa@contoh.id', 'rahasia123');
    const res = await lupa('Lupa@contoh.id');
    expect(res.status).toBe(202);
    const kode = kodeTerakhir('lupa@contoh.id');
    expect(kode).toMatch(/^\d{6}$/);
    const { rows } = await uji.db.query('SELECT kode_hash FROM reset_sandi');
    expect(JSON.stringify(rows)).not.toContain(kode);

    const atur = await aturUlang('lupa@contoh.id', kode);
    expect(atur.status).toBe(200);
    expect(atur.body.pengguna).toMatchObject({ email: 'lupa@contoh.id', baru: false });
    expect((await masuk('lupa@contoh.id', 'rahasia123')).body.galat.kode).toBe('SANDI_SALAH');
    expect((await masuk('lupa@contoh.id', 'sandibaru123')).status).toBe(200);
    const refresh = await request(app).post('/auth/refresh').send({ tokenRefresh: lama.tokenRefresh });
    expect(refresh.status).toBe(401);
    // Kode hanya bisa dipakai sekali.
    expect((await aturUlang('lupa@contoh.id', kode)).body.galat.kode).toBe('KODE_KEDALUWARSA');
  });

  it('email yang tidak terdaftar menjawab sama tanpa mengirim email', async () => {
    const res = await lupa('tidakada@contoh.id');
    expect(res.status).toBe(202);
    expect(kotakMasuk.has('tidakada@contoh.id')).toBe(false);
    expect((await aturUlang('tidakada@contoh.id', '123456')).body.galat.kode).toBe('KODE_SALAH');
  });

  it('kode salah ditolak, dan setelah 5 kali kode tidak berlaku lagi', async () => {
    await daftar('tebak@contoh.id', 'rahasia123');
    await lupa('tebak@contoh.id');
    const kode = kodeTerakhir('tebak@contoh.id');
    for (let i = 0; i < 5; i++) {
      const res = await aturUlang('tebak@contoh.id', salahDari(kode));
      expect(res.status).toBe(400);
      expect(res.body.galat.kode).toBe('KODE_SALAH');
    }
    expect((await aturUlang('tebak@contoh.id', kode)).body.galat.kode).toBe('KODE_KEDALUWARSA');
  });

  it('kode kedaluwarsa ditolak', async () => {
    await daftar('basi@contoh.id', 'rahasia123');
    await lupa('basi@contoh.id');
    await uji.db.query("UPDATE reset_sandi SET kedaluwarsa = now() - interval '1 second'");
    const res = await aturUlang('basi@contoh.id', kodeTerakhir('basi@contoh.id'));
    expect(res.body.galat.kode).toBe('KODE_KEDALUWARSA');
  });

  it('permintaan ulang dalam jeda tidak mengirim kode baru', async () => {
    await daftar('jeda@contoh.id', 'rahasia123');
    await lupa('jeda@contoh.id');
    const pertama = kodeTerakhir('jeda@contoh.id');
    kotakMasuk.delete('jeda@contoh.id');
    expect((await lupa('jeda@contoh.id')).status).toBe(202);
    expect(kotakMasuk.has('jeda@contoh.id')).toBe(false);
    expect((await aturUlang('jeda@contoh.id', pertama)).status).toBe(200);
  });

  it('akun Google saja bisa membuat sandi lewat kode', async () => {
    await request(app).post('/auth/google').send({ idToken: 'google:sub-r1:gsandi@contoh.id' });
    await lupa('gsandi@contoh.id');
    expect((await aturUlang('gsandi@contoh.id', kodeTerakhir('gsandi@contoh.id'))).status).toBe(200);
    expect((await masuk('gsandi@contoh.id', 'sandibaru123')).status).toBe(200);
  });

  it('kode bukan 6 angka menjawab 400 KODE_SALAH', async () => {
    expect((await aturUlang('lupa@contoh.id', '12ab56')).body.galat.kode).toBe('KODE_SALAH');
  });

  it('tanpa SMTP menjawab 503 LUPA_SANDI_BELUM_SIAP', async () => {
    const tanpaSmtp = buatAppUji(uji.db);
    const res = await request(tanpaSmtp).post('/auth/lupa-sandi').send({ email: 'lupa@contoh.id' });
    expect(res.status).toBe(503);
    expect(res.body.galat.kode).toBe('LUPA_SANDI_BELUM_SIAP');
  });

  it('email gagal terkirim menjawab 503 EMAIL_GAGAL', async () => {
    await daftar('gagalkirim@contoh.id', 'rahasia123');
    const rusak = buatAppUji(uji.db, { kirimEmail: async () => { throw new Error('smtp mati'); } });
    const galat = jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(rusak).post('/auth/lupa-sandi').send({ email: 'gagalkirim@contoh.id' });
    galat.mockRestore();
    expect(res.status).toBe(503);
    expect(res.body.galat.kode).toBe('EMAIL_GAGAL');
  });
});

describe('POST /auth/google', () => {
  it('membuat akun baru, lalu masuk ke akun yang sama', async () => {
    const pertama = await request(app).post('/auth/google').send({ idToken: 'google:sub-a:a@contoh.id' });
    expect(pertama.status).toBe(200);
    expect(pertama.body.pengguna).toMatchObject({ email: 'a@contoh.id', nama: null, baru: true });
    const kedua = await request(app).post('/auth/google').send({ idToken: 'google:sub-a:a@contoh.id' });
    expect(kedua.body.pengguna).toEqual({ ...pertama.body.pengguna, baru: false });
  });

  it('akun baru memakai nama dari Google, dan penautan tidak menimpa nama yang sudah ada', async () => {
    const baru = await request(app).post('/auth/google').send({ idToken: 'google:sub-n:n@contoh.id:ya:Nadia Putri' });
    expect(baru.body.pengguna).toMatchObject({ nama: 'Nadia Putri', baru: true });
    await daftar('punyanama@contoh.id', 'rahasia123', 'Pyt Kecil');
    const taut = await request(app).post('/auth/google').send({ idToken: 'google:sub-pn:punyanama@contoh.id:ya:Nama Google' });
    expect(taut.body.pengguna.nama).toBe('Pyt Kecil');
  });

  it('menautkan akun email yang sudah ada dengan email Google yang sama', async () => {
    const email = await daftar('tautan@contoh.id', 'rahasia123');
    const google = await request(app).post('/auth/google').send({ idToken: 'google:sub-t:tautan@contoh.id' });
    expect(google.body.pengguna).toEqual({ id: email.body.pengguna.id, email: 'tautan@contoh.id', nama: 'Uji', baru: false });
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
    const { body: awal } = await daftar('refresh@contoh.id', 'rahasia123');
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
    const { body: awal } = await daftar('bocor@contoh.id', 'rahasia123');
    const { body: baru } = await request(app).post('/auth/refresh').send({ tokenRefresh: awal.tokenRefresh });
    await request(app).post('/auth/refresh').send({ tokenRefresh: awal.tokenRefresh });
    const res = await request(app).post('/auth/refresh').send({ tokenRefresh: baru.tokenRefresh });
    expect(res.status).toBe(401);
  });

  it('token akses tidak bisa dipakai sebagai token refresh, dan sebaliknya', async () => {
    const { body } = await daftar('tukar@contoh.id', 'rahasia123');
    expect((await request(app).post('/auth/refresh').send({ tokenRefresh: body.tokenAkses })).status).toBe(401);
    expect((await request(app).get('/peta').set('Authorization', `Bearer ${body.tokenRefresh}`)).status).toBe(401);
  });
});

describe('POST /auth/keluar', () => {
  it('mencabut token refresh', async () => {
    const { body } = await daftar('keluar@contoh.id', 'rahasia123');
    const res = await request(app)
      .post('/auth/keluar')
      .set('Authorization', `Bearer ${body.tokenAkses}`)
      .send({ tokenRefresh: body.tokenRefresh });
    expect(res.status).toBe(204);
    const refresh = await request(app).post('/auth/refresh').send({ tokenRefresh: body.tokenRefresh });
    expect(refresh.status).toBe(401);
  });

  it('butuh token akses', async () => {
    const { body } = await daftar('keluar2@contoh.id', 'rahasia123');
    const res = await request(app).post('/auth/keluar').send({ tokenRefresh: body.tokenRefresh });
    expect(res.status).toBe(401);
  });

  it('tidak bisa mencabut token milik pengguna lain', async () => {
    const { body: a } = await daftar('keluar-a@contoh.id', 'rahasia123');
    const { body: b } = await daftar('keluar-b@contoh.id', 'rahasia123');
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
    const { body } = await daftar('kedaluwarsa@contoh.id', 'rahasia123');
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
