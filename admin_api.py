"""API khusus admin: sekolah, rumah, verifikasi, jalan, kecamatan, dan impor data."""
import json
import psycopg
from flask import Blueprint, jsonify, request
from auth import pengguna_aktif, tolak_jika_bukan
from bantu import (InputSalah, KOLOM_INFO, ambil_sekolah, baca_info, baca_titik, data_json,
                   join_kecamatan, tautan, teks)
from database import fetch_all, fetch_one, transaksi
from impor import baca_berkas, buat_template, periksa_baris, simpan_baris
from user_api import tambah_rumah

bp = Blueprint('admin_api', __name__, url_prefix='/api/admin')
PER_HALAMAN = 50
JENIS_JALAN = ('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential')

@bp.before_request
def khusus_admin():
    return tolak_jika_bukan('admin')

def halaman():
    return max(request.args.get('halaman', 1, type=int), 1)

def pola_cari():
    q = ' '.join(request.args.get('q', '').split())[:100]
    return '%' + q.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'

def pastikan_ada(baris):
    if not baris:
        raise InputSalah('Data tidak ditemukan', 404)
    return baris

# ---------- Riwayat aktivitas ----------
def catat(cursor, aksi, jenis, nama_data, rincian=None):
    """Catat aktivitas admin dalam transaksi yang sama, jadi perubahan dan catatannya selalu sejalan."""
    admin = pengguna_aktif()
    cursor.execute('''INSERT INTO riwayat_admin (id_pengguna, nama_admin, aksi, jenis, nama_data, rincian)
        VALUES (%s, %s, %s, %s, %s, %s)''', (admin['id_pengguna'], admin['nama'], aksi, jenis, nama_data, rincian))

def hapus_dan_catat(jenis, sql, id_data):
    """`sql` berupa DELETE ... RETURNING ... AS nama."""
    with transaksi() as cursor:
        cursor.execute(sql, (id_data,))
        catat(cursor, 'hapus', jenis, pastikan_ada(cursor.fetchone())['nama'])
    return jsonify(status='ok')

def yang_berubah(lama, baru, label):
    """Nama kolom yang nilainya berubah, misalnya 'Yang diubah: alamat, telepon'."""
    beda = [label[k] for k in baru if k not in ('latitude', 'longitude') and lama[k] != baru[k]]
    if any(abs(lama[k] - baru[k]) > 1e-7 for k in ('latitude', 'longitude')):
        beda.append('titik lokasi')
    return 'Yang diubah: ' + ', '.join(beda) if beda else None

@bp.get('/riwayat')
def daftar_riwayat():
    aksi, jenis = request.args.get('aksi') or None, request.args.get('jenis') or None
    data = fetch_all('''SELECT id_riwayat, waktu, nama_admin, aksi, jenis, nama_data, rincian, COUNT(*) OVER () AS total
        FROM riwayat_admin WHERE (nama_admin ILIKE %s OR nama_data ILIKE %s)
        AND (%s::text IS NULL OR aksi = %s) AND (%s::text IS NULL OR jenis = %s)
        ORDER BY waktu DESC, id_riwayat DESC LIMIT %s OFFSET %s''',
        (pola_cari(), pola_cari(), aksi, aksi, jenis, jenis, PER_HALAMAN, (halaman() - 1) * PER_HALAMAN))
    return jsonify(data=data, total=data[0]['total'] if data else 0, per_halaman=PER_HALAMAN)

# ---------- Sekolah ----------
def baca_sekolah(data):
    jenjang = data.get('jenjang') or 'SMP'
    if jenjang not in ('SMP', 'SMA'):
        raise InputSalah('Jenjang harus SMP atau SMA')
    return teks(data, 'nama_sekolah', 'Nama sekolah', 150, wajib=True), jenjang, baca_info(data), baca_titik(data)

LABEL_SEKOLAH = {'nama_sekolah': 'nama', 'jenjang': 'jenjang', 'npsn': 'NPSN',
                 'url_google_maps': 'tautan Google Maps',
                 **{k: k.replace('_', ' ') for k in KOLOM_INFO if k not in ('npsn', 'url_google_maps')}}

def simpan_info(cursor, id_sekolah, info):
    kolom = ', '.join(KOLOM_INFO)
    ubah = ', '.join(f'{k} = EXCLUDED.{k}' for k in KOLOM_INFO)
    cursor.execute(f'''INSERT INTO info_sekolah (id_sekolah, {kolom})
        VALUES (%s, {', '.join(['%s'] * len(KOLOM_INFO))})
        ON CONFLICT (id_sekolah) DO UPDATE SET {ubah}''', (id_sekolah, *info))

@bp.get('/sekolah')
def daftar_sekolah():
    return jsonify(ambil_sekolah('s.nama_sekolah ILIKE %s', (pola_cari(),)))

@bp.post('/sekolah')
def buat_sekolah():
    nama, jenjang, info, titik = baca_sekolah(data_json())
    with transaksi() as cursor:
        cursor.execute('''INSERT INTO sekolah (nama_sekolah, jenjang, lokasi)
            VALUES (%s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)) RETURNING id_sekolah''', (nama, jenjang, *titik))
        id_sekolah = cursor.fetchone()['id_sekolah']
        simpan_info(cursor, id_sekolah, info)
        catat(cursor, 'tambah', 'sekolah', nama)
    return jsonify(id_sekolah=id_sekolah), 201

@bp.put('/sekolah/<int:id_sekolah>')
def ubah_sekolah(id_sekolah):
    nama, jenjang, info, titik = baca_sekolah(data_json())
    lama = pastikan_ada(ambil_sekolah('s.id_sekolah = %s', (id_sekolah,)))[0]
    berubah = yang_berubah(lama, {'nama_sekolah': nama, 'jenjang': jenjang, 'longitude': titik[0], 'latitude': titik[1],
                                  **dict(zip(KOLOM_INFO, info))}, LABEL_SEKOLAH)
    with transaksi() as cursor:
        cursor.execute('''UPDATE sekolah SET nama_sekolah = %s, jenjang = %s,
            lokasi = ST_SetSRID(ST_MakePoint(%s, %s), 4326) WHERE id_sekolah = %s''', (nama, jenjang, *titik, id_sekolah))
        pastikan_ada(cursor.rowcount)
        simpan_info(cursor, id_sekolah, info)
        if berubah:
            catat(cursor, 'ubah', 'sekolah', nama, berubah)
    return jsonify(id_sekolah=id_sekolah)

@bp.delete('/sekolah/<int:id_sekolah>')
def hapus_sekolah(id_sekolah):
    return hapus_dan_catat('sekolah', 'DELETE FROM sekolah WHERE id_sekolah = %s RETURNING nama_sekolah AS nama', id_sekolah)

def tipe_gambar(isi):
    if isi.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if isi.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if isi[:4] == b'RIFF' and isi[8:12] == b'WEBP':
        return 'image/webp'
    raise InputSalah('Foto harus berformat JPG, PNG, atau WebP')

@bp.post('/sekolah/<int:id_sekolah>/foto')
def tambah_foto(id_sekolah):
    berkas = request.files.get('berkas')
    data = request.form if berkas else data_json()
    atribusi = teks(data, 'atribusi', 'Keterangan sumber foto', 300, wajib=True)
    isi = tipe = url = None
    if berkas:
        isi = berkas.read()
        if len(isi) > 1_500_000:
            raise InputSalah('Ukuran foto maksimal 1,5 MB')
        tipe = tipe_gambar(isi)
    else:
        url = tautan(data, 'url_foto', 'Tautan foto')
        if not url:
            raise InputSalah('Pilih berkas foto atau isi tautannya')
    with transaksi() as cursor:
        cursor.execute('SELECT nama_sekolah FROM sekolah WHERE id_sekolah = %s FOR UPDATE', (id_sekolah,))
        nama = pastikan_ada(cursor.fetchone())['nama_sekolah']
        cursor.execute('''INSERT INTO foto_sekolah (id_sekolah, urutan, url_foto, halaman_sumber, atribusi, berkas, tipe_berkas)
            VALUES (%s, (SELECT COALESCE(MAX(urutan), 0) + 1 FROM foto_sekolah WHERE id_sekolah = %s), %s, %s, %s, %s, %s)
            RETURNING id_foto''', (id_sekolah, id_sekolah, url or '', url, atribusi, isi, tipe))
        id_foto = cursor.fetchone()['id_foto']
        if isi:
            cursor.execute('UPDATE foto_sekolah SET url_foto = %s WHERE id_foto = %s', (f'/api/foto/{id_foto}', id_foto))
        catat(cursor, 'tambah', 'foto', nama, atribusi)
    return jsonify(id_foto=id_foto), 201

@bp.delete('/foto/<int:id_foto>')
def hapus_foto(id_foto):
    return hapus_dan_catat('foto', '''DELETE FROM foto_sekolah f USING sekolah s
        WHERE s.id_sekolah = f.id_sekolah AND f.id_foto = %s RETURNING s.nama_sekolah AS nama''', id_foto)

# ---------- Rumah dan verifikasi ----------
@bp.get('/rumah')
def daftar_rumah():
    status = request.args.get('status') or None
    data = fetch_all(f'''SELECT r.id_rumah, r.kode_calon, r.alamat, r.status, r.catatan_admin,
        ST_Y(r.lokasi) AS latitude, ST_X(r.lokasi) AS longitude, kec.nama_kecamatan,
        p.nama AS nama_pengguna, p.email AS email_pengguna, COUNT(*) OVER () AS total
        FROM rumah r LEFT JOIN pengguna p USING (id_pengguna) {join_kecamatan('r')}
        WHERE (r.kode_calon ILIKE %s OR r.alamat ILIKE %s) AND (%s::text IS NULL OR r.status = %s)
        ORDER BY r.id_rumah DESC LIMIT %s OFFSET %s''',
        (pola_cari(), pola_cari(), status, status, PER_HALAMAN, (halaman() - 1) * PER_HALAMAN))
    menunggu = fetch_one("SELECT COUNT(*) AS n FROM rumah WHERE status = 'menunggu'")['n']
    return jsonify(data=data, total=data[0]['total'] if data else 0, per_halaman=PER_HALAMAN, menunggu=menunggu)

@bp.post('/rumah')
def buat_rumah():
    data = data_json()
    kode, alamat = teks(data, 'kode_calon', 'Kode calon siswa', 30), teks(data, 'alamat', 'Alamat', 300)
    lon, lat = baca_titik(data)
    with transaksi() as cursor:
        baru = tambah_rumah(cursor, lon, lat, alamat, 'disetujui', kode=kode)
        catat(cursor, 'tambah', 'rumah', baru['kode_calon'])
    return jsonify(baru), 201

@bp.put('/rumah/<int:id_rumah>')
def ubah_rumah(id_rumah):
    data = data_json()
    kode = teks(data, 'kode_calon', 'Kode calon siswa', 30, wajib=True)
    alamat = teks(data, 'alamat', 'Alamat', 300)
    lon, lat = baca_titik(data)
    with transaksi() as cursor:
        cursor.execute('''SELECT kode_calon, alamat, ST_Y(lokasi) AS latitude, ST_X(lokasi) AS longitude
            FROM rumah WHERE id_rumah = %s FOR UPDATE''', (id_rumah,))
        lama = pastikan_ada(cursor.fetchone())
        cursor.execute('''UPDATE rumah SET kode_calon = %s, alamat = %s,
            lokasi = ST_SetSRID(ST_MakePoint(%s, %s), 4326) WHERE id_rumah = %s''', (kode, alamat, lon, lat, id_rumah))
        berubah = yang_berubah(lama, {'kode_calon': kode, 'alamat': alamat, 'latitude': lat, 'longitude': lon},
                               {'kode_calon': 'kode calon', 'alamat': 'alamat'})
        if berubah:
            catat(cursor, 'ubah', 'rumah', kode, berubah)
    return jsonify(status='ok')

@bp.delete('/rumah/<int:id_rumah>')
def hapus_rumah(id_rumah):
    return hapus_dan_catat('rumah', 'DELETE FROM rumah WHERE id_rumah = %s RETURNING kode_calon AS nama', id_rumah)

@bp.post('/rumah/<int:id_rumah>/verifikasi')
def verifikasi(id_rumah):
    data = data_json()
    keputusan = data.get('keputusan')
    if keputusan not in ('disetujui', 'ditolak'):
        raise InputSalah('Keputusan tidak valid')
    catatan = teks(data, 'catatan', 'Alasan penolakan', 300, wajib=keputusan == 'ditolak')
    # Rumah yang pernah ditolak boleh diputuskan lagi; yang sudah disetujui tidak.
    with transaksi() as cursor:
        cursor.execute("SELECT kode_calon, status FROM rumah WHERE id_rumah = %s AND status IN ('menunggu', 'ditolak') FOR UPDATE",
                       (id_rumah,))
        rumah = cursor.fetchone()
        if not rumah:
            raise InputSalah('Rumah ini sudah disetujui atau sudah dihapus', 409)
        cursor.execute('UPDATE rumah SET status = %s, catatan_admin = %s WHERE id_rumah = %s', (keputusan, catatan, id_rumah))
        if keputusan == 'disetujui':
            catat(cursor, 'setujui', 'rumah', rumah['kode_calon'], 'Sebelumnya ditolak' if rumah['status'] == 'ditolak' else None)
        elif rumah['status'] == 'ditolak':
            catat(cursor, 'ubah', 'rumah', rumah['kode_calon'], 'Alasan penolakan: ' + catatan)
        else:
            catat(cursor, 'tolak', 'rumah', rumah['kode_calon'], 'Alasan: ' + catatan)
    return jsonify(status=keputusan)

# ---------- Jalan ----------
def fitur_geojson(data):
    """Ubah Geometry, Feature, atau FeatureCollection menjadi daftar (properties, geometry)."""
    if not isinstance(data, dict):
        raise InputSalah('GeoJSON tidak valid')
    if data.get('type') == 'FeatureCollection':
        fitur = data.get('features')
    elif data.get('type') == 'Feature':
        fitur = [data]
    else:
        fitur = [{'geometry': data, 'properties': {}}]
    if not isinstance(fitur, list) or not 0 < len(fitur) <= 200:
        raise InputSalah('GeoJSON harus berisi 1 sampai 200 fitur')
    if not all(isinstance(f, dict) and isinstance(f.get('geometry'), dict) for f in fitur):
        raise InputSalah('Ada fitur GeoJSON tanpa geometri')
    return [(f['properties'] if isinstance(f.get('properties'), dict) else {}, f['geometry']) for f in fitur]

def nama_fitur(properti, kunci):
    kecil = {str(k).lower(): v for k, v in properti.items()}
    return next((' '.join(str(kecil[k]).split())[:150] for k in kunci if kecil.get(k)), None)

def simpan_geometri(cursor, sql, nilai, geometri):
    """Jalankan INSERT ber-GeoJSON; kesalahan geometri dijadikan pesan yang jelas."""
    try:
        cursor.execute(sql, {**nilai, 'geometri': json.dumps(geometri)})
    except (psycopg.errors.InternalError_, psycopg.DataError):
        raise InputSalah('Geometri GeoJSON rusak atau tidak bisa dibaca')
    baris = cursor.fetchone()
    if not baris:
        raise InputSalah('Geometri tidak sesuai jenisnya, atau koordinatnya bukan longitude/latitude (EPSG:4326) di Indonesia')
    return baris

SYARAT_GEOMETRI = '''NOT ST_IsEmpty(g) AND ST_XMin(g) >= 94 AND ST_XMax(g) <= 142
    AND ST_YMin(g) >= -12 AND ST_YMax(g) <= 7'''

@bp.get('/jalan')
def daftar_jalan():
    data = fetch_all('''SELECT id_jalan, nama_jalan, jenis_jalan, ROUND(ST_Length(jalur::geography))::int AS panjang_meter,
        ST_AsGeoJSON(jalur)::json AS geometry, COUNT(*) OVER () AS total FROM jalan_utama
        WHERE COALESCE(nama_jalan, '') ILIKE %s ORDER BY id_jalan DESC LIMIT %s OFFSET %s''',
        (pola_cari(), PER_HALAMAN, (halaman() - 1) * PER_HALAMAN))
    return jsonify(data=data, total=data[0]['total'] if data else 0, per_halaman=PER_HALAMAN)

@bp.post('/jalan')
def buat_jalan():
    data = data_json()
    jenis = data.get('jenis_jalan')
    if jenis not in JENIS_JALAN:
        raise InputSalah('Jenis jalan tidak valid')
    nama = teks(data, 'nama_jalan', 'Nama jalan', 150)
    fitur = fitur_geojson(data.get('geojson'))
    if len(fitur) == 1:
        nama = nama or nama_fitur(fitur[0][0], ('nama_jalan', 'nama', 'name'))
    if len(fitur) == 1 and not nama:
        raise InputSalah('Nama jalan wajib diisi')
    with transaksi() as cursor:
        ids = [simpan_geometri(cursor, f'''INSERT INTO jalan_utama (nama_jalan, jenis_jalan, jalur)
            SELECT %(nama)s, %(jenis)s, g FROM (SELECT ST_Multi(ST_CollectionExtract(
                ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(%(geometri)s)), 4326), 2)) AS g) x
            WHERE {SYARAT_GEOMETRI} AND ST_Length(g) > 0 RETURNING id_jalan''',
            {'nama': (nama if len(fitur) == 1 else None) or nama_fitur(p, ('nama_jalan', 'nama', 'name')) or nama,
             'jenis': jenis}, geom)['id_jalan'] for p, geom in fitur]
        catat(cursor, 'tambah', 'jalan', nama or f'{len(ids)} ruas jalan', f'{len(ids)} ruas' if len(ids) > 1 else None)
    return jsonify(ids=ids), 201

@bp.delete('/jalan/<int:id_jalan>')
def hapus_jalan(id_jalan):
    return hapus_dan_catat('jalan', "DELETE FROM jalan_utama WHERE id_jalan = %s RETURNING COALESCE(nama_jalan, 'Tanpa nama') AS nama", id_jalan)

# ---------- Kecamatan ----------
@bp.post('/kecamatan')
def buat_kecamatan():
    data = data_json()
    nama = teks(data, 'nama_kecamatan', 'Nama kecamatan', 100)
    fitur = fitur_geojson(data.get('geojson'))
    hasil = []
    with transaksi() as cursor:
        for properti, geom in fitur:
            nama_kec = (nama if len(fitur) == 1 else None) or nama_fitur(
                properti, ('nama_kecamatan', 'kecamatan', 'wadmkc', 'nama', 'name', 'namobj'))
            if not nama_kec:
                raise InputSalah('Nama kecamatan wajib diisi (atau sertakan properti "nama_kecamatan" di GeoJSON)')
            cursor.execute('SELECT 1 FROM kecamatan WHERE lower(nama_kecamatan) = lower(%s)', (nama_kec,))
            if cursor.fetchone():
                raise InputSalah(f'Kecamatan {nama_kec} sudah ada', 409)
            baru = simpan_geometri(cursor, f'''INSERT INTO kecamatan (nama_kecamatan, batas)
                SELECT %(nama)s, g FROM (SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(
                    ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(%(geometri)s)), 4326)), 3)) AS g) x
                WHERE {SYARAT_GEOMETRI} RETURNING id_kecamatan, nama_kecamatan''', {'nama': nama_kec}, geom)
            catat(cursor, 'tambah', 'kecamatan', nama_kec)
            # Tumpang tindih kecil di garis batas itu wajar; di atas 1% diperingatkan.
            cursor.execute('''SELECT lama.nama_kecamatan FROM kecamatan lama JOIN kecamatan baru
                ON baru.id_kecamatan = %s AND lama.id_kecamatan <> baru.id_kecamatan AND ST_Intersects(lama.batas, baru.batas)
                WHERE ST_Area(ST_Intersection(ST_MakeValid(lama.batas), baru.batas)) > 0.01 * ST_Area(baru.batas)
                ORDER BY 1''', (baru['id_kecamatan'],))
            hasil.append({**baru, 'tumpang_tindih': [b['nama_kecamatan'] for b in cursor.fetchall()]})
    return jsonify(data=hasil), 201

@bp.delete('/kecamatan/<int:id_kecamatan>')
def hapus_kecamatan(id_kecamatan):
    return hapus_dan_catat('kecamatan', 'DELETE FROM kecamatan WHERE id_kecamatan = %s RETURNING nama_kecamatan AS nama', id_kecamatan)

# ---------- Impor CSV/Excel ----------
@bp.get('/impor/<any(sekolah, rumah):jenis>/template')
def template_impor(jenis):
    return buat_template(jenis)

@bp.post('/impor/<any(sekolah, rumah):jenis>')
def impor(jenis):
    berkas = request.files.get('berkas')
    if not berkas:
        raise InputSalah('Pilih berkas CSV atau Excel terlebih dahulu')
    baik, salah = periksa_baris(jenis, baca_berkas(berkas))
    if request.form.get('simpan') == '1' and baik:
        with transaksi() as cursor:
            simpan_baris(cursor, jenis, baik)
            catat(cursor, 'impor', jenis, f'{len(baik)} data {jenis}', 'Berkas: ' + (berkas.filename or '-')[:150])
        return jsonify(tersimpan=len(baik), salah=salah), 201
    return jsonify(siap=len(baik), contoh=baik[:5], salah=salah)
