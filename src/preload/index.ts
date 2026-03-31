import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('api', {
  scrape: (filters?: { maxUSD?: number }) => ipcRenderer.invoke('scrape', filters),
  openUrl: (url: string) => ipcRenderer.invoke('open-url', url),
})
