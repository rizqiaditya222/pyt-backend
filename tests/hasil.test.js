const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { siapkanDb, buatAppUji, DATA_DIR } = require('./bantu/db');
const { periksa, nilaiJawaban, soalVarian } = require('../src/services/hasilService');
const progresRepository = require('../src/repositories/progresRepository');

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
  const res = await request(app).post('/auth/daftar').send({ nama: 'Uji', email, kataSandi: 'rahasia123' });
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
    expect(res.body).toMatchObject({ // bidang gamifikasi diuji di gamifikasi.test.js
      levelId: 'L01', status: 'SELESAI', levelBerikutnya: { id: 'L02', status: 'TERBUKA' }, duplikat: false,
    });

    const peta = await statusPeta(token);
    expect(peta.level).toMatchObject({ L01: 'SELESAI', L02: 'TERBUKA', L05: 'TERKUNCI' });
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
    expect((await kirim(token, 'L21', kirimanBenar('L01'))).status).toBe(404);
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

  it('semua level berurutan: L05 membuka L06 di bab berikutnya, level terakhir yang ada membuka "Segera"', async () => {
    const { token } = await penggunaBaru();
    let terakhir;
    for (const id of LEVEL_ADA) {
      terakhir = await kirim(token, id, kirimanBenar(id));
      expect(terakhir.status).toBe(200);
    }
    const peta = await statusPeta(token);
    for (const id of LEVEL_ADA) expect(peta.level[id]).toBe('SELESAI');
    // Lima level per bab (2026-12-06); level yang ada selalu berurutan dari L01.
    const selesaiPerBab = [1, 2, 3, 4].map((b) => LEVEL_ADA.filter((id) => Math.ceil(Number(id.slice(1)) / 5) === b).length);
    expect(peta.bab.map((b) => b.levelSelesai)).toEqual(selesaiPerBab);
    const berikut = `L${String(LEVEL_ADA.length + 1).padStart(2, '0')}`;
    if (LEVEL_ADA.length < 20) {
      expect(peta.level[berikut]).toBe('TERBUKA');
    } else {
      // Level 20 selesai: bab 4 tamat, tidak ada level berikutnya.
      expect(terakhir.body.levelBerikutnya).toBeNull();
    }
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

/** Jawaban kunci (benar) untuk setiap soal latihan level, dalam bentuk kiriman aplikasi. */
function jawabanKunci(id) {
  const spec = baca('spec', `${id}.json`);
  const jejak = baca('generated', `${id}.jejak.json`);
  return spec.soal.filter((s) => s.jenis !== 'misi').map((s) => {
    let jawaban;
    if (s.jenis === 'benar_salah') jawaban = String(s.jawaban);
    else if (s.jenis === 'cari_bug') jawaban = String(s.barisSalah);
    else if (s.jenis === 'susun_blok') {
      const jl = jejak.latihan[s.id];
      jawaban = Object.keys(jl.susunan).find((k) => jl.jejak[jl.susunan[k]].hasil === 'BENAR');
    } else jawaban = s.pilihan[s.jawaban];
    return { soalId: s.id, jawaban, benar: true, waktu: '2026-12-02T05:58:00Z', durasiMs: 4200 };
  });
}

describe('jawaban soal latihan', () => {
  it('tersimpan bersama hasil level, termasuk jawaban salah lalu ulangan', async () => {
    const { token, id } = await penggunaBaru();
    await kirim(token, 'L01', kirimanBenar('L01'));
    const isi = kirimanBenar('L02');
    const salah = { soalId: 'L02-S1', jawaban: 'suara', benar: false, waktu: '2026-12-02T05:57:00Z', durasiMs: 3000 };
    isi.jawabanSoal = [salah, ...jawabanKunci('L02')];
    const res = await kirim(token, 'L02', isi);
    expect(res.status).toBe(200);
    const { rows } = await uji.db.query(
      'SELECT soal_id, jawaban, benar, durasi_ms FROM percobaan_soal WHERE pengguna_id = $1 ORDER BY id', [id],
    );
    expect(rows).toHaveLength(7);
    expect(rows[0]).toEqual({ soal_id: 'L02-S1', jawaban: 'suara', benar: false, durasi_ms: 3000 });
    expect(rows.slice(1).every((r) => r.benar)).toBe(true);
    expect(rows.map((r) => r.soal_id)).toContain('L02-S5');
  });

  it('kiriman tanpa jawabanSoal (antrean versi lama) tetap diterima', async () => {
    const { token } = await penggunaBaru();
    expect((await kirim(token, 'L01', kirimanBenar('L01'))).status).toBe(200);
  });

  it('menolak jawaban yang mengaku benar padahal salah', async () => {
    const { token } = await penggunaBaru();
    const isi = kirimanBenar('L01');
    isi.jawabanSoal = [{ soalId: 'L01-S1', jawaban: '"Halo"', benar: true, waktu: '2026-12-02T05:58:00Z', durasiMs: 1000 }];
    const res = await kirim(token, 'L01', isi);
    expect(res.status).toBe(422);
    expect(res.body.galat.kode).toBe('HASIL_TIDAK_SAH');
  });

  it('menolak jawaban untuk soal di luar level atau untuk misi', async () => {
    const { token } = await penggunaBaru();
    for (const soalId of ['L02-S1', 'L01-S7']) {
      const isi = kirimanBenar('L01');
      isi.jawabanSoal = [{ soalId, jawaban: 'x', benar: false, waktu: '2026-12-02T05:58:00Z', durasiMs: 1000 }];
      expect((await kirim(token, 'L01', isi)).status).toBe(422);
    }
  });

  it('jawaban varian dinilai dari variannya dan nomor varian tersimpan', async () => {
    const { token, id } = await penggunaBaru();
    await progresRepository.buka(uji.db, id, 'L12');
    const v = baca('generated', 'L12.varian.json').soal['L12-S1'][1];
    const asli = baca('spec', 'L12.json').soal[0];
    const isi = kirimanBenar('L12');
    isi.jawabanSoal = [
      { soalId: 'L12-S1', varian: 2, jawaban: v.pilihan[v.jawaban], benar: true, waktu: '2026-12-02T05:58:00Z', durasiMs: 1000 },
    ];
    expect((await kirim(token, 'L12', isi)).status).toBe(200);
    const { rows } = await uji.db.query('SELECT soal_id, varian FROM percobaan_soal WHERE pengguna_id = $1', [id]);
    expect(rows).toEqual([{ soal_id: 'L12-S1', varian: 2 }]);

    // Kunci soal asli bukan kunci varian 2, dan varian yang tidak ada ditolak.
    for (const [varian, jawaban] of [[2, asli.pilihan[asli.jawaban]], [9, v.pilihan[v.jawaban]]]) {
      const ulang = kirimanBenar('L12');
      ulang.jawabanSoal = [{ soalId: 'L12-S1', varian, jawaban, benar: true, waktu: '2026-12-02T05:58:00Z', durasiMs: 1000 }];
      expect((await kirim(token, 'L12', ulang)).status).toBe(422);
    }
  });

  it('validasi bentuk jawabanSoal', async () => {
    const { token } = await penggunaBaru();
    const isi = kirimanBenar('L01');
    isi.jawabanSoal = [{ soalId: 'L01-S1', jawaban: 'Halo', benar: true, waktu: 'kemarin', durasiMs: -1 }];
    expect((await kirim(token, 'L01', isi)).status).toBe(400);
  });
});

const BARIS_BARU = String.fromCharCode(10);

describe('nilaiJawaban (semua soal latihan di data/spec)', () => {
  it('kunci bernilai benar dan setiap jawaban lain bernilai salah', () => {
    let diperiksa = 0;
    for (const id of LEVEL_ADA) {
      const spec = baca('spec', `${id}.json`);
      const jejak = baca('generated', `${id}.jejak.json`);
      for (const s of (spec.soal ?? []).filter((x) => x.jenis !== 'misi')) {
        diperiksa += 1;
        if (s.pilihan) {
          s.pilihan.forEach((p, i) => expect(nilaiJawaban(s, p, jejak)).toBe(i === s.jawaban));
        } else if (s.jenis === 'benar_salah') {
          expect(nilaiJawaban(s, String(s.jawaban), jejak)).toBe(true);
          expect(nilaiJawaban(s, String(!s.jawaban), jejak)).toBe(false);
        } else if (s.jenis === 'cari_bug') {
          const n = s.kode.split(BARIS_BARU).length;
          for (let b = 1; b <= n; b += 1) expect(nilaiJawaban(s, String(b), jejak)).toBe(b === s.barisSalah);
        } else if (s.jenis === 'susun_blok') {
          const jl = jejak.latihan[s.id];
          for (const [k, j] of Object.entries(jl.susunan)) {
            expect(nilaiJawaban(s, k, jejak)).toBe(jl.jejak[j].hasil === 'BENAR');
          }
          expect(nilaiJawaban(s, 'b1:9', jejak)).toBe(false);
        }
      }
    }
    expect(diperiksa).toBeGreaterThanOrEqual(48);
  });

  it('setiap varian: kuncinya benar, pilihan lain salah', () => {
    let diperiksa = 0;
    for (const id of LEVEL_ADA) {
      const berkas = path.join(DATA_DIR, 'generated', `${id}.varian.json`);
      if (!fs.existsSync(berkas)) continue;
      const spesifikasi = { ...baca('spec', `${id}.json`), varianSoal: baca('generated', `${id}.varian.json`).soal };
      for (const [soalId, daftar] of Object.entries(spesifikasi.varianSoal)) {
        daftar.forEach((v, k) => {
          diperiksa += 1;
          const s = soalVarian(spesifikasi, soalId, k + 1);
          expect(s).toBe(v);
          if (s.pilihan) s.pilihan.forEach((p, i) => expect(nilaiJawaban(s, p, {})).toBe(i === s.jawaban));
          if (s.jenis === 'cari_bug') expect(nilaiJawaban(s, String(s.barisSalah), {})).toBe(true);
        });
        expect(soalVarian(spesifikasi, soalId, daftar.length + 1)).toBeNull();
        expect(soalVarian(spesifikasi, soalId, 0).id).toBe(soalId);
      }
    }
    expect(diperiksa).toBeGreaterThanOrEqual(27);
  });
});
