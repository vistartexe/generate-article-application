// Semua request WordPress memakai Application Password (Basic Auth) dari backend.
// Header Authorization dibangun sekali tanpa spasi tambahan.
function authHeader(username, appPassword) {
  const cleanUser = String(username || '').trim();
  const cleanPassword = String(appPassword || '').replace(/\s+/g, '');
  const token = Buffer.from(`${cleanUser}:${cleanPassword}`).toString('base64');
  return `Basic ${token}`;
}

function normalizeBase(url) {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/wp-admin$/i, '')
    .replace(/\/wp-json(?:\/.*)?$/i, '');
}

async function wpFetch(site, endpoint, options = {}) {
  const base = normalizeBase(site.url);
  let res;
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: authHeader(site.username, site.app_password),
    'User-Agent': 'SEO-GEO-Studio/1.0',
    ...(options.headers || {}),
  };

  const [route, query = ''] = endpoint.split('?');
  const restParams = new URLSearchParams(query);
  restParams.set('rest_route', `/${route}`);

  const urls = [
    `${base}/wp-json/${route}${query ? `?${query}` : ''}`,
    `${base}/?${restParams.toString()}`,
  ];

  for (const url of urls) {
    try {
      res = await fetch(url, { ...options, headers });
    } catch {
      return { status: 0, ok: false, data: { message: `Tidak bisa terhubung ke ${base}. Periksa URL dan koneksi internet.` } };
    }

    if (res.ok || res.status !== 403 && res.status !== 404) break;
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

// Tes koneksi: user terautentikasi dan endpoint posts bisa diakses.
async function testConnection(site) {
  const me = await wpFetch(site, 'wp/v2/users/me?context=edit');
  if (!me.ok) {
    return { ok: false, status: me.status, message: describeError(me) };
  }
  const caps = me.data?.capabilities || {};
  if (!caps.publish_posts && !caps.edit_posts) {
    return { ok: false, status: 403, message: 'User tidak punya izin membuat post' };
  }
  return { ok: true, status: me.status, user: me.data.name || me.data.slug };
}

// status: 'draft' (default) atau 'publish' untuk langsung tayang.
async function createDraft(site, article, status = 'draft') {
  const postBody = {
    title: article.title,
    content: article.content_html,
    slug: article.slug,
    status,
    excerpt: article.meta_description || '',
  };
  let res = await wpFetch(site, 'wp/v2/posts', {
    method: 'POST',
    body: JSON.stringify({
      ...postBody,
      meta: {
        _yoast_wpseo_focuskw: article.keyword || '',
        _yoast_wpseo_metadesc: article.meta_description || '',
        _yoast_wpseo_title: article.meta_title || article.title || '',
      },
    }),
  });
  if (!res.ok && res.status === 400) {
    res = await wpFetch(site, 'wp/v2/posts', {
      method: 'POST',
      body: JSON.stringify(postBody),
    });
  }
  if (!res.ok) {
    return { ok: false, status: res.status, message: describeError(res) };
  }
  const postId = res.data?.id;
  if (postId) {
    await wpFetch(site, `wp/v2/posts/${postId}`, {
      method: 'POST',
      body: JSON.stringify({
        meta: {
          _yoast_wpseo_focuskw: article.keyword || '',
          _yoast_wpseo_metadesc: article.meta_description || '',
          _yoast_wpseo_title: article.meta_title || article.title || '',
        },
      }),
    });
  }
  return { ok: true, id: res.data.id, link: res.data.link };
}

async function getPost(site, wpPostId) {
  const res = await wpFetch(site, `wp/v2/posts/${wpPostId}?context=edit`);
  if (!res.ok) {
    return { ok: false, status: res.status, message: describeError(res), data: res.data };
  }
  return { ok: true, status: res.status, post: res.data };
}

async function syncYoast(site, article) {
  if (!article.wp_post_id) {
    return { ok: false, status: 400, message: 'Artikel belum dibuat sebagai draft atau publish di WordPress.' };
  }
  const res = await wpFetch(site, `wp/v2/posts/${article.wp_post_id}`, {
    method: 'POST',
    body: JSON.stringify({
      meta: {
        _yoast_wpseo_focuskw: article.keyword || '',
        _yoast_wpseo_metadesc: article.meta_description || '',
        _yoast_wpseo_title: article.meta_title || article.title || '',
      },
    }),
  });
  if (!res.ok) {
    return { ok: false, status: res.status, message: describeError(res), missing: isMissingPost(res) };
  }
  return { ok: true, id: res.data.id, link: res.data.link };
}

function isMissingPost(res) {
  const code = res?.data && typeof res.data === 'object' ? res.data.code : '';
  return res?.status === 404 || code === 'rest_post_invalid_id';
}

function describeError(res) {
  const detail = res.data && typeof res.data === 'object' ? res.data.message || res.data.code : '';
  if (res.status === 401) return `Autentikasi gagal (401). Periksa username dan Application Password. ${detail}`.trim();
  if (res.status === 403) return `Akses ditolak (403). Kemungkinan WAF/plugin keamanan atau header Authorization diblokir hosting. ${detail}`.trim();
  if (res.status === 404) return `Endpoint REST tidak ditemukan (404). Periksa URL dan permalink WordPress. ${detail}`.trim();
  return `WordPress HTTP ${res.status}. ${detail}`.trim();
}

module.exports = { testConnection, createDraft, getPost, syncYoast, isMissingPost, authHeader, normalizeBase };
