// Preload: exposes a minimal, safe bridge to the renderer window.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('agent', {
  getState: () => ipcRenderer.invoke('get-state'),
  getJobs: () => ipcRenderer.invoke('get-jobs'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  openJobsFolder: () => ipcRenderer.invoke('open-jobs-folder'),
  onState: (cb) => ipcRenderer.on('agent-state', (event, state) => cb(state)),
});
