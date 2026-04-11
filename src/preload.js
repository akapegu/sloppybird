const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("slapbird", {
  startSpank: (opts) => ipcRenderer.invoke("start-spank", opts),
  stopSpank: () => ipcRenderer.invoke("stop-spank"),
  onSlap: (cb) => ipcRenderer.on("slap", (_e, data) => cb(data)),
  onSpankStatus: (cb) => ipcRenderer.on("spank-status", (_e, data) => cb(data)),
});
