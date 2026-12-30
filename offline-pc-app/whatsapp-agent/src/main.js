// TayyahLab Pro WhatsApp Agent — Electron main process.
// Starts the local 127.0.0.1:3001 server, shows a small status window
// and a tray icon, registers the mywhatsapp:// deep link (only /send),
// and provides Chromium printToPDF for POST /render.
const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const { createServer } = require('./server');
const { createProvider } = require('./providers');
const resourcesUpdateCheck = path.join(process.resourcesPath || '', 'shared', 'update-check.js');
const { checkForUpdate } = require(fs.existsSync(resourcesUpdateCheck) ? resourcesUpdateCheck : '../../shared/update-check');

const dataDir = process.env.WA_DATA_DIR || path.join(__dirname, '..', 'data');
const updatesDir = path.join(app.getPath('userData'), 'updates');

let mainWindow = null;
let tray = null;
let server = null;
let provider = null;
let lastEvent = null;

// Fresh hidden Chromium window per render, recycled in finally with settle + timeout.
async function renderPdf(html, pageSize) {
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 1600,
    webPreferences: { offscreen: true, webSecurity: true, sandbox: true, javaScript: false },
  });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((r) => setTimeout(r, 250));
    const isThermal = pageSize === 'thermal';
    const pdfPromise = win.webContents.printToPDF({
      ...(isThermal ? { pageSize: { width: 3.15, height: 11.7 } } : { pageSize: pageSize || 'A4' }),
      preferCSSPageSize: true,
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('printToPDF timed out')), 15000));
    return await Promise.race([pdfPromise, timeoutPromise]);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 460,
    height: 560,
    title: 'TayyahLab Pro WhatsApp Agent',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('close', (e) => {
    // Closing the window hides the agent to the tray; the server keeps
    // running so the web app stays connected (like the original).
    if (!app.quitting) { e.preventDefault(); mainWindow.hide(); }
  });
}

function createTray() {
  try {
    tray = new Tray(path.join(__dirname, 'renderer', 'tray.png'));
    const menu = Menu.buildFromTemplate([
      { label: 'Show WhatsApp Agent', click: () => { mainWindow.show(); } },
      { label: 'Check for update', click: () => { void doUpdateCheck(true); } },
      { type: 'separator' },
      { label: 'Quit', click: () => { app.quitting = true; app.quit(); } },
    ]);
    tray.setToolTip('TayyahLab Pro WhatsApp Agent — Running in background');
    tray.setContextMenu(menu);
    tray.on('click', () => mainWindow.show());
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`Tray unavailable: ${err.message}`);
  }
}

function pushState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('agent-state', { ...server.agentState(), lastEvent });
  }
}

async function doUpdateCheck(fromUi) {
  const result = await checkForUpdate({ manifestUrl: config.updateUrl, currentVersion: config.version, updatesDir });
  lastEvent = { type: 'update', message: result.message, at: new Date().toISOString() };
  pushState();
  if (fromUi) dialog.showMessageBox(mainWindow, { message: result.message, title: 'Update check' });
  return result;
}

// Deep link: mywhatsapp:///send?phone=…&message=…&mediaPath=… (only /send).
async function handleDeepLink(url) {
  try {
    const u = new URL(url);
    if (u.hostname !== '' && u.pathname !== '/send' && u.hostname !== 'send') return;
    if (u.pathname !== '/send' && u.hostname !== 'send') return;
    const phone = u.searchParams.get('phone');
    const message = u.searchParams.get('message');
    const mediaPath = u.searchParams.get('mediaPath');
    if (!phone || (!message && !mediaPath)) return;
    const preview = message ? message.slice(0, 140) : `(file: ${mediaPath})`;
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Send', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Confirm WhatsApp Message',
      message: `Send WhatsApp message to ${phone}?`,
      detail: preview,
    });
    if (choice.response !== 0) return;
    const out = await provider.send({ phone, message, mediaPath });
    lastEvent = { type: 'sent', phone, messageId: out.messageId, at: new Date().toISOString() };
    pushState();
  } catch (err) {
    lastEvent = { type: 'send-failed', message: err.message, at: new Date().toISOString() };
    pushState();
  }
}

app.whenReady().then(async () => {
  // Single instance: a second launch forwards its deep link to this one.
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) { app.quit(); return; }
  app.on('second-instance', (event, argv) => {
    const link = argv.find((a) => a.startsWith('mywhatsapp://'));
    if (link) void handleDeepLink(link);
    if (mainWindow) mainWindow.show();
  });
  try { app.setAsDefaultProtocolClient('mywhatsapp'); } catch { /* protocol registration is best-effort on Linux */ }

  let desktopPath;
  try { desktopPath = app.getPath('desktop'); } catch { desktopPath = undefined; }
  provider = createProvider(config, dataDir);
  server = createServer({
    provider,
    renderPdf,
    desktopPath,
    onEvent: (ev) => { lastEvent = { ...ev, at: new Date().toISOString() }; pushState(); },
  });
  await server.start();
  if (provider.start) {
    // The optional whatsapp-web provider starts its QR login here; the
    // default Business provider has no start step (no QR login for it).
    provider.start(() => pushState()).catch((err) => {
      lastEvent = { type: 'provider-error', message: err.message, at: new Date().toISOString() };
    });
  }
  createWindow();
  createTray();
  // Auto-update check on launch (reports only; never installs silently).
  void doUpdateCheck(false);
  setInterval(() => pushState(), 5000);

  ipcMain.handle('get-state', () => ({ ...server.agentState(), lastEvent }));
  ipcMain.handle('send-test', async (event, { phone, message }) => {
    try {
      const out = await provider.send({ phone, message });
      return { success: true, messageId: out.messageId };
    } catch (err) { return { success: false, error: err.message }; }
  });
  ipcMain.handle('check-update', async () => doUpdateCheck(true));
  ipcMain.handle('open-desktop-folder', async () => {
    let dir;
    try { dir = app.getPath('desktop'); } catch { dir = path.join(require('os').homedir(), 'Desktop'); }
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return true;
  });

  const link = process.argv.find((a) => a.startsWith('mywhatsapp://'));
  if (link) void handleDeepLink(link);
});

app.on('window-all-closed', (e) => { e.preventDefault(); /* tray app: keep running */ });
let isQuitting = false;
app.on('before-quit', async (e) => {
  if (isQuitting) return;
  isQuitting = true;
  e.preventDefault();
  try {
    if (server) await server.stop();
    if (provider && typeof provider.destroy === 'function') await provider.destroy();
  } finally {
    app.exit(0);
  }
});
