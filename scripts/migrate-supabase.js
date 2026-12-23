require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL belum diset.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
});

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'backend', 'postgres-schema.sql'), 'utf8');
  await pool.query(sql);
  console.log('Migration Supabase/PostgreSQL berhasil.');
  await pool.end();
}

migrate().catch(async err => {
  console.error('Migration gagal:', err.message);
  await pool.end();
  process.exit(1);
});
