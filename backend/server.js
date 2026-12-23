const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');
const apiRouter = require('./routes/api');

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function ensureSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  // Jika belum diset, buat secret acak dan simpan di data/ agar sesi tetap valid saat restart.
  const file = process.env.VERCEL
    ? path.join(require('os').tmpdir(), 'seo-geo-session.secret')
    : path.join(__dirname, '..', 'data', 'session.secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret);
  return secret;
}

function seedAdmin() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.warn('ADMIN_EMAIL / ADMIN_PASSWORD belum diset di .env; login admin tidak dibuat.');
    return;
  }
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (!exists) {
    db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)')
      .run(email, bcrypt.hashSync(password, 12));
    console.log(`Admin dibuat: ${email}`);
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(session({
  secret: ensureSessionSecret(),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'strict', secure: isProd, maxAge: 1000 * 60 * 60 * 8 },
}));

seedAdmin();

app.use('/api', apiRouter);
app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.use((req, res) => res.status(404).json({ error: 'Tidak ditemukan' }));

if (require.main === module) {
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`SEO & GEO Studio berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
