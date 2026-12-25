-- Migrasi fitur admin & user ZonaSMP Bandung. Aman dijalankan ulang; data lama tidak dihapus.
-- Setelah ini jalankan info_sekolah.sql.
BEGIN;
ALTER TABLE sekolah     ALTER COLUMN osm_id DROP NOT NULL;
ALTER TABLE jalan_utama ALTER COLUMN osm_id DROP NOT NULL;
ALTER TABLE kecamatan   ALTER COLUMN osm_id DROP NOT NULL;

CREATE TABLE IF NOT EXISTS pengguna (
  id_pengguna integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nama text NOT NULL,
  email text UNIQUE NOT NULL,
  kata_sandi_hash text NOT NULL,
  peran text NOT NULL DEFAULT 'user' CHECK (peran IN ('admin','user')),
  dibuat_pada timestamptz NOT NULL DEFAULT now());

ALTER TABLE rumah
  ADD COLUMN IF NOT EXISTS alamat text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'disetujui'
    CHECK (status IN ('menunggu','disetujui','ditolak')),
  ADD COLUMN IF NOT EXISTS id_pengguna integer REFERENCES pengguna ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS catatan_admin text;

CREATE TABLE IF NOT EXISTS favorit_sekolah (
  id_pengguna integer REFERENCES pengguna ON DELETE CASCADE,
  id_sekolah integer REFERENCES sekolah ON DELETE CASCADE,
  PRIMARY KEY (id_pengguna, id_sekolah));
CREATE TABLE IF NOT EXISTS favorit_rumah (
  id_pengguna integer REFERENCES pengguna ON DELETE CASCADE,
  id_rumah integer REFERENCES rumah ON DELETE CASCADE,
  PRIMARY KEY (id_pengguna, id_rumah));
COMMIT;
