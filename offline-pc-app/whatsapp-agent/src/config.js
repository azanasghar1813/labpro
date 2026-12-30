// Configuration for the WhatsApp agent. All values come from the
// environment (see .env.example). Meta credentials are NEVER invented:
// when they are absent the agent runs with sending disabled and says so.
const path = require('path');
const userConfig = path.join(process.env.APPDATA || require('os').homedir(), 'LabPro WhatsApp Agent', '.env');
require('dotenv').config({ path: [userConfig, path.join(__dirname, '..', '.env')] });
const pkg = require('../package.json');

const provider = (process.env.WHATSAPP_PROVIDER || 'business').trim().toLowerCase();
const parsedPort = parseInt(process.env.PORT || '3001', 10);

module.exports = {
  version: pkg.version || '1.0.0',
  host: process.env.HOST || '127.0.0.1',
  port: Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 3001,
  provider: provider === 'web' ? 'web' : 'business',
  phoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
  apiToken: (process.env.WHATSAPP_API_TOKEN || '').trim(),
  welcomeTemplate: (process.env.WHATSAPP_WELCOME_TEMPLATE || '').trim(),
  reportReadyTemplate: (process.env.WHATSAPP_REPORT_READY_TEMPLATE || '').trim(),
  templateLanguage: (process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US').trim(),
  corsOrigins: [
    'http://localhost:4173',
    'http://localhost:5173',
    'http://localhost:4200',
    ...(process.env.WEB_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean),
    ...(process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  ],
  updateUrl: (process.env.WHATSAPP_UPDATE_URL || 'http://localhost:4000/api/v2/agent-updates/whatsapp').trim(),
  maxFileBytes: 10 * 1024 * 1024, // 10 MB, same as the original dispatcher
  get configured() {
    if (this.provider === 'business') return Boolean(this.phoneNumberId && this.apiToken);
    return false;
  },
};
