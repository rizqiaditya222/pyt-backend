const crypto = require('node:crypto');
const request = require('supertest');
const { siapkanDb, buatAppUji, DATA_DIR } = require('./bantu/db');
const { seed } = require('../src/db/seed');
const { XP, hitungXpLevel, bonusCombo, hitungApel, apelBaru } = require('../src/aturan/xp');
const { tanggalLokal, hitungStreak } = require('../src/aturan/hari');
const { nilaiLencana } = require('../src/aturan/lencana');

const {
  spec, sesi,
} = require('./bantu/sesi');

describe('aturan XP, hari, dan lencana (tanpa basis data)', () => {
  const L01 = spec('L01');
  const dasar = {
    idSoalLatihan: L01.soal.filter((s) => s.jenis !== 'misi').map((s) => s.id),
    idPuzzle: L01.puzzle.map((p) => p.id),
  };
  const total = (r) => r.rincian.reduce((s, x) => s + x.jumlah, 0);

  it('level tanpa salah: 6 latihan + misi + tanpa salah + combo 4 (soal ke-4 sampai ke-7)', () => {
    const r = hitungXpLevel({ ...dasar, kiriman: sesi('L01', '2026-12-04T03:00:00Z'), sudahSelesai: false });
    expect(r.tanpaSalah).toBe(true);
    expect(r.rincian).toEqual([
      { sumber: 'LATIHAN', jumlah: 6 },
      { sumber: 'MISI', jumlah: 10 },
      { sumber: 'TANPA_SALAH', jumlah: 5 },
      { sumber: 'COMBO', jumlah: 4 },
    ]);
  });

  it('soal yang salah dulu tidak dapat XP latihan, combo terputus, dan tidak ada bonus tanpa salah', () => {
    const r = hitungXpLevel({ ...dasar, kiriman: sesi('L01', '2026-12-04T03:00:00Z', { salah: ['L01-S3'] }), sudahSelesai: false });
    expect(r.tanpaSalah).toBe(false);
    // S1 S2 benar, S3 salah, S4 S5 S6 S3(ulang) misi benar: combo pada ulangan S3 dan misi.
    expect(r.rincian).toEqual([
      { sumber: 'LATIHAN', jumlah: 5 },
      { sumber: 'MISI', jumlah: 10 },
      { sumber: 'COMBO', jumlah: 2 },
    ]);
  });

  it('misi gagal pada percobaan pertama membatalkan bonus tanpa salah', () => {
    const r = hitungXpLevel({ ...dasar, kiriman: sesi('L01', '2026-12-04T03:00:00Z', { misiSalahDulu: true }), sudahSelesai: false });
    expect(r.tanpaSalah).toBe(false);
    expect(r.rincian.find((x) => x.sumber === 'TANPA_SALAH')).toBeUndefined();
  });

  it('apel: 10 poin = 1 apel, sisa poin menjadi progres apel berikutnya', () => {
    expect(hitungApel(35, 1)).toEqual({ apel: 2, apelDimakan: 1, poinApel: 5 });
    expect(hitungApel(9, 0)).toEqual({ apel: 0, apelDimakan: 0, poinApel: 9 });
    expect(apelBaru(8, 13)).toBe(1);
    expect(apelBaru(0, 35)).toBe(3);
    expect(apelBaru(21, 25)).toBe(0);
  });

  it('combo paling banyak +5', () => {
    const benar = Array.from({ length: 20 }, (_, i) => ({ waktu: new Date(i * 1000).toISOString(), benar: true }));
    expect(bonusCombo(benar, [])).toBe(XP.COMBO_MAKS);
  });

  it('mengulang level yang sudah selesai dibatasi 5 XP per kali ulang', () => {
    const r = hitungXpLevel({ ...dasar, kiriman: sesi('L01', '2026-12-04T03:00:00Z'), sudahSelesai: true });
    expect(r.rincian).toEqual([{ sumber: 'ULANG_LEVEL', jumlah: XP.ULANG_LEVEL_MAKS }]);
    expect(total(r)).toBe(5);
  });

  it('tanggal lokal di sekitar tengah malam berbeda per zona', () => {
    const t = new Date('2026-12-03T16:30:00Z');
    expect(tanggalLokal(t, 'Asia/Jakarta')).toBe('2026-12-03'); // 23:30 WIB
    expect(tanggalLokal(t, 'Asia/Jayapura')).toBe('2026-12-04'); // 01:30 WIT
  });

  it('streak dihitung dari hari ini atau kemarin, dan streak terbaik disimpan', () => {
    const hari = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-12-02', '2026-12-03'];
    expect(hitungStreak(hari, '2026-12-03')).toEqual({ sekarang: 2, terbaik: 4 });
    expect(hitungStreak(hari, '2026-12-04')).toEqual({ sekarang: 2, terbaik: 4 }); // belum putus sampai hari berakhir
    expect(hitungStreak(hari, '2026-12-05')).toEqual({ sekarang: 0, terbaik: 4 });
    expect(hitungStreak([], '2026-12-05')).toEqual({ sekarang: 0, terbaik: 0 });
  });

  it('lencana bab butuh semua level bab selesai, reuni butuh bab 2-4', () => {
    const levelPerBab = new Map([[1, ['L01', 'L02', 'L05']], [2, ['L06', 'L07', 'L10']], [3, ['L11', 'L12', 'L15']], [4, ['L16', 'L17', 'L20']]]);
    const status = (selesai) => Object.fromEntries(
      nilaiLencana({ levelSelesai: new Set(selesai), levelPerBab, streakTerbaik: 3, pernahTanpaSalah: false })
        .map((l) => [l.kode, l.terpenuhi]),
    );
    expect(status(['L01', 'L02'])).toMatchObject({ baru_menetas: true, bab1: false, streak3: true, streak7: false, tanpa_cela: false });
    expect(status(['L01', 'L02', 'L05', 'L06', 'L07', 'L10'])).toMatchObject({ bab1: true, bab2: true, reuni: false });
  });
});

describe('gamifikasi lewat API', () => {
  let uji;
  let jamSekarang;
  let app;

  beforeAll(async () => {
    uji = await siapkanDb();
    app = buatAppUji(uji.db, { jam: () => new Date(jamSekarang) });
  });
  afterAll(() => uji.bersihkan());
  beforeEach(() => {
    jamSekarang = '2026-12-04T05:00:00Z';
  });

  async function penggunaBaru(zonaWaktu) {
    const email = `g${crypto.randomBytes(4).toString('hex')}@contoh.id`;
    const res = await request(app).post('/auth/daftar').send({ nama: 'Uji', email, kataSandi: 'rahasia123', zonaWaktu });
    return { token: res.body.tokenAkses, id: res.body.pengguna.id };
  }
  const kirim = (token, id, isi) => request(app).post(`/level/${id}/hasil`).set('Authorization', `Bearer ${token}`).send(isi);
  const ambil = (token, url) => request(app).get(url).set('Authorization', `Bearer ${token}`);
  const jumlahXp = async (id) => (await uji.db.query('SELECT COALESCE(SUM(jumlah), 0)::int AS xp FROM xp_log WHERE pengguna_id = $1', [id])).rows[0].xp;

  it('level pertama tanpa salah: XP, target harian tercapai, dan lencana baru di respons', async () => {
    const { token } = await penggunaBaru('Asia/Jakarta');
    const res = await kirim(token, 'L01', sesi('L01', '2026-12-04T03:00:00Z'));
    expect(res.status).toBe(200);
    // 6 + 10 + 5 + combo 4 = 25 >= target 20. Bonus target tidak otomatis: peti dibuka lewat POST /profil/peti.
    expect(res.body.rincianXp).toEqual([
      { sumber: 'LATIHAN', jumlah: 6 },
      { sumber: 'MISI', jumlah: 10 },
      { sumber: 'TANPA_SALAH', jumlah: 5 },
      { sumber: 'COMBO', jumlah: 4 },
    ]);
    expect(res.body.xpDidapat).toBe(25);
    // 25 poin = 2 apel, sisa 5 poin menuju apel berikutnya.
    expect(res.body).toMatchObject({ apelDidapat: 2, apel: 2, poinApel: 5 });
    expect(res.body.targetTercapai).toBe(true);
    expect(res.body.targetHarian).toEqual({ target: 20, xpHariIni: 25, tercapai: true, petiDibuka: false });
    expect(res.body.streak).toEqual({ sekarang: 1, terbaik: 1 });
    expect(res.body.lencanaBaru).toEqual([
      { kode: 'baru_menetas', nama: 'Baru Menetas' },
      { kode: 'tanpa_cela', nama: 'Tanpa Cela' },
    ]);
  });

  it('XP hanya dicatat sekali per idKlien, dan kiriman ulang menjawab XP yang sama', async () => {
    const { token, id } = await penggunaBaru();
    const isi = sesi('L01', '2026-12-04T03:00:00Z');
    const pertama = await kirim(token, 'L01', isi);
    const kedua = await kirim(token, 'L01', isi);
    expect(kedua.body.duplikat).toBe(true);
    expect(kedua.body).toEqual({ ...pertama.body, duplikat: true });
    expect(await jumlahXp(id)).toBe(pertama.body.xpDidapat);
  });

  it('bonus target hanya sekali sehari dan mengulang level dibatasi 5 XP', async () => {
    const { token, id } = await penggunaBaru();
    await kirim(token, 'L01', sesi('L01', '2026-12-04T01:00:00Z'));
    const ulang = await kirim(token, 'L01', sesi('L01', '2026-12-04T02:00:00Z'));
    expect(ulang.body.rincianXp).toEqual([{ sumber: 'ULANG_LEVEL', jumlah: 5 }]);
    expect(ulang.body.targetTercapai).toBe(false);
    const ulangLagi = await kirim(token, 'L01', sesi('L01', '2026-12-04T03:00:00Z'));
    expect(ulangLagi.body.xpDidapat).toBe(5);
    expect(await jumlahXp(id)).toBe(25 + 5 + 5);
  });

  it('POST /profil/peti membuka peti sekali sehari setelah target tercapai', async () => {
    const { token, id } = await penggunaBaru();
    const buka = () => request(app).post('/profil/peti').set('Authorization', `Bearer ${token}`).send({});
    const belum = await buka();
    expect(belum.status).toBe(409);
    expect(belum.body.galat.kode).toBe('PETI_BELUM_PENUH');

    await kirim(token, 'L01', sesi('L01', '2026-12-04T03:00:00Z'));
    const res = await buka();
    expect(res.status).toBe(200);
    // 25 + 10 = 35 poin: apel ke-3 didapat dari peti.
    expect(res.body).toMatchObject({ baru: true, bonus: 10, apelDidapat: 1, poin: 35, apel: 3, poinApel: 5 });
    expect(res.body.targetHarian).toMatchObject({ tercapai: true, petiDibuka: true });
    expect(await jumlahXp(id)).toBe(35);

    const lagi = await buka();
    expect(lagi.body).toMatchObject({ baru: false, apelDidapat: 0, poin: 35 });
    expect(await jumlahXp(id)).toBe(35);
    expect((await ambil(token, '/profil')).body.targetHarian.petiDibuka).toBe(true);
    // Bonus tidak ikut menghitung target (xpHariIni tetap 25).
    expect((await ambil(token, '/profil')).body.targetHarian.xpHariIni).toBe(25);
    expect((await request(app).post('/profil/peti')).status).toBe(401);
  });

  it('lencana tidak pernah diberikan dua kali', async () => {
    const { token, id } = await penggunaBaru();
    const a = await kirim(token, 'L01', sesi('L01', '2026-12-04T01:00:00Z'));
    const b = await kirim(token, 'L02', sesi('L02', '2026-12-04T02:00:00Z'));
    const c = await kirim(token, 'L01', sesi('L01', '2026-12-04T03:00:00Z'));
    expect(a.body.lencanaBaru.map((l) => l.kode)).toEqual(['baru_menetas', 'tanpa_cela']);
    expect(b.body.lencanaBaru).toEqual([]);
    expect(c.body.lencanaBaru).toEqual([]);
    const { rows } = await uji.db.query('SELECT kode FROM lencana_pengguna WHERE pengguna_id = $1 ORDER BY kode', [id]);
    expect(rows.map((r) => r.kode)).toEqual(['baru_menetas', 'tanpa_cela']);
  });

  it('lencana bab 1 terbuka setelah L05, dan GET /lencana memberi progres', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, 'L01', sesi('L01', '2026-12-04T01:00:00Z'));
    let daftar = (await ambil(token, '/lencana')).body.lencana;
    expect(daftar).toHaveLength(9);
    expect(daftar.find((l) => l.kode === 'bab1')).toMatchObject({ terbuka: false, waktu: null, progres: { nilai: 1, target: 5 } });
    for (const [i, id] of ['L02', 'L03', 'L04'].entries()) {
      await kirim(token, id, sesi(id, `2026-12-04T02:${String(i * 10).padStart(2, '0')}:00Z`));
    }
    const res = await kirim(token, 'L05', sesi('L05', '2026-12-04T03:00:00Z'));
    expect(res.body.lencanaBaru).toEqual([{ kode: 'bab1', nama: 'Penjaga Sarang' }]);
    daftar = (await ambil(token, '/lencana')).body.lencana;
    expect(daftar.find((l) => l.kode === 'bab1')).toMatchObject({ terbuka: true, progres: { nilai: 5, target: 5 } });
    expect(daftar.find((l) => l.kode === 'reuni')).toMatchObject({ terbuka: false, progres: { nilai: 0, target: 3 } });
  });

  it('streak di sekitar tengah malam mengikuti zona masing-masing pengguna', async () => {
    // 16:30Z = 23:30 WIB (3 Des) / 01:30 WIT (4 Des). 17:30Z = 00:30 WIB / 02:30 WIT (4 Des).
    const wib = await penggunaBaru('Asia/Jakarta');
    const wit = await penggunaBaru('Asia/Jayapura');
    for (const p of [wib, wit]) {
      await kirim(p.token, 'L01', sesi('L01', '2026-12-03T16:20:00Z'));
      await kirim(p.token, 'L02', sesi('L02', '2026-12-03T17:20:00Z'));
    }
    jamSekarang = '2026-12-04T05:00:00Z';
    const pWib = (await ambil(wib.token, '/profil')).body;
    const pWit = (await ambil(wit.token, '/profil')).body;
    expect(pWib.streak).toEqual({ sekarang: 2, terbaik: 2 });
    expect(pWit.streak).toEqual({ sekarang: 1, terbaik: 1 });
    expect(pWib.zonaWaktu).toBe('Asia/Jakarta');
    expect(pWit.zonaWaktu).toBe('Asia/Jayapura');

    // Dua hari kemudian tanpa XP: streak sekarang putus, terbaik tetap.
    jamSekarang = '2026-12-06T05:00:00Z';
    expect((await ambil(wib.token, '/profil')).body.streak).toEqual({ sekarang: 0, terbaik: 2 });
  });

  it('GET /profil: total XP, XP 7 hari, level selesai, akurasi, penguasaan per bab', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, 'L01', sesi('L01', '2026-12-03T03:00:00Z', { salah: ['L01-S1', 'L01-S2'] }));
    jamSekarang = '2026-12-04T05:00:00Z';
    const res = await ambil(token, '/profil');
    expect(res.status).toBe(200);
    const p = res.body;
    // Latihan 4 + misi 10 + combo (S5 S6 S1 S2 misi setelah S3 S4 S5: 4) = 18 poin, belum capai target 20.
    // XP baru bertambah setelah apel dimakan Pyt.
    expect(p).toMatchObject({ totalXp: 0, poin: 18, apel: 1, apelDimakan: 0, poinApel: 8 });
    expect(p.email).toMatch(/@contoh\.id$/);
    expect(Date.parse(p.bergabung)).not.toBeNaN();
    expect(p.levelSelesai).toBe(1);
    expect(p.akurasi).toBe(Math.round((6 * 100) / 8));
    expect(p.targetHarian).toEqual({ target: 20, xpHariIni: 0, tercapai: false, petiDibuka: false });
    expect(p.xp7Hari).toHaveLength(7);
    expect(p.xp7Hari.at(-1)).toEqual({ tanggal: '2026-12-04', xp: 0 });
    expect(p.xp7Hari.at(-2)).toEqual({ tanggal: '2026-12-03', xp: 18 });
    expect(p.penguasaan[0]).toEqual({ bab: 1, konsep: expect.any(String), persen: Math.round((6 * 100) / 30) });
    expect(p.penguasaan).toHaveLength(4);
  });

  it('POST /profil/makan: apel dimakan menambah XP 10, idempoten, dan ditolak bila apel habis', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, 'L01', sesi('L01', '2026-12-04T03:00:00Z'));
    await request(app).post('/profil/peti').set('Authorization', `Bearer ${token}`).send({}); // 25 + peti 10 = 35 poin = 3 apel
    const makan = (idKlien, jumlah) => request(app).post('/profil/makan').set('Authorization', `Bearer ${token}`)
      .send(jumlah === undefined ? { idKlien } : { idKlien, jumlah });
    const id1 = crypto.randomUUID();
    const satu = await makan(id1);
    expect(satu.status).toBe(200);
    expect(satu.body).toEqual({ xpDidapat: 10, duplikat: false, totalXp: 10, apel: 2, apelDimakan: 1, poinApel: 5 });
    const ulang = await makan(id1);
    expect(ulang.body).toMatchObject({ duplikat: true, totalXp: 10, apel: 2 });
    expect((await makan(crypto.randomUUID(), 2)).body).toMatchObject({ totalXp: 30, apel: 0, apelDimakan: 3 });
    const habis = await makan(crypto.randomUUID());
    expect(habis.status).toBe(409);
    expect(habis.body.galat.kode).toBe('APEL_KURANG');
    expect((await makan('bukan-uuid')).status).toBe(400);
    const p = (await ambil(token, '/profil')).body;
    expect(p).toMatchObject({ totalXp: 30, poin: 35, apel: 0, apelDimakan: 3 });
    // Peringkat dan target harian tetap memakai poin belajar.
    expect(p.targetHarian.xpHariIni).toBe(25);
  });

  it('PUT /profil/foto menyimpan salah satu dari empat foto, atau null', async () => {
    const { token } = await penggunaBaru();
    const atur = (fotoProfil) => request(app).put('/profil/foto').set('Authorization', `Bearer ${token}`).send({ fotoProfil });
    expect((await ambil(token, '/profil')).body.fotoProfil).toBeNull();
    const salah = await atur('naga');
    expect(salah.status).toBe(400);
    expect(salah.body.galat.kode).toBe('FOTO_TIDAK_VALID');
    expect((await atur('mira')).body).toEqual({ fotoProfil: 'mira' });
    expect((await ambil(token, '/profil')).body.fotoProfil).toBe('mira');
    expect((await atur(null)).body).toEqual({ fotoProfil: null });
    expect((await ambil(token, '/profil')).body.fotoProfil).toBeNull();
  });

  it('PUT /profil/tutorial menandai tur per akun tanpa duplikat', async () => {
    const { token } = await penggunaBaru();
    const tandai = (bagian) => request(app).put('/profil/tutorial').set('Authorization', `Bearer ${token}`).send({ bagian });
    expect((await ambil(token, '/profil')).body.tutorialDilihat).toEqual([]);
    const salah = await tandai('peta');
    expect(salah.status).toBe(400);
    expect(salah.body.galat.kode).toBe('TUTORIAL_TIDAK_VALID');
    expect((await tandai('beranda')).body).toEqual({ tutorialDilihat: ['beranda'] });
    expect((await tandai('beranda')).body).toEqual({ tutorialDilihat: ['beranda'] });
    expect((await tandai('puzzle')).body).toEqual({ tutorialDilihat: ['beranda', 'puzzle'] });
    expect((await ambil(token, '/profil')).body.tutorialDilihat).toEqual(['beranda', 'puzzle']);
    expect((await request(app).put('/profil/tutorial').send({ bagian: 'beranda' })).status).toBe(401);
  });

  it('PUT /profil/target hanya menerima 10, 20, 30, atau 50', async () => {
    const { token } = await penggunaBaru();
    const salah = await request(app).put('/profil/target').set('Authorization', `Bearer ${token}`).send({ targetHarian: 15 });
    expect(salah.status).toBe(400);
    expect(salah.body.galat.kode).toBe('TARGET_TIDAK_VALID');
    const intens = await request(app).put('/profil/target').set('Authorization', `Bearer ${token}`).send({ targetHarian: 50 });
    expect(intens.body).toEqual({ targetHarian: 50 });
    const benar = await request(app).put('/profil/target').set('Authorization', `Bearer ${token}`).send({ targetHarian: 30 });
    expect(benar.body).toEqual({ targetHarian: 30 });
    const res = await kirim(token, 'L01', sesi('L01', '2026-12-04T03:00:00Z'));
    expect(res.body.targetTercapai).toBe(false); // 25 < 30
    expect(res.body.targetHarian).toEqual({ target: 30, xpHariIni: 25, tercapai: false, petiDibuka: false });
  });

  it('zona yang tidak dikenal diabaikan, zona dari kiriman hasil disimpan', async () => {
    const { token } = await penggunaBaru('Planet/Mars');
    expect((await ambil(token, '/profil')).body.zonaWaktu).toBe('Asia/Jakarta');
    await kirim(token, 'L01', sesi('L01', '2026-12-04T03:00:00Z', { zonaWaktu: 'Asia/Makassar' }));
    expect((await ambil(token, '/profil')).body.zonaWaktu).toBe('Asia/Makassar');
  });

  it('jawaban latihan yang mengaku benar ditolak dan tidak memberi XP', async () => {
    const { token, id } = await penggunaBaru();
    const isi = sesi('L01', '2026-12-04T03:00:00Z', { salah: ['L01-S1'] });
    isi.jawabanSoal[0].benar = true; // jawaban salah diklaim benar
    const res = await kirim(token, 'L01', isi);
    expect(res.status).toBe(422);
    expect(await jumlahXp(id)).toBe(0);
  });

  it('waktu jawaban di masa depan dicatat pada hari server', async () => {
    const { token, id } = await penggunaBaru();
    await kirim(token, 'L01', sesi('L01', '2026-12-09T03:00:00Z'));
    const { rows } = await uji.db.query("SELECT DISTINCT to_char(tanggal, 'YYYY-MM-DD') AS t FROM xp_log WHERE pengguna_id = $1", [id]);
    expect(rows).toEqual([{ t: '2026-12-04' }]);
  });

  it('seed ulang tidak mengubah XP, streak, dan lencana', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, 'L01', sesi('L01', '2026-12-03T03:00:00Z'));
    await kirim(token, 'L02', sesi('L02', '2026-12-04T03:00:00Z'));
    const sebelum = [(await ambil(token, '/profil')).body, (await ambil(token, '/lencana')).body];
    await seed(uji.db, DATA_DIR);
    const sesudah = [(await ambil(token, '/profil')).body, (await ambil(token, '/lencana')).body];
    expect(sesudah).toEqual(sebelum);
    expect(sebelum[0].streak).toEqual({ sekarang: 2, terbaik: 2 });
  });

  it('endpoint profil dan lencana butuh masuk', async () => {
    expect((await request(app).get('/profil')).status).toBe(401);
    expect((await request(app).get('/lencana')).status).toBe(401);
    expect((await request(app).post('/profil/makan').send({ idKlien: crypto.randomUUID() })).status).toBe(401);
  });
});
