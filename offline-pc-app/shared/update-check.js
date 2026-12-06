// Shared update-check helper for the TayyahLab Pro desktop agents.
// Both agents check a remote manifest for a newer version, verify the
// download hash when one is offered, and save it under an updates folder.
// Nothing here installs anything silently: the caller decides what to do
// with a downloaded update (the agent UI reports it; applying it is a
// separate, explicit step).
//
// Two manifest shapes are supported:
//   JSON:  { "version": "1.0.1", "url": "https://…/agent-1.0.1.zip",
//            "size": 12345, "sha256": "…" }
//   INI/text (updates.txt style, Printing Agent):
//            Version=1.0.1
//            URL=https://…/agent-1.0.1.zip
//            Size=12345
//            SHA256=…
//            MD5=…
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Compare dotted versions: -1 when a < b, 0 when equal, 1 when a > b.
function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

// Parse a manifest body that may be JSON or updates.txt-style key=value.
function parseManifest(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) throw new Error('Update manifest is empty.');
  if (trimmed.startsWith('{')) {
    const j = JSON.parse(trimmed);
    return {
      version: j.version, url: j.url || j.downloadUrl || null,
      size: j.size ? Number(j.size) : null, sha256: j.sha256 || null, md5: j.md5 || null,
    };
  }
  const out = {};
  for (const line of trimmed.split(/\r?\n/)) {
    const m = line.match(/^\s*([^=:]+)\s*[=:]\s*(.+?)\s*$/);
    if (m) out[m[1].trim().toLowerCase()] = m[2].trim();
  }
  return {
    version: out.version, url: out.url || null,
    size: out.size ? Number(out.size) : null, sha256: out.sha256 || null, md5: out.md5 || null,
  };
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (d) => hash.update(d));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function md5File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (d) => hash.update(d));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

// Check `manifestUrl` for a newer version than `currentVersion`.
// When a newer version exists AND the manifest gives a download URL, the
// file is downloaded to `updatesDir` and its hashes verified.
// Returns { current, latest, upToDate, updateAvailable, downloadedPath,
//           message } — never throws for an unreachable manifest.
async function checkForUpdate({ manifestUrl, currentVersion, updatesDir, timeoutMs = 8000 }) {
  if (!manifestUrl) {
    return { current: currentVersion, latest: null, upToDate: true, updateAvailable: false, downloadedPath: null, message: 'No update URL configured.' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(manifestUrl, { signal: controller.signal, headers: { Accept: 'application/json, text/plain' } });
    } finally { clearTimeout(timer); }
    if (!res.ok) return { current: currentVersion, latest: null, upToDate: false, updateAvailable: false, downloadedPath: null, message: `Update check failed (HTTP ${res.status}).` };
    const manifest = parseManifest(await res.text());
    if (!manifest.version) return { current: currentVersion, latest: null, upToDate: false, updateAvailable: false, downloadedPath: null, message: 'Update manifest has no version.' };
    if (compareVersions(manifest.version, currentVersion) <= 0) {
      return { current: currentVersion, latest: manifest.version, upToDate: true, updateAvailable: false, downloadedPath: null, message: 'Your software is up to date' };
    }
    if (!manifest.url) {
      return { current: currentVersion, latest: manifest.version, upToDate: false, updateAvailable: true, downloadedPath: null, message: `Update ${manifest.version} is available (no download URL in the manifest).` };
    }
    fs.mkdirSync(updatesDir, { recursive: true });
    const fileName = path.basename(new URL(manifest.url).pathname) || `update-${manifest.version}`;
    const dest = path.join(updatesDir, fileName);
    const dl = await fetch(manifest.url, { signal: AbortSignal.timeout(Math.max(timeoutMs, 15000)) });
    if (!dl.ok) throw new Error(`Download failed (HTTP ${dl.status}).`);
    const buf = Buffer.from(await dl.arrayBuffer());
    if (manifest.size && buf.length !== manifest.size) throw new Error(`Download size mismatch (got ${buf.length}, expected ${manifest.size}).`);
    fs.writeFileSync(dest, buf);
    if (manifest.sha256) {
      const actual = await sha256File(dest);
      if (actual.toLowerCase() !== manifest.sha256.toLowerCase()) { fs.unlinkSync(dest); throw new Error('Download SHA256 mismatch — discarded.'); }
    }
    if (manifest.md5) {
      const actual = await md5File(dest);
      if (actual.toLowerCase() !== manifest.md5.toLowerCase()) { fs.unlinkSync(dest); throw new Error('Download MD5 mismatch — discarded.'); }
    }
    return { current: currentVersion, latest: manifest.version, upToDate: false, updateAvailable: true, downloadedPath: dest, message: `Update ${manifest.version} downloaded to ${dest}. Restart the agent to apply it.` };
  } catch (err) {
    return { current: currentVersion, latest: null, upToDate: false, updateAvailable: false, downloadedPath: null, message: `Update check failed: ${err.message}` };
  }
}

module.exports = { compareVersions, parseManifest, checkForUpdate };
