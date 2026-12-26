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
  const map = { draft_wp: ['ok', 'Draf'], published: ['ok', 'Terpublish'], failed: ['bad', 'Gagal'], generated: ['neutral', 'Menunggu'] };
  const [cls, label] = map[status] || ['neutral', status];
  return `<span class="badge ${cls}">${label}</span>`;
}

function scoreBadge(v) {
  const cls = v >= 80 ? 'ok' : v >= 60 ? 'warn' : 'bad';
  return `<span class="badge ${cls}">${v ?? '-'}</span>`;
}

function tableSkeleton(columns, rows = 5) {
  return Array.from({ length: rows }, () => `
    <tr class="skeleton-row">
      ${Array.from({ length: columns }, () => '<td><span class="skeleton-line"></span></td>').join('')}
    </tr>`).join('');
}

function kpiSkeleton() {
  ['stat-websites', 'stat-articles', 'stat-scheduled'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '<span class="skeleton-number"></span>';
  });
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

$('#drawer-backdrop').addEventListener('click', closeArticleDrawer);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#dashboard-article-preview').classList.contains('hidden')) {
    closeArticleDrawer();
  }
});

document.addEventListener('click', async (e) => {
  const articleId = e.target.dataset?.viewArticle;
  if (!articleId) return;
  try {
    const article = await api(`/articles/${articleId}`);
    const box = $('#dashboard-article-preview');
    const backdrop = $('#drawer-backdrop');
    box.classList.remove('hidden');
    backdrop.classList.remove('hidden');
    box.innerHTML = `
      <div class="drawer-head">
        <div>
          <p class="eyebrow">Pratinjau artikel</p>
          <h2>${esc(article.title)}</h2>
        </div>
        <button type="button" class="btn drawer-close" data-close-drawer aria-label="Tutup pratinjau">Tutup</button>
      </div>
      <p class="muted">Keyword: ${esc(article.keyword)} · SEO ${scoreBadge(article.seo_score)} · GEO ${scoreBadge(article.geo_score)} · ${badge(article.status)}</p>
      <p><strong>Meta title:</strong> ${esc(article.meta_title)} (${(article.meta_title || '').length}/60)<br>
      <strong>Meta description:</strong> ${esc(article.meta_description)} (${(article.meta_description || '').length}/155)<br>
      <strong>Slug:</strong> ${esc(article.slug)}</p>
      <div class="preview-body">${article.content_html}</div>
      ${article.wp_link ? `<p class="drawer-wordpress-link"><a class="btn primary" href="${esc(article.wp_link)}" target="_blank" rel="noopener">Buka artikel di WordPress</a></p>` : ''}`;
    box.querySelector('[data-close-drawer]').addEventListener('click', closeArticleDrawer);
    document.body.style.overflow = 'hidden';
  } catch (err) {
    toast(err.message);
  }
});

function closeArticleDrawer() {
  $('#dashboard-article-preview').classList.add('hidden');
  $('#drawer-backdrop').classList.add('hidden');
  document.body.style.overflow = '';
}

// ---------- Tabs ----------
document.querySelectorAll('.tab').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
  document.querySelectorAll('main .panel').forEach(p => p.classList.add('hidden'));
  const tab = btn.dataset.tab;
  const labels = { dashboard: 'Dashboard', websites: 'Website', generate: 'Generate Artikel', articles: 'Artikel' };
  $('#topbar-section').textContent = labels[tab] || 'Dashboard';
  $('#tab-' + tab).classList.remove('hidden');
  loaders[tab]?.();
}));

// ---------- Theme ----------
function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  const toggleBtn = $('#theme-toggle');
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-label', isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap');
    toggleBtn.setAttribute('aria-pressed', String(isDark));
  }
}

applyTheme(localStorage.getItem('theme') || 'light');

$('#theme-toggle')?.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('theme', next);
  applyTheme(next);
});

const loaders = {
  dashboard: async () => {
    kpiSkeleton();
    $('#job-rows').innerHTML = tableSkeleton(5, 5);
    try {
      await api('/cron/process-scheduled', { method: 'POST', body: {} });
    } catch (err) {
      if (err.status !== 401) console.warn(err.message);
    }
    const d = await api('/dashboard');
    $('#stat-websites').textContent = d.websites;
    $('#stat-articles').textContent = d.published;
    $('#stat-scheduled').textContent = d.scheduled;
    const jobs = await api('/jobs');
    const statusLabel = {
      queued: ['neutral', 'Menunggu'],
      processing: ['warn', 'Diproses'],
      published: ['ok', 'Terpublish'],
      failed: ['bad', 'Gagal'],
    };
    window.__currentJobs = jobs;
    const activeFilter = document.querySelector('.filter-btn.active')?.dataset.jobFilter || 'all';
    const visibleJobs = activeFilter === 'all'
      ? jobs
      : jobs.filter(j => (statusLabel[j.status]?.[1] || j.status) === activeFilter);
    $('#job-rows').innerHTML = visibleJobs.map(j => {
      const [cls, label] = statusLabel[j.status] || ['neutral', j.status];
      const schedule = j.scheduled_at
        ? new Date(j.scheduled_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' })
        : '-';
      const previewId = j.generated_article_id || j.published_article_id;
      const result = previewId
        ? `<button class="btn small" data-view-article="${previewId}">Lihat artikel</button>
           ${j.article_wp_link ? `<a class="btn small" href="${esc(j.article_wp_link)}" target="_blank" rel="noopener">Buka WordPress</a>` : ''}`
        : esc(j.error || '-');
      return `<tr>
        <td>${esc(j.keyword)}</td>
        <td>${esc(j.website_name || '-')}</td>
        <td>${esc(schedule)} WIB</td>
        <td><span class="badge ${cls}">${label}</span></td>
        <td>${result}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="5" class="empty-row">Tidak ada keyword pada filter ini</td></tr>';
  },
  websites: loadWebsites,
  generate: loadWebsiteOptions,
  articles: loadArticles,
};

document.querySelectorAll('.filter-btn').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(btn => btn.classList.remove('active'));
    button.classList.add('active');
    loaders.dashboard().catch(() => {});
  });
});

// ---------- Websites ----------
async function loadWebsites() {
  $('#website-rows').innerHTML = tableSkeleton(5, 4);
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
        contact_name: f.contact_name,
        contact_phone: f.contact_phone,
        audience: f.audience,
        location: f.location,
        website_id: Number(f.website_id) || null,
        mode: f.mode,
        date: nowWib,
      },
    });
    const jobs = r.jobs || [];
    $('#generate-msg').textContent = `${jobs.length} keyword masuk antrian posting. Gap acak 2–4 jam, maksimal 3 artikel/hari.`;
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
    <div class="preview-body">${a.content_html}</div>`;
}

// ---------- Articles ----------
async function loadArticles() {
  $('#article-rows').innerHTML = tableSkeleton(6, 5);
  const rows = await api('/articles');
  $('#article-rows').innerHTML = rows.map(a => `
    <tr>
      <td>${a.id}</td><td>${esc(a.keyword)}</td><td>${scoreBadge(a.seo_score)}</td><td>${scoreBadge(a.geo_score)}</td>
      <td>${badge(a.status)}</td>
      <td></td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted">Belum ada artikel</td></tr>';
}

// ---------- Startup ----------
let realtimeChannel = null;
let realtimeRefreshTimer = null;

async function setupRealtime() {
  if (realtimeChannel || !window.supabase) return;
  const config = await api('/realtime/config');
  const client = window.supabase.createClient(config.url, config.anonKey, {
    realtime: { params: { eventsPerSecond: 5 } },
  });
  const refresh = () => {
    clearTimeout(realtimeRefreshTimer);
    realtimeRefreshTimer = setTimeout(() => {
      const dashboardTab = document.querySelector('.tab[data-tab="dashboard"]');
      if (dashboardTab?.classList.contains('active')) {
        loaders.dashboard().catch(() => {});
      }
    }, 250);
  };
  realtimeChannel = client.channel('seo-geo-jobs-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'article_jobs' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'articles' }, refresh)
    .subscribe();
}

async function enterApp() {
  showView(true);
  document.querySelector('.tab[data-tab="dashboard"]').click();
  setupRealtime().catch(() => {});
  if (!window.__schedulePolling) {
    window.__schedulePolling = setInterval(() => {
      if (!document.querySelector('.tab[data-tab="dashboard"]').classList.contains('active')) return;
      loaders.dashboard().catch(() => {});
    }, 60 * 1000);
  }
}

(async function init() {
  try {
    await api('/auth/me');
    await enterApp();
  } catch {
    showView(false);
  }
})();
