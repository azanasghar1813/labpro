// Welcome / Report Ready template mapping (PDF §4.1 / §8).
//
// The lab's Lab Setting templates use the same {placeholders} as the
// original:
//   Welcome:      "Dear {patient_name} ({age_gender}) Thank you for visiting
//                  us. Total Bill: {total_bill} Discount: {discount}
//                  Net Bill: {net_bill} Paid: {paid} Balance: {balance}"
//   Report Ready: "Dear {patient_name} Your report is ready. View it here:
//                  {report_link}"
//
// Meta's official API sends templates, not free text. When the operator has
// set WHATSAPP_WELCOME_TEMPLATE / WHATSAPP_REPORT_READY_TEMPLATE to the
// approved Meta template names, a message that matches one of the two
// templates is sent as that template with the same values as parameters.
// When no template name is configured, or a message matches neither
// template, it is sent as plain text. Detection never changes the text
// that is sent — it only chooses the transport shape.

// Extract the value after a "Label:" up to the next "Label:" or end.
function field(text, label, nextLabels) {
  const tail = nextLabels && nextLabels.length > 0
    ? `(?=\\s*(?:${nextLabels.map((l) => `${l}:`).join('|')})|$)`
    : '$';
  const pattern = new RegExp(`${label}:\\s*(.*?)\\s*${tail}`, 'i');
  const m = text.match(pattern);
  return m ? m[1].trim() : null;
}

function detectTemplate(message) {
  const text = String(message || '');
  if (/report is ready/i.test(text) && /view it here/i.test(text)) {
    const name = text.match(/Dear\s+(.+?)\s+Your report is ready/i);
    const link = text.match(/https?:\/\/\S+/);
    if (name && link) {
      return { kind: 'report-ready', params: [name[1].trim(), link[0].trim()] };
    }
    return null;
  }
  if (/thank you for visiting/i.test(text) && /total bill/i.test(text)) {
    const name = text.match(/Dear\s+(.+?)\s*(?:\(|$)/i);
    const ageGender = text.match(/Dear\s+[^()]*\(([^)]+)\)/);
    const total = field(text, 'Total Bill', ['Discount']);
    const discount = field(text, 'Discount', ['Net Bill']);
    const net = field(text, 'Net Bill', ['Paid']);
    const paid = field(text, 'Paid', ['Balance']);
    const balance = field(text, 'Balance', []);
    if (name && total && net && paid && balance !== null) {
      return {
        kind: 'welcome',
        params: [
          name[1].trim(),
          ageGender ? ageGender[1].trim() : '',
          total, discount || '0', net, paid, balance,
        ],
      };
    }
    return null;
  }
  return null;
}

module.exports = { detectTemplate };
