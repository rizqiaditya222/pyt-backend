-- Tutorial sorotan yang sudah dilihat per akun (2026-12-06, keputusan pemilik proyek): 'beranda', 'puzzle'.
-- Disimpan di server agar tutorial hanya muncul sekali per akun, di perangkat mana pun.
ALTER TABLE pengguna ADD COLUMN tutorial_dilihat text[] NOT NULL DEFAULT '{}';

-- Akun yang sudah ada dianggap sudah mengenal aplikasi.
UPDATE pengguna SET tutorial_dilihat = '{beranda,puzzle}';
