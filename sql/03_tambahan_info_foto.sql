-- Jalankan setelah 01_migrasi_admin_user.sql dan 02_info_sekolah.sql. Aman dijalankan ulang.
-- NPSN dan sumber foto dibuat opsional, dan foto dari admin bisa disimpan di database.
BEGIN;
ALTER TABLE info_sekolah ALTER COLUMN npsn DROP NOT NULL;
ALTER TABLE foto_sekolah ALTER COLUMN halaman_sumber DROP NOT NULL;
ALTER TABLE foto_sekolah
  ADD COLUMN IF NOT EXISTS berkas bytea,
  ADD COLUMN IF NOT EXISTS tipe_berkas text;
CREATE INDEX IF NOT EXISTS idx_rumah_pengguna ON rumah (id_pengguna);
CREATE INDEX IF NOT EXISTS idx_rumah_status ON rumah (status);
COMMIT;
