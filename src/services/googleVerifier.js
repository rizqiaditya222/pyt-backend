const { OAuth2Client } = require('google-auth-library');
const { GalatApi } = require('../middleware/galat');

/**
 * Memverifikasi ID token Google dan audiensnya (GOOGLE_CLIENT_ID). Mengembalikan payload.
 * Di test fungsi ini diganti versi palsu lewat buatApp({ verifikasiGoogle }).
 */
function buatVerifikasiGoogle(clientId) {
  const klien = new OAuth2Client();
  return async function verifikasiGoogle(idToken) {
    if (!clientId) {
      throw new GalatApi(503, 'GOOGLE_BELUM_SIAP', 'Masuk dengan Google belum tersedia. Pakai email dulu, ya.');
    }
    const tiket = await klien.verifyIdToken({ idToken, audience: clientId });
    return tiket.getPayload();
  };
}

module.exports = { buatVerifikasiGoogle };
