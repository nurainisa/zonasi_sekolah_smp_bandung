"""Laporan Excel untuk admin."""
import io
from flask import Blueprint, request, send_file
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from auth import tolak_jika_bukan
from bantu import InputSalah, ambil_sekolah, join_kecamatan
from database import fetch_all, fetch_one

bp = Blueprint('laporan', __name__, url_prefix='/api/admin/laporan')
XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

@bp.before_request
def khusus_admin():
    return tolak_jika_bukan('admin')

def buat_excel(nama_berkas, judul, kolom, baris):
    buku = Workbook()
    lembar = buku.active
    lembar.title = 'Data'
    mulai = 1
    if judul:
        for i, tulisan in enumerate(judul, start=1):
            lembar.cell(i, 1, tulisan).font = Font(bold=i == 1, size=14 if i == 1 else 10)
        mulai = len(judul) + 2
    for nomor, isi in enumerate([kolom, *baris], start=mulai):
        for k, nilai in enumerate(isi, start=1):
            sel = lembar.cell(nomor, k, nilai)
            if isinstance(nilai, str):
                sel.data_type = 's'   # teks berawalan "=" dari pengguna jangan dijalankan sebagai rumus
            if nomor == mulai:
                sel.font = Font(bold=True, color='FFFFFF')
                sel.fill = PatternFill('solid', fgColor='0079C1')
                sel.alignment = Alignment(vertical='center', wrap_text=True)
    for k in range(1, len(kolom) + 1):
        panjang = max(len(str(b[k - 1] if b[k - 1] is not None else '')) for b in [kolom, *baris])
        lembar.column_dimensions[get_column_letter(k)].width = min(max(panjang + 2, 10), 50)
    lembar.freeze_panes = lembar.cell(mulai + 1, 1)
    lembar.auto_filter.ref = f'A{mulai}:{get_column_letter(len(kolom))}{mulai + len(baris)}'
    isi = io.BytesIO()
    buku.save(isi)
    isi.seek(0)
    return send_file(isi, mimetype=XLSX, as_attachment=True, download_name=nama_berkas + '.xlsx')

def baca_radius():
    radius = request.args.get('radius', 3000, type=int)
    if not 100 <= radius <= 10000:
        raise InputSalah('Radius harus antara 100 dan 10.000 meter')
    return radius

def filter_kecamatan():
    """ID kecamatan (atau None untuk semua) dan namanya."""
    idk = request.args.get('id_kecamatan', type=int)
    if idk is None:
        return None, 'Semua kecamatan'
    kec = fetch_one('SELECT nama_kecamatan FROM kecamatan WHERE id_kecamatan = %s', (idk,))
    if not kec:
        raise InputSalah('Kecamatan tidak ditemukan', 404)
    return idk, 'Kecamatan ' + kec['nama_kecamatan']

@bp.get('/zona')
def laporan_zona():
    radius = baca_radius()
    sekolah = fetch_one('SELECT id_sekolah, nama_sekolah FROM sekolah WHERE id_sekolah = %s',
                        (request.args.get('id_sekolah', type=int),))
    if not sekolah:
        raise InputSalah('Sekolah tidak ditemukan', 404)
    data = fetch_all(f'''SELECT r.kode_calon, r.alamat, kec.nama_kecamatan,
        ROUND(ST_Distance(r.lokasi::geography, s.lokasi::geography)::numeric, 2)::float AS jarak
        FROM sekolah s JOIN rumah r ON ST_DWithin(s.lokasi::geography, r.lokasi::geography, %s) AND r.status = 'disetujui'
        {join_kecamatan('r')} WHERE s.id_sekolah = %s ORDER BY jarak, r.id_rumah''', (radius, sekolah['id_sekolah']))
    return buat_excel(f"urutan_calon_siswa_{sekolah['nama_sekolah'].replace(' ', '_')}",
        [f"Urutan calon siswa terdekat: {sekolah['nama_sekolah']}",
         f'Radius {radius} m, {len(data)} calon siswa. Simulasi, bukan hasil resmi penerimaan siswa.'],
        ('Urutan', 'Kode calon', 'Alamat', 'Kecamatan', 'Jarak (m)'),
        [(i, b['kode_calon'], b['alamat'], b['nama_kecamatan'], b['jarak']) for i, b in enumerate(data, start=1)])

@bp.get('/luar-zona')
def laporan_luar_zona():
    radius = baca_radius()
    data = fetch_all(f'''SELECT r.kode_calon, r.alamat, kec.nama_kecamatan, d.nama_sekolah, d.jarak,
        ST_Y(r.lokasi) AS lat, ST_X(r.lokasi) AS lon FROM rumah r {join_kecamatan('r')}
        LEFT JOIN LATERAL (SELECT s.nama_sekolah,
            ROUND(ST_Distance(r.lokasi::geography, s.lokasi::geography)::numeric, 2)::float AS jarak
            FROM sekolah s ORDER BY ST_Distance(r.lokasi::geography, s.lokasi::geography) LIMIT 1) d ON true
        WHERE r.status = 'disetujui' AND NOT EXISTS (SELECT 1 FROM sekolah s
            WHERE ST_DWithin(r.lokasi::geography, s.lokasi::geography, %s)) ORDER BY d.jarak DESC, r.id_rumah''', (radius,))
    return buat_excel('rumah_di_luar_zona', ['Rumah di luar zona semua sekolah',
        f'Lebih dari {radius} m dari sekolah terdekat, {len(data)} rumah.'],
        ('No', 'Kode calon', 'Alamat', 'Kecamatan', 'Sekolah terdekat', 'Jarak (m)', 'Latitude', 'Longitude'),
        [(i, *b.values()) for i, b in enumerate(data, start=1)])

@bp.get('/rekap-kecamatan')
def laporan_rekap():
    data = fetch_all('''SELECT k.nama_kecamatan,
        (SELECT COUNT(*) FROM sekolah s WHERE ST_Contains(k.batas, s.lokasi)) AS sekolah,
        (SELECT COUNT(*) FROM rumah r WHERE r.status = 'disetujui' AND ST_Contains(k.batas, r.lokasi)) AS calon
        FROM kecamatan k ORDER BY k.nama_kecamatan''')
    baris = [(i, b['nama_kecamatan'], b['sekolah'], b['calon'],
              round(b['calon'] / b['sekolah'], 1) if b['sekolah'] else 'Belum ada sekolah') for i, b in enumerate(data, start=1)]
    baris.append((None, 'Jumlah', sum(b['sekolah'] for b in data), sum(b['calon'] for b in data), None))
    return buat_excel('rekap_sekolah_vs_calon_siswa', ['Rekap jumlah sekolah dan calon siswa per kecamatan'],
        ('No', 'Kecamatan', 'Jumlah sekolah', 'Jumlah calon siswa', 'Calon siswa per sekolah'), baris)

@bp.get('/data-rumah')
def ekspor_rumah():
    idk, nama = filter_kecamatan()
    status = request.args.get('status') or None
    data = fetch_all(f'''SELECT r.kode_calon, r.alamat, kec.nama_kecamatan, r.status,
        ST_Y(r.lokasi) AS lat, ST_X(r.lokasi) AS lon FROM rumah r {join_kecamatan('r')}
        WHERE (%s::int IS NULL OR kec.id_kecamatan = %s) AND (%s::text IS NULL OR r.status = %s)
        ORDER BY r.id_rumah''', (idk, idk, status, status))
    return buat_excel('data_rumah', ['Data rumah calon siswa', f"{nama}, status: {status or 'semua'}, {len(data)} rumah."],
        ('No', 'Kode calon', 'Alamat', 'Kecamatan', 'Status', 'Latitude', 'Longitude'),
        [(i, *b.values()) for i, b in enumerate(data, start=1)])

@bp.get('/data-sekolah')
def ekspor_sekolah():
    idk, nama = filter_kecamatan()
    data = ambil_sekolah('(%s::int IS NULL OR kec.id_kecamatan = %s)', (idk, idk))
    return buat_excel('data_sekolah', ['Data sekolah', f'{nama}, {len(data)} sekolah.'],
        ('No', 'Nama sekolah', 'Jenjang', 'NPSN', 'Alamat', 'Kecamatan', 'Akreditasi', 'Telepon', 'Email', 'Situs',
         'Jumlah siswa', 'Jumlah guru', 'Latitude', 'Longitude', 'Google Maps'),
        [(i, *(b[k] for k in ('nama_sekolah', 'jenjang', 'npsn', 'alamat', 'nama_kecamatan', 'akreditasi', 'telepon', 'email',
          'situs', 'jumlah_siswa', 'jumlah_guru', 'latitude', 'longitude', 'url_google_maps'))) for i, b in enumerate(data, start=1)])
