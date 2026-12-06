// System printer detection + printing, via the OS print spooler.
// Linux/macOS: CUPS (`lpstat`, `lp`). Windows: `wmic printer` for
// listing (printing itself goes through the Electron/Chromium path on
// Windows in a packaged build; on this VM there is no printer at all).
// When no system printer exists, jobs are NOT faked as printed: they
// are rendered to a PDF file and recorded with status "saved-to-file".
const { execFile } = require('child_process');

function run(cmd, args, timeoutMs = 5000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs }, (err, stdout) => {
      resolve({ ok: !err, stdout: String(stdout || ''), error: err ? err.message : null });
    });
  });
}

let cachedPrinters = null;
let cachedAt = 0;

// List printers the OS knows about. [] when CUPS is absent / no printer.
async function listPrinters() {
  if (cachedPrinters && Date.now() - cachedAt < 3000) return cachedPrinters;
  let printers = [];
  if (process.platform === 'win32') {
    const ps = await run('powershell', [
      '-NoProfile', '-NonInteractive', '-Command',
      'Get-Printer | Select-Object Name,@{Name="Default";Expression={$_.Default}},PrinterStatus | ConvertTo-Json -Compress',
    ]);
    if (ps.ok && ps.stdout.trim()) {
      try {
        const parsed = JSON.parse(ps.stdout);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        printers = list.filter((p) => p && p.Name).map((p) => ({
          name: String(p.Name),
          isDefault: Boolean(p.Default),
          status: String(p.PrinterStatus || 'unknown').toLowerCase(),
        }));
      } catch { /* fall through to wmic */ }
    }
    if (printers.length === 0) {
      const r = await run('wmic', ['printer', 'get', 'name,default', '/format:csv']);
      if (r.ok) {
        printers = r.stdout.split(/\r?\n/).slice(1)
          .map((l) => l.split(',').map((s) => s.trim()))
          .filter((p) => p[2])
          .map((p) => ({ name: p[2], isDefault: /TRUE/i.test(p[1] || ''), status: 'unknown' }));
      }
    }
    cachedPrinters = printers;
    cachedAt = Date.now();
    return printers;
  }
  const r = await run('lpstat', ['-p']);
  if (!r.ok) return [];
  const def = await run('lpstat', ['-d']);
  const defMatch = def.stdout.match(/system default destination:\s*(.+)/);
  const defName = defMatch ? defMatch[1].trim() : null;
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = line.match(/^printer\s+(\S+)\s+(.*)$/);
    if (m) printers.push({ name: m[1], isDefault: m[1] === defName, status: /idle/i.test(m[2]) ? 'idle' : m[2].trim() });
  }
  cachedPrinters = printers;
  cachedAt = Date.now();
  return printers;
}

// Send a PDF file to a system printer. Returns {ok, error}.
async function printFile(filePath, { printer, copies }) {
  if (printer && String(printer).trim().startsWith('-')) {
    return { ok: false, error: 'Invalid printer name.' };
  }
  if (process.platform === 'win32') {
    const safePath = String(filePath).replace(/'/g, "''");
    const safePrinter = printer ? String(printer).replace(/'/g, "''") : '';
    const count = Math.max(1, Math.min(20, Number(copies) || 1));
    const psCmd = safePrinter
      ? `for ($i=0; $i -lt ${count}; $i++) { Start-Process -FilePath '${safePath}' -Verb PrintTo -ArgumentList '${safePrinter}' -WindowStyle Hidden -Wait }`
      : `for ($i=0; $i -lt ${count}; $i++) { Start-Process -FilePath '${safePath}' -Verb Print -WindowStyle Hidden -Wait }`;
    const r = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', psCmd], 20000);
    return r.ok ? { ok: true } : { ok: false, error: r.error || 'Windows print command failed' };
  }
  const args = [];
  if (printer) args.push('-d', printer);
  if (copies && copies > 1) args.push('-n', String(copies));
  args.push(filePath);
  const r = await run('lp', args, 15000);
  return r.ok ? { ok: true } : { ok: false, error: r.error || 'lp command failed' };
}

module.exports = { listPrinters, printFile };
