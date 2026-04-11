const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { exec, execSync } = require("child_process");
const fs = require("fs");

const LOG_FILE = "/tmp/slapbird.log";
const PID_FILE = "/tmp/slapbird.pid";

let win = null;
let detectorPid = null;
let logWatcher = null;
let lastSlapNum = 0;
let suppressBlur = false;

function getDetectorPath() {
  return path.join(__dirname, "..", "bin", "slapdetect");
}

function createWindow() {
  win = new BrowserWindow({
    width: 400,
    height: 640,
    resizable: false,
    fullscreenable: false,
    maximizable: false,
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 12, y: 14 },
    backgroundColor: "#4ec5f1",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, "index.html"));

  if (!app.isPackaged) {
    win.webContents.on("before-input-event", (_e, input) => {
      if (input.meta && input.alt && input.key === "i") {
        win.webContents.toggleDevTools();
      }
    });
  }
}

// ── Detector process management ───────────────────────────

function startDetector(opts = {}) {
  const bin = getDetectorPath();
  if (!fs.existsSync(bin)) {
    return Promise.reject(new Error("slapdetect binary not found at " + bin));
  }

  try {
    fs.writeFileSync(LOG_FILE, "", { mode: 0o644 });
  } catch {}

  const amp = opts.minAmplitude ?? 0.04;
  const cmd = `"${bin}" --fast --silent --cooldown 150 --min-amplitude ${amp} > "${LOG_FILE}" 2>&1 & echo $!`;
  const scriptPath = "/tmp/slapbird_launch.sh";
  fs.writeFileSync(scriptPath, `#!/bin/sh\n${cmd}\n`, { mode: 0o755 });

  suppressBlur = true;

  return new Promise((resolve, reject) => {
    exec(
      `osascript -e 'do shell script "sh ${scriptPath}" with administrator privileges'`,
      (err, stdout) => {
        suppressBlur = false;
        if (err) return reject(err);
        detectorPid = stdout.trim();
        fs.writeFileSync(PID_FILE, detectorPid);
        lastSlapNum = 0;
        watchLog();
        resolve(detectorPid);
      }
    );
  });
}

function killDetectorSync() {
  unwatchLog();

  const pid = detectorPid || readPidFile();
  if (!pid) return;

  try {
    execSync(
      `osascript -e 'do shell script "kill ${pid} 2>/dev/null; kill -9 ${pid} 2>/dev/null" with administrator privileges'`,
      { timeout: 8000 }
    );
  } catch {
    try { execSync(`kill -9 ${pid} 2>/dev/null`); } catch {}
  }

  detectorPid = null;
  try { fs.unlinkSync(PID_FILE); } catch {}
  try { fs.unlinkSync(LOG_FILE); } catch {}
}

function readPidFile() {
  try {
    const pid = fs.readFileSync(PID_FILE, "utf8").trim();
    if (/^\d+$/.test(pid)) return pid;
  } catch {}
  return null;
}

function cleanStaleProcess() {
  const pid = readPidFile();
  if (!pid) return;
  try {
    process.kill(parseInt(pid), 0);
    detectorPid = pid;
  } catch {
    try { fs.unlinkSync(PID_FILE); } catch {}
  }
}

// ── Log watcher ───────────────────────────────────────────

function watchLog() {
  unwatchLog();
  try {
    logWatcher = fs.watch(LOG_FILE, () => {
      try {
        const content = fs.readFileSync(LOG_FILE, "utf8");
        const lines = content.split("\n");

        for (const line of lines) {
          const match = line.match(
            /^slap #(\d+) \[(\w+) amp=([\d.]+)g\]/
          );
          if (match) {
            const num = parseInt(match[1]);
            if (num > lastSlapNum) {
              lastSlapNum = num;
              if (win && !win.isDestroyed()) {
                win.webContents.send("slap", {
                  number: num,
                  severity: match[2],
                  amplitude: parseFloat(match[3]),
                });
              }
            }
          }

          if (line.includes("listening for slaps")) {
            if (win && !win.isDestroyed()) {
              win.webContents.send("detector-ready", { ready: true });
            }
          }
        }
      } catch {}
    });
  } catch {}
}

function unwatchLog() {
  if (logWatcher) {
    logWatcher.close();
    logWatcher = null;
  }
}

// ── App lifecycle ─────────────────────────────────────────

app.whenReady().then(() => {
  cleanStaleProcess();
  createWindow();
});

app.on("window-all-closed", () => {
  app.quit();
});

app.on("will-quit", () => {
  killDetectorSync();
});

// ── IPC handlers ──────────────────────────────────────────

ipcMain.handle("start-detector", async (_e, opts) => {
  try {
    await startDetector(opts);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("stop-detector", async () => {
  killDetectorSync();
  return { ok: true };
});
