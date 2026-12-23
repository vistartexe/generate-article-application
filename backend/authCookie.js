const crypto = require('crypto');

function secret() {
  return process.env.SESSION_SECRET || 'development-only-session-secret';
}

function sign(value) {
  return crypto.createHmac('sha256', secret()).update(value).digest('base64url');
}

function createAuthCookie(userId) {
  const expiresAt = Date.now() + (8 * 60 * 60 * 1000);
  const value = `${userId}.${expiresAt}`;
  const secure = process.env.VERCEL ? '; Secure' : '';
  return `studio_auth=${encodeURIComponent(`${value}.${sign(value)}`)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${8 * 60 * 60}${secure}`;
}

function clearAuthCookie() {
  const secure = process.env.VERCEL ? '; Secure' : '';
  return `studio_auth=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

function readUserId(req) {
  const cookieHeader = req.headers.cookie || '';
  const pair = cookieHeader.split(';').map(v => v.trim()).find(v => v.startsWith('studio_auth='));
  if (!pair) return null;

  try {
    const token = decodeURIComponent(pair.slice(pair.indexOf('=') + 1));
    const lastDot = token.lastIndexOf('.');
    if (lastDot < 0) return null;
    const body = token.slice(0, lastDot);
    const signature = token.slice(lastDot + 1);
    const parts = body.split('.');
    if (parts.length !== 2) return null;
    const [rawUserId, rawExpiry] = parts;
    const expiry = Number(rawExpiry);
    if (!Number.isFinite(expiry) || expiry < Date.now()) return null;
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(sign(body)))) return null;
    const userId = Number(rawUserId);
    return Number.isInteger(userId) ? userId : null;
  } catch {
    return null;
  }
}

module.exports = { createAuthCookie, clearAuthCookie, readUserId };
