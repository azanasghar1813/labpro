// TayyahLab Pro Printing Agent — Electron main process.
// Tray app ("Running in background"); main window title:
// "TayyahLab Pro Printing Agent — Status: Running • Ready to print".
// Starts the local localhost:59160 server and provides Chromium
// printToPDF for HTML print jobs.
const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const config = require('./config');
const { createServer } = require('./server');
const { listPrinters } = require('./printers');
const { checkForUpdate } = require('../../shared/update-check');

const dataDir = app.getPath('userData');
const updatesDir = path.join(dataDir, 'updates');

let mainWindow = null;
let tray = null;
let renderWindow = null;
let server = null;
let lastEvent = null;
let lastUpdate = { message: 'Update check has not run yet.' };

function getRenderWindow() {
  if (renderWindow && !renderWindow.isDestroyed()) return renderWindow;
  renderWindow = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  return renderWindow;
}

async function renderPdf(html, pageSize) {
  const win = getRenderWindow();
  if (pageSize === 'thermal') {
    // Electron's printToPDF rejects custom micron page sizes, so thermal
    // (80 mm receipt) is expressed as CSS @page and honoured via
    // preferCSSPageSize instead.
    const css = '<style>@page{size:80mm 200mm;margin:0}</style>';
    const thermalHtml = html.includes('<head>') ? html.replace('<head>', `<head>${css}`) : `${css}${html}`;
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(thermalHtml)}`);
    return win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  }
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return win.webContents.printToPDF({ pageSize, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 560,
    title: 'TayyahLab Pro Printing Agent — Status: Running • Ready to print',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('close', (e) => {
    if (!app.quitting) { e.preventDefault(); mainWindow.hide(); }
  });
}

function createTray() {
  tray = new Tray(path.join(__dirname, 'renderer', 'tray.png'));
  const menu = Menu.buildFromTemplate([
    { label: 'Show Printing Agent', click: () => { mainWindow.show(); } },
    { label: 'Check for update', click: () => { void doUpdateCheck(true); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.quitting = true; app.quit(); } },
  ]);
  tray.setToolTip('Printing Agent — Running in background');
  tray.setContextMenu(menu);
  tray.on('click', () => mainWindow.show());
}

function pushState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('agent-state', { lastEvent, lastUpdate });
  }
}

async function doUpdateCheck(fromUi) {
  const result = await checkForUpdate({ manifestUrl: config.updateUrl, currentVersion: config.version, updatesDir });
  lastUpdate = result;
  lastEvent = { type: 'update', message: result.message, at: new Date().toISOString() };
  pushState();
  if (fromUi) dialog.showMessageBox(mainWindow, { message: result.message, title: 'Update check' });
  return result;
}

app.whenReady().then(async () => {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) { app.quit(); return; }
  app.on('second-instance', () => { if (mainWindow) mainWindow.show(); });

  server = createServer({
    renderPdf,
    dataDir,
    onEvent: (ev) => { lastEvent = { ...ev, at: new Date().toISOString() }; pushState(); },
  });
  try {
    await server.start();
  } catch (err) {
    lastEvent = { type: 'server-error', message: `Could not bind port ${config.port}: ${err.message}`, at: new Date().toISOString() };
  }
  createWindow();
  try { createTray(); } catch { /* tray unavailable on this desktop */ }
  void doUpdateCheck(false);
  setInterval(() => pushState(), 5000);

  ipcMain.handle('get-state', async () => ({
    ...(await server.statusPayload()),
    lastEvent,
    lastUpdate,
    printers: await listPrinters(),
  }));
  ipcMain.handle('get-jobs', async () => {
    const res = await fetch(`http://127.0.0.1:${config.port}/jobs`);
    return res.json();
  });
  ipcMain.handle('check-update', async () => doUpdateCheck(true));
  ipcMain.handle('open-jobs-folder', async () => {
    fs.mkdirSync(server.jobsDir, { recursive: true });
    await shell.openPath(server.jobsDir);
    return true;
  });
  ipcMain.handle('open-desktop-folder', async () => {
    let dir;
    try { dir = app.getPath('desktop'); } catch { dir = path.join(os.homedir(), 'Desktop'); }
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return true;
  });
});

app.on('window-all-closed', (e) => { e.preventDefault(); /* tray app: keep running */ });
let isQuitting = false;
app.on('before-quit', async (e) => {
  if (isQuitting) return;
  isQuitting = true;
  e.preventDefault();
  try {
    if (server) await server.stop();
  } finally {
    app.exit(0);
  }
});
