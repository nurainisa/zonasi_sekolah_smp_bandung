"""Fungsi bantu bersama: validasi input dan query sekolah lengkap."""
import math
from urllib.parse import urlparse
from flask import request
from database import fetch_all, fetch_one

class InputSalah(Exception):
    """Input dari pengguna tidak valid; pesannya ditampilkan ke pengguna."""
    def __init__(self, pesan, kode=400):
        super().__init__(pesan)
        self.kode = kode

# Kecamatan tempat sebuah titik berada. Dipakai sebagai LATERAL agar satu titik = satu baris.
def join_kecamatan(alias):
    return f'''LEFT JOIN LATERAL (SELECT k.id_kecamatan, k.nama_kecamatan FROM kecamatan k
        WHERE ST_Contains(k.batas, {alias}.lokasi) ORDER BY k.id_kecamatan LIMIT 1) kec ON true'''

def data_json():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise InputSalah('Data yang dikirim tidak valid')
    return data

def teks(data, kunci, label, maks=200, wajib=False):
    nilai = data.get(kunci)
    nilai = ' '.join(str(nilai).split()) if nilai is not None else ''
    if wajib and not nilai:
        raise InputSalah(f'{label} wajib diisi')
    if len(nilai) > maks:
        raise InputSalah(f'{label} maksimal {maks} karakter')
    return nilai or None

def bilangan(data, kunci, label):
    nilai = data.get(kunci)
    if nilai is None or str(nilai).strip() == '':
        return None
    try:
        angka = float(str(nilai).strip())
    except ValueError:
        angka = -1
    if not 0 <= angka <= 1_000_000 or angka != int(angka):
        raise InputSalah(f'{label} harus bilangan bulat')
    return int(angka)

def tautan(data, kunci, label):
    nilai = teks(data, kunci, label, 1000)
    if nilai is None:
        return None
    if urlparse(nilai).scheme not in ('http', 'https') or not urlparse(nilai).netloc:
        raise InputSalah(f'{label} harus diawali http:// atau https://')
    return nilai

def tautan_maps(data):
    nilai = tautan(data, 'url_google_maps', 'Tautan Google Maps')
    if nilai is None:
        return None
    url = urlparse(nilai)
    host = url.netloc.lower()
    sah = (host in ('maps.app.goo.gl', 'maps.google.com', 'maps.google.co.id')
           or (host in ('goo.gl', 'www.google.com', 'google.com', 'www.google.co.id', 'google.co.id')
               and url.path.startswith('/maps')))
    if not sah:
        raise InputSalah('Tautan Google Maps harus berasal dari google.com/maps atau maps.app.goo.gl')
    return nilai

def angka_koordinat(nilai):
    """Terima 107.61 maupun 107,61 (format Excel Indonesia)."""
    try:
        angka = float(str(nilai).strip().replace(',', '.'))
    except ValueError:
        return None
    return angka if math.isfinite(angka) else None

def baca_titik(data):
    """Kembalikan (lon, lat) dan pastikan titik berada di wilayah kecamatan yang terdaftar."""
    lat, lon = angka_koordinat(data.get('latitude')), angka_koordinat(data.get('longitude'))
    if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise InputSalah('Titik lokasi belum dipilih atau koordinatnya tidak valid')
    if not fetch_one('''SELECT 1 AS ada FROM kecamatan
            WHERE ST_Contains(batas, ST_SetSRID(ST_MakePoint(%s, %s), 4326)) LIMIT 1''', (lon, lat)):
        raise InputSalah('Titik berada di luar wilayah kecamatan yang terdaftar')
    return lon, lat

KOLOM_INFO = ('npsn', 'alamat', 'kelurahan', 'kecamatan', 'kode_pos', 'akreditasi', 'telepon',
              'email', 'situs', 'jumlah_siswa', 'jumlah_guru', 'url_google_maps', 'catatan')

def baca_info(data):
    """Validasi kolom info sekolah; urutannya sama dengan KOLOM_INFO."""
    npsn = teks(data, 'npsn', 'NPSN', 8)
    if npsn and not (npsn.isascii() and npsn.isalnum() and len(npsn) == 8):
        raise InputSalah('NPSN harus 8 karakter')
    return (npsn, teks(data, 'alamat', 'Alamat', 300), teks(data, 'kelurahan', 'Kelurahan', 100),
            teks(data, 'kecamatan', 'Kecamatan', 100), teks(data, 'kode_pos', 'Kode pos', 10),
            teks(data, 'akreditasi', 'Akreditasi', 30), teks(data, 'telepon', 'Telepon', 50),
            teks(data, 'email', 'Email', 150), tautan(data, 'situs', 'Situs web'),
            bilangan(data, 'jumlah_siswa', 'Jumlah siswa'), bilangan(data, 'jumlah_guru', 'Jumlah guru'),
            tautan_maps(data), teks(data, 'catatan', 'Catatan', 500))

def ambil_sekolah(syarat='true', params=()):
    """Sekolah + info + foto + kecamatan. `syarat` hanya boleh berasal dari kode, bukan dari pengguna."""
    info = ', '.join('i.' + k for k in KOLOM_INFO)
    return fetch_all(f'''SELECT s.id_sekolah, s.nama_sekolah, s.jenjang,
        ST_Y(s.lokasi) AS latitude, ST_X(s.lokasi) AS longitude,
        kec.id_kecamatan, kec.nama_kecamatan, {info}, COALESCE(f.foto, '[]'::json) AS foto
        FROM sekolah s LEFT JOIN info_sekolah i USING (id_sekolah)
        {join_kecamatan('s')}
        LEFT JOIN LATERAL (SELECT json_agg(json_build_object('id_foto', id_foto, 'url', url_foto,
            'atribusi', atribusi, 'sumber', halaman_sumber) ORDER BY urutan) AS foto
            FROM foto_sekolah WHERE id_sekolah = s.id_sekolah) f ON true
        WHERE {syarat} ORDER BY s.id_sekolah''', params)
