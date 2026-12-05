-- Daftar dan lupa sandi (2026-12-05, permintaan pemilik proyek).
-- Nama tampilan diisi saat daftar atau dari profil Google. Akun lama tetap NULL: Peringkat memakai
-- bagian lokal email sebagai gantinya.
ALTER TABLE pengguna ADD COLUMN nama text;

-- Kode 6 digit untuk mengatur ulang sandi, dikirim lewat email. Hanya hash yang disimpan.
-- Kode baru menggantikan kode lama yang belum dipakai.
CREATE TABLE reset_sandi (
  id           bigserial PRIMARY KEY,
  pengguna_id  uuid NOT NULL REFERENCES pengguna (id) ON DELETE CASCADE,
  kode_hash    text NOT NULL,
  kedaluwarsa  timestamptz NOT NULL,
  percobaan    integer NOT NULL DEFAULT 0,
  dipakai      boolean NOT NULL DEFAULT false,
  dibuat_pada  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reset_sandi_pengguna ON reset_sandi (pengguna_id, dibuat_pada DESC);
