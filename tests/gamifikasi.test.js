const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { siapkanDb, buatAppUji, DATA_DIR } = require('./bantu/db');
const { seed } = require('../src/db/seed');
const { XP, hitungXpLevel, bonusCombo } = require('../src/aturan/xp');
const { tanggalLokal, hitungStreak } = require('../src/aturan/hari');
const { nilaiLencana } = require('../src/aturan/lencana');

const baca = (...bagian) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, ...bagian), 'utf8'));
const spec = (id) => baca('spec', `${id}.json`);
const jejak = (id) => baca('generated', `${id}.jejak.json`);

/** Jawaban benar (atau salah) untuk satu soal latihan, dalam bentuk yang dinilai server (docs/06). */
function jawabanUntuk(levelId, soal, benar) {
  switch (soal.jenis) {
    case 'tebak_output':
    case 'isi_rumpang':
    case 'lacak_variabel':
      return soal.pilihan[benar ? soal.jawaban : (soal.jawaban + 1) % soal.pilihan.length];
    case 'benar_salah':
      return String(benar ? soal.jawaban : !soal.jawaban);
    case 'cari_bug':
      return String(benar ? soal.barisSalah : (soal.barisSalah % soal.kode.split('\n').length) + 1);
    case 'susun_blok': {
      const jl = jejak(levelId).latihan[soal.id];
      return Object.keys(jl.susunan).find((k) => (jl.jejak[jl.susunan[k]].hasil === 'BENAR') === benar);
    }
    default:
      throw new Error(soal.jenis);
  }
}

function kunciMisi(levelId, benar) {
  const { puzzle } = jejak(levelId);
  return Object.entries(puzzle).map(([puzzleId, p]) => ({
    puzzleId,
    kunciSusunan: Object.keys(p.susunan).find((k) => (p.jejak[p.susunan[k]].hasil === 'BENAR') === benar),
  }));
}

/**
 * Satu sesi level penuh mulai `mulai` (ISO), satu jawaban per menit. `salah` = id soal latihan yang
 * dijawab salah dulu lalu diulang benar; `misiSalahDulu` = percobaan misi pertama gagal.
 */
function sesi(levelId, mulai, { salah = [], misiSalahDulu = false, zonaWaktu } = {}) {
  let menit = 0;
  const waktu = () => new Date(Date.parse(mulai) + 60_000 * menit++).toISOString();
  const latihan = spec(levelId).soal.filter((s) => s.jenis !== 'misi');
  const jawabanSoal = [];
  for (const s of latihan) {
    const benar = !salah.includes(s.id);
    jawabanSoal.push({ soalId: s.id, jawaban: jawabanUntuk(levelId, s, benar), benar, waktu: waktu(), durasiMs: 5000 });
  }
  for (const s of latihan.filter((x) => salah.includes(x.id))) {
    jawabanSoal.push({ soalId: s.id, jawaban: jawabanUntuk(levelId, s, true), benar: true, waktu: waktu(), durasiMs: 5000 });
  }
  const percobaan = [];
  if (misiSalahDulu) {
    percobaan.push(...kunciMisi(levelId, false).map((p) => ({ ...p, hasil: 'SALAH', petunjukDipakai: 0, waktu: waktu() })));
  }
  percobaan.push(...kunciMisi(levelId, true).map((p) => ({ ...p, hasil: 'BENAR', petunjukDipakai: 0, waktu: waktu() })));
  return { idKlien: crypto.randomUUID(), selesai: true, percobaan, jawabanSoal, ...(zonaWaktu && { zonaWaktu }) };
}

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
    const levelPerBab = new Map([[1, ['L01', 'L02', 'L03']], [2, ['L04', 'L05', 'L06']], [3, ['L07', 'L08', 'L09']], [4, ['L10', 'L11', 'L12']]]);
    const status = (selesai) => Object.fromEntries(
      nilaiLencana({ levelSelesai: new Set(selesai), levelPerBab, streakTerbaik: 3, pernahTanpaSalah: false })
        .map((l) => [l.kode, l.terpenuhi]),
    );
    expect(status(['L01', 'L02'])).toMatchObject({ baru_menetas: true, bab1: false, streak3: true, streak7: false, tanpa_cela: false });
    expect(status(['L01', 'L02', 'L03', 'L04', 'L05', 'L06'])).toMatchObject({ bab1: true, bab2: true, reuni: false });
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
    const res = await request(app).post('/auth/masuk').send({ email, kataSandi: 'rahasia123', zonaWaktu });
    return { token: res.body.tokenAkses, id: res.body.pengguna.id };
  }
  const kirim = (token, id, isi) => request(app).post(`/level/${id}/hasil`).set('Authorization', `Bearer ${token}`).send(isi);
  const ambil = (token, url) => request(app).get(url).set('Authorization', `Bearer ${token}`);
  const jumlahXp = async (id) => (await uji.db.query('SELECT COALESCE(SUM(jumlah), 0)::int AS xp FROM xp_log WHERE pengguna_id = $1', [id])).rows[0].xp;

  it('level pertama tanpa salah: XP, bonus target harian, dan lencana baru di respons', async () => {
    const { token } = await penggunaBaru('Asia/Jakarta');
    const res = await kirim(token, 'L01', sesi('L01', '2026-12-04T03:00:00Z'));
    expect(res.status).toBe(200);
    // 6 + 10 + 5 + combo 4 = 25 >= target 20, jadi bonus target +10.
    expect(res.body.rincianXp).toEqual([
      { sumber: 'LATIHAN', jumlah: 6 },
      { sumber: 'MISI', jumlah: 10 },
      { sumber: 'TANPA_SALAH', jumlah: 5 },
      { sumber: 'COMBO', jumlah: 4 },
      { sumber: 'TARGET_HARIAN', jumlah: 10 },
    ]);
    expect(res.body.xpDidapat).toBe(35);
    expect(res.body.targetTercapai).toBe(true);
    expect(res.body.targetHarian).toEqual({ target: 20, xpHariIni: 25, tercapai: true });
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
    expect(await jumlahXp(id)).toBe(35 + 5 + 5);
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

  it('lencana bab 1 terbuka setelah L03, dan GET /lencana memberi progres', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, 'L01', sesi('L01', '2026-12-04T01:00:00Z'));
    let daftar = (await ambil(token, '/lencana')).body.lencana;
    expect(daftar).toHaveLength(9);
    expect(daftar.find((l) => l.kode === 'bab1')).toMatchObject({ terbuka: false, waktu: null, progres: { nilai: 1, target: 3 } });
    await kirim(token, 'L02', sesi('L02', '2026-12-04T02:00:00Z'));
    const res = await kirim(token, 'L03', sesi('L03', '2026-12-04T03:00:00Z'));
    expect(res.body.lencanaBaru).toEqual([{ kode: 'bab1', nama: 'Penjaga Sarang' }]);
    daftar = (await ambil(token, '/lencana')).body.lencana;
    expect(daftar.find((l) => l.kode === 'bab1')).toMatchObject({ terbuka: true, progres: { nilai: 3, target: 3 } });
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
    // Latihan 4 + misi 10 + combo (S5 S6 S1 S2 misi setelah S3 S4 S5: 4) = 18, belum capai target 20.
    expect(p.totalXp).toBe(18);
    expect(p.email).toMatch(/@contoh\.id$/);
    expect(Date.parse(p.bergabung)).not.toBeNaN();
    expect(p.levelSelesai).toBe(1);
    expect(p.akurasi).toBe(Math.round((6 * 100) / 8));
    expect(p.targetHarian).toEqual({ target: 20, xpHariIni: 0, tercapai: false });
    expect(p.xp7Hari).toHaveLength(7);
    expect(p.xp7Hari.at(-1)).toEqual({ tanggal: '2026-12-04', xp: 0 });
    expect(p.xp7Hari.at(-2)).toEqual({ tanggal: '2026-12-03', xp: 18 });
    expect(p.penguasaan[0]).toEqual({ bab: 1, konsep: expect.any(String), persen: Math.round((6 * 100) / 18) });
    expect(p.penguasaan).toHaveLength(4);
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
    expect(res.body.targetHarian).toEqual({ target: 30, xpHariIni: 25, tercapai: false });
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
  });
});
