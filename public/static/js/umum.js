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
