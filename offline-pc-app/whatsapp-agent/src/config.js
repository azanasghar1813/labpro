// Configuration for the WhatsApp agent. All values come from the
// environment (see .env.example). Meta credentials are NEVER invented:
// when they are absent the agent runs with sending disabled and says so.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const provider = (process.env.WHATSAPP_PROVIDER || 'business').trim().toLowerCase();

module.exports = {
  version: '1.0.0',
  host: process.env.HOST || '127.0.0.1',
  port: parseInt(process.env.PORT || '3001', 10),
  provider: provider === 'web' ? 'web' : 'business',
  // Official WhatsApp Business API credentials (Meta). Empty until Azan
  // provides them — see the ONE known blocker in the README.
  phoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
  apiToken: (process.env.WHATSAPP_API_TOKEN || '').trim(),
  // Approved Meta template names (optional; plain text when unset).
  welcomeTemplate: (process.env.WHATSAPP_WELCOME_TEMPLATE || '').trim(),
  reportReadyTemplate: (process.env.WHATSAPP_REPORT_READY_TEMPLATE || '').trim(),
  templateLanguage: (process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US').trim(),
  // CORS allowlist: our own app origins only (never vendor domains).
  corsOrigins: [
    'http://localhost:4173',
    'http://localhost:5173',
    ...(process.env.WEB_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean),
  ],
  updateUrl: (process.env.WHATSAPP_UPDATE_URL || 'http://localhost:4000/api/v2/agent-updates/whatsapp').trim(),
  maxFileBytes: 10 * 1024 * 1024, // 10 MB, same as the original dispatcher
  get configured() {
    // The Business provider is configured only with real Meta credentials.
    // The web provider is configured once its QR login completes (checked
    // at runtime by the provider itself).
    if (this.provider === 'business') return Boolean(this.phoneNumberId && this.apiToken);
    return false;
  },
};
