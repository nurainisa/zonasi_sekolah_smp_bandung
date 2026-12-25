// Halaman masuk dan daftar.
'use strict';

let daftar = false;

$('tukar').addEventListener('click', () => {
  daftar = !daftar;
  $('judul').textContent = $('kirim').textContent = daftar ? 'Daftar' : 'Masuk';
  $('tanya').textContent = daftar ? 'Sudah punya akun?' : 'Belum punya akun?';
  $('tukar').textContent = daftar ? 'Masuk' : 'Daftar';
  $('f-nama').classList.toggle('hidden', !daftar);
  $('nama').required = daftar;
  $('sandi').minLength = daftar ? 8 : 0;
  $('sandi').autocomplete = daftar ? 'new-password' : 'current-password';
  pesan($('pesan'), '');
});

$('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('kirim').disabled = true;
  try {
    const p = await kirim('POST', daftar ? '/daftar' : '/masuk', { nama: $('nama').value, email: $('email').value, sandi: $('sandi').value });
    location.href = e.target.dataset.lanjut || (p.peran === 'admin' ? '/admin' : '/peta');
  } catch (err) {
    pesan($('pesan'), err.message, 'error');
    $('kirim').disabled = false;
  }
});
