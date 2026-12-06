// Barcode / QR label rendering (pdfkit + bwip-js + qrcode).
// Produces a one-label PDF: the code image centred with the text under
// it. A4 for laser sheets, 80 mm wide for thermal receipt printers.
const PDFDocument = require('pdfkit');
const bwipjs = require('bwip-js');
const QRCode = require('qrcode');

const THERMAL_WIDTH_PT = 226.77; // 80 mm in PDF points

async function codeImage({ text, kind }) {
  if (kind === 'qrcode') {
    return QRCode.toBuffer(text, { type: 'png', width: 240, margin: 1 });
  }
  return bwipjs.toBuffer({ bcid: 'code128', text: String(text), scale: 3, height: 12, includetext: false });
}

// Returns a Buffer with the label PDF. `format` is 'a4' or 'thermal'.
function barcodePdf({ text, kind = 'code128', format = 'a4' }) {
  return codeImage({ text, kind }).then((img) => new Promise((resolve, reject) => {
    const thermal = format === 'thermal';
    const doc = new PDFDocument({
      size: thermal ? [THERMAL_WIDTH_PT, 320] : 'A4',
      margins: thermal ? { top: 12, bottom: 12, left: 12, right: 12 } : { top: 36, bottom: 36, left: 40, right: 40 },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      const pageW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const imgW = Math.min(pageW, kind === 'qrcode' ? 180 : pageW);
      const x = doc.page.margins.left + (pageW - imgW) / 2;
      doc.image(img, x, doc.y, { width: imgW });
      doc.moveDown(0.4);
      const safeLabel = String(text).replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
      doc.font('Helvetica').fontSize(11).text(safeLabel, { align: 'center' });
      doc.end();
    } catch (err) { reject(err); }
  }));
}

module.exports = { barcodePdf, THERMAL_WIDTH_PT };
