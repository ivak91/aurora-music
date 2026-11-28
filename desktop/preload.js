const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('auroraDesktop', {
  platform: process.platform,
  appVersion: '4.0.0',
  onMediaCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('media-command', listener);
    return () => ipcRenderer.removeListener('media-command', listener);
  },
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  onUpdateStatus: (callback) => {
    const listener = (_event, info) => callback(info);
    ipcRenderer.on('update-status', listener);
    return () => ipcRenderer.removeListener('update-status', listener);
  },
});
