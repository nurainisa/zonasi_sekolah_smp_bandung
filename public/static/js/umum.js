// Fungsi bantu yang dipakai halaman peta, login, dan admin.
'use strict';

const API = '/api';
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString('id-ID');
const fmtJarak = (m) => (m >= 1000 ? (m / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' km' : fmt(Math.round(m)) + ' m');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ikon = (id) => '<svg><use href="#' + id + '"/></svg>';

async function api(path, opsi) {
  const res = await fetch(API + path, opsi);
  let body;
  try { body = await res.json(); } catch { throw new Error('Respons server bukan JSON (' + res.status + ')'); }
  if (!res.ok) {
    const err = new Error(body.error || body.message || 'Gagal memuat ' + path);
    err.status = res.status;
    throw err;
  }
  return body;
}

// Kirim perubahan data. `data` berupa objek (JSON) atau FormData (unggah berkas).
function kirim(metode, path, data) {
  const headers = { 'X-Requested-With': 'ZonaSMP' };
  let body;
  if (data instanceof FormData) body = data;
  else if (data !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(data); }
  return api(path, { method: metode, headers, body });
}

function pesan(el, teks, jenis = '') {
  el.textContent = teks;
  el.className = 'pesan ' + jenis;
}

// Pop-up konfirmasi pengganti confirm() dan prompt() bawaan browser.
// Hasilnya null bila dibatalkan, true bila disetujui, atau teks bila `masukan` diisi.
function tanya({ judul, isi = '', ya = 'Ya', tidak = 'Batal', bahaya = false, gambar = 'i-tanya', masukan = null }) {
  return new Promise((selesai) => {
    const d = document.createElement('dialog');
    d.className = 'dialog' + (bahaya ? ' bahaya' : '');
    d.setAttribute('aria-labelledby', 'dialog-judul');
    d.innerHTML = '<form><span class="d-ikon">' + ikon(gambar) + '</span><h2 id="dialog-judul">' + esc(judul) + '</h2>' +
      (isi ? '<p>' + esc(isi) + '</p>' : '') +
      (masukan ? '<label class="field"><span>' + esc(masukan.label) + '</span><textarea rows="3" maxlength="300" placeholder="' + esc(masukan.contoh || '') + '">' + esc(masukan.nilai || '') + '</textarea></label><p class="pesan error"></p>' : '') +
      '<div class="d-aksi">' + (tidak ? '<button type="button" class="btn">' + esc(tidak) + '</button>' : '') + '<button class="btn primary">' + esc(ya) + '</button></div></form>';
    const teks = d.querySelector('textarea');
    let hasil = null;
    d.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (teks && !teks.value.trim()) { d.querySelector('.pesan').textContent = masukan.label + ' wajib diisi.'; teks.focus(); return; }
      hasil = teks ? teks.value.trim() : true;
      d.close();
    });
    d.querySelector('button[type=button]')?.addEventListener('click', () => d.close());
    d.addEventListener('mousedown', (e) => { if (e.target === d) d.close(); });   // klik di luar kotak = batal
    d.addEventListener('close', () => { d.remove(); selesai(hasil); });
    document.body.append(d);
    d.showModal();
    (teks || d.querySelector('button[type=button]') || d.querySelector('.primary')).focus();
  });
}

const beriTahu = (teks) => tanya({ judul: 'Terjadi masalah', isi: teks, ya: 'Mengerti', tidak: '' });
const tanyaHapus = (judul, isi = 'Data yang dihapus tidak bisa dikembalikan.') => tanya({ judul, isi, ya: 'Hapus', bahaya: true, gambar: 'i-hapus' });
const tanyaKeluar = () => tanya({ judul: 'Keluar dari akun?', isi: 'Kamu perlu masuk lagi untuk memakai fitur akun.', ya: 'Ya, keluar', tidak: 'Tidak jadi', gambar: 'i-keluar' });

function petaDasar() {
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const esriTile = (svc, opsi = {}) => L.tileLayer(ESRI + svc + '/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, ...opsi });
  return {
    // Peta OpenStreetMap standar: berwarna (taman hijau, air biru, jalan kuning/oranye), tanpa API key
    berwarna: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }),
    jalan: esriTile('World_Street_Map', { attribution: 'Peta &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors' }),
    topografi: esriTile('World_Topo_Map', { attribution: 'Peta &copy; Esri, HERE, Garmin, USGS, &copy; OpenStreetMap contributors' }),
    // Citra satelit + label nama tempat dan jalan di atasnya
    satelit: L.layerGroup([
      esriTile('World_Imagery', { attribution: 'Citra &copy; Esri, Maxar, Earthstar Geographics' }),
      esriTile('Reference/World_Transportation', { opacity: 0.8 }),
      esriTile('Reference/World_Boundaries_and_Places'),
    ]),
  };
}
