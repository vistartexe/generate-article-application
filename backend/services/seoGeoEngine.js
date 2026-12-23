// Pemeriksaan heuristik sederhana. Skor ini bukan jaminan ranking atau tampil di jawaban AI.
function checkArticle(article, keyword) {
  const checks = [];
  const html = article.content_html || '';
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const kw = String(keyword).toLowerCase();
  const first100 = text.slice(0, 500).toLowerCase();

  const add = (name, pass, weight, note) => checks.push({ name, pass, weight, note });

  add('Meta title ≤ 60 karakter', (article.meta_title || '').length > 0 && article.meta_title.length <= 60, 10, 'Meta title');
  add('Meta description 50–155 karakter', (article.meta_description || '').length >= 50 && article.meta_description.length <= 155, 10, 'Meta description');
  add('Keyword ada di judul', (article.title || '').toLowerCase().includes(kw), 10, 'Judul');
  add('Keyword ada di paragraf pembuka', first100.includes(kw), 10, 'Answer-first');
  add('Ada heading H2', /<h2[\s>]/i.test(html), 10, 'Struktur');
  add('Panjang konten ≥ 600 kata', text.split(' ').length >= 600, 10, 'Kedalaman');
  add('Slug tidak kosong dan lowercase', /^[a-z0-9-]+$/.test(article.slug || ''), 5, 'Slug');
  add('Ada FAQ', Array.isArray(article.faq) && article.faq.length >= 3, 15, 'GEO: FAQ');
  add('Ada entitas/konteks lokal (Indonesia)', /indonesia|jakarta|lokal/i.test(text), 10, 'GEO: konteks');
  add('Tidak ada placeholder', !/lorem|ipsum|\[insert|TODO/i.test(text), 10, 'Kualitas');

  const total = checks.reduce((s, c) => s + c.weight, 0);
  const got = checks.filter(c => c.pass).reduce((s, c) => s + c.weight, 0);
  const score = Math.round((got / total) * 100);
  const seoKeys = ['Meta title', 'Meta description', 'Keyword ada di judul', 'Keyword ada di paragraf pembuka', 'Ada heading H2', 'Slug'];
  const geoKeys = ['Answer-first', 'Ada FAQ', 'Ada entitas', 'Panjang konten'];
  const pct = keys => {
    const picked = checks.filter(c => keys.some(k => c.name.startsWith(k) || c.note.startsWith(k)));
    const w = picked.reduce((s, c) => s + c.weight, 0);
    return w ? Math.round((picked.filter(c => c.pass).reduce((s, c) => s + c.weight, 0) / w) * 100) : 0;
  };

  return {
    score,
    seoScore: pct(seoKeys),
    geoScore: pct(geoKeys),
    checks,
    wordCount: text.split(' ').length,
  };
}

module.exports = { checkArticle };
