// Formula evaluation (§3.23) — shared by the admin API (validation /
// preview) and the results-save hook (derived values are computed when
// the "invoke" parameter is entered).
//
// Formulas use {taid} tokens (e.g. WBC {28591}), {age} and {sex}.
// They are evaluated with mathjs — never raw eval() on user input.
// Supported: + - * / ^ ( ) MIN( MAX( IF(cond, a, b) and comparisons.
// IF is rewritten to mathjs's ternary form before evaluation.
const { create, all } = require('mathjs');

const math = create(all, {});
const mathEvaluate = math.evaluate.bind(math);
// Disable matrix/allocation/meta functions to prevent memory-exhaustion DoS (B-M15).
const blockedFns = {};
for (const fn of ['ones', 'zeros', 'range', 'identity', 'eye', 'matrix', 'sparse', 'diag', 'kron', 'resize', 'reshape', 'import', 'createUnit', 'evaluate', 'parse', 'compile', 'simplify', 'derivative']) {
  blockedFns[fn] = () => { throw new Error(`Function "${fn}" is not allowed in formulas.`); };
}
math.import(blockedFns, { override: true });

// Rewrite IF(cond, a, b) -> ((cond) ? (a) : (b)), handling nested IFs by
// scanning for balanced parentheses.
function rewriteIf(expr) {
  let out = expr;
  for (let guard = 0; guard < 20; guard += 1) {
    const idx = out.toUpperCase().indexOf('IF(');
    if (idx === -1) return out;
    // Find the matching close paren for this IF(.
    let depth = 0;
    let end = -1;
    for (let i = idx + 2; i < out.length; i += 1) {
      if (out[i] === '(') depth += 1;
      else if (out[i] === ')') { depth -= 1; if (depth === 0) { end = i; break; } }
    }
    if (end === -1) throw new Error('Unbalanced parentheses in IF(.');
    const inner = out.slice(idx + 3, end);
    const parts = splitTopLevel(inner);
    if (parts.length !== 3) throw new Error('IF( needs exactly 3 arguments: IF(condition, valueIfTrue, valueIfFalse).');
    out = `${out.slice(0, idx)}(${parts[0]} ? ${parts[1]} : ${parts[2]})${out.slice(end + 1)}`;
  }
  throw new Error('Too many nested IF( calls in formula.');
}

// Split a comma list on top-level commas only (ignoring nested parens).
function splitTopLevel(s) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  parts.push(cur.trim());
  return parts;
}

// Extract the {token} references used by a formula.
function extractTokens(formulaText) {
  const tokens = [];
  const re = /\{([^{}]+)\}/g;
  let m;
  while ((m = re.exec(formulaText)) !== null) tokens.push(m[1].trim());
  return tokens;
}

// Evaluate a formula against a value map:
//   values: { '28591': 7.5, ..., age: 30, sex: 'male' }
// Returns a finite number, or throws with a human-readable reason.
function evaluateFormula(formulaText, values) {
  if (typeof formulaText !== 'string' || !formulaText.trim()) {
    throw new Error('Formula is empty.');
  }
  const tokens = extractTokens(formulaText);
  const scope = {};
  const isFemale = String(values.sex || '').toLowerCase().startsWith('f');
  for (const token of tokens) {
    const key = token.toLowerCase();
    if (key === 'age') {
      if (values.age === undefined || values.age === null) throw new Error('Formula uses {age} but no patient age is available.');
      scope.age = Number(values.age);
    } else if (key === 'sex') {
      scope.sex = isFemale ? 'female' : 'male';
    } else if (/^\d+$/.test(token)) {
      const v = values[token];
      if (v === undefined || v === null || String(v).trim() === '') {
        throw new Error(`Formula needs a value for parameter {${token}} which has no result yet.`);
      }
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Error(`Value for parameter {${token}} is not a number.`);
      scope[`t${token}`] = n;
    } else {
      throw new Error(`Unknown formula token {${token}}. Use {taid} numbers, {age} or {sex}.`);
    }
  }
  // {28591} -> t28591 ; {age}/{sex} -> age/sex.
  let expr = formulaText
    .replace(/\{(\d+)\}/g, 't$1')
    .replace(/\{(age|sex)\}/gi, (_, k) => k.toLowerCase())
    .replace(/\b(MIN|MAX)\s*\(/gi, (_, fn) => `${fn.toLowerCase()}(`)
    .replace(/(?<![!<>=])=(?!=)/g, '==')
    .replace(/\bsex\s*(==|!=)\s*['"](male|female)['"]/gi, (_, op, val) => {
      const match = (val.toLowerCase() === 'female') === isFemale;
      return (op === '==' ? match : !match) ? '1' : '0';
    });
  expr = rewriteIf(expr);
  // Only the characters an arithmetic formula needs may appear.
  if (/[^0-9a-zA-Z_+\-*/^().,?:<>=!&| \t'"\n\r]/.test(expr)) {
    throw new Error('Formula contains characters that are not allowed.');
  }
  let result;
  try {
    result = mathEvaluate(expr, scope);
  } catch (err) {
    throw new Error(`Formula could not be evaluated: ${err.message}`);
  }
  const n = Number(result);
  if (!Number.isFinite(n)) throw new Error('Formula did not produce a number.');
  return n;
}

// Round to the requested decimals (default 1, as in §3.23).
function roundTo(value, decimals) {
  const d = Math.max(0, Math.min(6, Number(decimals) || 0));
  const f = 10 ** d;
  return Math.round((value + Number.EPSILON) * f) / f;
}

module.exports = { evaluateFormula, extractTokens, roundTo };
