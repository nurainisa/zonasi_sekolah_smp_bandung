// Pencarian, kartu info sekolah, Google Maps, dan fitur akun. Dimuat setelah app.js.
'use strict';

state.pengguna = null;
state.rumahSaya = [];
state.favorit = { sekolah: new Set(), rumah: new Set() };

// ---------- Google Maps (tautan biasa, tanpa API key) ----------
const titikTeks = (o) => o.latitude + ',' + o.longitude;
const tautanMaps = (s) => s.url_google_maps || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(titikTeks(s));

function tautanRute(s, asal, moda) {
  // Nama + alamat lebih tepat daripada koordinat OSM untuk sekolah yang sudah tercatat di Google Maps.
  const tujuan = s.alamat ? s.nama_sekolah + ', ' + s.alamat + ', Bandung' : titikTeks(s);
  const p = new URLSearchParams({ api: '1', destination: tujuan });
  if (asal) p.set('origin', asal);
  if (moda) p.set('travelmode', moda);
  return 'https://www.google.com/maps/dir/?' + p;
}

// ---------- Kartu info sekolah ----------
// Foto yang gagal dimuat disembunyikan. Event error gambar tidak menggelembung, jadi ditangkap di fase capture.
document.addEventListener('error', (e) => {
  if (e.target.matches?.('.foto img')) e.target.closest('.foto').classList.add('hidden');
}, true);

const fotoKecil = (url) => url.replace('width=960', 'width=330');

function pasangKartuHover(marker, s) {
  if (!window.matchMedia('(hover: hover)').matches) return;   // layar sentuh cukup memakai klik
  const f = s.foto[0];
  const html = (f ? '<div class="foto"><img src="' + esc(fotoKecil(f.url)) + '" alt=""></div>' : '') +
    '<div class="kh-isi"><b>' + esc(s.nama_sekolah) + '</b><span>' + esc(s.alamat || 'Alamat belum diisi') + '</span>' +
    (s.akreditasi ? '<span>Akreditasi ' + esc(s.akreditasi) + '</span>' : '') + '<em>Klik untuk info lengkap</em></div>';
  marker.on('mouseover', () => {
    const p = map.latLngToContainerPoint(marker.getLatLng());
    const o = marker.getTooltip().options;
    const lebar = map.getSize().x;
    if (p.x < 130) { o.direction = 'right'; o.offset = [18, -16]; }
    else if (p.x > lebar - 130) { o.direction = 'left'; o.offset = [-18, -16]; }
    else if (p.y < 300) { o.direction = 'bottom'; o.offset = [0, 6]; }
    else { o.direction = 'top'; o.offset = [0, -34]; }
    if (marker.isPopupOpen()) setTimeout(() => marker.closeTooltip());
  });
  marker.bindTooltip(html, { className: 'kartu-hover', opacity: 1 });
  marker.on('popupopen', () => marker.closeTooltip());
}

function popupSekolah(s) {
  const div = document.createElement('div');
  const baris = [
    ['Alamat', s.alamat], ['Kecamatan', s.nama_kecamatan], ['NPSN', s.npsn], ['Akreditasi', s.akreditasi],
    ['Siswa', s.jumlah_siswa && fmt(s.jumlah_siswa)], ['Guru', s.jumlah_guru && fmt(s.jumlah_guru)],
    ['Telepon', s.telepon], ['Email', s.email],
  ].filter(([, v]) => v).map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>').join('');
  div.innerHTML = '<div class="foto-wadah"></div>' +
    '<div class="pop-title">' + esc(s.nama_sekolah) + '</div><div class="pop-sub">Jenjang ' + esc(s.jenjang) + ' · ID ' + s.id_sekolah + '</div>' +
    '<dl class="info">' + baris + (s.situs ? '<dt>Situs</dt><dd><a target="_blank" rel="noopener" href="' + esc(s.situs) + '">Buka situs</a></dd>' : '') + '</dl>' +
    '<div class="pop-aksi"><a class="pop-btn" target="_blank" rel="noopener" href="' + esc(tautanMaps(s)) + '">Buka di Google Maps</a>' +
    '<button class="pop-btn" data-aksi="rute">Rute ke sini</button>' +
    '<button class="pop-btn ghost" data-aksi="zona">Tampilkan zona</button></div>';
  if (s.foto.length) pasangFoto(div.querySelector('.foto-wadah'), s.foto);
  div.querySelector('.pop-aksi').append(tombolFavorit('sekolah', s.id_sekolah));
  div.querySelector('[data-aksi=zona]').addEventListener('click', () => {
    $('zn-sekolah').value = s.id_sekolah;
    bukaTab('zonasi');
    map.closePopup();
    tampilkanZona();
  });
  div.querySelector('[data-aksi=rute]').addEventListener('click', () => {
    $('rt-sekolah').value = s.id_sekolah;
    bukaTab('rute');
    map.closePopup();
    perbaruiRute();
  });
  return div;
}

function pasangFoto(wadah, foto) {
  let i = 0;
  const gambar = () => {
    const f = foto[i];
    const sumber = esc(f.atribusi || 'Sumber foto');
    wadah.innerHTML = '<div class="foto"><img src="' + esc(f.url) + '" alt="Foto sekolah">' +
      (foto.length > 1 ? '<button class="geser kiri" aria-label="Foto sebelumnya">‹</button><button class="geser kanan" aria-label="Foto berikutnya">›</button><span class="hitung">' + (i + 1) + '/' + foto.length + '</span>' : '') +
      '</div><div class="atribusi">' + (f.sumber ? '<a target="_blank" rel="noopener" href="' + esc(f.sumber) + '">' + sumber + '</a>' : sumber) + '</div>';
    wadah.querySelectorAll('.geser').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      i = (i + (b.classList.contains('kiri') ? -1 : 1) + foto.length) % foto.length;
      gambar();
    }));
  };
  gambar();
}

// ---------- Pencarian sekolah ----------
const inputCari = $('cari-sekolah');
const hasilCari = $('cari-hasil');
// "SMPN 5", "smp n 5", dan "SMP Negeri 5" dianggap sama.
const normal = (t) => t.toLowerCase().replace(/\b(smp|sma)\s*n(?:egeri)?(?=\s|\d|$)/g, '$1 negeri ').replace(/[^a-z0-9]+/g, ' ').trim();

function cocokkan(kueri) {
  const kata = normal(kueri).split(' ').filter(Boolean);
  if (!kata.length) return [];
  return state.sekolah.filter((s) => {
    const nama = normal(s.nama_sekolah).split(' ');
    // Angka harus sama persis agar "5" tidak menampilkan SMPN 15 atau 51.
    return kata.every((k) => nama.some((n) => (/^\d+$/.test(k) ? n === k : n.startsWith(k))));
  }).slice(0, 8);
}

function tampilkanCari() {
  const kueri = inputCari.value.trim();
  hasilCari.classList.toggle('hidden', !kueri);
  if (!kueri) return;
  const cocok = cocokkan(kueri);
  hasilCari.innerHTML = cocok.length ? cocok.map((s) => '<li><button data-id="' + s.id_sekolah + '"><b>' + esc(s.nama_sekolah) + '</b><small>' + esc(s.alamat || s.nama_kecamatan || '') + '</small></button></li>').join('')
    : '<li class="kosong">Sekolah tidak ditemukan</li>';
}

function keSekolah(id) {
  const m = state.sekolahMarker.get(id);
  if (!m) return;
  if (!$('ly-sekolah').checked) { $('ly-sekolah').checked = true; layers.sekolah.addTo(map); }
  map.setView(m.getLatLng(), 16, { animate: false });
  m.openPopup();
}

inputCari.addEventListener('input', tampilkanCari);
inputCari.addEventListener('focus', tampilkanCari);
inputCari.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hasilCari.classList.add('hidden');
  if (e.key === 'Enter') hasilCari.querySelector('button')?.click();
});
hasilCari.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  hasilCari.classList.add('hidden');
  keSekolah(Number(b.dataset.id));
});
document.addEventListener('click', (e) => { if (!e.target.closest('.cari')) hasilCari.classList.add('hidden'); });

// ---------- Rute ----------
let titikAsal = null;
let penandaAsal = null;

function siapkanRute() {
  const lama = $('rt-asal').value;
  $('rt-asal').innerHTML = '<option value="">Lokasi saya saat ini</option><option value="peta">Titik di peta</option>' +
    state.rumahSaya.map((r) => '<option value="' + titikTeks(r) + '">Rumah saya: ' + esc(r.alamat || r.kode_calon) + '</option>').join('');
  if ([...$('rt-asal').options].some((o) => o.value === lama)) $('rt-asal').value = lama;
  perbaruiRute();
}

function perbaruiRute() {
  const s = state.sekolahById.get(Number($('rt-sekolah').value));
  const pilihan = $('rt-asal').value;
  const kurang = !s || (pilihan === 'peta' && !titikAsal);
  $('rt-petunjuk').classList.toggle('hidden', pilihan !== 'peta');
  $('rt-petunjuk').textContent = titikAsal ? 'Titik awal: ' + titikAsal + '. Klik peta untuk mengubahnya.' : 'Klik peta untuk menentukan titik awal.';
  $('rt-buka').classList.toggle('mati', kurang);
  if (kurang) $('rt-buka').removeAttribute('href');
  else $('rt-buka').href = tautanRute(s, pilihan === 'peta' ? titikAsal : pilihan, $('rt-moda').value);
}

function pilihTitikAsal(latlng) {
  titikAsal = latlng.lat.toFixed(6) + ',' + latlng.lng.toFixed(6);
  if (penandaAsal) penandaAsal.setLatLng(latlng);
  else penandaAsal = L.circleMarker(latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#0f172a', fillOpacity: 1 }).bindTooltip('Titik awal').addTo(map);
  $('rt-asal').value = 'peta';
  perbaruiRute();
}
['rt-sekolah', 'rt-asal', 'rt-moda'].forEach((id) => $(id).addEventListener('change', perbaruiRute));

// ---------- Akun ----------
async function muatAkun() {
  state.pengguna = (await api('/saya')).pengguna;
  gambarMenuAkun();
  if (state.pengguna) await muatDataAkun();
}

async function muatDataAkun() {
  const [rumah, fav] = await Promise.all([api('/saya/rumah'), api('/saya/favorit')]);
  state.rumahSaya = rumah;
  state.favorit = { sekolah: new Set(fav.sekolah), rumah: new Set(fav.rumah) };
}

function gambarMenuAkun() {
  const p = state.pengguna;
  $('rk-tamu').classList.toggle('hidden', !!p);
  $('rk-isi').classList.toggle('hidden', !p);
  $('menu-akun').innerHTML = p
    ? '<span class="nama">' + esc(p.nama) + '</span>' + (p.peran === 'admin' ? '<a class="btn" href="/admin">Admin</a>' : '') + '<button class="btn" id="keluar">Keluar</button>'
    : '<a class="btn primary" href="/login?lanjut=/peta">Masuk</a>';
  $('keluar')?.addEventListener('click', async () => {
    if (!(await tanyaKeluar())) return;
    try { await kirim('POST', '/keluar'); location.reload(); } catch (err) { beriTahu(err.message); }
  });
}

const STATUS = { menunggu: ['Menunggu verifikasi', 'kuning'], disetujui: ['Disetujui', 'green'], ditolak: ['Ditolak', 'merah'] };
const kosong = (t) => '<li class="kosong">' + t + '</li>';

function gambarDaftarAkun() {
  if (!state.pengguna) return;
  $('rk-rumah').innerHTML = state.rumahSaya.map((r) => '<li class="tumpuk"><div><b>' + esc(r.kode_calon) + '</b> <span class="chip ' + STATUS[r.status][1] + '">' + STATUS[r.status][0] + '</span></div>' +
    '<div>' + esc(r.alamat) + '</div>' + (r.catatan_admin ? '<div class="error">Alasan: ' + esc(r.catatan_admin) + '</div>' : '') +
    '<div><button class="mini" data-lihat="' + r.id_rumah + '">Lihat</button> <button class="mini" data-dekat="' + r.id_rumah + '">3 sekolah terdekat</button> <button class="mini bahaya" data-hapus="' + r.id_rumah + '">Hapus</button></div></li>').join('') || kosong('Belum ada rumah.');
  const baris = (jenis, id, nama) => '<li><span class="name">' + esc(nama) + '</span><button class="mini" data-buka="' + jenis + ':' + id + '">Lihat</button><button class="mini bahaya" data-lepas="' + jenis + ':' + id + '">Hapus</button></li>';
  $('rk-fav-sekolah').innerHTML = [...state.favorit.sekolah].filter((id) => state.sekolahById.has(id))
    .map((id) => baris('sekolah', id, state.sekolahById.get(id).nama_sekolah)).join('') || kosong('Klik titik sekolah, lalu pilih "Simpan ke favorit".');
  $('rk-fav-rumah').innerHTML = [...state.favorit.rumah].filter((id) => state.rumahById.has(id))
    .map((id) => baris('rumah', id, state.rumahById.get(id).kode_calon)).join('') || kosong('Klik titik rumah, lalu pilih "Simpan ke favorit".');

  layers.saya.clearLayers();
  state.rumahSaya.forEach((r) => L.marker([r.latitude, r.longitude], { icon: ikonRumahku(), alt: 'Rumah saya', zIndexOffset: 1500 })
    .bindPopup('<div class="pop-title">Rumah saya · ' + esc(r.kode_calon) + '</div><div class="pop-sub">' + esc(r.alamat) + '<br>' + STATUS[r.status][0] + '</div>').addTo(layers.saya));
}

const ikonRumahku = () => L.divIcon({ className: '', html: '<div class="rumahku-pin">' + ikon('i-house') + '</div>', iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14] });

$('rk-isi').addEventListener('click', async (e) => {
  const d = e.target.closest('button')?.dataset;
  if (!d) return;
  const id = Number(d.lihat || d.dekat || d.hapus);
  const r = state.rumahSaya.find((x) => x.id_rumah === id);
  if (d.lihat) map.setView([r.latitude, r.longitude], 16);
  if (d.dekat) { bukaTab('terdekat'); cariTerdekat(L.latLng(r.latitude, r.longitude)); }
  if (d.hapus && await tanyaHapus('Hapus ' + r.kode_calon + '?')) {
    try {
      await kirim('DELETE', '/saya/rumah/' + id);
      await segarkan();
    } catch (err) { pesan($('rk-pesan'), err.message, 'error'); }
  }
  if (d.buka) {
    const [jenis, n] = d.buka.split(':');
    if (jenis === 'sekolah') keSekolah(Number(n));
    else {
      if (!$('ly-rumah').checked) { $('ly-rumah').checked = true; layers.rumah.addTo(map); }
      const m = state.rumahMarker.get(Number(n));
      map.setView(m.getLatLng(), 16, { animate: false });
      m.openPopup();
    }
  }
  if (d.lepas) { const [jenis, n] = d.lepas.split(':'); await ubahFavorit(jenis, Number(n)); }
});

async function segarkan() {
  await muatDataAkun();
  gambarDaftarAkun();
  siapkanRute();
}

// ---------- Favorit ----------
async function ubahFavorit(jenis, id) {
  const himpunan = state.favorit[jenis];
  const hapus = himpunan.has(id);
  try {
    await kirim(hapus ? 'DELETE' : 'PUT', '/saya/favorit/' + jenis + '/' + id);
    if (hapus) himpunan.delete(id); else himpunan.add(id);
    gambarDaftarAkun();
  } catch (err) {
    if (err.status === 401) location.href = '/login?lanjut=/peta';
    else beriTahu(err.message);
  }
}

function tombolFavorit(jenis, id) {
  const b = document.createElement('button');
  b.className = 'pop-btn ghost';
  const label = () => { b.textContent = state.favorit[jenis].has(id) ? '★ Hapus dari favorit' : '☆ Simpan ke favorit'; };
  label();
  b.addEventListener('click', async () => {
    if (!state.pengguna) { location.href = '/login?lanjut=/peta'; return; }
    b.disabled = true;
    await ubahFavorit(jenis, id);
    b.disabled = false;
    label();
  });
  return b;
}

// ---------- Tambah rumah ----------
let penandaBaru = null;

function pilihTitikRumah(latlng) {
  if (!penandaBaru) {
    penandaBaru = L.marker(latlng, { icon: ikonRumahku(), draggable: true, zIndexOffset: 2000 });
    penandaBaru.on('dragend', () => infoTitik(penandaBaru.getLatLng()));
  }
  penandaBaru.setLatLng(latlng).addTo(map);
  infoTitik(latlng);
}

async function infoTitik(latlng) {
  const el = $('rk-titik');
  const koordinat = latlng.lat.toFixed(6) + ', ' + latlng.lng.toFixed(6);
  el.textContent = koordinat;
  try {
    const k = await api('/lokasi-kecamatan?lat=' + latlng.lat.toFixed(6) + '&lon=' + latlng.lng.toFixed(6));
    el.textContent = koordinat + (k.nama_kecamatan ? ' · Kec. ' + k.nama_kecamatan : ' · di luar wilayah Kota Bandung');
  } catch { /* nama kecamatan hanya pelengkap; server tetap memeriksa titik saat disimpan */ }
}

$('rk-lokasi').addEventListener('click', () => {
  const el = $('rk-pesan');
  if (!navigator.geolocation) { pesan(el, 'Browser ini tidak mendukung lokasi. Klik peta saja.', 'error'); return; }
  pesan(el, 'Mencari lokasimu…');
  navigator.geolocation.getCurrentPosition((p) => {
    const latlng = L.latLng(p.coords.latitude, p.coords.longitude);
    pilihTitikRumah(latlng);
    map.setView(latlng, 17);
    pesan(el, 'Akurasi sekitar ' + fmt(Math.round(p.coords.accuracy)) + ' m. Geser titiknya kalau kurang pas, lalu isi alamat.');
  }, (err) => pesan(el, err.code === 1 ? 'Izin lokasi ditolak. Izinkan di browser, atau klik peta.' : 'Lokasi tidak ditemukan. Klik peta saja.', 'error'),
  { enableHighAccuracy: true, timeout: 15000 });
});

$('rk-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const el = $('rk-pesan');
  if (!penandaBaru || !map.hasLayer(penandaBaru)) { pesan(el, 'Pilih titik rumah di peta terlebih dahulu.', 'error'); return; }
  const tombol = e.target.querySelector('.btn.primary');
  const { lat, lng } = penandaBaru.getLatLng();
  tombol.disabled = true;
  try {
    const r = await kirim('POST', '/saya/rumah', { latitude: lat, longitude: lng, alamat: $('rk-alamat').value });
    map.removeLayer(penandaBaru);
    e.target.reset();
    $('rk-titik').textContent = 'Belum ada titik dipilih';
    pesan(el, r.kode_calon + ' tersimpan dan menunggu verifikasi admin.', 'ok');
    await segarkan();
  } catch (err) {
    pesan(el, err.message, 'error');
  } finally {
    tombol.disabled = false;
  }
});
