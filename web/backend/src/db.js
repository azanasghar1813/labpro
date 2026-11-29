// MySQL connection pool (mysql2/promise).
const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool(config.db);

// Fail fast with a clear message if the database is unreachable.
async function checkDb() {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
  } finally {
    conn.release();
  }
}

module.exports = { pool, checkDb };
