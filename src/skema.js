const { z } = require('zod');

const HASIL = ['BENAR', 'SALAH', 'GALAT', 'GALAT_AWAL', 'BATAS_LANGKAH'];

const masukEmail = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  // bcrypt hanya membaca 72 byte pertama.
  kataSandi: z.string().min(8).refine((s) => Buffer.byteLength(s) <= 72),
});

const galatMasukEmail = {
  email: { kode: 'EMAIL_TIDAK_VALID', pesan: 'Alamat email belum benar.' },
  kataSandi: { kode: 'SANDI_TIDAK_VALID', pesan: 'Kata sandi minimal 8 karakter.' },
};

const masukGoogle = z.object({ idToken: z.string().min(1).max(4096) });

const tokenRefresh = z.object({ tokenRefresh: z.string().min(1).max(2048) });

const hasil = z.object({
  idKlien: z.uuid(),
  selesai: z.boolean(),
  percobaan: z
    .array(
      z.object({
        puzzleId: z.string().min(1).max(64),
        kunciSusunan: z.string().max(4000),
        hasil: z.enum(HASIL),
        petunjukDipakai: z.number().int().min(0).max(10),
        waktu: z.iso.datetime({ offset: true }),
      }),
    )
    .max(1000),
});

module.exports = { masukEmail, galatMasukEmail, masukGoogle, tokenRefresh, hasil };
