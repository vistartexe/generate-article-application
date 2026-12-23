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

async function generateAndSave({ keyword, audience, location, websiteId }) {
  const kw = String(keyword).trim();
  const site = websiteId ? db.prepare('SELECT * FROM websites WHERE id = ?').get(websiteId) : null;
  let siteHost = '';
  try { if (site) siteHost = new URL(site.url).host; } catch {}

  const ai = await generateArticle({ keyword: kw, audience, location, siteUrl: site?.url });
  const article = {
    title: ai.title || kw,
    meta_title: ai.meta_title || '',
    meta_description: ai.meta_description || '',
    slug: ai.slug || kw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    content_html: ai.content_html || '',
    faq: Array.isArray(ai.faq) ? ai.faq : [],
  };
  if (!article.content_html) throw Object.assign(new Error('Gemini tidak mengembalikan content_html'), { status: 502 });

  const report = checkArticle({ ...article, site_host: siteHost }, kw);
  const faqHtml = article.faq.map(f => `<h3>${escapeHtml(f.q)}</h3><p>${escapeHtml(f.a)}</p>`).join('');
  article.content_html += faqHtml ? `\n<h2>FAQ</h2>\n${faqHtml}` : '';

  const info = db.prepare(`INSERT INTO articles
    (website_id, keyword, title, meta_title, meta_description, slug, content_html, seo_score, geo_score, seo_report, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'generated')`)
    .run(websiteId || null, kw, article.title, article.meta_title, article.meta_description,
      article.slug, article.content_html, report.seoScore, report.geoScore, JSON.stringify(report));
  return getArticle(info.lastInsertRowid);
}

function wibSlot(date, time) {
  return new Date(`${date}T${time}:00+07:00`);
}

function nextAvailableSlot(date, times, websiteId) {
  for (let dayOffset = 0; dayOffset < 366; dayOffset++) {
    const base = new Date(`${date}T12:00:00+07:00`);
    base.setUTCDate(base.getUTCDate() + dayOffset);
    const d = base.toISOString().slice(0, 10);
    for (const time of times) {
      const slot = wibSlot(d, time);
      if (slot.getTime() <= Date.now()) continue;
      const iso = slot.toISOString();
      const limit = db.prepare(
        "SELECT COUNT(*) n FROM article_jobs WHERE website_id=? AND status='published' AND substr(scheduled_at,1,10)=?"
      ).get(websiteId, iso.slice(0, 10)).n;
      if (limit < 3) return { slot: iso, date: d };
    }
  }
  throw new Error('Tidak ada slot publish tersedia dalam 1 tahun');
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
    published: count("SELECT COUNT(*) n FROM articles WHERE status='published'"),
    scheduled: count("SELECT COUNT(*) n FROM article_jobs WHERE status='queued'"),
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
  const article = await generateAndSave({ keyword, audience, location, websiteId: website_id });
  res.status(201).json(article);
}));

router.post('/articles/generate-bulk', requireAuth, handle(async (req, res) => {
  const { keywords, audience, location, website_id, mode = 'scheduled', date, times } = req.body || {};
  const list = String(keywords || '')
    .split(/\r?\n|,/)
    .map(k => k.trim())
    .filter(Boolean)
    .filter((k, i, arr) => arr.findIndex(v => v.toLowerCase().replace(/\s+/g, ' ') === k.toLowerCase().replace(/\s+/g, ' ')) === i);
  if (!list.length) return res.status(400).json({ error: 'Masukkan minimal satu kata kunci' });
  if (!website_id) return res.status(400).json({ error: 'Pilih website tujuan' });

  const normalized = k => k.toLowerCase().replace(/\s+/g, ' ').trim();
  const knownArticles = db.prepare('SELECT keyword FROM articles WHERE website_id=?').all(website_id);
  const knownJobs = db.prepare("SELECT keyword FROM article_jobs WHERE website_id=? AND status!='cancelled'").all(website_id);
  const used = new Set([...knownArticles, ...knownJobs].map(r => normalized(r.keyword)));
  const duplicateKeywords = list.filter(k => used.has(normalized(k)));
  if (duplicateKeywords.length) {
    return res.status(409).json({
      error: `Keyphrase sudah pernah dipakai: ${duplicateKeywords.join(', ')}. Gunakan keyphrase yang berbeda untuk setiap artikel.`,
    });
  }

  const site = db.prepare('SELECT * FROM websites WHERE id = ?').get(website_id);
  if (!site) return res.status(404).json({ error: 'Website tidak ditemukan' });

  if (mode === 'immediate') {
    const results = [];
    for (const keyword of list) {
      try {
        const article = await generateAndSave({ keyword, audience, location, websiteId: website_id });
        const result = await createDraft(site, article, 'publish');
        if (!result.ok) {
          db.prepare("UPDATE articles SET status='failed', error=?, updated_at=datetime('now') WHERE id=?")
            .run(result.message, article.id);
          results.push({ keyword, ok: false, error: result.message });
        } else {
          db.prepare("UPDATE articles SET status='published', wp_post_id=?, wp_link=?, error=NULL, updated_at=datetime('now') WHERE id=?")
            .run(result.id, result.link, article.id);
          results.push({ keyword, ok: true, id: result.id, link: result.link });
        }
      } catch (err) {
        results.push({ keyword, ok: false, error: err.message });
      }
    }
    return res.status(201).json({ ok: true, results });
  }

  const defaultTimes = ['08:00', '14:00', '20:00'];
  const slots = Array.isArray(times) ? times : defaultTimes;
  const cleanTimes = [...new Set(slots
    .map(t => String(t).trim())
    .filter(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].slice(0, 3);
  if (!cleanTimes.length) return res.status(400).json({ error: 'Waktu jadwal tidak valid' });

  const nowWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : nowWib;
  const jobs = [];

  let cursorDate = startDate;
  let cursorTimeIndex = 0;
  for (const keyword of list) {
    let scheduled = wibSlot(cursorDate, cleanTimes[cursorTimeIndex] || cleanTimes[0]);
    let iso = scheduled.toISOString();
    if (scheduled.getTime() <= Date.now()) {
      const next = nextAvailableSlot(cursorDate, cleanTimes, website_id);
      iso = next.slot;
      cursorDate = next.date;
      cursorTimeIndex = cleanTimes.indexOf(iso.slice(11, 16)) >= 0
        ? cleanTimes.indexOf(iso.slice(11, 16)) + 1
        : 0;
    } else {
      const dayCount = db.prepare(
        "SELECT COUNT(*) n FROM article_jobs WHERE website_id=? AND status IN ('queued','published') AND substr(scheduled_at,1,10)=?"
      ).get(website_id, iso.slice(0, 10)).n;
      if (dayCount >= 3) {
        const next = nextAvailableSlot(cursorDate, cleanTimes, website_id);
        iso = next.slot;
        cursorDate = next.date;
        cursorTimeIndex = 0;
      }
    }

    const info = db.prepare(`INSERT INTO article_jobs
      (website_id, keyword, audience, location, scheduled_at, status)
      VALUES (?, ?, ?, ?, ?, 'queued')`)
      .run(website_id, keyword, audience || null, location || null, iso);
    jobs.push({ id: info.lastInsertRowid, keyword, scheduled_at: iso });

    cursorTimeIndex++;
    if (cursorTimeIndex >= cleanTimes.length) {
      cursorTimeIndex = 0;
      const d = new Date(`${cursorDate}T12:00:00+07:00`);
      d.setUTCDate(d.getUTCDate() + 1);
      cursorDate = d.toISOString().slice(0, 10);
    }
  }

  res.status(201).json({ ok: true, jobs });
}));

router.post('/cron/process-scheduled', handle(async (req, res) => {
  if (process.env.CRON_SECRET) {
    const auth = req.get('authorization') || '';
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      return res.status(401).json({ error: 'CRON_SECRET tidak cocok' });
    }
  }

  const defaultTimes = ['08:00', '14:00', '20:00'];
  const now = new Date();
  const due = db.prepare(
    "SELECT * FROM article_jobs WHERE status='queued' AND scheduled_at<=? ORDER BY scheduled_at ASC"
  ).all(now.toISOString());
  const processed = [];

  for (const job of due) {
    try {
      const dayCount = db.prepare(
        "SELECT COUNT(*) n FROM article_jobs WHERE website_id=? AND status='published' AND substr(scheduled_at,1,10)=?"
      ).get(job.website_id, job.scheduled_at.slice(0, 10)).n;
      if (dayCount >= 3) {
        const next = nextAvailableSlot(job.scheduled_at.slice(0, 10), defaultTimes, job.website_id);
        db.prepare("UPDATE article_jobs SET scheduled_at=?, updated_at=datetime('now') WHERE id=?")
          .run(next.slot, job.id);
        processed.push({ id: job.id, keyword: job.keyword, rescheduled: next.slot });
        continue;
      }

      const article = await generateAndSave({
        keyword: job.keyword,
        audience: job.audience,
        location: job.location,
        websiteId: job.website_id,
      });
      const site = db.prepare('SELECT * FROM websites WHERE id = ?').get(job.website_id);
      if (!site) throw new Error('Website tujuan tidak ditemukan');
      const result = await createDraft(site, article, 'publish');
      if (!result.ok) throw new Error(result.message);

      db.prepare("UPDATE articles SET status='published', wp_post_id=?, wp_link=?, error=NULL, updated_at=datetime('now') WHERE id=?")
        .run(result.id, result.link, article.id);
      db.prepare("UPDATE article_jobs SET status='published', published_article_id=?, published_at=?, updated_at=datetime('now') WHERE id=?")
        .run(article.id, now.toISOString(), job.id);
      processed.push({ id: job.id, keyword: job.keyword, published: result.link });
    } catch (err) {
      db.prepare("UPDATE article_jobs SET status='failed', error=?, updated_at=datetime('now') WHERE id=?")
        .run(err.message, job.id);
      processed.push({ id: job.id, keyword: job.keyword, failed: err.message });
    }
  }
  res.json({ ok: true, processed });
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
