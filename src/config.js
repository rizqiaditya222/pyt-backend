const path = require('node:path');

require('dotenv').config({ quiet: true });

function angka(nilai, bawaan) {
  const n = Number(nilai);
  return Number.isFinite(n) && n > 0 ? n : bawaan;
}

/**
 * Semua nilai yang bisa diatur ada di sini. Nilai bertanda [tentukan] di docs/06
 * memakai bawaan sementara dan bisa ditimpa lewat .env.
 */
const config = {
  port: angka(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
  googleClientId: process.env.GOOGLE_CLIENT_ID,

  // SMTP untuk email kode lupa sandi. Kosong = fitur lupa sandi belum aktif.
  smtpHost: process.env.SMTP_HOST,
  smtpPort: angka(process.env.SMTP_PORT, 465),
  smtpUser: process.env.SMTP_USER,
  smtpPass: process.env.SMTP_PASS,
  emailPengirim: process.env.EMAIL_PENGIRIM,
  // Kode lupa sandi: umur (detik), batas salah tebak per kode, dan jeda kirim ulang (detik).
  umurKodeReset: angka(process.env.UMUR_KODE_RESET, 10 * 60),
  batasPercobaanReset: angka(process.env.BATAS_PERCOBAAN_RESET, 5),
  jedaKirimReset: angka(process.env.JEDA_KIRIM_RESET, 60),

  // [tentukan] docs/06: umur token akses dan refresh (detik). Sementara 15 menit / 30 hari.
  umurTokenAkses: angka(process.env.UMUR_TOKEN_AKSES, 15 * 60),
  umurTokenRefresh: angka(process.env.UMUR_TOKEN_REFRESH, 30 * 24 * 60 * 60),

  bcryptCost: angka(process.env.BCRYPT_COST, 12),

  // Batas laju /auth/*: jumlah permintaan per jendela per alamat IP.
  batasLajuAuth: angka(process.env.BATAS_LAJU_AUTH, 20),
  jendelaLajuAuthMs: angka(process.env.JENDELA_LAJU_AUTH_MS, 15 * 60 * 1000),
  // Jumlah proxy tepercaya di depan aplikasi (mis. 1 bila di balik nginx), untuk IP asli.
  trustProxy: Number(process.env.TRUST_PROXY) || 0,

  // Folder berisi spec/ dan generated/ untuk npm run seed.
  dataDir: process.env.DATA_DIR || path.resolve(__dirname, '..', '..', 'data'),
};

module.exports = config;
