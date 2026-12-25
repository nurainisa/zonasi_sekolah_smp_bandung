from flask import Flask, Response, jsonify, request, render_template
import psycopg
import math
import admin_api, auth, laporan, user_api
from bantu import InputSalah, ambil_sekolah
from database import fetch_all, fetch_one

# static ada di public/static agar di Vercel dilayani CDN; lokal tetap jalan lewat Flask.
app = Flask(__name__, static_folder='public/static', static_url_path='/static')
app.config['MAX_CONTENT_LENGTH'] = 4 * 1024 * 1024   # batas badan permintaan di Vercel 4,5 MB
app.json.sort_keys = False
auth.siapkan(app)
for modul in (auth, user_api, admin_api, laporan):
    app.register_blueprint(modul.bp)

@app.route('/')
def home():
    return jsonify(status='success', message='Backend GIS Zonasi Sekolah Bandung aktif')

# Frontend peta interaktif (templates/index.html + static/)
@app.route('/peta')
def peta():
    return render_template('index.html')

@app.route('/api/test-db')
def test_db():
    return jsonify(fetch_all('SELECT current_database() AS database, PostGIS_Version() AS postgis')[0])

@app.route('/api/statistik')
def statistik():
    return jsonify(fetch_all('''SELECT (SELECT COUNT(*) FROM sekolah) AS sekolah,
        (SELECT COUNT(*) FROM rumah WHERE status = 'disetujui') AS rumah, (SELECT COUNT(*) FROM kecamatan) AS kecamatan,
        (SELECT COUNT(*) FROM jalan_utama) AS jalan''')[0])

@app.route('/api/sekolah')
def sekolah():
    return jsonify(ambil_sekolah())

# Foto yang diunggah admin disimpan di database.
@app.route('/api/foto/<int:id_foto>')
def foto(id_foto):
    data = fetch_one('SELECT berkas, tipe_berkas FROM foto_sekolah WHERE id_foto = %s AND berkas IS NOT NULL', (id_foto,))
    if not data:
        return jsonify(error='Foto tidak ditemukan'), 404
    return Response(data['berkas'], mimetype=data['tipe_berkas'],
                    headers={'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff'})

# Hanya rumah yang sudah disetujui admin yang tampil dan dihitung. Alamat tidak dibuka untuk umum.
@app.route('/api/rumah')
def rumah():
    return jsonify(fetch_all('''SELECT id_rumah, kode_calon, ST_Y(lokasi) AS latitude,
        ST_X(lokasi) AS longitude FROM rumah WHERE status = 'disetujui' ORDER BY id_rumah'''))

@app.route('/api/kecamatan')
def kecamatan():
    return jsonify(fetch_all('''SELECT id_kecamatan, nama_kecamatan,
        ST_AsGeoJSON(batas)::json AS geometry FROM kecamatan ORDER BY id_kecamatan'''))

@app.route('/api/jalan')
def jalan():
    return jsonify(fetch_all('''SELECT id_jalan, nama_jalan, jenis_jalan,
        ST_AsGeoJSON(jalur)::json AS geometry FROM jalan_utama ORDER BY id_jalan'''))

# Query 1: jarak rumah ke sekolah (spheroid, meter)
@app.route('/api/jarak')
def jarak():
    rid = request.args.get('id_rumah', type=int)
    sid = request.args.get('id_sekolah', type=int)
    if rid is None or sid is None or rid <= 0 or sid <= 0:
        return jsonify(error='ID rumah dan sekolah harus bilangan bulat positif'), 400
    data = fetch_all('''SELECT r.id_rumah, r.kode_calon, s.id_sekolah, s.nama_sekolah,
        ROUND(ST_Distance(r.lokasi::geography, s.lokasi::geography)::numeric, 2)::float AS jarak_meter
        FROM rumah r CROSS JOIN sekolah s WHERE r.id_rumah = %s AND s.id_sekolah = %s AND r.status = 'disetujui' ''', (rid, sid))
    if not data:
        return jsonify(error='Data tidak ditemukan'), 404
    return jsonify(data[0])

def koordinat():
    lat = request.args.get('lat', type=float)
    lon = request.args.get('lon', type=float)
    if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    return lon, lat

# Query 2: KNN geography memakai model bola; jarak tampilan konsisten dengan KNN.
@app.route('/api/terdekat')
def terdekat():
    point = koordinat()
    if point is None:
        return jsonify(error='Koordinat tidak valid'), 400
    return jsonify(fetch_all('''WITH titik AS (SELECT ST_SetSRID(ST_MakePoint(%s, %s), 4326) AS lokasi)
        SELECT s.id_sekolah, s.nama_sekolah, s.jenjang, ST_Y(s.lokasi) AS latitude,
        ST_X(s.lokasi) AS longitude,
        ROUND(ST_Distance(s.lokasi::geography, t.lokasi::geography, false)::numeric, 2)::float AS jarak_meter
        FROM sekolah s CROSS JOIN titik t ORDER BY s.lokasi::geography <-> t.lokasi::geography LIMIT 3''', point))

def radius_input():
    try:
        radius = float(request.args.get('radius', '1500'))
    except (ValueError, TypeError):
        return None
    return radius if math.isfinite(radius) and 0 < radius <= 3000 else None

# Query 3: hitung rumah per sekolah.
@app.route('/api/zonasi')
def zonasi():
    radius = radius_input()
    if radius is None:
        return jsonify(error='Radius harus lebih dari 0 dan maksimal 3000 meter'), 400
    data = fetch_all('''SELECT s.id_sekolah, s.nama_sekolah, ST_Y(s.lokasi) AS latitude,
        ST_X(s.lokasi) AS longitude, COUNT(r.id_rumah) AS jumlah_rumah
        FROM sekolah s LEFT JOIN rumah r ON ST_DWithin(s.lokasi::geography, r.lokasi::geography, %s) AND r.status = 'disetujui'
        GROUP BY s.id_sekolah, s.nama_sekolah, s.lokasi ORDER BY jumlah_rumah DESC, s.id_sekolah''', (radius,))
    return jsonify(radius_meter=radius, data=data)

@app.route('/api/rumah-zona')
def rumah_zona():
    sid = request.args.get('id_sekolah', type=int)
    radius = radius_input()
    if sid is None or sid <= 0 or radius is None:
        return jsonify(error='Parameter tidak valid'), 400
    if not fetch_all('SELECT id_sekolah FROM sekolah WHERE id_sekolah = %s', (sid,)):
        return jsonify(error='Sekolah tidak ditemukan'), 404
    data = fetch_all('''SELECT r.id_rumah, r.kode_calon, ST_Y(r.lokasi) AS latitude, ST_X(r.lokasi) AS longitude,
        ROUND(ST_Distance(r.lokasi::geography, s.lokasi::geography)::numeric, 2)::float AS jarak_meter
        FROM sekolah s JOIN rumah r ON ST_DWithin(s.lokasi::geography, r.lokasi::geography, %s) AND r.status = 'disetujui'
        WHERE s.id_sekolah = %s ORDER BY jarak_meter, r.id_rumah''', (radius, sid))
    return jsonify(radius_meter=radius, jumlah_rumah=len(data), data=data)

# Query 4: point-in-polygon.
@app.route('/api/lokasi-kecamatan')
def lokasi_kecamatan():
    point = koordinat()
    if point is None:
        return jsonify(error='Koordinat tidak valid'), 400
    data = fetch_all('''SELECT id_kecamatan, nama_kecamatan FROM kecamatan
        WHERE ST_Contains(batas, ST_SetSRID(ST_MakePoint(%s, %s), 4326)) ORDER BY id_kecamatan''', point)
    if not data:
        return jsonify(nama_kecamatan=None, message='Titik tidak berada di interior kecamatan')
    return jsonify(data[0])

@app.route('/api/rumah-per-kecamatan')
def rumah_per_kecamatan():
    return jsonify(fetch_all('''SELECT k.id_kecamatan, k.nama_kecamatan, COUNT(r.id_rumah) AS jumlah_rumah
        FROM kecamatan k LEFT JOIN rumah r ON ST_Contains(k.batas, r.lokasi) AND r.status = 'disetujui'
        GROUP BY k.id_kecamatan, k.nama_kecamatan ORDER BY jumlah_rumah DESC'''))

# Query 5: rumah di luar radius 3 km dari semua sekolah.
@app.route('/api/luar-zona')
def luar_zona():
    data = fetch_all('''SELECT r.id_rumah, r.kode_calon, ST_Y(r.lokasi) AS latitude, ST_X(r.lokasi) AS longitude
        FROM rumah r WHERE r.status = 'disetujui' AND NOT EXISTS (SELECT 1 FROM sekolah s
        WHERE ST_DWithin(r.lokasi::geography, s.lokasi::geography, 3000)) ORDER BY r.id_rumah''')
    return jsonify(radius_meter=3000, jumlah_rumah=len(data), data=data)

@app.route('/api/cakupan')
def cakupan():
    return jsonify(fetch_all('''WITH status_rumah AS (SELECT r.id_rumah, EXISTS (SELECT 1 FROM sekolah s
        WHERE ST_DWithin(r.lokasi::geography, s.lokasi::geography, 3000)) AS terjangkau FROM rumah r
        WHERE r.status = 'disetujui')
        SELECT COUNT(*) AS total_rumah, COUNT(*) FILTER (WHERE terjangkau) AS rumah_terjangkau,
        COUNT(*) FILTER (WHERE NOT terjangkau) AS rumah_tidak_terjangkau,
        ROUND(100.0 * COUNT(*) FILTER (WHERE terjangkau) / NULLIF(COUNT(*), 0), 2)::float AS persentase_cakupan
        FROM status_rumah''')[0])

@app.errorhandler(InputSalah)
def input_salah(error):
    return jsonify(error=str(error)), error.kode

@app.errorhandler(413)
def terlalu_besar(error):
    return jsonify(error='Berkas terlalu besar, maksimal 4 MB'), 413

@app.errorhandler(psycopg.errors.UniqueViolation)
def data_ganda(error):
    return jsonify(error='Data dengan nama, kode, atau NPSN yang sama sudah ada'), 409

@app.errorhandler(psycopg.Error)
def database_error(error):
    app.logger.error('Database error: %s', error)
    return jsonify(status='error', message='Terjadi kesalahan database. Periksa terminal.'), 500

if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000, debug=False)
