const { contextBridge, ipcRenderer } = require('electron');

// The lock screen's only bridge: the launcher owns the vault, this window only asks it to unlock, recover or reset.
contextBridge.exposeInMainWorld('vault', {
  status: () => ipcRenderer.invoke('vault:status'),
  unlock: (secret) => ipcRenderer.invoke('vault:unlock', secret),
  recover: (code, nextPassword) => ipcRenderer.invoke('vault:recover', code, nextPassword),
  reset: () => ipcRenderer.invoke('vault:reset'),
  quit: () => ipcRenderer.send('vault:quit'),
  onProgress: (fn) => {
    if (typeof fn !== 'function') return;
    ipcRenderer.on('vault:progress', (_event, message) => fn(message));
  },
});
