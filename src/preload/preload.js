'use strict'
// The only bridge between the page and the main process. The page gets no Node access.
const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('api', {
  chooseFile: () => ipcRenderer.invoke('book:chooseFile'),
  loadBook: file => ipcRenderer.invoke('book:load', file),
  savePosition: (file, progress) => ipcRenderer.invoke('book:savePosition', file, progress),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: patch => ipcRenderer.invoke('settings:set', patch),
  takePendingOpen: () => ipcRenderer.invoke('app:takePendingOpen'),
  openExternal: url => ipcRenderer.send('app:openExternal', url),
  // Path of a file dropped on the window (empty string if it has none).
  pathForFile: file => webUtils.getPathForFile(file),
  onOpenPath: callback => {
    const handler = (_e, file) => callback(file)
    ipcRenderer.on('open-path', handler)
    return () => ipcRenderer.removeListener('open-path', handler)
  },
})
