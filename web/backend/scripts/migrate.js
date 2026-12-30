// Runs every migration in migrations/ in filename order, once each.
// Records applied migrations in schema_migrations so re-runs are safe.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config');

async function main() {
  const workflowOnly = process.argv[2] === '--workflow';
  if (process.argv.length > (workflowOnly ? 3 : 2)) throw new Error('Usage: node scripts/migrate.js [--workflow]');
  if (workflowOnly && !config.db.ssl && !['localhost','127.0.0.1','::1'].includes(config.db.host)) {
    throw new Error('Remote workflow migration requires TLS');
  }
  const conn = await mysql.createConnection({
    host: config.db.host, port: config.db.port, user: config.db.user,
    password: config.db.password, database: config.db.database, multipleStatements: true,
    ...(config.db.ssl ? { ssl: config.db.ssl } : {}),
  });
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename VARCHAR(255) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);

  const [[server]] = await conn.query('SELECT VERSION() AS version');
  const mysql8 = /^8[.]/.test(server.version) && !/MariaDB|TiDB/i.test(server.version);
  const [applied] = await conn.query('SELECT filename FROM schema_migrations');
  const done = new Set(applied.map((r) => r.filename));

  const dir = path.join(__dirname, '..', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (workflowOnly && !/^(009_case_specimen|011_printable_range|012_workflow|013_specimen_events|014_review)\.sql$/.test(file)) continue;
    if (done.has(file)) { console.log(`skip   ${file} (already applied)`); continue; }
    let sql = fs.readFileSync(path.join(dir, file), 'utf8');
    // Schema-only repair leaves the clinical backfill and lab defaults pending.
    const partial = workflowOnly && file === '013_specimen_events.sql';
    if (partial) {
      sql = [
        "ALTER TABLE case_tests ADD COLUMN IF NOT EXISTS sample_state VARCHAR(16) NOT NULL DEFAULT 'WAITING';",
        "ALTER TABLE case_tests ADD COLUMN IF NOT EXISTS sample_events JSON NULL;",
      ].join('\n');
    }
    if (mysql8) {
      // MySQL 8 lacks MariaDB's conditional column/index DDL. Only translate
      // these standalone statements, leaving other migration SQL intact.
      const [cols] = await conn.query('SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.columns WHERE table_schema=DATABASE()');
      const [keys] = await conn.query('SELECT TABLE_NAME AS t, INDEX_NAME AS c FROM information_schema.statistics WHERE table_schema=DATABASE()');
      sql = sql.replace(/^ALTER TABLE (\w+)\s+ADD COLUMN IF NOT EXISTS (\w+)([^;]*);/gmi,
        (stmt,t,c) => cols.some(row=>row.t===t && row.c===c) ? '' : stmt.replace('IF NOT EXISTS ', ''));
      sql = sql.replace(/^CREATE (?:UNIQUE )?INDEX IF NOT EXISTS (\w+) ON (\w+)[^;]*;/gmi,
        (stmt,c,t) => keys.some(row=>row.t===t && row.c===c) ? '' : stmt.replace('IF NOT EXISTS ', ''));
    }
    if (sql.replace(/^--.*$/gm,'').trim()) await conn.query(sql);
    if (partial) {
      console.log('013 schema only, legacy sample states and lab settings untouched');
      continue;
    }
    await conn.query('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
    console.log(`applied ${file}`);
  }
  await conn.end();
  console.log('Migrations complete.');
}

main().catch((err) => { console.error(err.message); process.exit(1); });
