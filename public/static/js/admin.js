// Halaman admin: verifikasi, CRUD, impor, dan laporan.
'use strict';

const A = '/admin';
const elPesan = $('pesan');
const beri = (teks, jenis) => { pesan(elPesan, teks, 'kotak ' + (jenis || '')); if (teks) document.querySelector('.panel').scrollTop = 0; };
const STATUS = { menunggu: ['Menunggu', 'kuning'], disetujui: ['Disetujui', 'green'], ditolak: ['Ditolak', 'merah'] };
const kosong = (t) => '<li class="kosong">' + t + '</li>';

// Jalankan aksi; kesalahan ditampilkan di atas panel. Sesi habis = kembali ke login.
async function coba(aksi) {
  try { return await aksi(); } catch (err) {
    if (err.status === 401) location.href = '/login?lanjut=/admin';
    else beri(err.message, 'error');
  }
}

// ---------- Peta ----------
const map = L.map('map', { preferCanvas: true }).setView([-6.915, 107.61], 12);
const dasar = petaDasar();
dasar.berwarna.addTo(map);
L.control.layers({ Berwarna: dasar.berwarna, Jalan: dasar.jalan, Topografi: dasar.topografi, Satelit: dasar.satelit }).addTo(map);
const lapisKec = L.geoJSON(null, { style: { color: '#0079c1', weight: 1.6, fillOpacity: 0.03, dashArray: '5 4' }, onEachFeature: (f, l) => l.bindTooltip(esc(f.properties.nama), { sticky: true }) }).addTo(map);
const sorotan = L.layerGroup().addTo(map);
let penanda = null;      // titik yang sedang diisi di formulir
let formTitik = null;    // formulir yang menerima klik peta
let garis = [];          // titik jalan yang sedang digambar
const garisPeta = L.polyline([], { color: '#db2777', weight: 4 }).addTo(map);

function sorot(lapisan, zoom = 16) {
  sorotan.clearLayers();
  lapisan.addTo(sorotan);
  if (lapisan.getBounds) map.fitBounds(lapisan.getBounds(), { padding: [50, 50], maxZoom: 17 });
  else map.setView(lapisan.getLatLng(), zoom);
}
const titik = (r, teks) => L.circleMarker([r.latitude, r.longitude], { radius: 9, color: '#fff', weight: 3, fillColor: '#db2777', fillOpacity: 1 }).bindTooltip(esc(teks), { permanent: true, direction: 'top', offset: [0, -8] });

function pasangPenanda(latlng) {
  if (penanda) penanda.remove();
  penanda = null;
  if (!latlng) return;
  penanda = L.marker(latlng, { draggable: true, icon: L.divIcon({ className: '', html: '<div class="rumahku-pin">' + ikon('i-pin') + '</div>', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(map);
  penanda.on('dragend', () => isiTitik(penanda.getLatLng(), false));
}

function isiTitik(latlng, pindah = true) {
  formTitik.elements.latitude.value = latlng.lat.toFixed(6);
  formTitik.elements.longitude.value = latlng.lng.toFixed(6);
  if (pindah) pasangPenanda(latlng);
}

map.on('click', (e) => {
  if (formTitik) isiTitik(e.latlng);
  else if (!$('jl-form').classList.contains('hidden') && tabAktif === 'jalan') { garis.push(e.latlng); gambarGaris(); }
});

function gambarGaris() {
  garisPeta.setLatLngs(garis);
  $('jl-titik').textContent = garis.length + ' titik';
}

// ---------- Tab dan formulir ----------
let tabAktif = 'verifikasi';
const muat = { verifikasi: () => muatVerifikasi(1), sekolah: muatSekolah, rumah: () => muatRumah(1), jalan: () => muatJalan(1), kecamatan: muatKecamatan, impor: () => {}, laporan: muatPilihan, riwayat: () => muatRiwayat(1) };

function bukaTab(nama) {
  tabAktif = nama;
  document.querySelectorAll('.rail-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === nama));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === nama));
  ['sk-form', 'rm-form', 'jl-form'].forEach(tutupForm);
  sorotan.clearLayers();
  beri('');
  coba(muat[nama]);
}
document.querySelectorAll('.rail-btn').forEach((b) => b.addEventListener('click', () => bukaTab(b.dataset.tab)));
document.querySelectorAll('[data-tutup]').forEach((b) => b.addEventListener('click', () => tutupForm(b.dataset.tutup)));

function tutupForm(id) {
  $(id).classList.add('hidden');
  if (id === 'sk-form') $('ft-form').classList.add('hidden');
  if (id === 'jl-form') { garis = []; gambarGaris(); }
  formTitik = null;
  pasangPenanda(null);
}

function bukaForm(id, data = {}) {
  const f = $(id);
  f.reset();
  f.dataset.id = data.id || '';
  [...f.elements].forEach((el) => { if (el.name && data[el.name] != null) el.value = data[el.name]; });
  f.classList.remove('hidden');
  sorotan.clearLayers();
  beri('');
  document.querySelector('.panel').scrollTop = 0;
  if (id !== 'jl-form') {
    formTitik = f;
    if (data.latitude != null) { pasangPenanda([data.latitude, data.longitude]); map.setView([data.latitude, data.longitude], 16); }
    else pasangPenanda(null);
  }
}
const isiForm = (f) => Object.fromEntries(new FormData(f));

function saatKirim(id, aksi) {
  $(id).addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = e.submitter;
    if (b) b.disabled = true;
    await coba(() => aksi(e.target));
    if (b) b.disabled = false;
  });
}

function saatKetik(id, aksi) {
  let jeda;
  $(id).addEventListener('input', () => { clearTimeout(jeda); jeda = setTimeout(() => coba(aksi), 300); });
}

function saatKlik(id, aksi) {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-aksi]');
    if (b) coba(() => aksi[b.dataset.aksi](Number(b.dataset.id)));
  });
}
const tombol = (aksi, id, teks, kelas = '') => '<button type="button" class="mini ' + kelas + '" data-aksi="' + aksi + '" data-id="' + id + '">' + teks + '</button>';

function gambarHalaman(id, d, hal, pindah) {
  const akhir = Math.max(1, Math.ceil(d.total / d.per_halaman));
  $(id).innerHTML = '<button class="mini"' + (hal <= 1 ? ' disabled' : '') + '>Sebelumnya</button><span>Halaman ' + fmt(hal) + ' dari ' + fmt(akhir) + ' · ' + fmt(d.total) + ' data</span><button class="mini"' + (hal >= akhir ? ' disabled' : '') + '>Berikutnya</button>';
  const [a, b] = $(id).querySelectorAll('button');
  a.onclick = () => coba(() => pindah(hal - 1));
  b.onclick = () => coba(() => pindah(hal + 1));
}

// ---------- Verifikasi ----------
let antrean = [];
function lencana(n) {
  $('lencana').textContent = n;
  $('lencana').classList.toggle('hidden', !n);
}

let statusVerifikasi = 'menunggu';
let halVerifikasi = 1;
async function muatVerifikasi(hal = halVerifikasi) {
  halVerifikasi = hal;
  const status = statusVerifikasi;
  const d = await api(A + '/rumah?status=' + status + '&halaman=' + hal);
  if (status !== statusVerifikasi) return;   // tab sudah diganti saat data dimuat
  if (!d.data.length && hal > 1) return muatVerifikasi(hal - 1);
  antrean = d.data;
  lencana(d.menunggu);
  const ditolak = status === 'ditolak';
  $('vr-daftar').innerHTML = antrean.map((r) => '<li class="tumpuk"><div><b>' + esc(r.kode_calon) + '</b> <small>dari ' + esc(r.nama_pengguna || '-') + ' (' + esc(r.email_pengguna || '-') + ')</small></div>' +
    '<div>' + esc(r.alamat) + '</div><small>Titik berada di Kec. ' + esc(r.nama_kecamatan || '-') + '</small>' +
    (ditolak ? '<div class="error">Alasan ditolak: ' + esc(r.catatan_admin) + '</div>' : '') +
    '<div class="aksi">' + tombol('lihat', r.id_rumah, 'Lihat di peta') + tombol('setuju', r.id_rumah, 'Setujui') + tombol('tolak', r.id_rumah, ditolak ? 'Ubah alasan' : 'Tolak', 'bahaya') + '</div></li>').join('') ||
    kosong(ditolak ? 'Tidak ada rumah yang ditolak.' : 'Tidak ada rumah yang menunggu verifikasi.');
  gambarHalaman('vr-halaman', d, hal, muatVerifikasi);
}
$('vr-status').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  statusVerifikasi = b.dataset.status;
  $('vr-status').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
  sorotan.clearLayers();
  beri('');
  coba(() => muatVerifikasi(1));
});

const putuskan = async (id, keputusan, catatan, teks) => {
  await kirim('POST', A + '/rumah/' + id + '/verifikasi', { keputusan, catatan });
  sorotan.clearLayers();
  await muatVerifikasi();
  beri(teks, 'ok');
};
const cariAntrean = (id) => antrean.find((x) => x.id_rumah === id);
saatKlik('vr-daftar', {
  lihat: (id) => { const r = cariAntrean(id); sorot(titik(r, r.kode_calon)); },
  setuju: async (id) => {
    const r = cariAntrean(id);
    // Membatalkan penolakan ditanyakan dulu; antrean biasa cukup satu klik.
    if (r.status === 'ditolak' && !(await tanya({ judul: 'Setujui ' + r.kode_calon + '?', isi: 'Rumah ini sebelumnya ditolak. Setelah disetujui, titiknya tampil di peta dan ikut dihitung.', ya: 'Setujui', gambar: 'i-check' }))) return;
    await putuskan(id, 'disetujui', null, r.kode_calon + ' disetujui.');
  },
  tolak: async (id) => {
    const r = cariAntrean(id);
    const lama = r.status === 'ditolak';
    const alasan = await tanya({
      judul: lama ? 'Ubah alasan penolakan' : 'Tolak ' + r.kode_calon + '?', isi: r.alamat, bahaya: true, gambar: 'i-tolak',
      ya: lama ? 'Simpan alasan' : 'Tolak rumah',
      masukan: { label: 'Alasan penolakan', contoh: 'Contoh: alamat tidak sesuai dengan titik di peta', nilai: r.catatan_admin },
    });
    if (alasan) await putuskan(id, 'ditolak', alasan, lama ? 'Alasan penolakan diperbarui.' : r.kode_calon + ' ditolak.');
  },
});

// ---------- Sekolah ----------
let sekolah = [];
async function muatSekolah() {
  sekolah = await api(A + '/sekolah?q=' + encodeURIComponent($('sk-cari').value));
  $('sk-daftar').innerHTML = sekolah.map((s) => '<li class="tumpuk"><div><b>' + esc(s.nama_sekolah) + '</b><br><small>' + esc(s.alamat || 'Alamat belum diisi') + ' · ' + s.foto.length + ' foto</small></div>' +
    '<div class="aksi">' + tombol('lihat', s.id_sekolah, 'Lihat') + tombol('ubah', s.id_sekolah, 'Ubah info dan foto') + tombol('hapus', s.id_sekolah, 'Hapus', 'bahaya') + '</div></li>').join('') || kosong('Sekolah tidak ditemukan.');
}
saatKetik('sk-cari', muatSekolah);
const cariSekolah = (id) => sekolah.find((s) => s.id_sekolah === id);

function ubahSekolah(id) {
  const s = cariSekolah(id);
  $('sk-judul').textContent = 'Ubah sekolah';
  bukaForm('sk-form', { ...s, id });
  $('ft-form').reset();
  $('ft-form').classList.remove('hidden');
  gambarFoto(s);
}
function gambarFoto(s) {
  $('ft-daftar').innerHTML = s.foto.map((f) => '<li><img src="' + esc(f.url.replace('width=960', 'width=330')) + '" alt=""><span class="name">' + esc(f.atribusi) + '</span>' + tombol('hapus', f.id_foto, 'Hapus', 'bahaya') + '</li>').join('') || kosong('Belum ada foto.');
}
$('sk-baru').addEventListener('click', () => { $('sk-judul').textContent = 'Tambah sekolah'; $('ft-form').classList.add('hidden'); bukaForm('sk-form'); });
saatKlik('sk-daftar', {
  lihat: (id) => { const s = cariSekolah(id); sorot(titik(s, s.nama_sekolah)); },
  ubah: ubahSekolah,
  hapus: async (id) => {
    if (!(await tanyaHapus('Hapus ' + cariSekolah(id).nama_sekolah + '?', 'Info dan foto sekolah ini ikut terhapus dan tidak bisa dikembalikan.'))) return;
    await kirim('DELETE', A + '/sekolah/' + id);
    tutupForm('sk-form');
    await muatSekolah();
    beri('Sekolah dihapus.', 'ok');
  },
});
saatKirim('sk-form', async (f) => {
  const id = f.dataset.id;
  const r = await kirim(id ? 'PUT' : 'POST', A + '/sekolah' + (id ? '/' + id : ''), isiForm(f));
  $('sk-cari').value = '';
  await muatSekolah();
  ubahSekolah(r.id_sekolah);
  beri(id ? 'Perubahan disimpan.' : 'Sekolah ditambahkan. Fotonya bisa ditambahkan di bawah formulir.', 'ok');
});

// Tautan panjang Google Maps memuat koordinat, misalnya .../@-6.91,107.61,17z atau !3d-6.91!4d107.61
$('sk-ambil').addEventListener('click', () => {
  let url = $('sk-form').elements.url_google_maps.value;
  try { url = decodeURIComponent(url); } catch { /* pakai apa adanya */ }
  const n = '(-?\\d+\\.\\d+)';
  const m = url.match(new RegExp('!3d' + n + '!4d' + n)) || url.match(new RegExp('[?&](?:q|query|ll)=' + n + ',\\s*' + n)) || url.match(new RegExp('@' + n + ',' + n));
  if (!m) { beri('Tautan ini tidak memuat koordinat. Buka tautannya di browser, lalu salin alamat panjang dari address bar, atau klik peta.', 'error'); return; }
  beri('');
  const p = L.latLng(Number(m[1]), Number(m[2]));
  isiTitik(p);
  map.setView(p, 17);
});

// Foto dikecilkan di browser agar hemat ruang database dan tidak melewati batas unggah.
async function kecilkan(berkas) {
  let gambar;
  try { gambar = await createImageBitmap(berkas); } catch { throw new Error('Foto tidak bisa dibaca. Pakai JPG, PNG, atau WebP.'); }
  const skala = Math.min(1, 1280 / Math.max(gambar.width, gambar.height));
  const k = document.createElement('canvas');
  k.width = Math.round(gambar.width * skala);
  k.height = Math.round(gambar.height * skala);
  const ctx = k.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, k.width, k.height);
  ctx.drawImage(gambar, 0, 0, k.width, k.height);
  return new Promise((ok) => k.toBlob(ok, 'image/jpeg', 0.82));
}
async function segarkanFoto() {
  await muatSekolah();
  const s = cariSekolah(Number($('sk-form').dataset.id));
  if (s) gambarFoto(s);
}
saatKirim('ft-form', async (f) => {
  const berkas = $('ft-berkas').files[0];
  let data = { url_foto: $('ft-url').value, atribusi: $('ft-atribusi').value };
  if (berkas) {
    data = new FormData();
    data.append('berkas', await kecilkan(berkas), 'foto.jpg');
    data.append('atribusi', $('ft-atribusi').value);
  }
  await kirim('POST', A + '/sekolah/' + $('sk-form').dataset.id + '/foto', data);
  f.reset();
  await segarkanFoto();
  beri('Foto ditambahkan.', 'ok');
});
saatKlik('ft-daftar', { hapus: async (id) => { if (await tanyaHapus('Hapus foto ini?')) { await kirim('DELETE', A + '/foto/' + id); await segarkanFoto(); } } });

// ---------- Rumah ----------
let rumah = [];
let halRumah = 1;
async function muatRumah(hal = halRumah) {
  halRumah = hal;
  const d = await api(A + '/rumah?' + new URLSearchParams({ q: $('rm-cari').value, status: $('rm-status').value, halaman: hal }));
  if (!d.data.length && hal > 1) return muatRumah(hal - 1);
  rumah = d.data;
  lencana(d.menunggu);
  $('rm-daftar').innerHTML = rumah.map((r) => '<li class="tumpuk"><div><b>' + esc(r.kode_calon) + '</b> <span class="chip ' + STATUS[r.status][1] + '">' + STATUS[r.status][0] + '</span><br><small>' + esc(r.alamat || 'Tanpa alamat') + ' · Kec. ' + esc(r.nama_kecamatan || '-') + '</small></div>' +
    '<div class="aksi">' + tombol('lihat', r.id_rumah, 'Lihat') + tombol('ubah', r.id_rumah, 'Ubah') + tombol('hapus', r.id_rumah, 'Hapus', 'bahaya') + '</div></li>').join('') || kosong('Rumah tidak ditemukan.');
  gambarHalaman('rm-halaman', d, hal, muatRumah);
}
saatKetik('rm-cari', () => muatRumah(1));
$('rm-status').addEventListener('change', () => coba(() => muatRumah(1)));
$('rm-baru').addEventListener('click', () => { $('rm-judul').textContent = 'Tambah rumah'; bukaForm('rm-form'); });
const cariRumah = (id) => rumah.find((r) => r.id_rumah === id);
saatKlik('rm-daftar', {
  lihat: (id) => sorot(titik(cariRumah(id), cariRumah(id).kode_calon)),
  ubah: (id) => { $('rm-judul').textContent = 'Ubah rumah'; bukaForm('rm-form', { ...cariRumah(id), id }); },
  hapus: async (id) => {
    if (!(await tanyaHapus('Hapus rumah ' + cariRumah(id).kode_calon + '?'))) return;
    await kirim('DELETE', A + '/rumah/' + id);
    tutupForm('rm-form');
    await muatRumah();
    beri('Rumah dihapus.', 'ok');
  },
});
saatKirim('rm-form', async (f) => {
  const id = f.dataset.id;
  await kirim(id ? 'PUT' : 'POST', A + '/rumah' + (id ? '/' + id : ''), isiForm(f));
  tutupForm('rm-form');
  await muatRumah(id ? halRumah : 1);
  beri('Rumah disimpan.', 'ok');
});

// ---------- GeoJSON, jalan, kecamatan ----------
async function bacaGeojson(input) {
  try { return JSON.parse(await input.files[0].text()); } catch { throw new Error('Berkas bukan GeoJSON yang valid.'); }
}

let jalan = [];
let halJalan = 1;
async function muatJalan(hal = halJalan) {
  halJalan = hal;
  const d = await api(A + '/jalan?' + new URLSearchParams({ q: $('jl-cari').value, halaman: hal }));
  if (!d.data.length && hal > 1) return muatJalan(hal - 1);
  jalan = d.data;
  $('jl-daftar').innerHTML = jalan.map((j) => '<li><span class="name">' + esc(j.nama_jalan || 'Tanpa nama') + '<br><small>' + esc(j.jenis_jalan) + ' · ' + fmtJarak(j.panjang_meter) + '</small></span>' +
    tombol('lihat', j.id_jalan, 'Lihat') + tombol('hapus', j.id_jalan, 'Hapus', 'bahaya') + '</li>').join('') || kosong('Jalan tidak ditemukan.');
  gambarHalaman('jl-halaman', d, hal, muatJalan);
}
saatKetik('jl-cari', () => muatJalan(1));
$('jl-baru').addEventListener('click', () => { garis = []; gambarGaris(); bukaForm('jl-form'); });
$('jl-mundur').addEventListener('click', () => { garis.pop(); gambarGaris(); });
$('jl-bersih').addEventListener('click', () => { garis = []; gambarGaris(); });
saatKlik('jl-daftar', {
  lihat: (id) => sorot(L.geoJSON(jalan.find((j) => j.id_jalan === id).geometry, { style: { color: '#db2777', weight: 5 } })),
  hapus: async (id) => {
    if (!(await tanyaHapus('Hapus ruas jalan ini?'))) return;
    await kirim('DELETE', A + '/jalan/' + id);
    sorotan.clearLayers();
    await muatJalan();
    beri('Jalan dihapus.', 'ok');
  },
});
saatKirim('jl-form', async (f) => {
  let geojson;
  if ($('jl-berkas').files.length) geojson = await bacaGeojson($('jl-berkas'));
  else if (garis.length >= 2) geojson = { type: 'LineString', coordinates: garis.map((p) => [p.lng, p.lat]) };
  else throw new Error('Klik minimal 2 titik di peta, atau unggah GeoJSON.');
  const r = await kirim('POST', A + '/jalan', { nama_jalan: f.elements.nama_jalan.value, jenis_jalan: f.elements.jenis_jalan.value, geojson });
  tutupForm('jl-form');
  $('jl-cari').value = '';
  await muatJalan(1);
  beri(fmt(r.ids.length) + ' ruas jalan ditambahkan.', 'ok');
});

let kecamatan = [];
async function muatKecamatan() {
  kecamatan = await api('/kecamatan');
  lapisKec.clearLayers();
  lapisKec.addData({ type: 'FeatureCollection', features: kecamatan.map((k) => ({ type: 'Feature', geometry: k.geometry, properties: { nama: k.nama_kecamatan } })) });
  lapisKec.bringToBack();
  $('kc-daftar').innerHTML = kecamatan.map((k) => '<li><span class="name">' + esc(k.nama_kecamatan) + '</span>' + tombol('lihat', k.id_kecamatan, 'Lihat') + tombol('hapus', k.id_kecamatan, 'Hapus', 'bahaya') + '</li>').join('') || kosong('Belum ada kecamatan.');
}
saatKlik('kc-daftar', {
  lihat: (id) => sorot(L.geoJSON(kecamatan.find((k) => k.id_kecamatan === id).geometry, { style: { color: '#db2777', weight: 3 } })),
  hapus: async (id) => {
    if (!(await tanyaHapus('Hapus Kecamatan ' + kecamatan.find((k) => k.id_kecamatan === id).nama_kecamatan + '?', 'Rumah dan sekolah di dalamnya tidak ikut terhapus, tetapi tidak lagi punya kecamatan.'))) return;
    await kirim('DELETE', A + '/kecamatan/' + id);
    sorotan.clearLayers();
    await muatKecamatan();
    beri('Kecamatan dihapus.', 'ok');
  },
});
saatKirim('kc-form', async (f) => {
  const r = await kirim('POST', A + '/kecamatan', { nama_kecamatan: f.elements.nama_kecamatan.value, geojson: await bacaGeojson($('kc-berkas')) });
  f.reset();
  await muatKecamatan();
  const tumpang = r.data.filter((k) => k.tumpang_tindih.length).map((k) => k.nama_kecamatan + ' dengan ' + k.tumpang_tindih.join(', '));
  beri(r.data.map((k) => k.nama_kecamatan).join(', ') + ' ditambahkan.' + (tumpang.length ? ' Perhatian, batasnya tumpang tindih: ' + tumpang.join('; ') + '.' : ''), tumpang.length ? '' : 'ok');
});

// ---------- Impor ----------
$('im-jenis').addEventListener('change', () => { $('im-template').href = '/api/admin/impor/' + $('im-jenis').value + '/template'; $('im-hasil').classList.add('hidden'); });
$('im-berkas').addEventListener('change', () => $('im-hasil').classList.add('hidden'));

async function impor(simpan) {
  const data = new FormData();
  data.append('berkas', $('im-berkas').files[0]);
  if (simpan) data.append('simpan', '1');
  const r = await kirim('POST', A + '/impor/' + $('im-jenis').value, data);
  const salah = r.salah.length ? '<p><b>' + fmt(r.salah.length) + ' baris dilewati:</b></p><ul class="daftar-salah">' + r.salah.map((s) => '<li>Baris ' + s.baris + ': ' + esc(s.pesan) + '</li>').join('') + '</ul>' : '';
  $('im-hasil').classList.remove('hidden');
  if (simpan) {
    $('im-hasil').innerHTML = '<b>' + fmt(r.tersimpan || 0) + ' baris tersimpan.</b>' + salah;
    $('im-form').reset();
    $('im-template').href = '/api/admin/impor/' + $('im-jenis').value + '/template';
    return;
  }
  $('im-hasil').innerHTML = '<b>' + fmt(r.siap) + ' baris siap disimpan.</b>' + salah + (r.siap ? '<button class="btn primary full" style="margin-top:12px">Simpan ' + fmt(r.siap) + ' baris</button>' : '');
  $('im-hasil').querySelector('button')?.addEventListener('click', (e) => { e.target.disabled = true; coba(() => impor(true)); });
}
saatKirim('im-form', () => { beri(''); return impor(false); });

// ---------- Laporan ----------
async function muatPilihan() {
  const [s, k] = await Promise.all([api('/sekolah'), api('/rumah-per-kecamatan')]);
  $('lp-sekolah').innerHTML = s.map((x) => '<option value="' + x.id_sekolah + '">' + esc(x.nama_sekolah) + '</option>').join('');
  const opsi = '<option value="">Semua</option>' + k.sort((a, b) => a.nama_kecamatan.localeCompare(b.nama_kecamatan)).map((x) => '<option value="' + x.id_kecamatan + '">' + esc(x.nama_kecamatan) + '</option>').join('');
  document.querySelectorAll('.lp-kecamatan').forEach((el) => { el.innerHTML = opsi; });
}

// ---------- Riwayat ----------
const AKSI = { tambah: ['Menambah', 'green'], ubah: ['Mengubah', 'biru'], hapus: ['Menghapus', 'merah'], setujui: ['Menyetujui', 'green'], tolak: ['Menolak', 'merah'], impor: ['Mengimpor', 'biru'] };
const JENIS = { sekolah: 'sekolah', foto: 'foto sekolah', rumah: 'rumah', jalan: 'jalan', kecamatan: 'kecamatan' };
const waktu = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }) + ' WIB';

async function muatRiwayat(hal) {
  const d = await api(A + '/riwayat?' + new URLSearchParams({ q: $('rw-cari').value, aksi: $('rw-aksi').value, jenis: $('rw-jenis').value, halaman: hal }));
  $('rw-daftar').innerHTML = d.data.map((r) => '<li class="tumpuk"><div><span class="chip ' + AKSI[r.aksi][1] + '">' + AKSI[r.aksi][0] + ' ' + JENIS[r.jenis] + '</span></div>' +
    '<b>' + esc(r.nama_data) + '</b>' + (r.rincian ? '<div class="rincian">' + esc(r.rincian) + '</div>' : '') +
    '<small>' + esc(r.nama_admin) + ' · ' + waktu(r.waktu) + '</small></li>').join('') || kosong('Belum ada aktivitas yang cocok.');
  gambarHalaman('rw-halaman', d, hal, muatRiwayat);
}
saatKetik('rw-cari', () => muatRiwayat(1));
['rw-aksi', 'rw-jenis'].forEach((id) => $(id).addEventListener('change', () => coba(() => muatRiwayat(1))));

$('keluar').addEventListener('click', () => coba(async () => {
  if (!(await tanyaKeluar())) return;
  await kirim('POST', '/keluar');
  location.href = '/login';
}));

// ---------- Mulai ----------
coba(async () => {
  await muatKecamatan();
  if (kecamatan.length) map.fitBounds(lapisKec.getBounds());
});
coba(() => muatVerifikasi(1));
