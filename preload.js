const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  exportPng: (payload) => ipcRenderer.invoke("export-png", payload),
  openUrl: (url) => ipcRenderer.send("open-url", url),
});
