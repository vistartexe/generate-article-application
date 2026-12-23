const path = require('path');
const os = require('os');
const fs = require('fs');

if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
  });

  let position = 0;
  function toPostgres(sql) {
    position = 0;
    return sql.replace(/\?/g, () => `$${++position}`);
  }

  module.exports = {
    kind: 'postgres',
    pool,
    async get(sql, params = []) {
      const result = await pool.query(toPostgres(sql), params);
      return result.rows[0] || null;
    },
    async all(sql, params = []) {
      const result = await pool.query(toPostgres(sql), params);
      return result.rows;
    },
    async run(sql, params = []) {
      const pgSql = toPostgres(sql);
      const withReturn = /^\s*INSERT\b/i.test(pgSql) && !/\bRETURNING\b/i.test(pgSql)
        ? `${pgSql} RETURNING id`
        : pgSql;
      const result = await pool.query(withReturn, params);
      return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id };
    },
  };
} else {
  const { DatabaseSync } = require('node:sqlite');
  const dataDir = process.env.VERCEL
    ? path.join(os.tmpdir(), 'seo-geo-studio')
    : path.join(__dirname, '..', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const sqlite = new DatabaseSync(path.join(dataDir, 'studio.db'));
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(fs.existsSync(path.join(__dirname, 'sqlite-schema.sql'))
    ? fs.readFileSync(path.join(__dirname, 'sqlite-schema.sql'), 'utf8')
    : '');

  module.exports = {
    kind: 'sqlite',
    async get(sql, params = []) {
      return sqlite.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return sqlite.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const result = sqlite.prepare(sql).run(...params);
      return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
    },
  };
}
