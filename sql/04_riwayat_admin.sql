-- Riwayat aktivitas admin. Jalankan setelah 01, 02, dan 03. Aman dijalankan ulang.
BEGIN;
CREATE TABLE IF NOT EXISTS riwayat_admin (
  id_riwayat integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  waktu timestamptz NOT NULL DEFAULT now(),
  id_pengguna integer REFERENCES pengguna ON DELETE SET NULL,
  nama_admin text NOT NULL,   -- disalin supaya tetap terbaca walau akunnya dihapus
  aksi text NOT NULL CHECK (aksi IN ('tambah','ubah','hapus','setujui','tolak','impor')),
  jenis text NOT NULL CHECK (jenis IN ('sekolah','foto','rumah','jalan','kecamatan')),
  nama_data text NOT NULL,
  rincian text);
CREATE INDEX IF NOT EXISTS idx_riwayat_waktu ON riwayat_admin (waktu DESC);
COMMIT;
