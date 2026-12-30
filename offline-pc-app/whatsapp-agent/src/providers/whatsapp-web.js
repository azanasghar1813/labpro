// OPTIONAL unofficial provider: whatsapp-web.js automation with QR login.
// This is the transport the original dispatcher used. It is DISABLED BY
// DEFAULT, clearly labelled unofficial, and kept only as a swappable
// provider behind the same /send contract (PDF §8: isolate it so it can be
// swapped later). Risks: the number can be banned, WhatsApp Web changes
// can break it without warning, there is no official support.
//
// whatsapp-web.js is an OPTIONAL dependency: it is only loaded when this
// provider is selected (WHATSAPP_PROVIDER=web). If it is not installed,
// this provider reports itself unavailable instead of crashing the agent.
const fs = require('fs');
const path = require('path');

class WebProvider {
  constructor(config, dataDir) {
    this.config = config;
    this.dataDir = dataDir;
    this.name = 'whatsapp-web';
    this.label = 'WhatsApp Web automation (UNOFFICIAL — whatsapp-web.js)';
    this.client = null;
    this.qrDataUrl = null;
    this.state = 'not-installed'; // not-installed | qr-needed | ready | error
    this.reason = null;
    this.Client = null;
    this.LocalAuth = null;
    this.MessageMedia = null;
    try {
      // Lazy load: the library is optional and heavy (Puppeteer + Chrome).
      // eslint-disable-next-line global-require
      const lib = require('whatsapp-web.js');
      this.Client = lib.Client;
      this.LocalAuth = lib.LocalAuth;
      this.MessageMedia = lib.MessageMedia;
      this.state = 'qr-needed';
    } catch (err) {
      this.reason = 'whatsapp-web.js is not installed. Run: npm install whatsapp-web.js';
    }
  }

  ready() {
    return this.state === 'ready' && Boolean(this.client);
  }

  status() {
    if (this.state === 'not-installed') return { state: 'not-installed', reason: this.reason };
    if (this.state === 'ready') return { state: 'ready', reason: null };
    if (this.state === 'qr-needed') return { state: 'qr-needed', reason: 'Scan the QR code in the agent window to sign in with WhatsApp.' };
    return { state: this.state, reason: this.reason };
  }

  getQr() {
    return this.qrDataUrl;
  }

  async start(onEvent) {
    if (!this.Client) return;
    const QRCode = require('qrcode');
    const executablePath = [
      process.env.PUPPETEER_EXECUTABLE_PATH,
      path.join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    ].find(candidate=>candidate && fs.existsSync(candidate));
    this.client = new this.Client({
      authStrategy: new this.LocalAuth({ dataPath: path.join(this.dataDir, 'wa-auth') }),
      puppeteer: { headless: true, executablePath },
    });
    this.client.on('qr', async (qr) => {
      this.qrDataUrl = await QRCode.toDataURL(qr);
      this.state = 'qr-needed';
      if (onEvent) onEvent({ type: 'qr', qrDataUrl: this.qrDataUrl });
    });
    this.client.on('ready', () => {
      this.state = 'ready';
      this.qrDataUrl = null;
      if (onEvent) onEvent({ type: 'ready' });
    });
    this.client.on('auth_failure', (msg) => {
      this.state = 'error';
      this.reason = `WhatsApp login failed: ${msg}`;
      if (onEvent) onEvent({ type: 'auth_failure', message: this.reason });
    });
    this.client.on('disconnected', (reason) => {
      this.state = 'qr-needed';
      this.reason = `WhatsApp disconnected: ${reason}`;
      if (onEvent) onEvent({ type: 'disconnected', message: this.reason });
    });
    try {
      await this.client.initialize();
    } catch (err) {
      this.state = 'error';
      this.reason = `WhatsApp Web launch failed: ${err.message}`;
      if (onEvent) onEvent({ type: 'error', message: this.reason });
    }
  }

  async destroy() {
    if (this.client) {
      try { await this.client.destroy(); } catch { /* ignore */ }
      this.client = null;
    }
  }

  async restart(onEvent) {
    await this.destroy();
    this.qrDataUrl = null;
    this.state = this.Client ? 'qr-needed' : 'not-installed';
    this.reason = null;
    await this.start(onEvent);
  }

  async send({ phone, message, mediaPath }) {
    if (!this.ready()) throw new Error('WhatsApp Web is not signed in');
    const to = `${require('../phone')(phone)}@c.us`;
    if (!to || to === '@c.us') throw new Error('Send failed');
    const registered = await this.client.isRegisteredUser(to).catch(() => false);
    if (!registered) throw new Error('Send failed');
    let sent;
    if (mediaPath) {
      if (!fs.existsSync(mediaPath)) throw new Error('Send failed');
      const media = this.MessageMedia.fromFilePath(mediaPath);
      sent = await this.client.sendMessage(to, media, { caption: message || '', waitUntilMsgSent: true });
    } else {
      if (!message) throw new Error('Send failed');
      sent = await this.client.sendMessage(to, message, { waitUntilMsgSent: true });
    }
    if (!sent || !sent.id) throw new Error('Send failed');
    return { messageId: sent.id._serialized || String(sent.id) };
  }
}

module.exports = WebProvider;
