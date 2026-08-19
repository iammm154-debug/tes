# Tes Kraepelin — Panduan Deploy (untuk Pemula)

Ikuti urutan ini dari atas ke bawah. Semua langkah dilakukan lewat browser, tidak perlu install apa pun di komputer.

## Bagian 1 — Buat tempat penyimpanan data (Supabase)

1. Buka **supabase.com** → klik **Start your project** → daftar/login (bisa pakai akun GitHub atau Google).
2. Klik **New Project**. Isi nama project (bebas, misal `hrd-kraepelin`), buat password database (simpan, tidak perlu dihafal), pilih region terdekat (misal Singapore), lalu klik **Create new project**. Tunggu 1-2 menit sampai selesai setup.
3. Di menu kiri, klik **SQL Editor** → **New query**.
4. Buka file **`supabase-setup.sql`** yang ada di folder ini, copy semua isinya, paste ke SQL Editor, lalu klik **Run**. Ini akan membuat dua tabel: `kraepelin_config` dan `kraepelin_results`.
5. Di menu kiri, klik **Settings** (ikon gear) → **API**. Catat dua hal ini, nanti dipakai di Bagian 3:
   - **Project URL** (bentuknya `https://xxxxx.supabase.co`)
   - **anon public** key (deretan huruf/angka panjang)

## Bagian 2 — Upload kode ke GitHub

1. Buka **github.com** → daftar/login (gratis).
2. Klik tombol **+** di kanan atas → **New repository**. Beri nama misal `tes-kraepelin`, biarkan **Public** atau **Private** (bebas), klik **Create repository**.
3. Di halaman repo yang baru dibuat, klik **uploading an existing file** (atau **Add file > Upload files**).
4. Buka folder project ini di komputer kamu, **seret/drag semua file dan folder** (`package.json`, `vite.config.js`, `index.html`, folder `src`, dll — **kecuali** folder `node_modules` kalau ada) ke halaman upload GitHub tadi.
5. Scroll ke bawah, klik **Commit changes**.

## Bagian 3 — Hosting gratis (Vercel)

1. Buka **vercel.com** → **Sign Up** → pilih **Continue with GitHub** (paling gampang, langsung nyambung).
2. Setelah masuk, klik **Add New...** → **Project**.
3. Cari dan pilih repo `tes-kraepelin` yang tadi kamu buat → klik **Import**.
4. Vercel biasanya otomatis mengenali ini project Vite. Sebelum klik Deploy, buka bagian **Environment Variables**, tambahkan dua baris:
   - Name: `VITE_SUPABASE_URL` → Value: (Project URL dari Supabase tadi)
   - Name: `VITE_SUPABASE_ANON_KEY` → Value: (anon public key dari Supabase tadi)
5. Klik **Deploy**. Tunggu 1-2 menit.
6. Setelah selesai, Vercel kasih link seperti `https://tes-kraepelin.vercel.app` — **ini link yang kamu bagikan** ke kandidat maupun HRD.

## Bagian 4 — Coba & sesuaikan

- Buka link Vercel tadi → klik **Saya Kandidat**, coba kerjakan → lalu klik **Saya HRD**, masukkan PIN `1234`, cek hasilnya muncul.
- Mau ganti PIN HRD? Edit baris `const HRD_PIN = "1234";` di file `src/App.jsx` di GitHub (klik file → ikon pensil → edit → Commit changes). Vercel otomatis re-deploy setiap kali kamu commit perubahan di GitHub.
- Mau ubah jumlah kolom/baris/waktu tes? Tidak perlu edit kode — cukup lewat tombol **gear (Settings)** di dashboard HRD setelah web sudah jalan.

## Catatan keamanan

- PIN HRD di app ini cuma gerbang sederhana, bukan sistem login penuh — cukup untuk internal tim kecil, tapi jangan dipakai untuk data yang sangat sensitif.
- Data hasil tes bisa dibaca/ditulis siapa pun yang tahu link & kunci Supabase (anon key) — karena disederhanakan untuk pemula. Kalau nanti butuh lebih aman (misal ada beberapa HRD dengan login masing-masing), kabari saya, saya bantu tambahkan sistem login yang lebih kuat.
