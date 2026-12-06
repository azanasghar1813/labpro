// Official WhatsApp Business API provider (DEFAULT).
// Meta Graph API v20.0 — POST /<phone-number-id>/messages with a Bearer
// token. Text, media (uploaded first to /<phone-number-id>/media, then
// sent by media id) and approved templates are supported. No QR login,
// no browser automation: the connection is the Meta credentials.
//
// This provider sends NOTHING when the credentials are absent: `ready()`
// is false and `send()` throws a not-configured error, so the agent can
// never report a fake success.
const fs = require('fs');
const path = require('path');
const { detectTemplate } = require('../templates');

const GRAPH = 'https://graph.facebook.com/v20.0';

function digitsOnly(phone) {
  return String(phone || '').replace(/\D/g, '');
}

class BusinessProvider {
  constructor(config) {
    this.config = config;
    this.name = 'whatsapp-business';
    this.label = 'WhatsApp Business API (official)';
  }

  ready() {
    return Boolean(this.config.phoneNumberId && this.config.apiToken);
  }

  status() {
    if (!this.ready()) {
      return { state: 'not-configured', reason: 'WhatsApp Business credentials not configured' };
    }
    return { state: 'ready', reason: null };
  }

  async graph(pathSuffix, options) {
    const res = await fetch(`${GRAPH}/${this.config.phoneNumberId}${pathSuffix}`, {
      ...options,
      signal: options?.signal || AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${this.config.apiToken}`,
        ...(options?.headers || {}),
      },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = body.error && body.error.message ? body.error.message : `HTTP ${res.status}`;
      throw new Error(`WhatsApp Business API error: ${detail}`);
    }
    return body;
  }

  // Upload a local media file to Meta and return its media id.
  async uploadMedia(mediaPath) {
    const stat = fs.statSync(mediaPath);
    if (!stat.isFile()) throw new Error('Media path is not a file.');
    if (stat.size > this.config.maxFileBytes) throw new Error('Media file is larger than 10 MB.');
    const ext = path.extname(mediaPath).toLowerCase();
    const mime = ext === '.pdf' ? 'application/pdf'
      : ext === '.png' ? 'image/png'
      : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg'
      : ext === '.webp' ? 'image/webp'
      : 'application/octet-stream';
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('file', new Blob([fs.readFileSync(mediaPath)], { type: mime }), path.basename(mediaPath));
    const res = await fetch(`${GRAPH}/${this.config.phoneNumberId}/media`, {
      method: 'POST',
      signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${this.config.apiToken}` },
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = body.error && body.error.message ? body.error.message : `HTTP ${res.status}`;
      throw new Error(`WhatsApp Business media upload failed: ${detail}`);
    }
    return body.id;
  }

  // Send one message. Returns { messageId }. Throws on any failure —
  // the caller turns that into the contract's 400 {success:false}.
  async send({ phone, message, mediaPath }) {
    if (!this.ready()) throw new Error('WhatsApp Business credentials not configured');
    const to = digitsOnly(phone);
    if (!to) throw new Error('Send failed');
    let payload;
    if (mediaPath) {
      if (!fs.existsSync(mediaPath)) throw new Error('Send failed');
      const mediaId = await this.uploadMedia(mediaPath);
      const ext = path.extname(mediaPath).toLowerCase();
      const isImage = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext);
      payload = {
        messaging_product: 'whatsapp',
        to,
        type: isImage ? 'image' : 'document',
        [isImage ? 'image' : 'document']: {
          id: mediaId,
          ...(isImage ? { caption: message || '' } : { caption: message || '', filename: path.basename(mediaPath) }),
        },
      };
    } else if (message) {
      // Approved-template mapping: a Welcome / Report Ready message is
      // sent as its Meta template when one is configured (same
      // {placeholders}, same values); otherwise plain text.
      const detected = detectTemplate(message);
      const templateName = detected && detected.kind === 'welcome'
        ? this.config.welcomeTemplate
        : detected && detected.kind === 'report-ready'
          ? this.config.reportReadyTemplate
          : '';
      if (detected && templateName) {
        payload = {
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template: {
            name: templateName,
            language: { code: this.config.templateLanguage },
            components: [{ type: 'body', parameters: detected.params.map((text) => ({ type: 'text', text: String(text) })) }],
          },
        };
      } else {
        payload = {
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { preview_url: false, body: message },
        };
      }
    } else {
      throw new Error('Send failed');
    }
    const body = await this.graph('/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const messageId = body.messages && body.messages[0] && body.messages[0].id;
    if (!messageId) throw new Error('Send failed');
    return { messageId };
  }
}

module.exports = BusinessProvider;
