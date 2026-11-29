// Runs every migration in migrations/ in filename order, once each.
// Records applied migrations in schema_migrations so re-runs are safe.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config');

async function main() {
  const conn = await mysql.createConnection({
    host: config.db.host, port: config.db.port, user: config.db.user,
    password: config.db.password, database: config.db.database, multipleStatements: true,
    ...(config.db.ssl ? { ssl: config.db.ssl } : {}),
  });
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename VARCHAR(255) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);

  const [applied] = await conn.query('SELECT filename FROM schema_migrations');
  const done = new Set(applied.map((r) => r.filename));

  const dir = path.join(__dirname, '..', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (done.has(file)) { console.log(`skip   ${file} (already applied)`); continue; }
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    await conn.query(sql);
    await conn.query('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
    console.log(`applied ${file}`);
  }
  await conn.end();
  console.log('Migrations complete.');
}

main().catch((err) => { console.error(err.message); process.exit(1); });
