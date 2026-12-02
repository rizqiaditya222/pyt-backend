const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { GalatApi } = require('../middleware/galat');
const tokenRepository = require('../repositories/tokenRepository');

const ALGORITMA = ['HS256'];

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function tokenTidakValid() {
  return new GalatApi(401, 'TOKEN_TIDAK_VALID', 'Sesi kamu tidak berlaku. Silakan masuk lagi.');
}

/**
 * Token akses dan refresh (docs/06 §Keamanan). Refresh disimpan sebagai hash dan dirotasi.
 */
function buatTokenService(config) {
  async function buatPasangan(db, penggunaId) {
    const tokenAkses = jwt.sign({ typ: 'akses' }, config.jwtSecret, {
      subject: penggunaId,
      expiresIn: config.umurTokenAkses,
      algorithm: 'HS256',
    });
    const id = crypto.randomUUID();
    const tokenRefresh = jwt.sign({ typ: 'refresh' }, config.jwtRefreshSecret, {
      subject: penggunaId,
      jwtid: id,
      expiresIn: config.umurTokenRefresh,
      algorithm: 'HS256',
    });
    await tokenRepository.simpan(db, {
      id,
      penggunaId,
      tokenHash: hashToken(tokenRefresh),
      kedaluwarsa: new Date(Date.now() + config.umurTokenRefresh * 1000),
    });
    return { tokenAkses, tokenRefresh };
  }

  function periksaAkses(token) {
    try {
      const isi = jwt.verify(token, config.jwtSecret, { algorithms: ALGORITMA });
      if (isi.typ !== 'akses' || !isi.sub) throw tokenTidakValid();
      return { id: isi.sub };
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        throw new GalatApi(401, 'TOKEN_KEDALUWARSA', 'Sesi kamu sudah habis. Silakan masuk lagi.');
      }
      throw tokenTidakValid();
    }
  }

  function bacaRefresh(token, { abaikanKedaluwarsa = false } = {}) {
    try {
      const isi = jwt.verify(token, config.jwtRefreshSecret, {
        algorithms: ALGORITMA,
        ignoreExpiration: abaikanKedaluwarsa,
      });
      if (isi.typ !== 'refresh' || !isi.sub || !isi.jti) throw tokenTidakValid();
      return { penggunaId: isi.sub, id: isi.jti };
    } catch {
      throw tokenTidakValid();
    }
  }

  return { buatPasangan, periksaAkses, bacaRefresh, hashToken };
}

module.exports = { buatTokenService, tokenTidakValid };
