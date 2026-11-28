const { app, BrowserWindow, Tray, Menu, globalShortcut, nativeImage, session, ipcMain, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');

let mainWindow = null;
let tray = null;
let isQuitting = false;
let staticServer = null;

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function readCloudUrl() {
  if (process.env.AURORA_CLOUD_URL) return process.env.AURORA_CLOUD_URL.trim();
  try {
    const cfgPath = path.join(__dirname, 'cloud-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return (cfg.cloudUrl || '').trim();
    }
  } catch {}
  return '';
}

function isUrlReachable(targetUrl, timeoutMs = 4000) {
  return new Promise((resolve) => {
    try {
      const lib = targetUrl.startsWith('https://') ? https : http;
      const req = lib.get(targetUrl, { timeout: timeoutMs }, (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 400);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    } catch {
      resolve(false);
    }
  });
}

function startLocalWebServer(webRoot) {
  return new Promise((resolve) => {
    staticServer = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      let filePath = path.join(webRoot, reqPath === '/' ? 'index.html' : reqPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(webRoot, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      });
      fs.createReadStream(filePath).pipe(res);
    });
    staticServer.listen(0, '127.0.0.1', () => {
      const { port } = staticServer.address();
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

function sendMediaCommand(cmd) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('media-command', cmd);
  }
}

function sendUpdateStatus(message) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-status', { message });
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus('Đang kiểm tra bản cập nhật mới...');
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus(`Đã có phiên bản mới v${info.version}. Đang tải ngầm...`);
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus('Bạn đang dùng phiên bản Windows mới nhất.');
  });

  autoUpdater.on('error', () => {
    sendUpdateStatus('Chưa có bản phát hành mới hoặc chưa kết nối GitHub Releases.');
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus(`Đã tải xong v${info.version}. Khởi động lại để cài đặt.`);
    dialog
      .showMessageBox(mainWindow, {
        type: 'info',
        title: 'Cập nhật Aurora Music',
        message: `Phiên bản mới Aurora Music v${info.version} đã sẵn sàng.`,
        detail: 'Bạn có muốn khởi động lại ứng dụng ngay bây giờ để cập nhật không?',
        buttons: ['Cập nhật ngay', 'Để sau'],
        defaultId: 0,
      })
      .then(({ response }) => {
        if (response === 0) {
          isQuitting = true;
          autoUpdater.quitAndInstall();
        }
      });
  });

  ipcMain.handle('check-for-updates', async () => {
    if (!app.isPackaged) {
      sendUpdateStatus('Auto-updater chỉ chạy trên bản đóng gói .exe (Release).');
      return;
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch {
      sendUpdateStatus('Không thể kiểm tra cập nhật lúc này.');
    }
  });

  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
    }, 6000);
  }
}

function createTray() {
  const iconDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAI0lEQVR42mP8z8DwnwEIwDiqYdQA5lENowYwj2oYNWBwGAAANp8D/y0R6rUAAAAASUVORK5CYII=';
  const icon = nativeImage.createFromDataURL(iconDataUrl);
  tray = new Tray(icon);
  tray.setToolTip('Aurora Music — Đang chạy nền');

  const menu = Menu.buildFromTemplate([
    {
      label: 'Mở Aurora Music',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    { label: 'Phát / Tạm dừng', click: () => sendMediaCommand('play-pause') },
    { label: 'Bài tiếp theo', click: () => sendMediaCommand('next') },
    { label: 'Bài trước', click: () => sendMediaCommand('prev') },
    { type: 'separator' },
    {
      label: 'Kiểm tra cập nhật',
      click: () => {
        if (app.isPackaged) autoUpdater.checkForUpdatesAndNotify().catch(() => {});
      },
    },
    {
      label: 'Thoát hoàn toàn',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

async function createWindow() {
  const cloudUrl = readCloudUrl();

  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*'] },
    (details, callback) => {
      if (!details.requestHeaders['Referer']) {
        details.requestHeaders['Referer'] = cloudUrl || 'https://aurora-music.local/';
      }
      callback({ requestHeaders: details.requestHeaders });
    }
  );

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 420,
    minHeight: 640,
    backgroundColor: '#09090D',
    autoHideMenuBar: true,
    title: 'Aurora Music',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  const devUrl = process.env.AURORA_DEV_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
    return;
  }

  // Prefer live Cloud UI for instant OTA updates; fallback to local bundled dist if offline
  if (cloudUrl && (await isUrlReachable(cloudUrl))) {
    await mainWindow.loadURL(cloudUrl);
    return;
  }

  const packagedWeb = path.join(__dirname, 'web');
  const localDist = path.join(__dirname, '..', 'client', 'dist');
  const webRoot = fs.existsSync(packagedWeb) ? packagedWeb : localDist;
  const localUrl = await startLocalWebServer(webRoot);
  await mainWindow.loadURL(localUrl);
}

app.whenReady().then(async () => {
  await createWindow();
  createTray();
  setupAutoUpdater();

  globalShortcut.register('MediaPlayPause', () => sendMediaCommand('play-pause'));
  globalShortcut.register('MediaNextTrack', () => sendMediaCommand('next'));
  globalShortcut.register('MediaPreviousTrack', () => sendMediaCommand('prev'));
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (staticServer) staticServer.close();
});
