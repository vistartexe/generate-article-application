const path = require('path');
const os = require('os');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const dataDir = process.env.VERCEL
  ? path.join(os.tmpdir(), 'seo-geo-studio')
  : path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'studio.db'));
db.exec('PRAGMA foreign_keys = ON;');

// Migrasi sederhana: setiap statement idempotent.
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS websites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  username TEXT NOT NULL,
  app_password TEXT NOT NULL,
  last_status TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER REFERENCES websites(id) ON DELETE SET NULL,
  keyword TEXT NOT NULL,
  title TEXT,
  meta_title TEXT,
  meta_description TEXT,
  slug TEXT,
  content_html TEXT,
  seo_score INTEGER,
  geo_score INTEGER,
  seo_report TEXT,
  status TEXT NOT NULL DEFAULT 'generated',
  wp_post_id INTEGER,
  wp_link TEXT,
  error TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS article_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER REFERENCES websites(id) ON DELETE SET NULL,
  keyword TEXT NOT NULL,
  audience TEXT,
  location TEXT,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  published_article_id INTEGER,
  published_at TEXT,
  error TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
`);

module.exports = db;
