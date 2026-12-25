# Backend GIS Zonasi Sekolah Bandung — Kelompok 7

Backend Flask lokal tanpa Docker. PostgreSQL 17 + PostGIS tetap berjalan di Windows.

## Cara menjalankan (Windows CMD di VS Code)
1. Ekstrak ZIP. Buka folder hasil ekstrak menggunakan File > Open Folder.
2. Edit `.env`: ganti `your_password` dengan password PostgreSQL lokal. Sesuaikan port jika bukan 5432. Jangan unggah `.env` ke GitHub.
3. Buka terminal Command Prompt di folder ini, lalu jalankan:

```cmd
python -m venv .venv
.venv\Scripts\activate.bat
python -m pip install -r requirements.txt
python app.py
```

Jika `python` tidak ditemukan, coba `py -m venv .venv` untuk membuat lingkungan.
Jika sudah memiliki `.venv`, tidak perlu membuatnya lagi. Biarkan server berjalan saat menguji browser. Ctrl+C menghentikannya.

## Database
Gunakan database `zonasi_sekolah` yang telah dibuat. **Jangan jalankan ulang `sql/zonasi_sekolah_lengkap.sql` pada database yang sudah terisi.** Untuk komputer baru, buat database kosong dengan nama tersebut, pastikan PostGIS terpasang, lalu jalankan skrip SQL melalui pgAdmin. Folder data memuat GeoJSON sumber asli (belum dibersihkan), sebagai dokumentasi sumber OSM. Lokasi SMPN 30 masih perlu verifikasi sebagaimana komentar skrip import. Rumah adalah data sintetik.

## Pengujian browser
- http://127.0.0.1:5000/ — status Flask
- http://127.0.0.1:5000/api/test-db — koneksi database
- http://127.0.0.1:5000/api/statistik — target sekolah 39, rumah 500, kecamatan 30, jalan 1804
- http://127.0.0.1:5000/api/sekolah
- http://127.0.0.1:5000/api/rumah
- http://127.0.0.1:5000/api/kecamatan
- http://127.0.0.1:5000/api/jalan
- http://127.0.0.1:5000/api/jarak?id_rumah=1&id_sekolah=1
- http://127.0.0.1:5000/api/terdekat?lat=-6.91&lon=107.61
- http://127.0.0.1:5000/api/zonasi?radius=1500
- http://127.0.0.1:5000/api/rumah-zona?id_sekolah=1&radius=1500
- http://127.0.0.1:5000/api/lokasi-kecamatan?lat=-6.91&lon=107.61
- http://127.0.0.1:5000/api/rumah-per-kecamatan
- http://127.0.0.1:5000/api/luar-zona
- http://127.0.0.1:5000/api/cakupan — referensi hasil pgAdmin: 436 terjangkau, 64 tidak, 87.2%

Jarak KNN menggunakan model bola agar konsisten dengan operator `<->`; query jarak dan radius lainnya menggunakan spheroid default PostGIS. Hasil cakupan adalah simulasi untuk 39 sekolah, bukan aturan resmi penerimaan siswa.

## Frontend peta interaktif
Setelah `python app.py` berjalan, buka **http://127.0.0.1:5000/peta**. Frontend dilayani Flask yang sama, jadi tidak perlu CORS atau server tambahan.

- `templates/index.html` — halaman peta
- `public/static/js/app.js` — logika peta (memanggil semua endpoint `/api/...`)
- `public/static/css/style.css` — tampilan
- `public/static/vendor/leaflet/` — Leaflet 1.9.4 (disimpan lokal, tidak perlu CDN)

Tampilan: dasbor dengan menu ikon di kiri (Ringkasan, Lapisan, Zonasi, Terdekat, Jarak, Wilayah), panel kartu, dan peta dengan kartu statistik melayang. Peta dasar bisa diganti: Berwarna (OpenStreetMap standar, bawaan, tanpa API key), Jalan (Esri World Street Map), Topografi (Esri World Topo Map), Satelit (Esri World Imagery + label jalan dan tempat). Font Plus Jakarta Sans dimuat dari Google Fonts (otomatis kembali ke font sistem jika offline).

Fitur: ringkasan statistik dan cakupan 3 km; lapisan kecamatan, jalan utama, sekolah, rumah; peta warna (choropleth) jumlah rumah per kecamatan; sorot rumah di luar zona 3 km; zona radius sekolah (100–3000 m) beserta rumah di dalamnya dan peringkat sekolah; klik peta untuk 3 sekolah terdekat (KNN) dan nama kecamatan (point-in-polygon); jarak rumah ke sekolah.

Peta dasar butuh internet. Tanpa internet, data dari database tetap tampil di atas latar abu-abu.

Sintaks Python diperiksa, tetapi koneksi dan eksekusi SQL harus diuji pada PostgreSQL lokal. Server Flask ini untuk pengembangan lokal, bukan produksi.

## Hosting gratis (Vercel + Neon)
Database di Neon (PostGIS), aplikasi di Vercel (paket Hobby, tanpa kartu). Folder `public/` dilayani CDN Vercel; `vercel.json` memilih region Singapura. Isi Environment Variables di Vercel: DB_HOST, DB_PORT=5432, DB_NAME=neondb, DB_USER, DB_PASSWORD, PGSSLMODE=require.

## Login, admin, dan user
Jalankan skrip ini berurutan di database yang sudah terisi (pgAdmin atau SQL Editor Neon) **sebelum** memasang kode baru. Semuanya aman dijalankan ulang dan tidak menghapus data lama.
1. `sql/01_migrasi_admin_user.sql`: `osm_id` opsional, tabel `pengguna` dan favorit, kolom alamat/status/pemilik di `rumah`.
2. `sql/02_info_sekolah.sql`: info 39 sekolah dan foto berlisensi bebas.
3. `sql/03_tambahan_info_foto.sql`: NPSN opsional dan tempat menyimpan foto unggahan.
4. `sql/04_riwayat_admin.sql`: catatan aktivitas admin.

Tambahkan `SECRET_KEY` (teks acak yang panjang) di `.env` dan di Environment Variables Vercel. Contoh isi `.env` ada di `.env.example`. Buat kuncinya dengan `python -c "import secrets; print(secrets.token_hex(32))"`.

Admin pertama: daftar lewat `/login`, lalu jalankan `UPDATE pengguna SET peran = 'admin' WHERE email = 'emailmu';`. Halaman admin ada di `/admin`.

| Berkas | Isi |
| --- | --- |
| `auth.py` | daftar, masuk, keluar, pembatasan peran |
| `user_api.py` | rumah milik user dan favorit |
| `admin_api.py` | CRUD sekolah dan rumah, verifikasi, jalan, kecamatan, impor |
| `impor.py`, `laporan.py` | baca CSV/Excel, buat laporan Excel |
| `bantu.py` | validasi input dan query sekolah lengkap |
| `public/static/js/umum.js`, `user.js`, `login.js`, `admin.js` | kode halaman |

Rumah dari user berstatus `menunggu` dan baru ikut tampil serta dihitung setelah disetujui admin. Alamat rumah hanya terlihat oleh pemilik dan admin. Tautan Google Maps memakai Maps URLs, jadi tidak perlu API key.
