// Central configuration, driven by environment variables.
// Defaults are dev-only; staging/prod must set real values in .env.
const crypto = require('crypto');
require('dotenv').config();

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name} (see .env.example)`);
  return v;
}

function requiredProdSecret(name) {
  const v = required(name);
  if (/^change-me/i.test(v)) {
    throw new Error(`Unsafe placeholder value for ${name} in production (see .env.example)`);
  }
  return v;
}

const env = process.env.NODE_ENV || 'development';
const devEphemeralJwtSecret = crypto.randomBytes(32).toString('hex');
const rawExpiresIn = (process.env.JWT_EXPIRES_IN || '12h').trim();
const jwtExpiresIn = /^(\d+[smhdwy]?)$/i.test(rawExpiresIn) ? rawExpiresIn : '12h';

module.exports = {
  env,
  port: parseInt(process.env.PORT || '4000', 10),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'lims_app',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'lims',
    ...(process.env.DB_SSL === 'true' ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } } : {}),
    dateStrings: true,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  },
  jwt: {
    // In production a missing or placeholder secret is a hard failure.
    secret: env === 'production' ? requiredProdSecret('JWT_SECRET') : (process.env.JWT_SECRET || devEphemeralJwtSecret),
    expiresIn: jwtExpiresIn,
  },
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:4173')
    .split(',').map((s) => s.trim()).filter(Boolean),
  apiPublicUrl: process.env.API_PUBLIC_URL || 'http://localhost:4000/api/v2/',
  // Public origin of the web app (frontend) — used for the "Track Online"
  // QR link printed on slips and reports (Phase 2).
  publicAppUrl: process.env.PUBLIC_APP_URL || 'http://localhost:4173',
  // Multi-PC offline identifiers (empty/0 on the cloud server; e.g. 'A'/'B'
  // and 10000000/20000000 on offline lab PCs to prevent MRN/case_id collisions).
  offlinePcCode: (process.env.OFFLINE_PC_CODE || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2),
  offlineMrnOffset: parseInt(process.env.OFFLINE_MRN_OFFSET || '0', 10) || 0,
};
