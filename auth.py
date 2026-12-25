"""Login, daftar akun, dan pembatasan akses berdasarkan peran (admin/user)."""
import os
import re
import secrets
from functools import wraps
from flask import Blueprint, current_app, g, jsonify, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash
from bantu import InputSalah, data_json, teks
from database import fetch_one

bp = Blueprint('auth', __name__)
HALAMAN_LANJUT = ('/peta', '/admin')
HASH_PALSU = generate_password_hash(secrets.token_hex(8))

def siapkan(app):
    di_vercel = bool(os.getenv('VERCEL'))
    kunci = os.getenv('SECRET_KEY')
    app.config['LOGIN_SIAP'] = bool(kunci) or not di_vercel
    # Tanpa SECRET_KEY di laptop, login tetap jalan tetapi hilang setiap server dimulai ulang.
    app.secret_key = kunci or secrets.token_hex(32)
    app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax',
                      SESSION_COOKIE_SECURE=di_vercel)

    @app.before_request
    def cegah_csrf():
        # Situs lain tidak bisa menambahkan header ini, jadi tidak bisa mengubah data atas nama pengguna.
        if request.method not in ('GET', 'HEAD', 'OPTIONS') and request.headers.get('X-Requested-With') != 'ZonaSMP':
            return jsonify(error='Permintaan ditolak'), 400

def pengguna_aktif():
    if 'pengguna' not in g:
        uid = session.get('uid')
        g.pengguna = fetch_one('SELECT id_pengguna, nama, email, peran FROM pengguna WHERE id_pengguna = %s',
                               (uid,)) if uid else None
    return g.pengguna

def tolak_jika_bukan(peran=None):
    pengguna = pengguna_aktif()
    if not pengguna:
        return jsonify(error='Silakan masuk terlebih dahulu'), 401
    if peran and pengguna['peran'] != peran:
        return jsonify(error='Halaman ini khusus admin'), 403
    return None

def wajib_login(fungsi):
    @wraps(fungsi)
    def pembungkus(*args, **kwargs):
        return tolak_jika_bukan() or fungsi(*args, **kwargs)
    return pembungkus

@bp.route('/login')
def halaman_login():
    lanjut = request.args.get('lanjut')
    lanjut = lanjut if lanjut in HALAMAN_LANJUT else ''
    pengguna = pengguna_aktif()
    if pengguna:
        return redirect('/admin' if pengguna['peran'] == 'admin' else '/peta')
    return render_template('login.html', lanjut=lanjut)

@bp.route('/admin')
def halaman_admin():
    pengguna = pengguna_aktif()
    if not pengguna:
        return redirect(url_for('auth.halaman_login', lanjut='/admin'))
    if pengguna['peran'] != 'admin':
        return redirect('/peta')
    return render_template('admin.html', pengguna=pengguna)

def cek_siap():
    if not current_app.config['LOGIN_SIAP']:
        raise InputSalah('Login belum aktif: isi SECRET_KEY di Environment Variables Vercel', 503)

@bp.post('/api/daftar')
def daftar():
    cek_siap()
    data = data_json()
    nama = teks(data, 'nama', 'Nama', 100, wajib=True)
    email = teks(data, 'email', 'Email', 150, wajib=True).lower()
    sandi = str(data.get('sandi') or '')
    if not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+', email):
        raise InputSalah('Format email tidak valid')
    if not 8 <= len(sandi) <= 200:
        raise InputSalah('Kata sandi minimal 8 karakter')
    # Peran tidak pernah diambil dari input; akun baru selalu 'user'.
    baru = fetch_one('''INSERT INTO pengguna (nama, email, kata_sandi_hash) VALUES (%s, %s, %s)
        ON CONFLICT (email) DO NOTHING RETURNING id_pengguna''',
        (nama, email, generate_password_hash(sandi)))
    if not baru:
        raise InputSalah('Email sudah terdaftar, silakan masuk', 409)
    # Akun baru tidak langsung masuk; pengguna diarahkan ke formulir masuk.
    return jsonify(status='ok'), 201

@bp.post('/api/masuk')
def masuk():
    cek_siap()
    data = data_json()
    email = str(data.get('email') or '').strip().lower()
    sandi = str(data.get('sandi') or '')[:200]
    pengguna = fetch_one('SELECT id_pengguna, nama, peran, kata_sandi_hash FROM pengguna WHERE email = %s', (email,))
    cocok = check_password_hash(pengguna['kata_sandi_hash'] if pengguna else HASH_PALSU, sandi)
    if not pengguna or not cocok:
        raise InputSalah('Email atau kata sandi salah', 401)
    session.clear()
    session['uid'] = pengguna['id_pengguna']
    return jsonify(nama=pengguna['nama'], peran=pengguna['peran'])

@bp.post('/api/keluar')
def keluar():
    session.clear()
    return jsonify(status='ok')

@bp.get('/api/saya')
def saya():
    return jsonify(pengguna=pengguna_aktif())
