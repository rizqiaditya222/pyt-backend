const crypto = require('node:crypto');
const request = require('supertest');
const { siapkanDb, buatAppUji, DATA_DIR } = require('./bantu/db');
const { spec, jawabanUntuk, sesi } = require('./bantu/sesi');
const { bacaKamus } = require('../src/db/seed');
const { XP, hitungXpTantangan } = require('../src/aturan/xp');
const {
  pilihReview, ringkasanReview, pilihTantangan, pekan, namaTampilan, kekuatan, KONSEP, denganVarian,
} = require('../src/aturan/latihan');

/** Katalog soal latihan dari data asli (sama dengan latihanRepository.katalogSoal). */
const KATALOG = Array.from({ length: 20 }, (_, i) => `L${String(i + 1).padStart(2, '0')}`).flatMap((id, i) => {
  const s = spec(id);
  return s.soal.filter((q) => q.jenis !== 'misi').map((q) => ({
    soalId: q.id, levelId: id, levelUrutan: i + 1, bab: s.bab, konsep: q.konsep, jenis: q.jenis,
  }));
});
const soalLevel = (id) => spec(id).soal.filter((q) => q.jenis !== 'misi');
const r = (soalId, benar, menit, jenis = 'LEVEL') => ({
  soalId, benar, waktu: new Date(Date.UTC(2026, 11, 4, 3, menit)).toISOString(), jenis,
});

describe('aturan Review, Tantangan, dan Peringkat (tanpa basis data)', () => {
  it('Review hanya berisi soal yang pernah dikerjakan, soal menunggu lebih dulu (yang paling baru salah)', () => {
    const riwayat = [
      r('L01-S1', true, 0), r('L01-S2', false, 1), r('L01-S3', true, 2), r('L01-S4', false, 3),
      r('L01-S2', true, 4), r('L01-S4', true, 5),
    ];
    const pilihan = pilihReview(riwayat, KATALOG).map((s) => s.soalId);
    expect(pilihan.slice(0, 2)).toEqual(['L01-S4', 'L01-S2']);
    expect(new Set(pilihan)).toEqual(new Set(['L01-S1', 'L01-S2', 'L01-S3', 'L01-S4']));
  });

  it('jawaban benar di Review menghapus status menunggu, jawaban benar di level tidak', () => {
    const riwayat = [r('L01-S2', false, 1), r('L01-S2', true, 2), r('L01-S4', false, 3), r('L01-S4', true, 4, 'REVIEW')];
    const ringkas = ringkasanReview(riwayat, KATALOG);
    expect(ringkas.menunggu).toBe(1);
    expect(pilihReview(riwayat, KATALOG)[0].soalId).toBe('L01-S2');
  });

  it('tanpa soal menunggu: konsep berakurasi terendah, lalu soal yang paling lama tidak muncul', () => {
    // L06-S? berkonsep berbeda dari L01: buat satu konsep 50% (salah lalu benar di Review).
    const lemah = soalLevel('L06')[0];
    const riwayat = [
      r('L01-S1', true, 0), r('L01-S3', true, 1),
      r(lemah.id, false, 2), r(lemah.id, true, 3, 'REVIEW'),
    ];
    const pilihan = pilihReview(riwayat, KATALOG).map((s) => s.soalId);
    expect(pilihan[0]).toBe(lemah.id);
    expect(pilihan.slice(1)).toEqual(['L01-S1', 'L01-S3']);
  });

  it('saringan bab dan konsep', () => {
    const riwayat = [...soalLevel('L01'), ...soalLevel('L06')].map((q, i) => r(q.id, true, i));
    expect(pilihReview(riwayat, KATALOG, { bab: 2 }).every((s) => s.levelId === 'L06')).toBe(true);
    const konsep = soalLevel('L01')[0].konsep;
    expect(pilihReview(riwayat, KATALOG, { konsep }).every((s) => KATALOG.find((k) => k.soalId === s.soalId).konsep === konsep)).toBe(true);
    expect(pilihReview([], KATALOG)).toEqual([]);
  });

  it('kekuatan per bab dan soal yang paling sering salah', () => {
    expect(kekuatan(100)).toEqual({ akurasi: 100, kekuatan: 'KUAT', segmen: 4 });
    expect(kekuatan(60)).toMatchObject({ kekuatan: 'SEDANG', segmen: 2 });
    expect(kekuatan(10)).toMatchObject({ kekuatan: 'PERLU_LATIHAN', segmen: 1 });
    const ringkas = ringkasanReview([r('L01-S2', false, 1), r('L01-S2', false, 2), r('L01-S3', false, 3), r('L01-S2', true, 4)], KATALOG);
    expect(ringkas.seringKeliru).toEqual({ levelId: 'L01', soalId: 'L01-S2', salah: 2 });
    expect(ringkas.perBab).toEqual([{ bab: 1, akurasi: 25, kekuatan: 'PERLU_LATIHAN', segmen: 1 }]);
  });

  it('Tantangan: 5 soal berbeda dari level selesai, tetap untuk benih yang sama', () => {
    const selesai = new Set(['L01', 'L02', 'L05']);
    const a = pilihTantangan(KATALOG, selesai, 'u1|2026-12-04');
    expect(a).toHaveLength(5);
    expect(new Set(a.map((s) => s.soalId)).size).toBe(5);
    expect(a.every((s) => selesai.has(s.levelId))).toBe(true);
    expect(pilihTantangan(KATALOG, selesai, 'u1|2026-12-04')).toEqual(a);
    expect(pilihTantangan(KATALOG, selesai, 'u1|2026-12-05')).not.toEqual(a);
  });

  it('varian: 0 bila soal tanpa varian, 0..n tetap untuk benih yang sama', () => {
    const katalog = [{ soalId: 'L12-S1', jumlahVarian: 3 }, { soalId: 'L01-S1', jumlahVarian: 0 }];
    const soal = [{ levelId: 'L12', soalId: 'L12-S1' }, { levelId: 'L01', soalId: 'L01-S1' }];
    const a = denganVarian(soal, katalog, 'p|2026-12-06');
    expect(a).toEqual(denganVarian(soal, katalog, 'p|2026-12-06'));
    expect(a[1].varian).toBe(0);
    const terlihat = new Set(Array.from({ length: 60 }, (_, i) => denganVarian(soal, katalog, `b${i}`)[0].varian));
    expect([...terlihat].sort()).toEqual([0, 1, 2, 3]);
  });

  it('Tantangan berbobot ke level terbaru', () => {
    const selesai = new Set(['L01', 'L02', 'L05']);
    const hitung = { L01: 0, L02: 0, L05: 0 };
    for (let i = 0; i < 400; i += 1) {
      for (const s of pilihTantangan(KATALOG, selesai, `u|${i}`)) hitung[s.levelId] += 1;
    }
    expect(hitung.L05).toBeGreaterThan(hitung.L02);
    expect(hitung.L02).toBeGreaterThan(hitung.L01);
  });

  it('XP tantangan: 10, +10 tanpa petunjuk, sekali per tanggal', () => {
    expect(hitungXpTantangan({ lengkap: true, sudahSelesai: false, petunjukDipakai: 0 }))
      .toEqual([{ sumber: 'TANTANGAN', jumlah: XP.TANTANGAN }, { sumber: 'TANTANGAN_TANPA_PETUNJUK', jumlah: XP.TANTANGAN_TANPA_PETUNJUK }]);
    expect(hitungXpTantangan({ lengkap: true, sudahSelesai: false, petunjukDipakai: 1 })).toEqual([{ sumber: 'TANTANGAN', jumlah: XP.TANTANGAN }]);
    expect(hitungXpTantangan({ lengkap: true, sudahSelesai: true, petunjukDipakai: 0 })).toEqual([]);
    expect(hitungXpTantangan({ lengkap: false, sudahSelesai: false, petunjukDipakai: 0 })).toEqual([]);
  });

  it('pekan Senin–Minggu dan nama tampilan dari email', () => {
    expect(pekan('2026-12-03')).toEqual({ senin: '2026-11-30', minggu: '2026-12-06' }); // Kamis
    expect(pekan('2026-12-06')).toEqual({ senin: '2026-11-30', minggu: '2026-12-06' }); // Minggu
    expect(pekan('2026-11-30')).toEqual({ senin: '2026-11-30', minggu: '2026-12-06' }); // Senin
    expect(namaTampilan('rizqi.a22@contoh.id')).toBe('Rizqi');
    expect(namaTampilan('123@contoh.id')).toBe('123');
  });

  it('kartu Kamus: 20 kartu, satu per konsep, urut daftar konsep', () => {
    const kamus = bacaKamus(DATA_DIR);
    expect(kamus.map((k) => k.konsep)).toEqual(KONSEP);
  });
});

describe('Review, Tantangan, Kamus, dan Peringkat lewat API', () => {
  let uji;
  let app;
  let jamSekarang;

  beforeAll(async () => {
    uji = await siapkanDb();
    app = buatAppUji(uji.db, { jam: () => new Date(jamSekarang) });
  });
  afterAll(() => uji.bersihkan());
  beforeEach(() => {
    jamSekarang = '2026-12-04T05:00:00Z';
  });

  async function penggunaBaru(awalan = 'r', nama = 'Uji') {
    const email = `${awalan}.${crypto.randomBytes(4).toString('hex')}@contoh.id`;
    const res = await request(app).post('/auth/daftar').send({ nama, email, kataSandi: 'rahasia123', zonaWaktu: 'Asia/Jakarta' });
    return { token: res.body.tokenAkses, id: res.body.pengguna.id, email };
  }
  const ambil = (token, url) => request(app).get(url).set('Authorization', `Bearer ${token}`);
  const kirim = (token, url, isi) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(isi);
  const jawab = (soalId, benar, menit = 0) => {
    const levelId = soalId.slice(0, 3);
    const soal = spec(levelId).soal.find((q) => q.id === soalId);
    return {
      soalId, jawaban: jawabanUntuk(levelId, soal, benar), benar, waktu: new Date(Date.UTC(2026, 11, 4, 4, menit)).toISOString(), durasiMs: 3000,
    };
  };

  it('semua rute wajib masuk', async () => {
    for (const url of ['/review', '/tantangan', '/kamus', '/peringkat']) {
      expect((await request(app).get(url)).status).toBe(401);
    }
    expect((await request(app).get('/tidak-ada')).status).toBe(404);
  });

  it('Review kosong untuk pengguna baru, lalu berisi soal level yang dikerjakan saja', async () => {
    const { token } = await penggunaBaru();
    const kosong = await ambil(token, '/review');
    expect(kosong.status).toBe(200);
    expect(kosong.body).toMatchObject({ soal: [], menunggu: 0, dikerjakan: 0, perBab: [], seringKeliru: null, xp: XP.REVIEW });

    await kirim(token, '/level/L01/hasil', sesi('L01', '2026-12-04T03:00:00Z', { salah: ['L01-S3'] }));
    const res = await ambil(token, '/review');
    expect(res.body.soal).toHaveLength(5);
    expect(res.body.soal[0]).toMatchObject({ levelId: 'L01', soalId: 'L01-S3' });
    expect([0, 1, 2, 3]).toContain(res.body.soal[0].varian); // L01-S3 punya 3 varian, 0 = soal asli
    expect(res.body.soal.every((s) => s.levelId === 'L01')).toBe(true);
    expect(res.body.menunggu).toBe(1);
    expect(res.body.seringKeliru).toEqual({ levelId: 'L01', soalId: 'L01-S3', salah: 1 });
    expect((await ambil(token, '/review?bab=2')).body.soal).toEqual([]);
    expect((await ambil(token, '/review?bab=x')).status).toBe(400);
  });

  it('menyelesaikan Review memberi XP sekali dan menghapus soal menunggu', async () => {
    const { token, id } = await penggunaBaru();
    await kirim(token, '/level/L01/hasil', sesi('L01', '2026-12-04T03:00:00Z', { salah: ['L01-S3'] }));
    const isi = { idKlien: crypto.randomUUID(), jawabanSoal: [jawab('L01-S3', false, 0), jawab('L01-S1', true, 1), jawab('L01-S3', true, 2)] };
    const res = await kirim(token, '/review/hasil', isi);
    expect(res.status).toBe(200);
    expect(res.body.duplikat).toBe(false);
    // L01 dengan satu salah = 17 XP; Review +5 melewati target 20. Bonus target menunggu peti dibuka.
    expect(res.body.rincianXp).toEqual([{ sumber: 'REVIEW', jumlah: XP.REVIEW }]);
    expect(res.body.targetTercapai).toBe(true);
    const ulang = await kirim(token, '/review/hasil', isi);
    expect(ulang.body).toEqual({ ...res.body, duplikat: true });
    const { rows } = await uji.db.query("SELECT count(*)::int AS n FROM xp_log WHERE pengguna_id = $1 AND sumber = 'REVIEW'", [id]);
    expect(rows[0].n).toBe(1);
    expect((await ambil(token, '/review')).body.menunggu).toBe(0);
  });

  it('Review yang belum lengkap tidak memberi XP, dan soal yang belum pernah dikerjakan ditolak', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, '/level/L01/hasil', sesi('L01', '2026-12-04T03:00:00Z'));
    const belum = await kirim(token, '/review/hasil', { idKlien: crypto.randomUUID(), jawabanSoal: [jawab('L01-S1', false)] });
    expect(belum.body.rincianXp).toEqual([]);
    const asing = await kirim(token, '/review/hasil', { idKlien: crypto.randomUUID(), jawabanSoal: [jawab('L02-S1', true)] });
    expect(asing.status).toBe(422);
    const curang = await kirim(token, '/review/hasil', {
      idKlien: crypto.randomUUID(), jawabanSoal: [{ ...jawab('L01-S1', false), benar: true }],
    });
    expect(curang.status).toBe(422);
  });

  it('Tantangan terkunci sampai L01 selesai, sama sepanjang hari, dan berganti keesokan harinya', async () => {
    const { token } = await penggunaBaru();
    expect((await ambil(token, '/tantangan')).body).toMatchObject({ terkunci: true, soal: [] });
    await kirim(token, '/level/L01/hasil', sesi('L01', '2026-12-04T03:00:00Z'));
    const pagi = await ambil(token, '/tantangan');
    expect(pagi.body).toMatchObject({ terkunci: false, tanggal: '2026-12-04', selesai: false });
    expect(pagi.body.soal).toHaveLength(5);
    expect(pagi.body.soal.every((s) => s.levelId === 'L01')).toBe(true);
    expect(pagi.body.pekan.map((h) => h.tanggal)).toEqual(
      ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'],
    );
    jamSekarang = '2026-12-04T16:30:00Z'; // 23:30 WIB, masih tanggal 4
    expect((await ambil(token, '/tantangan')).body.soal).toEqual(pagi.body.soal);
    jamSekarang = '2026-12-04T17:30:00Z'; // 00:30 WIB tanggal 5
    const besok = await ambil(token, '/tantangan');
    expect(besok.body.tanggal).toBe('2026-12-05');
    expect(besok.body.soal).not.toEqual(pagi.body.soal);
  });

  it('menyelesaikan Tantangan: 20 XP tanpa petunjuk, sekali per tanggal, tercatat di pekan', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, '/level/L01/hasil', sesi('L01', '2026-12-04T03:00:00Z'));
    const t = (await ambil(token, '/tantangan')).body;
    const jawaban = t.soal.map((s, i) => jawab(s.soalId, true, i));

    const sebagian = await kirim(token, '/tantangan/hasil', {
      idKlien: crypto.randomUUID(), tanggal: t.tanggal, jawabanSoal: jawaban.slice(0, 2), petunjukDipakai: 0,
    });
    expect(sebagian.body).toMatchObject({ selesai: false, rincianXp: [] });

    const res = await kirim(token, '/tantangan/hasil', {
      idKlien: crypto.randomUUID(), tanggal: t.tanggal, jawabanSoal: jawaban, petunjukDipakai: 0,
    });
    expect(res.status).toBe(200);
    expect(res.body.selesai).toBe(true);
    expect(res.body.rincianXp.filter((x) => x.sumber.startsWith('TANTANGAN'))).toEqual([
      { sumber: 'TANTANGAN', jumlah: 10 }, { sumber: 'TANTANGAN_TANPA_PETUNJUK', jumlah: 10 },
    ]);
    const lagi = await kirim(token, '/tantangan/hasil', {
      idKlien: crypto.randomUUID(), tanggal: t.tanggal, jawabanSoal: jawaban, petunjukDipakai: 0,
    });
    expect(lagi.body.rincianXp).toEqual([]);
    const sesudah = (await ambil(token, '/tantangan')).body;
    expect(sesudah.selesai).toBe(true);
    expect(sesudah.pekan.find((h) => h.tanggal === '2026-12-04').selesai).toBe(true);
  });

  it('Tantangan menolak soal lain dan tanggal yang sudah lewat', async () => {
    const { token } = await penggunaBaru();
    await kirim(token, '/level/L01/hasil', sesi('L01', '2026-12-04T03:00:00Z'));
    const t = (await ambil(token, '/tantangan')).body;
    const bukan = soalLevel('L01').map((q) => q.id).find((id) => !t.soal.some((s) => s.soalId === id));
    expect((await kirim(token, '/tantangan/hasil', {
      idKlien: crypto.randomUUID(), tanggal: t.tanggal, jawabanSoal: [jawab(bukan, true)], petunjukDipakai: 0,
    })).status).toBe(422);
    expect((await kirim(token, '/tantangan/hasil', {
      idKlien: crypto.randomUUID(), tanggal: '2026-11-20', jawabanSoal: [jawab(t.soal[0].soalId, true)], petunjukDipakai: 0,
    })).body.galat.kode).toBe('TANTANGAN_TIDAK_ADA');
  });

  it('kartu Kamus terbuka saat level yang mengenalkannya selesai', async () => {
    const { token } = await penggunaBaru();
    const awal = (await ambil(token, '/kamus')).body.kartu;
    expect(awal).toHaveLength(20);
    expect(awal.some((k) => k.terbuka)).toBe(false);
    await kirim(token, '/level/L01/hasil', sesi('L01', '2026-12-04T03:00:00Z'));
    const kartu = (await ambil(token, '/kamus')).body.kartu;
    expect(kartu.filter((k) => k.terbuka).map((k) => k.konsep)).toEqual(['print', 'teks', 'variabel', 'urutan']);
    expect(kartu[0]).toMatchObject({ konsep: 'print', level: 'L01', judul: 'print()', keluaran: ['Halo', 'Aku Pyt'] });
  });

  it('peringkat pekan ini: urut XP, menandai pengguna sendiri, tanpa email', async () => {
    const a = await penggunaBaru('ayu', 'Ayu Lestari');
    const b = await penggunaBaru('budi');
    // Akun lama tanpa nama: nama tampilan dari bagian lokal email.
    await uji.db.query('UPDATE pengguna SET nama = NULL WHERE id = $1', [b.id]);
    await uji.db.query("UPDATE pengguna SET foto_profil = 'rin' WHERE id = $1", [a.id]);
    await kirim(a.token, '/level/L01/hasil', sesi('L01', '2026-12-04T03:00:00Z'));
    const res = await ambil(b.token, '/peringkat');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ mulai: '2026-11-30', akhir: '2026-12-06', sisaHari: 2 });
    const urut = res.body.peserta;
    const posAyu = urut.findIndex((p) => p.nama === 'Ayu Lestari');
    const posBudi = urut.findIndex((p) => p.kamu);
    expect(posAyu).toBeGreaterThanOrEqual(0);
    expect(posAyu).toBeLessThan(posBudi);
    expect(urut[posBudi]).toMatchObject({ nama: 'Budi', fotoProfil: null, xp: 0, kamu: true });
    expect(urut[posAyu].fotoProfil).toBe('rin');
    expect(urut.map((p) => p.peringkat)).toEqual(urut.map((_, i) => i + 1));
    expect(JSON.stringify(res.body)).not.toContain('@');
  });
});
