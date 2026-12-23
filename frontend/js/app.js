const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, options = {}) {
  const res = await fetch('/api' + path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function showView(loggedIn) {
  $('#login-view').classList.toggle('hidden', loggedIn);
  $('#app-view').classList.toggle('hidden', !loggedIn);
}

function badge(status) {
  const map = { draft_wp: ['ok', 'Draft WP'], published: ['ok', 'Published'], failed: ['bad', 'Gagal'], generated: ['neutral', 'Generated'] };
  const [cls, label] = map[status] || ['neutral', status];
  return `<span class="badge ${cls}">${label}</span>`;
}

function scoreBadge(v) {
  const cls = v >= 80 ? 'ok' : v >= 60 ? 'warn' : 'bad';
  return `<span class="badge ${cls}">${v ?? '-'}</span>`;
}

// ---------- Auth ----------
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#login-error').textContent = '';
  try {
    await api('/auth/login', { method: 'POST', body: { email: $('#login-email').value, password: $('#login-password').value } });
    await enterApp();
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
});

$('#logout-btn').addEventListener('click', async () => {
  await api('/auth/logout', { method: 'POST' });
  showView(false);
});

document.addEventListener('click', async (e) => {
  const articleId = e.target.dataset?.viewArticle;
  if (!articleId) return;
  try {
    const article = await api(`/articles/${articleId}`);
    const box = $('#dashboard-article-preview');
    box.classList.remove('hidden');
    box.innerHTML = `
      <h2>${esc(article.title)}</h2>
      <p class="muted">Keyword: ${esc(article.keyword)} · SEO ${scoreBadge(article.seo_score)} · GEO ${scoreBadge(article.geo_score)} · ${badge(article.status)}</p>
      <p><strong>Meta title:</strong> ${esc(article.meta_title)} (${(article.meta_title || '').length}/60)<br>
      <strong>Meta description:</strong> ${esc(article.meta_description)} (${(article.meta_description || '').length}/155)<br>
      <strong>Slug:</strong> ${esc(article.slug)}</p>
      <div class="preview-body">${article.content_html}</div>
      ${article.wp_link ? `<p><a class="btn primary" href="${esc(article.wp_link)}" target="_blank" rel="noopener">Buka di WordPress</a></p>` : ''}`;
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    toast(err.message);
  }
});

// ---------- Tabs ----------
document.querySelectorAll('.tab').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
  document.querySelectorAll('main .panel').forEach(p => p.classList.add('hidden'));
  const tab = btn.dataset.tab;
  $('#tab-' + tab).classList.remove('hidden');
  loaders[tab]?.();
}));

const loaders = {
  dashboard: async () => {
    const d = await api('/dashboard');
    $('#stat-websites').textContent = d.websites;
    $('#stat-articles').textContent = d.articles;
    $('#stat-drafts').textContent = d.drafts;
    $('#stat-scheduled').textContent = d.scheduled;
    $('#stat-failed').textContent = d.failed;
    const jobs = await api('/jobs');
    const statusLabel = {
      queued: ['neutral', 'Menunggu'],
      processing: ['warn', 'Diproses'],
      published: ['ok', 'Dipublish'],
      failed: ['bad', 'Gagal'],
    };
    $('#job-rows').innerHTML = jobs.map(j => {
      const [cls, label] = statusLabel[j.status] || ['neutral', j.status];
      const schedule = j.scheduled_at
        ? new Date(j.scheduled_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' })
        : '-';
      const previewId = j.generated_article_id || j.published_article_id;
      const result = previewId
        ? `<button class="btn small" data-view-article="${previewId}">Lihat artikel</button>
           ${j.article_wp_link ? `<a class="btn small" href="${esc(j.article_wp_link)}" target="_blank" rel="noopener">Buka WP</a>` : ''}`
        : esc(j.error || '-');
      return `<tr>
        <td>${esc(j.keyword)}</td>
        <td>${esc(j.website_name || '-')}</td>
        <td>${esc(schedule)} WIB</td>
        <td><span class="badge ${cls}">${label}</span></td>
        <td>${result}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="5" class="muted">Belum ada keyword terjadwal</td></tr>';
  },
  websites: loadWebsites,
  generate: loadWebsiteOptions,
  articles: loadArticles,
};

// ---------- Websites ----------
async function loadWebsites() {
  const rows = await api('/websites');
  $('#website-rows').innerHTML = rows.map(w => `
    <tr>
      <td>${esc(w.name)}</td><td>${esc(w.url)}</td><td>${esc(w.username)}</td>
      <td>${w.last_status === 'connected' ? '<span class="badge ok">Connected</span>' : w.last_status === 'failed' ? '<span class="badge bad">Failed</span>' : '<span class="badge neutral">Belum dites</span>'}</td>
      <td>
        <button class="btn small" data-test="${w.id}">Test</button>
        <button class="btn small" data-del="${w.id}">Hapus</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada website</td></tr>';
}

$('#website-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try {
    await api('/websites', { method: 'POST', body: f });
    e.target.reset();
    $('#website-msg').textContent = 'Website disimpan. Jalankan Test untuk memverifikasi.';
    loadWebsites();
  } catch (err) {
    $('#website-msg').textContent = err.message;
  }
});

$('#website-rows').addEventListener('click', async (e) => {
  const test = e.target.dataset.test;
  const del = e.target.dataset.del;
  if (test) {
    e.target.disabled = true;
    try {
      const r = await api(`/websites/${test}/test`, { method: 'POST' });
      toast(r.ok ? `Terhubung sebagai ${r.user}` : r.message);
    } catch (err) {
      toast(err.message);
    }
    loadWebsites();
  }
  if (del && confirm('Hapus website ini?')) {
    await api(`/websites/${del}`, { method: 'DELETE' });
    loadWebsites();
  }
});

async function loadWebsiteOptions() {
  const rows = await api('/websites');
  $('#generate-website').innerHTML = rows.map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join('')
    || '<option value="">(belum ada website)</option>';
}

// ---------- Generate ----------
$('#generate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type=submit]');
  const f = Object.fromEntries(new FormData(e.target));
  btn.disabled = true;
  $('#generate-msg').textContent = 'Menjadwalkan keyword...';
  try {
    const nowWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const r = await api('/articles/generate-bulk', {
      method: 'POST',
      body: {
        keywords: f.keywords,
        audience: f.audience,
        location: f.location,
        website_id: Number(f.website_id) || null,
        mode: f.mode,
        date: nowWib,
      },
    });
    const jobs = r.jobs || [];
    const first = jobs[0];
    const restCount = Math.max(0, jobs.length - 1);
    if (first?.status === 'published') {
      $('#generate-msg').textContent = `Artikel pertama dipublish. ${restCount ? `${restCount} keyword terjadwal.` : 'Tidak ada keyword lain yang dijadwalkan.'} Maks. 3 artikel/hari.`;
    } else if (first?.status === 'failed') {
      $('#generate-msg').textContent = `Artikel pertama gagal dipublish: ${esc(first.error || 'Tidak diketahui')}`;
    } else {
      $('#generate-msg').textContent = `${jobs.length} keyword diproses.`;
    }
    await loaders.dashboard();
    loadArticles();
  } catch (err) {
    $('#generate-msg').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

function renderPreview(a) {
  const report = a.seo_report || {};
  const checks = (report.checks || []).map(c => `<li class="${c.pass ? 'pass' : 'fail'}">${c.pass ? '✔' : '✖'} ${esc(c.name)}</li>`).join('');
  const box = $('#article-preview');
  box.classList.remove('hidden');
  box.innerHTML = `
    <h2>${esc(a.title)}</h2>
    <p class="muted">Keyword: ${esc(a.keyword)} · SEO ${scoreBadge(a.seo_score)} · GEO ${scoreBadge(a.geo_score)} · ${badge(a.status)}</p>
    <p><strong>Meta title:</strong> ${esc(a.meta_title)} (${(a.meta_title || '').length}/60)<br>
       <strong>Meta description:</strong> ${esc(a.meta_description)} (${(a.meta_description || '').length}/155)<br>
       <strong>Slug:</strong> ${esc(a.slug)}</p>
    <details><summary>Cek SEO/GEO</summary><ul class="checks">${checks}</ul></details>
    <div class="preview-body">${a.content_html}</div>
    <p style="margin-top:12px">
      <button class="btn" id="draft-btn">Simpan sebagai Draft WordPress</button>
      <button class="btn primary" id="publish-btn">Publish ke WordPress</button>
      ${a.wp_post_id ? '<button class="btn" id="yoast-btn">Sinkronkan Meta Yoast</button>' : ''}
      <span id="draft-msg" class="muted"></span>
    </p>`;
  $('#draft-btn').addEventListener('click', () => sendDraft(a.id, false));
  $('#publish-btn').addEventListener('click', () => sendDraft(a.id, true));
  if (a.wp_post_id) $('#yoast-btn').addEventListener('click', () => syncYoast(a.id));
}

async function syncYoast(id) {
  const btn = $('#yoast-btn');
  btn.disabled = true;
  $('#draft-msg').textContent = 'Sinkronkan meta Yoast...';
  try {
    await api(`/articles/${id}/sync-yoast`, { method: 'POST', body: {} });
    $('#draft-msg').textContent = 'Meta Yoast sudah disinkronkan. Muat ulang/refresh editor WordPress.';
  } catch (err) {
    $('#draft-msg').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
}

async function sendDraft(id, publish) {
  if (publish && !confirm('Artikel ini akan langsung tayang (publish) di WordPress. Lanjutkan?')) return;
  const btn = $('#draft-btn');
  const pbtn = $('#publish-btn');
  btn.disabled = true;
  pbtn.disabled = true;
  $('#draft-msg').textContent = publish ? 'Mempublish ke WordPress...' : 'Mengirim ke WordPress...';
  const sel = $('#generate-website').value;
  try {
    const a = await api(`/articles/${id}/draft`, { method: 'POST', body: { website_id: Number(sel) || null, publish } });
    $('#draft-msg').innerHTML = `Draft dibuat (ID ${a.wp_post_id}). <a href="${esc(a.wp_link)}" target="_blank" rel="noopener">Buka</a>`;
    renderPreview(a);
  } catch (err) {
    $('#draft-msg').textContent = err.message;
    btn.disabled = false;
    pbtn.disabled = false;
  }
}

// ---------- Articles ----------
async function loadArticles() {
  const rows = await api('/articles');
  $('#article-rows').innerHTML = rows.map(a => `
    <tr>
      <td>${a.id}</td><td>${esc(a.keyword)}</td><td>${scoreBadge(a.seo_score)}</td><td>${scoreBadge(a.geo_score)}</td>
      <td>${badge(a.status)}${a.wp_link ? ` <a href="${esc(a.wp_link)}" target="_blank" rel="noopener">WP</a>` : ''}</td>
      <td><button class="btn small" data-open="${a.id}">Buka</button></td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted">Belum ada artikel</td></tr>';
}

$('#article-rows').addEventListener('click', async (e) => {
  const id = e.target.dataset.open;
  if (!id) return;
  const a = await api(`/articles/${id}`);
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === 'generate'));
  document.querySelectorAll('main .panel').forEach(p => p.classList.add('hidden'));
  $('#tab-generate').classList.remove('hidden');
  loadWebsiteOptions();
  renderPreview(a);
});

// ---------- Startup ----------
async function enterApp() {
  showView(true);
  document.querySelector('.tab[data-tab="dashboard"]').click();
}

(async function init() {
  try {
    await api('/auth/me');
    await enterApp();
  } catch {
    showView(false);
  }
})();
