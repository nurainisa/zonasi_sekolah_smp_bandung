// Frontend Peta Zonasi SMP Kota Bandung — memanggil API Flask di server yang sama.
'use strict';

const API = '/api';
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString('id-ID');
const fmtJarak = (m) => (m >= 1000 ? (m / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' km' : fmt(Math.round(m)) + ' m');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ikon = (id) => '<svg><use href="#' + id + '"/></svg>';

async function api(path) {
  const res = await fetch(API + path);
  let body;
  try { body = await res.json(); } catch { throw new Error('Respons server bukan JSON (' + res.status + ')'); }
  if (!res.ok) throw new Error(body.error || body.message || 'Gagal memuat ' + path);
  return body;
}

function showError(el, err) {
  el.innerHTML = '<span class="error">' + esc(err.message || err) + '</span>';
}

// ---------- Navigasi tab ----------
function bukaTab(nama) {
  document.querySelectorAll('.rail-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === nama));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === nama));
  document.querySelector('.panel').scrollTop = 0;
}
document.querySelectorAll('.rail-btn').forEach((b) => b.addEventListener('click', () => bukaTab(b.dataset.tab)));
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => {
  bukaTab(b.dataset.goto);
  const cek = b.dataset.check && $(b.dataset.check);
  if (cek && !cek.checked) { cek.checked = true; cek.dispatchEvent(new Event('change')); }
}));

// ---------- Peta dasar ----------
const map = L.map('map', { preferCanvas: true, zoomControl: true }).setView([-6.915, 107.61], 12);
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const esriTile = (svc, opsi = {}) => L.tileLayer(ESRI + svc + '/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, ...opsi });
const basemap = {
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
let basemapAktif = basemap.berwarna.addTo(map);
document.querySelectorAll('#basemaps button').forEach((b) => b.addEventListener('click', () => {
  map.removeLayer(basemapAktif);
  basemapAktif = basemap[b.dataset.bm].addTo(map);
  map.getContainer().classList.toggle('mode-satelit', b.dataset.bm === 'satelit');
  layers.kecamatan.setStyle(styleKecamatan);
  document.querySelectorAll('#basemaps button').forEach((x) => x.classList.toggle('active', x === b));
}));
L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);

const layers = {
  kecamatan: L.geoJSON(null, { style: styleKecamatan, onEachFeature: tooltipKecamatan }),
  jalan: L.geoJSON(null, { style: styleJalan, interactive: false }),
  sekolah: L.layerGroup(),
  rumah: L.layerGroup(),
  luar: L.layerGroup(),
  zona: L.layerGroup(),
  terdekat: L.layerGroup(),
  jarak: L.layerGroup(),
};
['zona', 'terdekat', 'jarak'].forEach((k) => layers[k].addTo(map));

const state = {
  sekolah: [],
  sekolahById: new Map(),
  sekolahMarker: new Map(),
  rumahMarker: new Map(),
  rumahById: new Map(),
  jumlahPerKec: new Map(),
  choropleth: false,
};

function susunLapisan() {
  layers.jalan.bringToBack();
  layers.kecamatan.bringToBack();
}

// ---------- Gaya ----------
const WARNA_RUMAH = '#f59e0b';
const WARNA_ZONA = '#17b26a';
const WARNA_LUAR = '#f04438';
const KELAS = [0, 10, 15, 20, 25, 30];
const PALET = ['#eef7fd', '#c7e6f8', '#8ccdf1', '#45ade6', '#0079c1', '#004a78'];

function warnaKelas(n) {
  let i = 0;
  while (i < KELAS.length - 1 && n >= KELAS[i + 1]) i++;
  return PALET[i];
}

function styleKecamatan(f) {
  if (state.choropleth) {
    const n = state.jumlahPerKec.get(f.properties.id_kecamatan) || 0;
    return { color: '#ffffff', weight: 1.5, fillColor: warnaKelas(n), fillOpacity: 0.7, dashArray: null };
  }
  if (map.getContainer().classList.contains('mode-satelit')) {
    return { color: '#fde047', weight: 1.8, fillColor: '#fde047', fillOpacity: 0.03, dashArray: '5 4' };
  }
  return { color: '#0079c1', weight: 1.6, fillColor: '#0079c1', fillOpacity: 0.03, dashArray: '5 4' };
}

function styleJalan(f) {
  const j = f.properties.jenis_jalan || '';
  if (j.startsWith('motorway') || j.startsWith('trunk')) return { color: '#e8590c', weight: 3, opacity: 0.85 };
  if (j.startsWith('primary')) return { color: '#f08c00', weight: 2.2, opacity: 0.85 };
  return { color: '#adb5bd', weight: 1.3, opacity: 0.9 };
}

function tooltipKecamatan(f, layer) {
  layer.bindTooltip(() => {
    const n = state.jumlahPerKec.get(f.properties.id_kecamatan);
    return esc(f.properties.nama_kecamatan) + (n !== undefined ? ' · ' + fmt(n) + ' rumah' : '');
  }, { sticky: true });
}

function ikonSekolah(terpilih) {
  return L.divIcon({
    className: '',
    html: '<div class="school-pin' + (terpilih ? ' sel' : '') + '">' + ikon('i-school') + '</div>',
    iconSize: [26, 26],
    iconAnchor: [13, 31],
    popupAnchor: [0, -30],
  });
}

function gayaRumah(mode) {
  if (mode === 'zona') return { radius: 5.5, color: '#fff', weight: 1.5, fillColor: WARNA_ZONA, fillOpacity: 1 };
  if (mode === 'luar') return { radius: 5.5, color: '#fff', weight: 1.5, fillColor: WARNA_LUAR, fillOpacity: 1 };
  if (mode === 'redup') return { radius: 3, color: '#98a2b3', weight: 0.5, fillColor: '#d0d5dd', fillOpacity: 0.6 };
  return { radius: 4, color: '#fff', weight: 1, fillColor: WARNA_RUMAH, fillOpacity: 0.95 };
}

// ---------- Memuat data ----------
async function cekKoneksi() {
  const el = $('status-db');
  try {
    const d = await api('/test-db');
    el.textContent = 'Database terhubung';
    el.className = 'pill ok';
    return true;
  } catch (err) {
    el.textContent = 'Backend tidak terhubung: ' + err.message;
    el.className = 'pill err';
    return false;
  }
}

async function muatStatistik() {
  const [s, c] = await Promise.all([api('/statistik'), api('/cakupan')]);
  $('st-sekolah').textContent = fmt(s.sekolah);
  $('st-rumah').textContent = fmt(s.rumah);
  $('st-kecamatan').textContent = fmt(s.kecamatan);
  $('st-jalan').textContent = fmt(s.jalan);
  const p = c.persentase_cakupan ?? 0;
  $('ck-persen').textContent = p.toLocaleString('id-ID') + '%';
  $('ck-ring').style.setProperty('--p', p);
  $('ck-ya').textContent = fmt(c.rumah_terjangkau);
  $('ck-tidak').textContent = fmt(c.rumah_tidak_terjangkau);
}

async function muatKecamatan() {
  const [data, jumlah] = await Promise.all([api('/kecamatan'), api('/rumah-per-kecamatan')]);
  jumlah.forEach((r) => state.jumlahPerKec.set(r.id_kecamatan, r.jumlah_rumah));
  layers.kecamatan.addData({
    type: 'FeatureCollection',
    features: data.map((k) => ({ type: 'Feature', geometry: k.geometry, properties: { id_kecamatan: k.id_kecamatan, nama_kecamatan: k.nama_kecamatan } })),
  });
  layers.kecamatan.addTo(map);
  map.fitBounds(layers.kecamatan.getBounds(), { paddingTopLeft: [20, 80], paddingBottomRight: [20, 60] });

  const dunia = [[-90, -180], [-90, 180], [90, 180], [90, -180]];
  const lubang = data.flatMap((k) => k.geometry.coordinates.map((poligon) => poligon[0].map(([lon, lat]) => [lat, lon])));
  L.polygon([dunia, ...lubang], { stroke: false, fillColor: '#f2f4f7', fillOpacity: 0.6, interactive: false }).addTo(map);
  const batas = layers.kecamatan.getBounds().pad(0.2);
  map.setMaxBounds(batas);
  map.setMinZoom(map.getBoundsZoom(batas));

  const maks = Math.max(1, ...jumlah.map((r) => r.jumlah_rumah));
  const wadah = $('kc-tabel');
  wadah.innerHTML = jumlah.map((r) =>
    '<button class="bar-row" data-id="' + r.id_kecamatan + '"><span class="nm">' + esc(r.nama_kecamatan) + '</span>' +
    '<span class="track"><span class="fill" style="display:block;width:' + (100 * r.jumlah_rumah / maks) + '%"></span></span>' +
    '<span class="val">' + fmt(r.jumlah_rumah) + '</span></button>').join('');
  wadah.querySelectorAll('.bar-row').forEach((btn) => btn.addEventListener('click', () => {
    const id = Number(btn.dataset.id);
    layers.kecamatan.eachLayer((l) => {
      if (l.feature.properties.id_kecamatan === id) {
        map.fitBounds(l.getBounds(), { padding: [60, 60] });
        l.openTooltip(l.getBounds().getCenter());
      }
    });
  }));
  buatLegenda();
  susunLapisan();
}

function buatLegenda() {
  $('legend-choropleth').innerHTML = '<div class="lg-title">Jumlah rumah per kecamatan</div>' + KELAS.map((b, i) => {
    const atas = KELAS[i + 1];
    const label = atas !== undefined ? b + '–' + (atas - 1) : '≥ ' + b;
    return '<div class="row-lg"><i style="background:' + PALET[i] + '"></i>' + label + ' rumah</div>';
  }).join('');
}

let jalanDimuat = false;
async function muatJalan() {
  if (jalanDimuat) return;
  const data = await api('/jalan');
  layers.jalan.addData({
    type: 'FeatureCollection',
    features: data.map((j) => ({ type: 'Feature', geometry: j.geometry, properties: { nama_jalan: j.nama_jalan, jenis_jalan: j.jenis_jalan } })),
  });
  jalanDimuat = true;
}

function popupSekolah(s) {
  const div = document.createElement('div');
  div.innerHTML = '<div class="pop-title">' + esc(s.nama_sekolah) + '</div><div class="pop-sub">Jenjang ' + esc(s.jenjang) + ' · ID ' + s.id_sekolah + '</div>' +
    '<button class="pop-btn">Tampilkan zona sekolah</button>';
  div.querySelector('button').addEventListener('click', () => {
    $('zn-sekolah').value = s.id_sekolah;
    bukaTab('zonasi');
    map.closePopup();
    tampilkanZona();
  });
  return div;
}

async function muatSekolah() {
  state.sekolah = await api('/sekolah');
  const opsi = state.sekolah.map((s) => '<option value="' + s.id_sekolah + '">' + esc(s.nama_sekolah) + '</option>').join('');
  $('zn-sekolah').innerHTML = opsi;
  $('jr-sekolah').innerHTML = opsi;
  state.sekolah.forEach((s) => {
    state.sekolahById.set(s.id_sekolah, s);
    const m = L.marker([s.latitude, s.longitude], { icon: ikonSekolah(false), title: s.nama_sekolah, zIndexOffset: 1000 });
    m.bindPopup(() => popupSekolah(s));
    state.sekolahMarker.set(s.id_sekolah, m);
    layers.sekolah.addLayer(m);
  });
  layers.sekolah.addTo(map);
}

async function muatRumah() {
  const data = await api('/rumah');
  data.forEach((r) => {
    state.rumahById.set(r.id_rumah, r);
    const m = L.circleMarker([r.latitude, r.longitude], { ...gayaRumah(), bubblingMouseEvents: false });
    m.bindPopup(() => {
      const div = document.createElement('div');
      div.innerHTML = '<div class="pop-title">' + esc(r.kode_calon) + '</div><div class="pop-sub">Rumah calon siswa · ID ' + r.id_rumah + '</div>' +
        '<button class="pop-btn ghost">Hitung jarak ke sekolah</button>';
      div.querySelector('button').addEventListener('click', () => {
        $('jr-rumah').value = r.id_rumah;
        bukaTab('jarak');
        map.closePopup();
        $('jr-sekolah').focus();
      });
      return div;
    });
    state.rumahMarker.set(r.id_rumah, m);
    layers.rumah.addLayer(m);
  });
  layers.rumah.addTo(map);
}

// ---------- Lapisan (toggle) ----------
function hubungkanCheckbox(id, layer, sebelumTampil) {
  $(id).addEventListener('change', async (e) => {
    if (e.target.checked) {
      if (sebelumTampil) {
        e.target.disabled = true;
        try { await sebelumTampil(); } catch (err) { alert(err.message); e.target.checked = false; e.target.disabled = false; return; }
        e.target.disabled = false;
      }
      layer.addTo(map);
      susunLapisan();
    } else {
      map.removeLayer(layer);
    }
  });
}
hubungkanCheckbox('ly-kecamatan', layers.kecamatan);
hubungkanCheckbox('ly-jalan', layers.jalan, muatJalan);
hubungkanCheckbox('ly-sekolah', layers.sekolah);
hubungkanCheckbox('ly-rumah', layers.rumah);
hubungkanCheckbox('ly-luar', layers.luar, muatLuarZona);

$('ly-choropleth').addEventListener('change', (e) => {
  state.choropleth = e.target.checked;
  layers.kecamatan.setStyle(styleKecamatan);
  $('legend-choropleth').classList.toggle('hidden', !state.choropleth);
  if (state.choropleth && !map.hasLayer(layers.kecamatan)) { $('ly-kecamatan').checked = true; layers.kecamatan.addTo(map); }
  susunLapisan();
});

let luarDimuat = false;
async function muatLuarZona() {
  if (luarDimuat) return;
  const d = await api('/luar-zona');
  d.data.forEach((r) => {
    L.circleMarker([r.latitude, r.longitude], { ...gayaRumah('luar'), bubblingMouseEvents: false })
      .bindPopup('<div class="pop-title">' + esc(r.kode_calon) + '</div><div class="pop-sub">Di luar radius ' + fmt(d.radius_meter) + ' m dari semua sekolah</div>')
      .addTo(layers.luar);
  });
  luarDimuat = true;
}

// ---------- Zonasi ----------
const radiusInput = $('zn-radius');
radiusInput.addEventListener('input', () => { $('zn-radius-label').textContent = fmt(radiusInput.value); });
radiusInput.addEventListener('change', () => { if (zonaAktif) tampilkanZona(); muatRanking(); });
$('zn-tampil').addEventListener('click', tampilkanZona);
$('zn-hapus').addEventListener('click', hapusZona);

let zonaAktif = false;
let sekolahTerpilih = null;

function tandaiSekolah(id) {
  if (sekolahTerpilih !== null) state.sekolahMarker.get(sekolahTerpilih)?.setIcon(ikonSekolah(false));
  sekolahTerpilih = id;
  if (id !== null) state.sekolahMarker.get(id)?.setIcon(ikonSekolah(true));
}

function hapusZona() {
  layers.zona.clearLayers();
  state.rumahMarker.forEach((m) => m.setStyle(gayaRumah()));
  tandaiSekolah(null);
  zonaAktif = false;
  $('zn-hasil').innerHTML = '';
}

async function tampilkanZona() {
  const sid = Number($('zn-sekolah').value);
  const radius = Number(radiusInput.value);
  const s = state.sekolahById.get(sid);
  const hasil = $('zn-hasil');
  if (!s) return;
  hasil.innerHTML = '<span class="muted">Memuat…</span>';
  try {
    const d = await api('/rumah-zona?id_sekolah=' + sid + '&radius=' + radius);
    layers.zona.clearLayers();
    L.circle([s.latitude, s.longitude], { radius, color: WARNA_ZONA, weight: 2, fillColor: WARNA_ZONA, fillOpacity: 0.1, interactive: false }).addTo(layers.zona);
    const dalam = new Set(d.data.map((r) => r.id_rumah));
    state.rumahMarker.forEach((m, id) => {
      m.setStyle(gayaRumah(dalam.has(id) ? 'zona' : 'redup'));
      if (dalam.has(id)) m.bringToFront();
    });
    if (!$('ly-rumah').checked) { $('ly-rumah').checked = true; layers.rumah.addTo(map); }
    tandaiSekolah(sid);
    map.fitBounds(L.latLng(s.latitude, s.longitude).toBounds(radius * 2.4));
    zonaAktif = true;

    const daftar = d.data.slice(0, 8).map((r, i) =>
      '<li><span class="num">' + (i + 1) + '</span><span class="name">' + esc(r.kode_calon) + '</span><span class="dist">' + fmtJarak(r.jarak_meter) + '</span></li>').join('');
    hasil.innerHTML = '<h3>' + esc(s.nama_sekolah) + '</h3>' +
      '<div class="big">' + fmt(d.jumlah_rumah) + ' <span style="font-size:16px">rumah</span></div>' +
      '<span class="chip green">dalam radius ' + fmt(d.radius_meter) + ' m</span>' +
      (d.data.length ? '<ul class="list">' + daftar + '</ul>' + (d.data.length > 8 ? '<p class="muted" style="margin:8px 0 0">dan ' + fmt(d.data.length - 8) + ' rumah lainnya</p>' : '') : '');
  } catch (err) {
    showError(hasil, err);
  }
}

async function muatRanking() {
  const tbody = $('zn-ranking').querySelector('tbody');
  $('zn-rank-radius').textContent = fmt(radiusInput.value);
  try {
    const d = await api('/zonasi?radius=' + radiusInput.value);
    tbody.innerHTML = d.data.map((r, i) => '<tr data-id="' + r.id_sekolah + '"><td>' + (i + 1) + '</td><td>' + esc(r.nama_sekolah) + '</td><td>' + fmt(r.jumlah_rumah) + '</td></tr>').join('');
    tbody.querySelectorAll('tr').forEach((tr) => tr.addEventListener('click', () => { $('zn-sekolah').value = tr.dataset.id; tampilkanZona(); }));
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="3" class="error">' + esc(err.message) + '</td></tr>';
  }
}

// ---------- Sekolah terdekat (klik peta) ----------
map.on('click', (e) => { bukaTab('terdekat'); cariTerdekat(e.latlng); });

async function cariTerdekat(latlng) {
  const hasil = $('tk-hasil');
  const lat = latlng.lat.toFixed(6);
  const lon = latlng.lng.toFixed(6);
  hasil.innerHTML = '<span class="muted">Mencari…</span>';
  try {
    const [dekat, kec] = await Promise.all([
      api('/terdekat?lat=' + lat + '&lon=' + lon),
      api('/lokasi-kecamatan?lat=' + lat + '&lon=' + lon),
    ]);
    layers.terdekat.clearLayers();
    dekat.forEach((s, i) => {
      L.polyline([latlng, [s.latitude, s.longitude]], { color: '#7a5af8', weight: i === 0 ? 3.5 : 2, opacity: i === 0 ? 1 : 0.7, dashArray: i === 0 ? null : '6 6' })
        .bindTooltip(fmtJarak(s.jarak_meter), i === 0 ? { permanent: true, direction: 'center' } : {}).addTo(layers.terdekat);
    });
    L.circleMarker(latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#7a5af8', fillOpacity: 1 }).addTo(layers.terdekat);
    const namaKec = kec.nama_kecamatan ? 'Kec. ' + esc(kec.nama_kecamatan) : 'Di luar wilayah kecamatan';
    hasil.innerHTML = '<div class="muted">Titik dipilih</div><h3>' + lat + ', ' + lon + '</h3><span class="chip">' + namaKec + '</span>' +
      '<ul class="list">' + dekat.map((s, i) => '<li><span class="num">' + (i + 1) + '</span><span class="name">' + esc(s.nama_sekolah) + '</span><span class="dist">' + fmtJarak(s.jarak_meter) + '</span></li>').join('') + '</ul>';
  } catch (err) {
    showError(hasil, err);
  }
}

// ---------- Jarak rumah ke sekolah ----------
$('jr-hitung').addEventListener('click', hitungJarak);
$('jr-rumah').addEventListener('keydown', (e) => { if (e.key === 'Enter') hitungJarak(); });

async function hitungJarak() {
  const hasil = $('jr-hasil');
  const rid = Number($('jr-rumah').value);
  const sid = Number($('jr-sekolah').value);
  if (!Number.isInteger(rid) || rid <= 0) { showError(hasil, 'Isi ID rumah dengan bilangan bulat positif.'); return; }
  try {
    const d = await api('/jarak?id_rumah=' + rid + '&id_sekolah=' + sid);
    const r = state.rumahById.get(d.id_rumah);
    const s = state.sekolahById.get(d.id_sekolah);
    layers.jarak.clearLayers();
    if (r && s) {
      const garis = L.polyline([[r.latitude, r.longitude], [s.latitude, s.longitude]], { color: '#ee46bc', weight: 3.5 }).addTo(layers.jarak);
      L.circleMarker([r.latitude, r.longitude], { radius: 8, color: '#fff', weight: 3, fillColor: '#ee46bc', fillOpacity: 1 })
        .bindTooltip(esc(d.kode_calon), { permanent: true, direction: 'right', offset: [8, 0] }).addTo(layers.jarak);
      garis.bindTooltip(fmtJarak(d.jarak_meter), { permanent: true, direction: 'center' });
      map.fitBounds(garis.getBounds(), { padding: [90, 90] });
    }
    hasil.innerHTML = '<div class="muted">' + esc(d.kode_calon) + ' menuju</div><h3>' + esc(d.nama_sekolah) + '</h3>' +
      '<div class="big">' + fmtJarak(d.jarak_meter) + '</div><span class="muted">Jarak garis lurus geodesik · ' + fmt(d.jarak_meter) + ' m</span>';
  } catch (err) {
    showError(hasil, err);
  }
}

// ---------- Mulai ----------
(async function init() {
  if (!(await cekKoneksi())) return;
  const hasil = await Promise.allSettled([muatStatistik(), muatKecamatan(), muatSekolah(), muatRumah(), muatRanking()]);
  hasil.filter((h) => h.status === 'rejected').forEach((h) => console.error(h.reason));
  const gagal = hasil.find((h) => h.status === 'rejected');
  if (gagal) {
    $('status-db').textContent = 'Sebagian data gagal dimuat: ' + gagal.reason.message;
    $('status-db').className = 'pill err';
  }
})();
