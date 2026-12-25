"""Fitur user yang sudah login: rumah sendiri dan favorit."""
from flask import Blueprint, jsonify, request
from auth import pengguna_aktif, wajib_login
from bantu import InputSalah, baca_titik, data_json, join_kecamatan, teks
from database import execute, fetch_all, fetch_one, transaksi

bp = Blueprint('user_api', __name__, url_prefix='/api/saya')
MAKS_RUMAH = 5

def tambah_rumah(cursor, lon, lat, alamat, status, id_pengguna=None, kode=None):
    """Simpan satu rumah. Tanpa kode, dibuatkan kode berikutnya (RUMAH0001, RUMAH0002, ...)."""
    if kode is None:
        # Kunci ini mencegah dua orang mendapat kode yang sama bila menyimpan bersamaan.
        cursor.execute("SELECT pg_advisory_xact_lock(hashtext('kode_rumah'))")
        cursor.execute(r'''SELECT 'RUMAH' || LPAD((COALESCE(MAX(SUBSTRING(kode_calon FROM 6)::int), 0) + 1)::text, 4, '0')
            AS kode FROM rumah WHERE kode_calon ~ '^RUMAH[0-9]{4,8}$' ''')
        kode = cursor.fetchone()['kode']
    cursor.execute('''INSERT INTO rumah (kode_calon, alamat, status, id_pengguna, lokasi)
        VALUES (%s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)) RETURNING id_rumah, kode_calon, status''',
        (kode, alamat, status, id_pengguna, lon, lat))
    return cursor.fetchone()

@bp.get('/rumah')
@wajib_login
def daftar_rumah():
    return jsonify(fetch_all(f'''SELECT r.id_rumah, r.kode_calon, r.alamat, r.status, r.catatan_admin,
        ST_Y(r.lokasi) AS latitude, ST_X(r.lokasi) AS longitude, kec.nama_kecamatan
        FROM rumah r {join_kecamatan('r')} WHERE r.id_pengguna = %s ORDER BY r.id_rumah''',
        (pengguna_aktif()['id_pengguna'],)))

@bp.post('/rumah')
@wajib_login
def buat_rumah():
    uid = pengguna_aktif()['id_pengguna']
    data = data_json()
    alamat = teks(data, 'alamat', 'Alamat', 300, wajib=True)
    if len(alamat) < 10:
        raise InputSalah('Tulis alamat lengkap: nama jalan, nomor, RT/RW, atau kelurahan')
    lon, lat = baca_titik(data)
    with transaksi() as cursor:
        cursor.execute('SELECT id_pengguna FROM pengguna WHERE id_pengguna = %s FOR UPDATE', (uid,))
        cursor.execute('SELECT COUNT(*) AS n FROM rumah WHERE id_pengguna = %s', (uid,))
        if cursor.fetchone()['n'] >= MAKS_RUMAH:
            raise InputSalah(f'Maksimal {MAKS_RUMAH} rumah per akun')
        baru = tambah_rumah(cursor, lon, lat, alamat, 'menunggu', uid)
    return jsonify(baru), 201

@bp.delete('/rumah/<int:id_rumah>')
@wajib_login
def hapus_rumah(id_rumah):
    if not execute('DELETE FROM rumah WHERE id_rumah = %s AND id_pengguna = %s',
                   (id_rumah, pengguna_aktif()['id_pengguna'])):
        raise InputSalah('Rumah tidak ditemukan', 404)
    return jsonify(status='ok')

@bp.get('/favorit')
@wajib_login
def daftar_favorit():
    uid = (pengguna_aktif()['id_pengguna'],)
    return jsonify(
        sekolah=[b['id_sekolah'] for b in fetch_all(
            'SELECT id_sekolah FROM favorit_sekolah WHERE id_pengguna = %s ORDER BY 1', uid)],
        rumah=[b['id_rumah'] for b in fetch_all('''SELECT id_rumah FROM favorit_rumah JOIN rumah USING (id_rumah)
            WHERE favorit_rumah.id_pengguna = %s AND rumah.status = 'disetujui' ORDER BY 1''', uid)])

@bp.route('/favorit/<any(sekolah, rumah):jenis>/<int:id_data>', methods=['PUT', 'DELETE'])
@wajib_login
def ubah_favorit(jenis, id_data):
    uid = pengguna_aktif()['id_pengguna']
    if request.method == 'DELETE':
        execute(f'DELETE FROM favorit_{jenis} WHERE id_pengguna = %s AND id_{jenis} = %s', (uid, id_data))
        return jsonify(status='ok')
    syarat = "AND status = 'disetujui'" if jenis == 'rumah' else ''
    if not fetch_one(f'SELECT 1 AS ada FROM {jenis} WHERE id_{jenis} = %s {syarat}', (id_data,)):
        raise InputSalah('Data tidak ditemukan', 404)
    execute(f'INSERT INTO favorit_{jenis} (id_pengguna, id_{jenis}) VALUES (%s, %s) ON CONFLICT DO NOTHING', (uid, id_data))
    return jsonify(status='ok')
