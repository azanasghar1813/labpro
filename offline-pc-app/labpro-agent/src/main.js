// LabPro Unified Local Agent — Electron Main Process (Tray + Status Window).
const { app, BrowserWindow, Tray, Menu, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { startAgentServices } = require('./agent-server');

let mainWindow = null;
let tray = null;
let renderWindow = null;
let services = null;

function getRenderWindow() {
  if (renderWindow && !renderWindow.isDestroyed()) return renderWindow;
  renderWindow = new BrowserWindow({ show: false, webPreferences: { offscreen: true, sandbox: true, javaScript: false, webSecurity: true } });
  return renderWindow;
}

let renderQueue = Promise.resolve();
function renderPdf(html, pageSize) {
  const run = async () => {
    const win = getRenderWindow();
    if (pageSize === 'thermal') {
      const css = '<style>@page{size:80mm 200mm;margin:0}</style>';
      const thermalHtml = html.includes('<head>') ? html.replace('<head>', `<head>${css}`) : `${css}${html}`;
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(thermalHtml)}`);
      return win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
    }
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return win.webContents.printToPDF({ pageSize, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  };
  const next = renderQueue.then(run, run);
  renderQueue = next.catch(() => {});
  return next;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 460,
    title: 'LabPro Local Agent — Tayyaba Medical Centre & Clinical Laboratory',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('close', (e) => {
    if (!app.quitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const bundledTray = path.join(process.resourcesPath || '', 'bundled', 'printing-agent', 'src', 'renderer', 'tray.png');
  const iconPath = fs.existsSync(bundledTray)
    ? bundledTray
    : path.join(__dirname, '..', '..', 'printing-agent', 'src', 'renderer', 'tray.png');
  tray = new Tray(iconPath);
  tray.setToolTip('LabPro Local Agent — Running in background');
  const menu = Menu.buildFromTemplate([
    { label: 'Open LabPro Agent', click: () => { if (mainWindow) mainWindow.show(); } },
    { label: 'Sync Now', click: () => { if (services) void services.performSync(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => { if (mainWindow) mainWindow.show(); });
}

ipcMain.handle('agent:status', () => (services ? services.syncState : {}));
ipcMain.handle('agent:sync-now', async () => (services ? services.performSync() : {}));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  app.whenReady().then(async () => {
    services = await startAgentServices({ renderPdf, dataDir: app.getPath('userData') });
    createWindow();
    createTray();
  }).catch((err) => {
    // eslint-disable-next-line no-console
    console.error('LabPro Agent startup failed:', err);
    app.quit();
  });
}

app.on('before-quit', () => {
  app.quitting = true;
  if (services) services.stop();
});
