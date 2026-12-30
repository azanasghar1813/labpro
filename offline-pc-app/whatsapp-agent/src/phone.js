// Accept international numbers and normalize Pakistani mobile numbers.
module.exports = function normalizePhone(value) {
  let digits = String(value || '').trim().replace(/[()+ .-]/g, '');
  if (/^03[0-9]{9}$/.test(digits)) digits = '92' + digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!/^[1-9][0-9]{6,14}$/.test(digits)) throw new Error('Invalid phone number');
  return digits;
};
