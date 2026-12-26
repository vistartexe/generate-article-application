// Pemeriksaan heuristik sederhana. Skor ini bukan jaminan ranking atau tampil di jawaban AI.
function checkArticle(article, keyword) {
  const checks = [];
  const html = article.content_html || '';
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const kw = String(keyword).toLowerCase();
  const first100 = text.slice(0, 500).toLowerCase();
  const mdesc = article.meta_description || '';
  const mtitle = article.meta_title || '';
  const slug = article.slug || '';
  const wordCount = text.split(' ').filter(Boolean).length;
  const occurrences = text.toLowerCase().split(kw).length - 1;
  const density = wordCount ? (occurrences * kw.split(' ').length) / wordCount : 0;
  const links = [...html.matchAll(/<a\s[^>]*href=["']([^"']+)["']/gi)].map(m => m[1]);
  const isExternal = h => /^https?:\/\//i.test(h) && !(article.site_host && h.includes(article.site_host));
  const internal = links.filter(h => !isExternal(h));
  const external = links.filter(isExternal);
  const kwRegex = new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

  const add = (name, pass, weight, note) => checks.push({ name, pass, weight, note });

  add('Meta title ≤ 60 karakter', mtitle.length > 0 && mtitle.length <= 60, 10, 'Meta title');
  add('Meta description 50–155 karakter', mdesc.length >= 50 && mdesc.length <= 155, 10, 'Meta description');
  add('Meta description lengkap tanpa ellipsis', mdesc.length > 0 && !/(\.{3,}|…)/.test(mdesc), 5, 'Meta description');
  add('Keyword ada di judul', (article.title || '').toLowerCase().includes(kw), 10, 'Judul');
  add('Keyword ada di paragraf pembuka', first100.includes(kw), 10, 'Answer-first');
  add('Ada heading H2', /<h2[\s>]/i.test(html), 10, 'Struktur');
  add('Panjang konten ≥ 600 kata', wordCount >= 600, 10, 'Kedalaman');
  add('Slug tidak kosong dan lowercase', /^[a-z0-9-]+$/.test(slug), 5, 'Slug');
  add('Ada FAQ', Array.isArray(article.faq) && article.faq.length >= 3, 15, 'GEO: FAQ');
  add('Ada entitas/konteks lokal (Indonesia)', /indonesia|jakarta|lokal/i.test(text), 10, 'GEO: konteks');
  add('Tidak ada placeholder', !/lorem|ipsum|\[insert|TODO/i.test(text), 10, 'Kualitas');
  add('Keyword ada di meta description', mdesc.toLowerCase().includes(kw), 5, 'Meta description');
  add('Keyword ada di slug', slug.includes(kw.replace(/\s+/g, '-')), 5, 'Slug');
  add('Keyword ada di subheading (H2/H3)', [...html.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi)].some(m => kwRegex.test(m[1])), 5, 'Struktur');
  add('Kepadatan keyword 0.5–2%', density >= 0.005 && density <= 0.02, 5, 'Kepadatan');
  add('Ada link internal (≥ 2)', internal.length >= 2, 5, 'Link internal');
  add('Ada link keluar (≥ 2)', external.length >= 2, 5, 'Link keluar');
  add('Ada gambar', /<img\s/i.test(html), 5, 'Gambar');

  const total = checks.reduce((s, c) => s + c.weight, 0);
  const got = checks.filter(c => c.pass).reduce((s, c) => s + c.weight, 0);
  const score = Math.round((got / total) * 100);
  const seoKeys = ['Meta title', 'Meta description', 'Keyword ada di judul', 'Keyword ada di paragraf pembuka', 'Ada heading H2', 'Slug', 'Keyword ada di slug', 'Keyword ada di subheading', 'Keyword ada di meta', 'Kepadatan'];
  const geoKeys = ['Answer-first', 'Ada FAQ', 'Ada entitas', 'Panjang konten', 'Ada link', 'Ada gambar'];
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
    wordCount,
  };
}

module.exports = { checkArticle };