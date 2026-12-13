'use strict';
const { app, BrowserWindow, ipcMain, shell, Notification, session } = require('electron');
const fs = require('fs');
const path = require('path');

// 承認コンソールのURLは個人の接続先を含むため、コードには埋め込まない。
// 環境変数 MUSE_DISPLAY_APPROVAL_URL、または approval-url.txt
// （userData / exeと同じフォルダ / プロジェクトフォルダ）から読む。
function readApprovalUrl() {
  if (process.env.MUSE_DISPLAY_APPROVAL_URL) return process.env.MUSE_DISPLAY_APPROVAL_URL;
  const candidates = [
    path.join(app.getPath('userData'), 'approval-url.txt'),
    path.join(path.dirname(app.getPath('exe')), 'approval-url.txt'),
    path.join(app.getPath('home'), 'Documents', 'GitHub', 'muse-display', 'approval-url.txt'),
    path.join(__dirname, 'approval-url.txt'),
  ];
  for (const candidate of candidates) {
    try {
      const url = fs.readFileSync(candidate, 'utf8').trim();
      if (/^https:\/\//.test(url)) return url;
    } catch {
      // 読めない候補は無視
    }
  }
  return 'https://example.invalid/approval';
}
const APPROVAL_URL = readApprovalUrl();
const CHAT_URL = 'https://muse.ai/';
const APP_ICON = path.join(__dirname, 'assets', 'icon.png');

// Windowsのトースト通知にアプリ名・アイコンを正しく出すため
app.setAppUserModelId('jp.yukki.muse-display');

// Muse（エージェント）が作業状態を書くファイル。MuseLinkのGitHubルート配下なので
// エージェント側から書き込める。形式は README.md を参照。
function statusFileCandidates() {
  const list = [];
  if (process.env.MUSE_DISPLAY_STATUS) list.push(process.env.MUSE_DISPLAY_STATUS);
  list.push(path.join(app.getPath('home'), 'Documents', 'GitHub', 'muse-display', 'status.json'));
  list.push(path.join(path.dirname(app.getPath('exe')), 'status.json'));
  list.push(path.join(__dirname, 'status.json'));
  return list;
}

function readStatus() {
  let best = null;
  for (const p of statusFileCandidates()) {
    try {
      const st = fs.statSync(p);
      const data = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (!best || st.mtimeMs > best.mtimeMs) best = { ...data, _path: p, _mtimeMs: st.mtimeMs };
    } catch {
      // 読めない候補は無視
    }
  }
  return best;
}

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  try {
    return JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
  } catch {
    return {};
  }
}

let win = null;
let saveTimer = null;
function saveWindowState(immediate = false) {
  if (!win || win.isDestroyed()) return;
  // 最大化・最小化中は、その画面いっぱいの大きさを通常時の位置・大きさとして
  // 保存しない。getNormalBounds() は復元先の位置・大きさを返すので、
  // 最大化したまま閉じても、次回は最大化状態と復元先の両方を再現できる。
  const b = win.getNormalBounds();
  const state = { ...b, alwaysOnTop: win.isAlwaysOnTop(), maximized: win.isMaximized() };
  const write = () => {
    try {
      fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true });
      fs.writeFileSync(windowStatePath(), JSON.stringify(state, null, 2));
    } catch {
      // 保存失敗で落とさない
    }
  };
  clearTimeout(saveTimer);
  saveTimer = null;
  // 最前面の切替や終了時は、タイマー待ちのままアプリが終わって
  // 設定が保存されないことがないよう、その場で書き込む。
  if (immediate) write();
  else saveTimer = setTimeout(write, 300);
}

function focusWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.flashFrame(false);
}

// OS標準（Windowsトースト）通知。独自通知は使わない。
// 音はレンダラー側で同梱の音声ファイルを再生するので、トースト自体は無音にする。
function showApprovalNotification(payload) {
  if (!Notification.isSupported()) return false;
  const body = (payload && payload.body ? String(payload.body) : '').slice(0, 160);
  const notification = new Notification({
    title: 'MuseLink 承認リクエスト',
    body: body || '承認待ちのリクエストが来てるよ。MuseDisplayで確認してね。',
    icon: APP_ICON,
    silent: true,
    urgency: 'critical',
    timeoutType: 'never',
  });
  notification.on('click', focusWindow);
  notification.show();
  if (win && !win.isDestroyed() && !win.isFocused()) win.flashFrame(true);
  return true;
}

function createWindow() {
  const saved = loadWindowState();
  win = new BrowserWindow({
    width: saved.width || 400,
    height: saved.height || 620,
    x: saved.x,
    y: saved.y,
    minWidth: 300,
    minHeight: 380,
    frame: false,
    alwaysOnTop: saved.alwaysOnTop !== false,
    autoHideMenuBar: true,
    backgroundColor: '#111827',
    title: 'MuseDisplay',
    icon: APP_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      // 承認音をユーザー操作なしで鳴らせるように
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (saved.maximized) win.maximize();
  const notifyMaximized = () => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('window:maximized-changed', win.isMaximized());
    saveWindowState(true);
  };
  win.on('maximize', notifyMaximized);
  win.on('unmaximize', notifyMaximized);
  win.on('move', saveWindowState);
  win.on('resize', saveWindowState);
  win.on('close', () => saveWindowState(true));
  win.on('focus', () => win.flashFrame(false));
  win.on('closed', () => {
    win = null;
  });
}


// ---- WebView（承認コンソール／チャット）のポップアップ・遷移制御 ----
// ログイン用ポップアップ（window.open にサイズ指定があるもの）は、
// 同じセッション（パーティション）の子ウィンドウで開いてログインを壊さない。
// 通常の外部リンク（target=_blank 等）は既定ブラウザで開く。
const AUTH_HOST_SUFFIXES = [
  'muse.ai',
  'meta.com',
  'facebook.com',
  'instagram.com',
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'github.com',
];
function isAuthHost(hostname) {
  return AUTH_HOST_SUFFIXES.some((h) => hostname === h || hostname.endsWith('.' + h));
}
function setupGuestContents(contents) {
  // チャットWebViewにフォーカスがあるときも Ctrl+＋/−/0 で文字サイズを変えられるよう、
  // ゲスト側のキー入力を拾ってレンダラーへ伝える（承認タブ側には効かせない）。
  let isChatGuest = false;
  try {
    isChatGuest = contents.session === session.fromPartition('persist:chat');
  } catch {
    isChatGuest = false;
  }
  if (isChatGuest) {
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return;
      let action = null;
      if (input.key === '+' || input.key === '=') action = 'in';
      else if (input.key === '-' || input.key === '_') action = 'out';
      else if (input.key === '0') action = 'reset';
      if (!action) return;
      event.preventDefault();
      if (win && !win.isDestroyed()) win.webContents.send('chat:zoom-key', action);
    });
  }
  contents.setWindowOpenHandler(({ url, disposition, features }) => {
    let parsed = null;
    try { parsed = new URL(url); } catch { return { action: 'deny' }; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { action: 'deny' };
    const isPopupWindow = disposition === 'new-window' || /width=|height=/.test(features || '');
    if (isPopupWindow || isAuthHost(parsed.hostname)) {
      // ログイン等のポップアップ。親と同じセッションで開く（クッキー共有）。
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          title: 'MuseDisplay',
          webPreferences: { session: contents.session, contextIsolation: true, nodeIntegration: false },
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // チャット／承認画面そのものの遷移は許可し、外部サイトへの遷移はブラウザへ回す。
  contents.on('will-navigate', (event, url) => {
    let parsed = null;
    try { parsed = new URL(url); } catch { return; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
    const currentHost = (() => { try { return new URL(contents.getURL()).hostname; } catch { return ''; } })();
    if (parsed.hostname === currentHost || isAuthHost(parsed.hostname)) return;
    event.preventDefault();
    shell.openExternal(url);
  });
}

// Windowsのトースト通知は、スタートメニューにAppUserModelId付きの
// ショートカットが登録されていないと、通知センターや通知連携アプリ側で
// アプリ名・アイコンを解決できず、表示されないことがある。
// パッケージ版の起動時にショートカットを登録しておく。
function ensureStartMenuShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const programsDir = path.join(
      app.getPath('appData'),
      'Microsoft', 'Windows', 'Start Menu', 'Programs'
    );
    fs.mkdirSync(programsDir, { recursive: true });
    const shortcutPath = path.join(programsDir, 'MuseDisplay.lnk');
    shell.writeShortcutLink(shortcutPath, 'replace', {
      target: process.execPath,
      cwd: path.dirname(process.execPath),
      description: 'MuseLink専用 Muse表示アプリ',
      appUserModelId: 'jp.yukki.muse-display',
    });
  } catch {
    // ショートカット登録失敗でアプリを落とさない
  }
}

app.whenReady().then(() => {
  ipcMain.handle('status:get', () => readStatus());
  ipcMain.handle('approval:url', () => APPROVAL_URL);
  ipcMain.handle('chat:url', () => CHAT_URL);
  ipcMain.handle('approval:notify', (_event, payload) => showApprovalNotification(payload));
  ipcMain.handle('approval:pending', (_event, pending) => {
    if (win && !win.isDestroyed()) win.flashFrame(Boolean(pending) && !win.isFocused());
    return true;
  });
  ipcMain.handle('window:minimize', () => win && win.minimize());
  ipcMain.handle('window:toggle-maximize', () => {
    if (!win || win.isDestroyed()) return false;
    if (win.isMinimized()) win.restore();
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    saveWindowState(true);
    return win.isMaximized();
  });
  ipcMain.handle('window:is-maximized', () => (win && !win.isDestroyed() ? win.isMaximized() : false));
  ipcMain.handle('window:close', () => win && win.close());
  ipcMain.handle('window:toggle-always-on-top', () => {
    if (!win) return false;
    win.setAlwaysOnTop(!win.isAlwaysOnTop());
    saveWindowState(true);
    return win.isAlwaysOnTop();
  });
  ipcMain.handle('window:always-on-top', () => (win ? win.isAlwaysOnTop() : false));
  ipcMain.handle('shell:open-approval', () => shell.openExternal(APPROVAL_URL));
  ipcMain.handle('shell:open-chat', () => shell.openExternal(CHAT_URL));
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() === 'webview') setupGuestContents(contents);
  });
  ensureStartMenuShortcut();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
