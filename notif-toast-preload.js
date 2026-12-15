const { contextBridge, ipcRenderer } = require('electron');

// Always-on-top clickable desktop toast bridge (check-ins, AI workspace prompts, and notifications).
contextBridge.exposeInMainWorld('notifToast', {
  onRender: (fn) => ipcRenderer.on('notif-toast:render', (_e, payload) => fn(payload)),
  act: (id, action) => ipcRenderer.send('notif-toast:act', { id, action }),
  hover: (id, on) => ipcRenderer.send('notif-toast:hover', { id, on: !!on }),
  size: (w, h) => ipcRenderer.send('notif-toast:size', { w, h }),
});
