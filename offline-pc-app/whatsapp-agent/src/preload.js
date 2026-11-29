// Preload: exposes a minimal, safe bridge to the renderer window.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('agent', {
  getState: () => ipcRenderer.invoke('get-state'),
  sendTest: (phone, message) => ipcRenderer.invoke('send-test', { phone, message }),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  openDesktopFolder: () => ipcRenderer.invoke('open-desktop-folder'),
  onState: (cb) => ipcRenderer.on('agent-state', (event, state) => cb(state)),
});
