const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { generateArticle } = require('../services/geminiService');
const { testConnection, createDraft, getPost, syncYoast, isMissingPost } = require('../services/wordpressService');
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
  const site = websiteId ? await db.get('SELECT * FROM websites WHERE id = ?', [websiteId]) : null;
  let siteHost = '';
  try { if (site) siteHost = new URL(site.url).host; } catch {}

  let ai;
  try {
    ai = await generateArticle({ keyword: kw, audience, location, siteUrl: site?.url });
  } catch (err) {
    err.aiGenerationFailure = true;
    throw err;
  }
  const article = {
    title: ai.title || kw,
    meta_title: ai.meta_title || '',
    meta_description: ai.meta_description || '',
    slug: ai.slug || kw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    content_html: ai.content_html || '',
    faq: Array.isArray(ai.faq) ? ai.faq : [],
  };
  if (!article.content_html) {
    const err = new Error('Gemini tidak mengembalikan content_html');
    err.status = 502;
    err.aiGenerationFailure = true;
    throw err;
  }

  const report = checkArticle({ ...article, site_host: siteHost }, kw);
  const faqHtml = article.faq.map(f => `<h3>${escapeHtml(f.q)}</h3><p>${escapeHtml(f.a)}</p>`).join('');
  article.content_html += faqHtml ? `\n<h2>FAQ</h2>\n${faqHtml}` : '';

  const info = await db.run(`INSERT INTO articles
    (website_id, keyword, title, meta_title, meta_description, slug, content_html, seo_score, geo_score, seo_report, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'generated')`,
    [websiteId || null, kw, article.title, article.meta_title, article.meta_description,
      article.slug, article.content_html, report.seoScore, report.geoScore, JSON.stringify(report)]);
  return await getArticle(info.lastInsertRowid);
}

const POSTS_PER_DAY_LIMIT = 3;

function randomPostGapHours() {
  return [2, 3, 4][crypto.randomInt(3)];
}

function wibDateTime(isoOrDate) {
  return new Date(isoOrDate);
}

function wibDateKey(isoOrDate) {
  const d = wibDateTime(isoOrDate);
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function nextAvailableSlot(websiteId) {
  const lastRow = await db.get(
    "SELECT scheduled_at FROM article_jobs WHERE website_id=? AND status IN ('queued','processing','published') ORDER BY scheduled_at DESC LIMIT 1",
    [websiteId]
  );

  let candidate;
  if (lastRow?.scheduled_at) {
    const last = new Date(lastRow.scheduled_at);
    const afterLast = new Date(last.getTime() + randomPostGapHours() * 60 * 60 * 1000);
    candidate = afterLast;
  } else {
    candidate = new Date();
  }

  candidate = clampToPublishingHours(candidate);

  for (let i = 0; i < 366 * 24; i++) {
    const dateKey = wibDateKey(candidate);
    const jobsOnDay = await db.all(
      "SELECT scheduled_at FROM article_jobs WHERE website_id=? AND status IN ('queued','processing','published')",
      [websiteId]
    );
    const dayCount = jobsOnDay.filter(row => wibDateKey(row.scheduled_at) === dateKey).length;
    if (dayCount < POSTS_PER_DAY_LIMIT) {
      return { slot: candidate.toISOString(), date: dateKey };
    }
    candidate = clampToPublishingHours(
      new Date(candidate.getTime() + randomPostGapHours() * 60 * 60 * 1000)
    );
  }

  throw new Error('Tidak ada slot publish tersedia dalam 1 tahun');
}

function clampToPublishingHours(candidate) {
  const wib = new Date(candidate.getTime() + 7 * 60 * 60 * 1000);
  const minuteOfDay = wib.getUTCHours() * 60 + wib.getUTCMinutes();
  if (minuteOfDay < 360) {
    wib.setUTCHours(6, 0, 0, 0);
  } else if (minuteOfDay > 1380) {
    wib.setUTCDate(wib.getUTCDate() + 1);
    wib.setUTCHours(6, 0, 0, 0);
  }
  return new Date(wib.getTime() - 7 * 60 * 60 * 1000);
}

router.post('/auth/login', handle(async (req, res) => {
  const { email, password } = req.body || {};
  const user = await db.get('SELECT * FROM users WHERE email = ?', [String(email || '')]);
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

router.get('/auth/me', async (req, res) => {
  const userId = readUserId(req);
  if (!userId) return res.status(401).json({ error: 'Belum login' });
  const user = await db.get('SELECT id, email FROM users WHERE id = ?', [userId]);
  res.json(user);
});

router.get('/dashboard', requireAuth, handle(async (req, res) => {
  const count = async sql => Number((await db.get(sql))?.n || 0);
  res.json({
    websites: await count('SELECT COUNT(*) n FROM websites'),
    articles: await count('SELECT COUNT(*) n FROM articles'),
    drafts: await count("SELECT COUNT(*) n FROM articles WHERE status = 'draft_wp'"),
    published: await count("SELECT COUNT(*) n FROM articles WHERE status='published'"),
    scheduled: await count("SELECT COUNT(*) n FROM article_jobs WHERE status='queued'"),
    failed: await count("SELECT COUNT(*) n FROM articles WHERE status = 'failed'"),
  });
}));

router.get('/websites', requireAuth, handle(async (req, res) => {
  const rows = await db.all('SELECT id, name, url, username, last_status, created_at FROM websites ORDER BY id DESC');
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
  const info = await db.run('INSERT INTO websites (name, url, username, app_password) VALUES (?, ?, ?, ?)',
    [name, url, username, app_password]);
  res.status(201).json({ id: info.lastInsertRowid });
}));

router.post('/websites/:id/test', requireAuth, handle(async (req, res) => {
  const site = await db.get('SELECT * FROM websites WHERE id = ?', [req.params.id]);
  if (!site) return res.status(404).json({ error: 'Website tidak ditemukan' });
  const result = await testConnection(site);
  await db.run('UPDATE websites SET last_status = ? WHERE id = ?',
    [result.ok ? 'connected' : 'failed', site.id]);
  res.json(result);
}));

router.delete('/websites/:id', requireAuth, handle(async (req, res) => {
  await db.run('DELETE FROM websites WHERE id = ?', [req.params.id]);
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
  const knownArticles = await db.all('SELECT keyword FROM articles WHERE website_id=?', [website_id]);
  const knownJobs = await db.all("SELECT keyword FROM article_jobs WHERE website_id=? AND status!='cancelled'", [website_id]);
  const used = new Set([...knownArticles, ...knownJobs].map(r => normalized(r.keyword)));
  const duplicateKeywords = list.filter(k => used.has(normalized(k)));
  if (duplicateKeywords.length) {
    return res.status(409).json({
      error: `Keyphrase sudah pernah dipakai: ${duplicateKeywords.join(', ')}. Gunakan keyphrase yang berbeda untuk setiap artikel.`,
    });
  }

  const site = await db.get('SELECT * FROM websites WHERE id = ?', [website_id]);
  if (!site) return res.status(404).json({ error: 'Website tidak ditemukan' });

  if (mode === 'immediate') {
    const results = [];
    for (const keyword of list) {
      try {
        const article = await generateAndSave({ keyword, audience, location, websiteId: website_id });
        const result = await createDraft(site, article, 'publish');
        if (!result.ok) {
          await db.run("UPDATE articles SET status='failed', error=?, updated_at=NOW() WHERE id=?",
            [result.message, article.id]);
          results.push({ keyword, ok: false, error: result.message });
        } else {
          await db.run("UPDATE articles SET status='published', wp_post_id=?, wp_link=?, error=NULL, updated_at=NOW() WHERE id=?",
            [result.id, result.link, article.id]);
          results.push({ keyword, ok: true, id: result.id, link: result.link });
        }
      } catch (err) {
        results.push({ keyword, ok: false, error: err.message });
      }
    }
    return res.status(201).json({ ok: true, results });
  }

  const jobs = [];

  const [firstKeyword, ...remainingKeywords] = list;

  try {
    const firstArticle = await generateAndSave({
      keyword: firstKeyword,
      audience,
      location,
      websiteId: website_id,
    });
    const publishResult = await createDraft(site, firstArticle, 'publish');
    const firstStatus = publishResult.ok ? 'published' : 'failed';
    let firstWpPostId = null;
    let firstWpLink = null;
    let firstError = null;

    if (publishResult.ok) {
      firstWpPostId = publishResult.id;
      firstWpLink = publishResult.link;
      await db.run("UPDATE articles SET status='published', wp_post_id=?, wp_link=?, error=NULL, updated_at=NOW() WHERE id=?",
        [publishResult.id, publishResult.link, firstArticle.id]);
    } else {
      firstError = publishResult.message;
      await db.run("UPDATE articles SET status='failed', error=?, updated_at=NOW() WHERE id=?",
        [publishResult.message, firstArticle.id]);
    }

    const firstJob = await db.run(`INSERT INTO article_jobs
      (website_id, keyword, audience, location, scheduled_at, status, generated_article_id, published_article_id, published_at, error)
      VALUES (?, ?, ?, ?, NOW(), ?, ?, ?, ?, ?)`,
      [website_id, firstKeyword, audience || null, location || null, firstStatus,
        firstArticle.id, firstWpPostId, publishResult.ok ? new Date().toISOString() : null, firstError]);
    jobs.push({
      id: firstJob.lastInsertRowid,
      keyword: firstKeyword,
      scheduled_at: new Date().toISOString(),
      status: firstStatus,
      article_id: firstArticle.id,
      wp_link: firstWpLink,
    });
  } catch (err) {
    // Generate gagal (mis. AI high demand): jangan tinggalkan data artikel/job di Supabase.
    jobs.push({ keyword: firstKeyword, status: 'failed', error: err.message });
  }

  for (const keyword of remainingKeywords) {
    const next = await nextAvailableSlot(website_id);
    const iso = next.slot;

    let article;
    try {
      article = await generateAndSave({ keyword, audience, location, websiteId: website_id });
    } catch (err) {
      // Generate gagal (mis. AI high demand): jangan simpan job/artikel gagal ke Supabase.
      jobs.push({ keyword, scheduled_at: iso, status: 'failed', error: err.message });
      continue;
    }

    const info = await db.run(`INSERT INTO article_jobs
      (website_id, keyword, audience, location, scheduled_at, status, generated_article_id)
      VALUES (?, ?, ?, ?, ?, 'queued', ?)`,
      [website_id, keyword, audience || null, location || null, iso, article.id]);
    jobs.push({ id: info.lastInsertRowid, keyword, scheduled_at: iso, status: 'queued', article_id: article.id });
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
  await syncMissingWordPressArticles();

  const now = new Date();
  const due = await db.all(
    "SELECT * FROM article_jobs WHERE status='queued' AND scheduled_at<=? ORDER BY scheduled_at ASC",
    [now.toISOString()]);
  const processed = [];

  for (const job of due) {
    try {
      await db.run("UPDATE article_jobs SET status='processing', updated_at=NOW() WHERE id=?", [job.id]);
      let article = job.generated_article_id
        ? await getArticle(job.generated_article_id)
        : null;
      if (!article) {
        article = await generateAndSave({
          keyword: job.keyword,
          audience: job.audience,
          location: job.location,
          websiteId: job.website_id,
        });
        await db.run("UPDATE article_jobs SET generated_article_id=? WHERE id=?", [article.id, job.id]);
      }
      const site = await db.get('SELECT * FROM websites WHERE id = ?', [job.website_id]);
      if (!site) throw new Error('Website tujuan tidak ditemukan');
      const result = await createDraft(site, article, 'publish');
      if (!result.ok) throw new Error(result.message);

      await db.run("UPDATE articles SET status='published', wp_post_id=?, wp_link=?, error=NULL, updated_at=NOW() WHERE id=?",
        [result.id, result.link, article.id]);
      await db.run("UPDATE article_jobs SET status='published', published_article_id=?, published_at=?, updated_at=NOW() WHERE id=?",
        [article.id, now.toISOString(), job.id]);
      processed.push({ id: job.id, keyword: job.keyword, published: result.link });
    } catch (err) {
      if (err.aiGenerationFailure) {
        // Generate gagal (mis. AI high demand): hapus job & artikel terkait dari Supabase.
        if (job.generated_article_id) await deleteArticleAndLinkedJobs(job.generated_article_id);
        await db.run('DELETE FROM article_jobs WHERE id=?', [job.id]);
        processed.push({ id: job.id, keyword: job.keyword, failed: err.message, deleted: true });
      } else {
        await db.run("UPDATE article_jobs SET status='failed', error=?, updated_at=NOW() WHERE id=?",
          [err.message, job.id]);
        processed.push({ id: job.id, keyword: job.keyword, failed: err.message });
      }
    }
  }
  res.json({ ok: true, processed });
}));

router.get('/articles', requireAuth, handle(async (req, res) => {
  await syncMissingWordPressArticles();
  const rows = await db.all('SELECT id, keyword, title, seo_score, geo_score, status, wp_link, created_at FROM articles ORDER BY id DESC LIMIT 100');
  res.json(rows);
}));

router.get('/jobs', requireAuth, handle(async (req, res) => {
  await syncMissingWordPressArticles();
  const rows = await db.all(`SELECT j.id, j.website_id, w.name AS website_name,
    j.keyword, j.scheduled_at, j.status, j.generated_article_id, j.published_article_id, j.published_at, j.error, j.created_at
    ,a.title AS article_title, a.meta_description AS article_meta_description,
    a.seo_score AS article_seo_score, a.geo_score AS article_geo_score,
    a.status AS article_status, a.wp_link AS article_wp_link
    FROM article_jobs j
    LEFT JOIN websites w ON w.id = j.website_id
    LEFT JOIN articles a ON a.id = COALESCE(j.generated_article_id, j.published_article_id)
    ORDER BY j.scheduled_at ASC`);
  res.json(rows);
}));

router.get('/articles/:id', requireAuth, handle(async (req, res) => {
  const row = await getArticle(req.params.id);
  if (!row) return res.status(404).json({ error: 'Artikel tidak ditemukan' });
  const sync = await syncWordPressDeletion(row);
  if (sync.deleted) return res.status(404).json({ error: 'Artikel sudah dihapus di WordPress dan dihapus dari sistem.' });
  res.json(await getArticle(req.params.id));
}));

router.put('/articles/:id', requireAuth, handle(async (req, res) => {
  const row = await getArticle(req.params.id);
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
  await db.run(`UPDATE articles SET title=?, meta_title=?, meta_description=?, slug=?, content_html=?,
    seo_score=?, geo_score=?, seo_report=?, status='generated', updated_at=NOW() WHERE id=?`,
    [next.title, next.meta_title, next.meta_description, next.slug, next.content_html,
      report.seoScore, report.geoScore, JSON.stringify(report), row.id]);
  res.json(await getArticle(row.id));
}));

router.post('/articles/:id/draft', requireAuth, handle(async (req, res) => {
  const row = await getArticle(req.params.id);
  if (!row) return res.status(404).json({ error: 'Artikel tidak ditemukan' });
  const websiteId = req.body?.website_id || row.website_id;
  const site = websiteId ? await db.get('SELECT * FROM websites WHERE id = ?', [websiteId]) : null;
  if (!site) return res.status(400).json({ error: 'Pilih website WordPress dulu' });

  const publish = req.body?.publish === true;
  const wpStatus = publish ? 'publish' : 'draft';
  const result = await createDraft(site, row, wpStatus);
  if (!result.ok) {
    await db.run("UPDATE articles SET status='failed', error=?, updated_at=NOW() WHERE id=?",
      [result.message, row.id]);
    return res.status(result.status || 502).json({ error: result.message });
  }
  const newStatus = publish ? 'published' : 'draft_wp';
  await db.run(`UPDATE articles SET status=?, wp_post_id=?, wp_link=?, error=NULL, website_id=?,
    updated_at=NOW() WHERE id=?`,
    [newStatus, result.id, result.link, site.id, row.id]);
  res.json(await getArticle(row.id));
}));

router.post('/articles/:id/sync-yoast', requireAuth, handle(async (req, res) => {
  const row = await getArticle(req.params.id);
  if (!row) return res.status(404).json({ error: 'Artikel tidak ditemukan' });
  const websiteId = row.website_id;
  const site = websiteId ? await db.get('SELECT * FROM websites WHERE id = ?', [websiteId]) : null;
  if (!site) return res.status(400).json({ error: 'Website WordPress artikel ini tidak ditemukan' });

  const result = await syncYoast(site, row);
  if (!result.ok) {
    return res.status(result.status || 502).json({ error: result.message });
  }
  res.json({ ok: true, id: result.id, link: result.link });
}));

async function getArticle(id) {
  const row = await db.get('SELECT * FROM articles WHERE id = ?', [id]);
  if (row && row.seo_report) row.seo_report = JSON.parse(row.seo_report);
  return row;
}

async function deleteArticleAndLinkedJobs(articleId) {
  await db.run('DELETE FROM article_jobs WHERE generated_article_id=? OR published_article_id=?', [articleId, articleId]);
  const result = await db.run('DELETE FROM articles WHERE id=?', [articleId]);
  return result.changes > 0;
}

async function syncWordPressDeletion(article) {
  if (!article?.wp_post_id) return { deleted: false, checked: false };
  const site = article.website_id ? await db.get('SELECT * FROM websites WHERE id = ?', [article.website_id]) : null;
  if (!site) return { deleted: false, checked: false, reason: 'website_not_found' };

  const post = await getPost(site, article.wp_post_id);
  if (post.ok) {
    if (post.post?.status === 'trash') {
      await deleteArticleAndLinkedJobs(article.id);
      return { deleted: true, checked: true, reason: 'wordpress_post_trashed' };
    }
    return { deleted: false, checked: true, status: post.post?.status || null };
  }

  if (isMissingPost(post)) {
    await deleteArticleAndLinkedJobs(article.id);
    return { deleted: true, checked: true, reason: post.message };
  }

  return { deleted: false, checked: true, error: post.message, status: post.status };
}

async function syncMissingWordPressArticles(limit = 100) {
  const rows = await db.all(
    "SELECT id, website_id, wp_post_id FROM articles WHERE wp_post_id IS NOT NULL AND website_id IS NOT NULL ORDER BY updated_at DESC LIMIT ?",
    [limit]
  );
  let deleted = 0;
  let checked = 0;
  for (const row of rows) {
    const result = await syncWordPressDeletion(row);
    if (result.checked) checked++;
    if (result.deleted) deleted++;
  }
  return { checked, deleted };
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = router;
