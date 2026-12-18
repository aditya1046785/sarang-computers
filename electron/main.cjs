const { app, BrowserWindow, shell, dialog, Menu } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');

const PORT = 4000;
const HOST = '127.0.0.1';
const ADMIN_URL = `http://${HOST}:${PORT}/admin`;
const HEALTH_URL = `http://${HOST}:${PORT}/api/health`;

let mainWindow = null;
let serverProcess = null;
let isQuitting = false;

// Enforce single instance so double-clicking PrintFlow re-focuses the open window
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getAppPaths() {
  const isPackaged = app.isPackaged;
  const appRoot = isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const resourcesRoot = isPackaged ? process.resourcesPath : appRoot;

  return {
    serverEntry: path.join(appRoot, 'dist', 'server', 'index.js'),
    clientDistDir: path.join(appRoot, 'client', 'dist'),
    binDir: path.join(resourcesRoot, 'bin'),
    // Store persistent shop DB & layouts in %APPDATA%\PrintFlow\data so updates never wipe data
    dataDir: path.join(app.getPath('userData'), 'data'),
  };
}

function waitForServer(timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(HEALTH_URL, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
        } else {
          retry();
        }
      });
      req.on('error', retry);
      req.setTimeout(1000, () => {
        req.destroy();
        retry();
      });
    };

    const retry = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('PrintFlow local server did not start within 15 seconds.'));
        return;
      }
      setTimeout(check, 250);
    };

    check();
  });
}

function startLocalServer() {
  const { serverEntry, clientDistDir, binDir, dataDir } = getAppPaths();
  fs.mkdirSync(dataDir, { recursive: true });

  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Server bundle missing at: ${serverEntry}`);
  }

  serverProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(PORT),
      HOST,
      PRINTFLOW_DATA_DIR: dataDir,
      PRINTFLOW_BIN_DIR: binDir,
      PRINTFLOW_CLIENT_DIR: clientDistDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProcess.stdout?.on('data', (chunk) => {
    process.stdout.write(`[Server] ${chunk}`);
  });
  serverProcess.stderr?.on('data', (chunk) => {
    process.stderr.write(`[Server Err] ${chunk}`);
  });
  serverProcess.on('exit', (code) => {
    if (!isQuitting && code && code !== 0) {
      dialog.showErrorBox(
        'PrintFlow Server Stopped',
        `The local PrintFlow server exited unexpectedly (code ${code}).`
      );
    }
    serverProcess = null;
  });
}

function stopLocalServer() {
  if (!serverProcess) return;
  const proc = serverProcess;
  serverProcess = null;
  try {
    proc.kill('SIGTERM');
  } catch {
    try {
      proc.kill();
    } catch {
      // ignore
    }
  }
}

function createWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    title: 'PrintFlow — Front-Page Automation & QR Print System',
    backgroundColor: '#f1f5f9',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open external links (e.g. Cloudflare URL or PDF preview) safely in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('blob:')) {
      return { action: 'allow' };
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(ADMIN_URL);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  try {
    startLocalServer();
    await waitForServer(15000);
    createWindow();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox('PrintFlow Startup Error', message);
    isQuitting = true;
    stopLocalServer();
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopLocalServer();
});

app.on('window-all-closed', () => {
  isQuitting = true;
  stopLocalServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
