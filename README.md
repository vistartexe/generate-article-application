# SEO & GEO Automation Studio

MVP aplikasi lokal untuk membuat artikel dengan Gemini, melakukan pemeriksaan SEO/GEO dasar, dan menyimpan draft ke WordPress.

## Persyaratan

- Node.js 22.13 atau lebih baru
- Gemini API key
- Optional: WordPress Application Password

## Menjalankan secara lokal

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd start
```

Buka `http://localhost:3000`.

Isi `GEMINI_API_KEY`, `ADMIN_EMAIL`, dan `ADMIN_PASSWORD` di `.env` sebelum menjalankan aplikasi.

## Catatan keamanan

- Jangan commit `.env`.
- Jangan commit `data/` atau `node_modules/`.
- Gunakan Application Password WordPress, bukan password login utama.