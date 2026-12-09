// Мост между страницей и программой: только нужные функции, без доступа к Node.js.
const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('auraNative', {
  platform: process.platform,
  /** Путь к файлу на диске (пусто, если файл не с диска) */
  pathFor: file => { try { return webUtils.getPathForFile(file) } catch { return '' } },
  probe: path => ipcRenderer.invoke('aura:probe', path),
  encoder: () => ipcRenderer.invoke('aura:encoder'),
  convert: job => ipcRenderer.invoke('aura:convert', job),
  cancel: id => ipcRenderer.send('aura:cancel', id),
  release: id => ipcRenderer.send('aura:release', id),
  onProgress: cb => {
    const fn = (_e, msg) => cb(msg.id, msg.seconds)
    ipcRenderer.on('aura:progress', fn)
    return () => ipcRenderer.removeListener('aura:progress', fn)
  }
})
