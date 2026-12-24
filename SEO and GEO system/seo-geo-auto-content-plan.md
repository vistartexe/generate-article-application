# Rencana Sistem Auto Content: SEO + GEO, Website & Sosmed

Dokumen ini adalah checklist kerja. Centang setiap item (`- [x]`) saat sudah selesai.

---

## 1. Konsep Dasar

- **SEO (Search Engine Optimization):** membuat website muncul tinggi di hasil pencarian Google/Bing. Fokusnya keyword, struktur halaman, kecepatan situs, dan backlink.
- **GEO (Generative Engine Optimization):** membuat konten dikutip atau disebut di jawaban AI seperti ChatGPT, Perplexity, Google AI Overviews, Gemini, atau Claude. Istilah ini berasal dari riset akademik tahun 2023. Kadang disebut juga AEO (Answer Engine Optimization).

**Bedanya:** SEO memperebutkan posisi link di daftar hasil. GEO memperebutkan posisi sebagai **sumber jawaban**.

Konten yang cocok untuk keduanya biasanya:
- Menjawab pertanyaan secara langsung di paragraf awal
- Memakai heading berbentuk pertanyaan
- Punya bagian FAQ
- Mencantumkan data dengan sumber yang jelas
- Konsisten menyebut nama brand dan penulis

**Auto-generate & auto-post** adalah pipeline otomatis:
riset topik → draft oleh AI → cek SEO/GEO → review manusia → publish ke website → turunan untuk sosmed → ukur hasil → kembali ke riset.

Ada dua output dari satu dapur:
- **Artikel panjang** untuk website (yang dicari orang)
- **Potongan konten** untuk sosmed (untuk distribusi)

---

## 2. Workflow

```
[1] Riset topik & keyword
      ↓
[2] Generate brief otomatis
      ↓
[3] Draft artikel oleh AI
      ↓
[4] Cek SEO & GEO otomatis (meta, schema, FAQ, struktur)
      ↓
[5] Review & fact-check manusia   ← gerbang wajib
      ↓
[6] Publish ke website
      ↓
[7] Repurpose jadi caption, thread, script video
      ↓
[8] Jadwal & posting otomatis
      ↓
[9] Tracking: Search Console, GA4, pemantauan sitasi AI
      ↓
     kembali ke [1]
```

---

## 3. Tools yang Dipakai

| Fungsi | Pilihan tool |
|---|---|
| Riset keyword | Google Search Console (gratis), Google Trends, Ahrefs / Semrush / Ubersuggest (berbayar) |
| Pantau visibilitas di AI (GEO) | Profound, Otterly.AI, Peec AI, atau Ahrefs Brand Radar |
| Penulis AI | API Claude, GPT, atau Gemini |
| Orkestrasi otomatis | n8n (paling fleksibel, bisa self-host), Make, Zapier, atau script Python + cron |
| CMS website | WordPress (REST API) + Rank Math/Yoast, atau Webflow/Ghost |
| Gambar | Canva API atau generator gambar AI |
| Jadwal sosmed | Buffer, Metricool, Publer, atau langsung API Meta, TikTok, LinkedIn, X |
| Kalender & database konten | Google Sheets, Airtable, Notion |
| Analitik | GA4, Google Search Console, Bing Webmaster Tools |

> Catatan: harga dan fitur tool sering berubah. Cek langsung sebelum memilih.

---

## 4. Brief: Yang Harus Dilakukan

### Fase 0: Fondasi (minggu 1)

- [ ] 1. Tentukan niche, target audiens, dan 3–5 pilar konten.
- [ ] 2. Buat brand guideline: tone, larangan, daftar produk/layanan, dan data valid. Ini mencegah AI mengarang.
- [ ] 3. Pasang Google Search Console, GA4, dan Bing Webmaster Tools, lalu verifikasi website.
- [ ] 4. Cek `robots.txt`. Putuskan apakah bot AI (GPTBot, ClaudeBot, PerplexityBot) diizinkan, karena ini memengaruhi peluang disitir AI.
- [ ] 5. Pasang schema markup (Article, FAQ, Organization) dan pastikan kecepatan halaman layak.
- [ ] 6. Daftarkan akun developer/API untuk platform sosmed yang dipakai. Biasanya butuh akun bisnis dan proses review.

### Fase 1: Bangun pipeline (minggu 2–3)

- [ ] 7. Buat kalender konten di Sheets/Airtable dengan kolom: topik, keyword, search intent, status, platform, tanggal.
- [ ] 8. Siapkan template brief untuk AI (lihat bagian 5).
- [ ] 9. Di n8n/Make, buat alur: jadwal → ambil topik dari kalender → generate draft → simpan ke CMS **sebagai draft** (bukan langsung terbit) → kirim notifikasi.
- [ ] 10. Dari artikel yang sama, generate turunan sosmed: thread, caption IG/LinkedIn, script short video.
- [ ] 11. Otomatiskan meta title, meta description, slug, alt text, FAQ, dan schema.

### Fase 2: Quality gate (wajib, berjalan terus)

- [ ] 12. Cek fakta dan angka. Setiap klaim harus punya sumber.
- [ ] 13. Cek duplikasi dan kedalaman konten. Jangan menerbitkan ratusan artikel tipis yang mirip.
- [ ] 14. Lakukan review manusia sebelum publish. Untuk sosmed, boleh semi-otomatis dengan tombol approve.
- [ ] 15. Tambahkan pengalaman nyata, data internal, atau foto asli. Ini sinyal kepercayaan (E-E-A-T) yang tidak bisa dihasilkan AI sendirian.

### Fase 3: Launch kecil & iterasi

- [ ] 16. Mulai dari 2–4 artikel per minggu. Pantau 4–8 minggu sebelum menambah volume.
- [ ] 17. Ukur impresi, klik, dan posisi keyword di Search Console; sitasi di tool GEO; serta engagement sosmed.
- [ ] 18. Setiap bulan, perbarui (refresh) konten yang performanya turun.
- [ ] 19. Setiap minggu, evaluasi topik dan prompt. Perkuat yang berhasil, ubah yang gagal.

---

## 5. Template Brief untuk AI

```
Topik:
Keyword utama:
Search intent: (informasi / komersial / transaksional)
Pembaca:
Tujuan artikel:
Jawaban langsung (ringkas, di paragraf pertama):
Heading H2/H3 wajib:
FAQ (3–5 pertanyaan):
Data & sumber yang boleh dipakai:
Larangan: (klaim tanpa sumber, gaya clickbait, dll.)
CTA:
Panjang target:
Output: artikel + meta title (≤60 karakter) + meta description (≤155 karakter)
        + 5 caption sosmed + 1 thread
```

---

## 6. Hal yang Perlu Diwaspadai

- **Penalti Google:** konten yang diproduksi massal tanpa nilai tambah bisa kena kebijakan spam Google (scaled content abuse). Yang dinilai adalah kualitas dan kegunaan konten, bukan apakah AI dipakai.
- **Halusinasi:** AI sering mengarang angka dan sumber. Fact-check wajib.
- **Batasan platform:** API sosmed punya aturan, kuota, dan biaya yang sering berubah. Beberapa butuh review sebelum bisa posting publik.
- **Auto-post tanpa review** bisa merusak brand. Mulai dengan mode approval.

---

## 7. Langkah Berikutnya (Opsional)

- [ ] Buat blueprint workflow n8n
- [ ] Buat skrip Python untuk generate lalu posting ke WordPress
- [ ] Buat template kalender konten di Sheets
- [ ] Tentukan niche bisnis dan level teknis (teknis atau no-code) agar langkah di atas bisa disesuaikan
