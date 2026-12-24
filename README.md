# Family Finance

Aplikasi pencatatan keuangan keluarga berbasis React + Vite, mobile-first, siap deploy ke GitHub Pages.

## Fitur versi awal
- Pemasukan dan pengeluaran
- Anggota/penerima manfaat (Ayah, Ibu, Anak 1, Anak 2, Keluarga)
- Kategori dan catatan transaksi
- Laporan bulanan per anggota dan kategori
- Anggaran kategori per bulan
- Target tabungan
- Catatan utang/piutang sederhana
- Foto struk + OCR di browser (Tesseract.js); nominal hasil OCR harus diperiksa sebelum disimpan
- PIN lokal perangkat
- Ekspor/impor backup JSON

## Jalankan lokal
1. Install Node.js 20 atau lebih baru.
2. `npm install`
3. `npm run dev`

## Deploy gratis ke GitHub Pages
1. Buat repository GitHub bernama `family-finance`.
2. Upload seluruh isi folder ini ke branch `main`.
3. Buka Settings > Pages.
4. Pada Build and deployment, pilih **GitHub Actions**.
5. Workflow `.github/workflows/deploy.yml` akan build dan deploy otomatis.
6. URL: `https://USERNAME.github.io/family-finance/`.

Jika nama repository berbeda, sesuaikan `base` di `vite.config.js`.

## Penting: batas versi awal
Data versi ini disimpan di browser/perangkat masing-masing (localStorage). Jadi belum tersinkron otomatis antar HP. PIN juga hanya mengunci perangkat lokal, bukan autentikasi online. Jangan memasukkan data sangat sensitif sebelum backend bersama dikonfigurasi.

Untuk penggunaan multi-perangkat, tahap berikutnya adalah menghubungkan Supabase (database + autentikasi + Row Level Security + storage privat). Jangan membuat tabel dengan akses publik terbuka. Shared PIN keluarga harus diverifikasi di backend, bukan hanya di JavaScript frontend.

## OCR
OCR berjalan di browser dan memerlukan koneksi internet awal untuk mengambil model bahasa Tesseract. Versi ini mencoba membaca nominal total dari teks struk; pengguna wajib memeriksa dan mengedit nominal secara manual sebelum menekan Simpan.
