const cbcNames = new Set(['cbc', 'complete blood count (cbc)', 'cbc (dengue)']);
function isCbc(name) { return cbcNames.has(String(name).trim().toLowerCase()); }

function released(c) {
  return Number(c.is_verified) === 1 && ['READY', 'VERIFIED', 'PRINTED'].includes(c.status);
}

function validateLines(lines, catalog, packageRows) {
  if (!lines.length || lines.length !== catalog.length ||
      new Set(lines.map(x => Number(x.testId))).size !== lines.length) {
    throw new Error('Select each active test only once.');
  }
  if (catalog.filter(t => isCbc(t.name)).length > 1) throw new Error('Confirm one CBC option. Remove overlapping CBC orders.');
  const prices = new Map(catalog.map(t => [Number(t.id), Number(t.price)]));
  const bundles = new Map();
  for (const row of packageRows) {
    const id = Number(row.package_id);
    if (!bundles.has(id)) bundles.set(id, new Map());
    bundles.get(id).set(Number(row.test_id), Number(row.price));
  }
  const amounts = lines.map(line => {
    const id = Number(line.testId);
    const price = line.packageId ? bundles.get(Number(line.packageId))?.get(id) : prices.get(id);
    if (!Number.isFinite(price) || price < 0 || (line.price != null && Number(line.price) !== price))
      throw new Error('Test or package price changed. Review the order again.');
    if (line.dueAt && !Number.isFinite(Date.parse(line.dueAt))) throw new Error('Invalid test delivery time.');
    if (line.packageId) bundles.get(Number(line.packageId)).delete(id);
    return price;
  });
  for (const group of bundles.values()) {
    if (group.size) throw new Error('Select the complete package or remove it before booking.');
  }
  return amounts;
}
module.exports = { released, validateLines, isCbc };

function visit(row) {
  if (!row?.visit_patient) return row;
  const data = typeof row.visit_patient === 'string' ? JSON.parse(row.visit_patient) : row.visit_patient;
  const out = {...row};
  for (const key of ['full_name','phone','whatsapp_no','age','age_unit','gender','cnic','email','address','passport','flight','ward']) {
    if (Object.hasOwn(data,key)) out[key] = data[key];
  }
  delete out.visit_patient;
  return out;
}
module.exports.visit = visit;
