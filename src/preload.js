const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("slapbird", {
  startDetector: (opts) => ipcRenderer.invoke("start-detector", opts),
  stopDetector: () => ipcRenderer.invoke("stop-detector"),
  onSlap: (cb) => ipcRenderer.on("slap", (_e, data) => cb(data)),
  onDetectorReady: (cb) => ipcRenderer.on("detector-ready", (_e, data) => cb(data)),
});
