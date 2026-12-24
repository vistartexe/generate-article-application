# MVP Workflow SEO + GEO untuk n8n

Workflow ini membuat satu artikel dan turunan konten sosmed, lalu menyimpannya sebagai **draft** di WordPress.

## Yang dilakukan workflow

1. Mengambil brief contoh.
2. Meminta model AI menghasilkan artikel, meta, FAQ, dan konten sosmed dalam JSON.
3. Memvalidasi field yang diwajibkan.
4. Membuat post WordPress dengan status `draft`.
5. Menyiapkan ringkasan untuk review manusia.

Workflow sengaja tidak mengubah draft menjadi published.

## Instalasi

1. Instal dan jalankan n8n.
2. Aktifkan credential `OpenAI API`.
3. Aktifkan credential `Header Auth` untuk WordPress.
4. Impor `seo-geo-mvp-workflow.json`.
5. Konfigurasi environment n8n:

```env
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
WORDPRESS_URL=https://example.com
```

## Credential WordPress

Gunakan WordPress Application Password:

- Header name: `Authorization`
- Header value: `Basic <base64(username:application-password)>`

Ganti nilai credential ID dan nama credential pada node:

- `Generate Article and Social Content`
- `Create WordPress Draft`

## Jalankan

1. Buka workflow di n8n.
2. Ubah brief pada node `Sample Content Brief`.
3. Klik `Execute Workflow`.
4. Periksa draft di WordPress.
5. Jalankan faktual check, edit, dan publish manual.

## Quality gate

Sebelum publish, wajib memeriksa:

- angka dan klaim;
- sumber;
- duplikasi;
- meta title dan description;
- heading;
- FAQ;
- pengalaman/data brand yang perlu ditambahkan;
- status dan preview WordPress.

## Langkah berikutnya

- Ganti brief statis dengan Google Sheets atau Airtable.
- Tambahkan notifikasi Telegram, Slack, atau email.
- Tambahkan node approval.
- Tambahkan status dan antrean review di database.
- Tambahkan jadwal mingguan setelah proses human review stabil.
