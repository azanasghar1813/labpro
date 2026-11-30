const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('labproAgent', {
  getStatus: () => ipcRenderer.invoke('agent:status'),
  syncNow: () => ipcRenderer.invoke('agent:sync-now'),
});
