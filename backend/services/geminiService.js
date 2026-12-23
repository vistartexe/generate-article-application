const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

// Mengembalikan teks JSON hasil Gemini. API key hanya dibaca di backend.
async function generateArticle({ keyword, audience, location }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY belum diisi di file .env');
    err.status = 400;
    throw err;
  }

  const prompt = `Tulis artikel SEO dan GEO dalam Bahasa Indonesia untuk keyword utama: "${keyword}".
Audiens: ${audience || 'pemilik bisnis dan pemasar'}. Lokasi: ${location || 'Indonesia'}.
Aturan:
- Jangan mengarang statistik, angka, atau sumber. Jika tidak yakin, tulis tanpa angka.
- Jawaban langsung (answer-first) di paragraf pembuka.
- Gunakan heading H2/H3 yang jelas dan FAQ 3 pertanyaan.
- Meta title maksimal 60 karakter, meta description maksimal 155 karakter.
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
