const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dl', {
  api: (name, body) => ipcRenderer.invoke('api', name, body),
  bgUrl: f => ipcRenderer.invoke('bgUrl', f),
  onEvent: cb => ipcRenderer.on('ev', (e, ev) => cb(ev)),
});
