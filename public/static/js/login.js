// Halaman masuk dan daftar.
'use strict';

let daftar = false;

// Tombol mata: tampilkan atau sembunyikan kata sandi yang sedang diketik.
function lihatSandi(tampil) {
  const label = tampil ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi';
  $('sandi').type = tampil ? 'text' : 'password';
  $('mata').innerHTML = ikon(tampil ? 'i-mata-tutup' : 'i-mata');
  $('mata').title = label;
  $('mata').setAttribute('aria-label', label);
}
$('mata').addEventListener('click', () => { lihatSandi($('sandi').type === 'password'); $('sandi').focus(); });

function gantiMode(modeDaftar) {
  daftar = modeDaftar;
  $('judul').textContent = $('kirim').textContent = daftar ? 'Daftar' : 'Masuk';
  $('tanya').textContent = daftar ? 'Sudah punya akun?' : 'Belum punya akun?';
  $('tukar').textContent = daftar ? 'Masuk' : 'Daftar';
  $('f-nama').classList.toggle('hidden', !daftar);
  $('nama').required = daftar;
  $('sandi').minLength = daftar ? 8 : 0;
  $('sandi').autocomplete = daftar ? 'new-password' : 'current-password';
  lihatSandi(false);
  pesan($('pesan'), '');
}
$('tukar').addEventListener('click', () => gantiMode(!daftar));

$('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('kirim').disabled = true;
  lihatSandi(false);   // kembali tersembunyi sebelum dikirim, supaya tidak disimpan browser sebagai teks biasa
  try {
    if (daftar) {
      await kirim('POST', '/daftar', { nama: $('nama').value, email: $('email').value, sandi: $('sandi').value });
      gantiMode(false);
      $('sandi').value = '';
      $('sandi').focus();
      pesan($('pesan'), 'Akun berhasil dibuat. Silakan masuk dengan kata sandimu.', 'ok');
      $('kirim').disabled = false;
      return;
    }
    const p = await kirim('POST', '/masuk', { email: $('email').value, sandi: $('sandi').value });
    location.href = e.target.dataset.lanjut || (p.peran === 'admin' ? '/admin' : '/peta');
  } catch (err) {
    pesan($('pesan'), err.message, 'error');
    $('kirim').disabled = false;
  }
});
