"""Membaca, memeriksa, dan menyimpan data massal dari CSV atau Excel."""
import csv
import io
import zipfile
from pathlib import Path
from openpyxl import load_workbook
from bantu import InputSalah, KOLOM_INFO, angka_koordinat, baca_info, teks
from database import fetch_all
from laporan import buat_excel

MAKS_BARIS = 2000
KOLOM = {'sekolah': ('nama_sekolah', 'jenjang', 'latitude', 'longitude') + KOLOM_INFO,
         'rumah': ('kode_calon', 'alamat', 'latitude', 'longitude')}
ALIAS = {'lat': 'latitude', 'lon': 'longitude', 'lng': 'longitude', 'long': 'longitude',
         'nama': 'nama_sekolah', 'kode': 'kode_calon'}
CONTOH = {'sekolah': {'nama_sekolah': 'SMP Contoh Bandung', 'jenjang': 'SMP', 'latitude': -6.9147, 'longitude': 107.6098,
                      'alamat': 'Jl. Contoh No. 1'},
          'rumah': {'kode_calon': 'SISWA501', 'alamat': 'Jl. Contoh No. 2, RT 01/RW 02', 'latitude': -6.92, 'longitude': 107.61}}

def buat_template(jenis):
    kolom = KOLOM[jenis]
    return buat_excel(f'template_impor_{jenis}', None, kolom, [[CONTOH[jenis].get(k) for k in kolom]])

def rapikan(nilai):
    if nilai is None:
        return ''
    # Excel menyimpan NPSN dan kode pos sebagai angka, misalnya 20219337.0
    if isinstance(nilai, float) and nilai.is_integer():
        nilai = int(nilai)
    return str(nilai).strip()

def baca_berkas(berkas):
    isi = berkas.read()
    akhiran = Path(berkas.filename or '').suffix.lower()
    if akhiran == '.csv':
        try:
            naskah = isi.decode('utf-8-sig')
        except UnicodeDecodeError:
            naskah = isi.decode('cp1252', errors='replace')
        # Excel berbahasa Indonesia memisahkan kolom CSV dengan titik koma.
        kepala = naskah.split('\n', 1)[0]
        pemisah = max(',;\t', key=kepala.count)
        baris = list(csv.reader(io.StringIO(naskah, newline=''), delimiter=pemisah))
    elif akhiran == '.xlsx':
        try:
            buku = load_workbook(io.BytesIO(isi), read_only=True, data_only=True)
            baris = [list(b) for b, _ in zip(buku.worksheets[0].iter_rows(values_only=True), range(MAKS_BARIS + 50))]
        except (zipfile.BadZipFile, KeyError, ValueError, IndexError, OSError):
            raise InputSalah('Berkas Excel rusak atau tidak bisa dibaca')
    else:
        raise InputSalah('Format berkas harus .csv atau .xlsx')
    if not baris:
        raise InputSalah('Berkas kosong')
    kepala = [rapikan(k).lower().replace(' ', '_') for k in baris[0]]
    kepala = [ALIAS.get(k, k) for k in kepala]
    data = [(nomor, dict(zip(kepala, map(rapikan, b)))) for nomor, b in enumerate(baris[1:], start=2)
            if any(rapikan(x) for x in b)]
    if not data:
        raise InputSalah('Berkas tidak berisi data')
    if len(data) > MAKS_BARIS:
        raise InputSalah(f'Maksimal {MAKS_BARIS} baris sekali impor')
    kurang = [k for k in ('latitude', 'longitude') if k not in kepala]
    if kurang:
        raise InputSalah('Kolom wajib tidak ditemukan: ' + ', '.join(kurang) + '. Pakai template yang disediakan.')
    return data

def periksa_baris(jenis, data):
    """Kembalikan (baris siap simpan, daftar kesalahan per baris)."""
    kunci = 'nama_sekolah' if jenis == 'sekolah' else 'kode_calon'
    ada = {b['nama'].lower() for b in fetch_all(f'SELECT {kunci} AS nama FROM {jenis}')}
    npsn_ada = {b['npsn'] for b in fetch_all('SELECT npsn FROM info_sekolah WHERE npsn IS NOT NULL')} if jenis == 'sekolah' else set()
    calon, salah = [], []
    for nomor, b in data:
        try:
            nama = teks(b, kunci, 'Nama sekolah' if jenis == 'sekolah' else 'Kode calon', 150 if jenis == 'sekolah' else 30,
                        wajib=jenis == 'sekolah')
            if nama and nama.lower() in ada:
                raise InputSalah(f'{nama} sudah ada')
            lat, lon = angka_koordinat(b.get('latitude')), angka_koordinat(b.get('longitude'))
            if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
                raise InputSalah('Latitude/longitude tidak valid')
            baris = {'baris': nomor, kunci: nama, 'latitude': lat, 'longitude': lon}
            if jenis == 'sekolah':
                baris['jenjang'] = (b.get('jenjang') or 'SMP').upper()
                if baris['jenjang'] not in ('SMP', 'SMA'):
                    raise InputSalah('Jenjang harus SMP atau SMA')
                info = baca_info(b)
                if info[0] and info[0] in npsn_ada:
                    raise InputSalah(f'NPSN {info[0]} sudah dipakai')
                npsn_ada.add(info[0])
                baris.update(zip(KOLOM_INFO, info))
            else:
                baris['alamat'] = teks(b, 'alamat', 'Alamat', 300)
            if nama:
                ada.add(nama.lower())
            calon.append(baris)
        except InputSalah as e:
            salah.append({'baris': nomor, 'pesan': str(e)})
    if calon:
        di_dalam = {b['no'] for b in fetch_all('''SELECT t.no FROM unnest(%s::int[], %s::float8[], %s::float8[]) AS t(no, lon, lat)
            WHERE EXISTS (SELECT 1 FROM kecamatan k WHERE ST_Contains(k.batas, ST_SetSRID(ST_MakePoint(t.lon, t.lat), 4326)))''',
            ([b['baris'] for b in calon], [b['longitude'] for b in calon], [b['latitude'] for b in calon]))}
        salah += [{'baris': b['baris'], 'pesan': 'Titik di luar wilayah kecamatan yang terdaftar'}
                  for b in calon if b['baris'] not in di_dalam]
        calon = [b for b in calon if b['baris'] in di_dalam]
    return calon, sorted(salah, key=lambda s: s['baris'])

def simpan_baris(cursor, jenis, data):
    if jenis == 'sekolah':
        cursor.executemany('''INSERT INTO sekolah (nama_sekolah, jenjang, lokasi)
            VALUES (%(nama_sekolah)s, %(jenjang)s, ST_SetSRID(ST_MakePoint(%(longitude)s, %(latitude)s), 4326))''', data)
        cursor.executemany(f'''INSERT INTO info_sekolah (id_sekolah, {', '.join(KOLOM_INFO)})
            SELECT id_sekolah, {', '.join(f'%({k})s' + ('::int' if k.startswith('jumlah') else '') for k in KOLOM_INFO)} FROM sekolah
            WHERE nama_sekolah = %(nama_sekolah)s''', data)
        return
    # Baris tanpa kode diberi kode RUMAH#### berikutnya, sama seperti rumah dari peta.
    cursor.execute("SELECT pg_advisory_xact_lock(hashtext('kode_rumah'))")
    cursor.execute(r'''SELECT COALESCE(MAX(SUBSTRING(kode_calon FROM 6)::int), 0) AS n FROM rumah
        WHERE kode_calon ~ '^RUMAH[0-9]{4,8}$' ''')
    dipakai = {b['kode_calon'] for b in data if b['kode_calon']}
    nomor = cursor.fetchone()['n']
    for b in data:
        while not b['kode_calon']:
            nomor += 1
            if f'RUMAH{nomor:04d}' not in dipakai:
                b['kode_calon'] = f'RUMAH{nomor:04d}'
    cursor.executemany('''INSERT INTO rumah (kode_calon, alamat, status, lokasi)
        VALUES (%(kode_calon)s, %(alamat)s, 'disetujui', ST_SetSRID(ST_MakePoint(%(longitude)s, %(latitude)s), 4326))''', data)
