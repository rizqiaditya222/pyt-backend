-- Foto profil pilihan pengguna (2026-12-06, permintaan pemilik proyek). Salah satu dari empat gambar bawaan
-- aplikasi; NULL = lingkaran inisial. Disimpan di server agar tampil di Peringkat dan ikut pindah perangkat.
ALTER TABLE pengguna ADD COLUMN foto_profil text
  CHECK (foto_profil IN ('pyt', 'khai', 'mira', 'rin'));
