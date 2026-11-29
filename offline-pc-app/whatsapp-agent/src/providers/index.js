// Provider factory: one /send contract, two transports behind it.
// "business" (default) is Meta's official WhatsApp Business API.
// "web" is the optional unofficial whatsapp-web.js automation (QR login).
// The rest of the agent never knows which one is active.
const BusinessProvider = require('./business');
const WebProvider = require('./whatsapp-web');

function createProvider(config, dataDir) {
  if (config.provider === 'web') return new WebProvider(config, dataDir);
  return new BusinessProvider(config);
}

module.exports = { createProvider };
