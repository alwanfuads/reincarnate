// The few things the game may ask of Windows. client/src/app/desktop.ts knows the other side.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('reincarnateDesktop', {
  shell: () => ipcRenderer.invoke('shell'),
  alive: () => ipcRenderer.invoke('alive'),
  missing: (files) => ipcRenderer.invoke('missing', files),
  install: (release) => ipcRenderer.invoke('install', release),
  open: (url) => ipcRenderer.invoke('open', url),
  link: () => ipcRenderer.invoke('link'),
  onProgress: (f) => void ipcRenderer.on('progress', (_, percent) => f(percent)),
  onLink: (f) => void ipcRenderer.on('link', (_, url) => f(url)),
});
