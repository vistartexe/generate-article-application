const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('./db');
const apiRouter = require('./routes/api');

const PORT = Number(process.env.PORT) || 3000;
async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.warn('ADMIN_EMAIL / ADMIN_PASSWORD belum diset di .env; login admin tidak dibuat.');
    return;
  }
  const exists = await db.get('SELECT id FROM users WHERE email = ?', [email]);
  if (!exists) {
    await db.run('INSERT INTO users (email, password_hash) VALUES (?, ?)', [email, bcrypt.hashSync(password, 12)]);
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
async function start() {
  await seedAdmin();
  app.use('/api', apiRouter);
  app.use(express.static(path.join(__dirname, '..', 'frontend')));
  app.use((req, res) => res.status(404).json({ error: 'Tidak ditemukan' }));

  if (require.main === module) {
    app.listen(PORT, '127.0.0.1', () => {
      console.log(`SEO & GEO Studio berjalan di http://localhost:${PORT}`);
    });
  }
}

start().catch(err => {
  console.error('Gagal memulai server:', err);
  process.exit(1);
});
module.exports = app;
