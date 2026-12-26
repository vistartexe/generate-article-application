const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

// Mengembalikan teks JSON hasil Gemini. API key hanya dibaca di backend.
async function generateArticle({ keyword, audience, location, siteUrl }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY belum diisi di file .env');
    err.status = 400;
    throw err;
  }

  const prompt = `Tulis artikel SEO dan GEO dalam Bahasa Indonesia untuk keyword utama: "${keyword}".
Audiens: ${audience || 'pemilik bisnis dan pemasar'}. Lokasi: ${location || 'Indonesia'}.
Aturan:
- Panjang artikel utama minimal 700 kata (di luar FAQ).
- Keyword fokus "${keyword}" wajib ada di: title, awal meta_title (maks 60 karakter), meta_description, slug (huruf kecil, pisahkan dengan tanda hubung), kalimat pertama paragraf pertama, dan minimal satu heading <h2>.
- Kepadatan keyword wajar (sekitar 0.5-2%). Jangan menjejalkan keyword.
- meta_description harus mendekati 150 karakter dan selalu berupa kalimat lengkap; target ideal tepat 150 karakter, maksimum 155 karakter, tanpa titik tiga, ellipsis, atau kalimat yang dipotong.
- Sebelum mengembalikan meta_description, hitung jumlah karakter dan pastikan teks berakhir pada akhir kata atau tanda baca, bukan di tengah kata.
- Tulis seperti manusia: langsung ke inti, kalimat aktif dengan pelaku yang jelas, spesifik, dan panjang kalimat bervariasi.
- Jangan memakai tanda hubung panjang (—) sama sekali. Gunakan titik, koma, atau tanda kurung.
- Dilarang memakai kata klise: "di era digital", "tidak dapat dipungkiri", "penting untuk dicatat", "dalam dunia yang terus berkembang", "berperan krusial", "memainkan peran penting", delve, tapestry, pivotal, crucial, landscape, foster, testament, enhance, showcase.
- Dilarang memakai pola "bukan X, melainkan Y" kecuali kontras itu memang inti argumen. Dilarang "tidak hanya X, tetapi juga Y" sebagai hiasan.
- Dilarang kata sambung berantai seperti "selain itu", "oleh karena itu", "namun demikian", "pada dasarnya", "dengan demikian".
- Jangan memakai daftar tiga secara refleks. Gunakan jumlah item yang memang ada.
- Jangan menutup dengan paragraf ringkasan ("Kesimpulannya", "Secara keseluruhan"). Berhenti pada poin terakhir yang nyata.
- Jangan menambahkan fakta, contoh, atau pengalaman yang tidak diberikan. Jangan memakai frasa samar seperti "studi menunjukkan" atau "para ahli berpendapat".
- Jawaban langsung (answer-first) di paragraf pembuka.
- Minimal 2 link internal ke domain website ${siteUrl || '(domain website)'} (beranda atau halaman umum di domain yang sama). Jangan membuat URL artikel yang spesifik jika tidak yakin.
- Minimal 2 link keluar ke sumber resmi atau terpercaya (misalnya beranda lembaga pemerintah atau organisasi terkait). Hanya tulis domain beranda, jangan mengarang URL halaman dalam.
- Gunakan heading H2/H3 yang jelas dan FAQ 3 pertanyaan.
- Jangan menyertakan tag <h1> atau teks placeholder.
- Jangan mengarang statistik, angka, atau sumber. Jika tidak yakin, tulis tanpa angka.
Kembalikan HANYA JSON valid dengan kunci:
{"title":"","meta_title":"","meta_description":"","slug":"","content_html":"","faq":[{"q":"","a":""}]}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.6 },
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Gemini HTTP ${res.status}: ${body.slice(0, 300)}`);
    err.status = res.status === 429 ? 429 : 502;
    throw err;
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    const err = new Error('Respons Gemini kosong');
    err.status = 502;
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    const err = new Error('Respons Gemini bukan JSON valid');
    err.status = 502;
    throw err;
  }
  return parsed;
}

module.exports = { generateArticle };
