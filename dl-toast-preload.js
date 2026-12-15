const { contextBridge, ipcRenderer } = require('electron');

// The floating download toast's only bridge: receives download state and sends button actions / hover state.
contextBridge.exposeInMainWorld('dlToast', {
  onUpdate: (fn) => ipcRenderer.on('dl-toast:update', (_e, data) => fn(data)),
  act: (action) => ipcRenderer.send('dl-toast:act', action),
  hover: (on) => ipcRenderer.send('dl-toast:hover', !!on),
  size: (w, h) => ipcRenderer.send('dl-toast:size', w, h),
});
