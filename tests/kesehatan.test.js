const request = require('supertest');
const { buatApp } = require('../src/app');

describe('GET /kesehatan', () => {
  it('menjawab status ok', async () => {
    const res = await request(buatApp()).get('/kesehatan');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('galat seragam', () => {
  it('alamat tidak dikenal menjawab 404 dengan bentuk galat docs/06', async () => {
    const res = await request(buatApp()).get('/tidak-ada');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ galat: { kode: 'TIDAK_DITEMUKAN', pesan: expect.any(String) } });
  });

  it('JSON rusak menjawab 400', async () => {
    const res = await request(buatApp())
      .post('/kesehatan')
      .set('Content-Type', 'application/json')
      .send('{rusak');
    expect(res.status).toBe(400);
    expect(res.body.galat.kode).toBe('PERMINTAAN_TIDAK_VALID');
  });
});
