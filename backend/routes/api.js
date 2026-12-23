const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { generateArticle } = require('../services/geminiService');
const { testConnection, createDraft, syncYoast } = require('../services/wordpressService');
const { checkArticle } = require('../services/seoGeoEngine');
const { createAuthCookie, clearAuthCookie, readUserId } = require('../authCookie');

const router = express.Router();

function requireAuth(req, res, next) {
  if (readUserId(req)) return next();
  return res.status(401).json({ error: 'Belum login' });
}

function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  };
}

router.post('/auth/login', handle(async (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || ''));
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) {
    return res.status(401).json({ error: 'Email atau password salah' });
  }
  res.setHeader('Set-Cookie', createAuthCookie(user.id));
  res.json({ ok: true });
}));

router.post('/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', clearAuthCookie());
  res.json({ ok: true });
});

router.get('/auth/me', (req, res) => {
  const userId = readUserId(req);
  if (!userId) return res.status(401).json({ error: 'Belum login' });
  const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(userId);
  res.json(user);
});

router.get('/dashboard', requireAuth, handle(async (req, res) => {
  const count = sql => db.prepare(sql).get().n;
  res.json({
    websites: count('SELECT COUNT(*) n FROM websites'),
    articles: count('SELECT COUNT(*) n FROM articles'),
    drafts: count("SELECT COUNT(*) n FROM articles WHERE status = 'draft_wp'"),
    failed: count("SELECT COUNT(*) n FROM articles WHERE status = 'failed'"),
  });
}));

router.get('/websites', requireAuth, handle(async (req, res) => {
  const rows = db.prepare('SELECT id, name, url, username, last_status, created_at FROM websites ORDER BY id DESC').all();
  res.json(rows);
}));

router.post('/websites', requireAuth, handle(async (req, res) => {
  const { name, url, username, app_password } = req.body || {};
  if (!name || !url || !username || !app_password) {
    return res.status(400).json({ error: 'name, url, username, app_password wajib diisi' });
  }
  if (!/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: 'URL harus diawali http:// atau https://' });
  }
  const info = db.prepare('INSERT INTO websites (name, url, username, app_password) VALUES (?, ?, ?, ?)')
    .run(name, url, username, app_password);
  res.status(201).json({ id: info.lastInsertRowid });
}));

router.post('/websites/:id/test', requireAuth, handle(async (req, res) => {
  const site = db.prepare('SELECT * FROM websites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Website tidak ditemukan' });
  const result = await testConnection(site);
  db.prepare('UPDATE websites SET last_status = ? WHERE id = ?')
    .run(result.ok ? 'connected' : 'failed', site.id);
  res.json(result);
}));

router.delete('/websites/:id', requireAuth, handle(async (req, res) => {
  db.prepare('DELETE FROM websites WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

router.post('/articles/generate', requireAuth, handle(async (req, res) => {
  const { keyword, audience, location, website_id } = req.body || {};
  if (!keyword || !String(keyword).trim()) {
    return res.status(400).json({ error: 'Keyword wajib diisi' });
  }
  const kw = String(keyword).trim();
  const site = website_id ? db.prepare('SELECT * FROM websites WHERE id = ?').get(website_id) : null;
  let siteHost = '';
  try { if (site) siteHost = new URL(site.url).host; } catch { /* URL tidak valid */ }
  const ai = await generateArticle({ keyword: kw, audience, location, siteUrl: site?.url });
  const article = {
    title: ai.title || kw,
    meta_title: ai.meta_title || '',
    meta_description: ai.meta_description || '',
    slug: ai.slug || kw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    content_html: ai.content_html || '',
    faq: Array.isArray(ai.faq) ? ai.faq : [],
  };
  if (!article.content_html) {
    return res.status(502).json({ error: 'Gemini tidak mengembalikan content_html' });
  }
  const report = checkArticle({ ...article, site_host: siteHost }, kw);
  const faqHtml = article.faq.map(f => `<h3>${escapeHtml(f.q)}</h3><p>${escapeHtml(f.a)}</p>`).join('');
  article.content_html += faqHtml ? `\n<h2>FAQ</h2>\n${faqHtml}` : '';

  const info = db.prepare(`INSERT INTO articles
    (website_id, keyword, title, meta_title, meta_description, slug, content_html, seo_score, geo_score, seo_report, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'generated')`)
    .run(website_id || null, kw, article.title, article.meta_title, article.meta_description,
      article.slug, article.content_html, report.seoScore, report.geoScore, JSON.stringify(report));
  res.status(201).json(getArticle(info.lastInsertRowid));
}));

router.get('/articles', requireAuth, handle(async (req, res) => {
  const rows = db.prepare('SELECT id, keyword, title, seo_score, geo_score, status, wp_link, created_at FROM articles ORDER BY id DESC LIMIT 100').all();
  res.json(rows);
}));

router.get('/articles/:id', requireAuth, handle(async (req, res) => {
  const row = getArticle(req.params.id);
  if (!row) return res.status(404).json({ error: 'Artikel tidak ditemukan' });
  res.json(row);
}));

router.put('/articles/:id', requireAuth, handle(async (req, res) => {
  const row = getArticle(req.params.id);
  if (!row) return res.status(404).json({ error: 'Artikel tidak ditemukan' });
  const b = req.body || {};
  const next = {
    title: b.title ?? row.title,
    meta_title: b.meta_title ?? row.meta_title,
    meta_description: b.meta_description ?? row.meta_description,
    slug: b.slug ?? row.slug,
    content_html: b.content_html ?? row.content_html,
    faq: [],
  };
  const report = checkArticle(next, row.keyword);
  db.prepare(`UPDATE articles SET title=?, meta_title=?, meta_description=?, slug=?, content_html=?,
    seo_score=?, geo_score=?, seo_report=?, status='generated', updated_at=datetime('now') WHERE id=?`)
    .run(next.title, next.meta_title, next.meta_description, next.slug, next.content_html,
      report.seoScore, report.geoScore, JSON.stringify(report), row.id);
  res.json(getArticle(row.id));
}));

router.post('/articles/:id/draft', requireAuth, handle(async (req, res) => {
  const row = getArticle(req.params.id);
  if (!row) return res.status(404).json({ error: 'Artikel tidak ditemukan' });
  const websiteId = req.body?.website_id || row.website_id;
  const site = websiteId ? db.prepare('SELECT * FROM websites WHERE id = ?').get(websiteId) : null;
  if (!site) return res.status(400).json({ error: 'Pilih website WordPress dulu' });

  const publish = req.body?.publish === true;
  const wpStatus = publish ? 'publish' : 'draft';
  const result = await createDraft(site, row, wpStatus);
  if (!result.ok) {
    db.prepare("UPDATE articles SET status='failed', error=?, updated_at=datetime('now') WHERE id=?")
      .run(result.message, row.id);
    return res.status(result.status || 502).json({ error: result.message });
  }
  const newStatus = publish ? 'published' : 'draft_wp';
  db.prepare(`UPDATE articles SET status=?, wp_post_id=?, wp_link=?, error=NULL, website_id=?,
    updated_at=datetime('now') WHERE id=?`).run(newStatus, result.id, result.link, site.id, row.id);
  res.json(getArticle(row.id));
}));

router.post('/articles/:id/sync-yoast', requireAuth, handle(async (req, res) => {
  const row = getArticle(req.params.id);
  if (!row) return res.status(404).json({ error: 'Artikel tidak ditemukan' });
  const websiteId = row.website_id;
  const site = websiteId ? db.prepare('SELECT * FROM websites WHERE id = ?').get(websiteId) : null;
  if (!site) return res.status(400).json({ error: 'Website WordPress artikel ini tidak ditemukan' });

  const result = await syncYoast(site, row);
  if (!result.ok) {
    return res.status(result.status || 502).json({ error: result.message });
  }
  res.json({ ok: true, id: result.id, link: result.link });
}));

function getArticle(id) {
  const row = db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
  if (row && row.seo_report) row.seo_report = JSON.parse(row.seo_report);
  return row;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = router;
