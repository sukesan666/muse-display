'use strict';
const { app, BrowserWindow, ipcMain, shell, Notification, session, safeStorage, screen, clipboard, Menu, dialog, globalShortcut, Tray, nativeImage } = require('electron');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
// アカウント別の userData をここで決める。getPath('userData') を使う処理より先に読み込む
const accounts = require('./accounts');
const tts = require('./tts');
const { createVoiceInput, correctTextWithGemini } = require('./voice-input');
// 表示言語。画面側（メイン画面）から app:set-language で受け取るまでは OS の言語
const i18n = require('./renderer/i18n');
const { t } = i18n;

// 承認コンソールのURLは個人の接続先を含むため、コードには埋め込まない。
// 環境変数 MUSE_DISPLAY_APPROVAL_URL、または approval-url.txt
// （userData / exeと同じフォルダ / プロジェクトフォルダ）から読む。
function readApprovalUrl() {
  const fromEnv = process.env.MUSE_DISPLAY_APPROVAL_URL;
  if (fromEnv) {
    try { if (new URL(fromEnv).protocol === 'https:') return fromEnv; } catch {}
  }
  const candidates = [
    path.join(app.getPath('userData'), 'approval-url.txt'),
    path.join(accounts.baseUserData, 'approval-url.txt'),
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
// 承認ピルが出ない等の切り分け用診断ログ（userData/approval-diag.log）。
// 件数・真偽値・短いイベント名だけを残し、承認内容の本文やURLは書かない。
function approvalDiag(event, data = {}) {
  try {
    const file = path.join(app.getPath('userData'), 'approval-diag.log');
    try {
      const st = fs.statSync(file);
      if (st.size > 256 * 1024) fs.writeFileSync(file, '');
    } catch { /* 無ければ追記で作る */ }
    const safe = {};
    for (const [k, v] of Object.entries(data || {})) {
      if (typeof v === 'number' || typeof v === 'boolean') safe[k] = v;
      else if (typeof v === 'string') safe[k] = v.slice(0, k === 'resources' ? 300 : 80);
    }
    fs.appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), event, ...safe }) + '\n');
  } catch { /* 診断ログの失敗で落とさない */ }
}
// 同じアカウント番号は1つだけ起動する（番号とロックは accounts.js が決める）。
// 起動中の番号を指定して起動したら、そのウィンドウを前面に出す（focusWindow は後方で定義）。
const gotSingleInstanceLock = accounts.locked;
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, _argv, _cwd, data) => {
    if (data && data.probe) return; // 空き番号を探しているだけ
    focusWindow(); // focus-ok: 二重起動の操作
  });
}
const CHAT_URL = 'https://muse.ai/';
const APP_ICON = path.join(__dirname, 'assets', 'icon.png');
// 番号（1〜8）だけの絵（トレイ用）と、アプリのアイコンに番号を描き込んだもの
// （Windows は .ico、Linux のウィンドウと Mac の Dock は .png）
const ACCOUNT_BADGE = path.join(__dirname, 'assets', `account-${accounts.number}.png`);
const ACCOUNT_ICON = path.join(__dirname, 'assets',
  process.platform === 'win32' ? `account-${accounts.number}.ico` : `account-${accounts.number}-icon.png`);

// Windowsのトースト通知にアプリ名・アイコンを正しく出すため
if (process.platform === 'win32') app.setAppUserModelId('jp.yukki.muse-display');
// タスクバーでは、アカウントごとに別のボタンにする（まとめない）。アプリ全体の ID を
// 変えると通知のアプリ名・アイコンが出なくなるため、ウィンドウの ID だけを変える。
// アカウント1も変える：元の ID のままだと、ピン留めしたショートカットの番号なしの
// アイコンで表示される。
// 番号はアイコンの絵に描き込んである。setOverlayIcon（右下に重ねる印）は、タスクバーの
// アイコンが小さいと、ただの点になって読めない（2026-12-24 実機で確認）。
function setAccountTaskbarIdentity(target) {
  if (process.platform !== 'win32') return;
  const quote = (s) => '"' + s + '"';
  const args = accounts.argsFor(accounts.number)
    .map((a) => (a === '.' ? app.getAppPath() : a)).map(quote);
  target.setAppDetails({
    appId: accounts.appId,
    // Windows が直接読むので、パッケージ版では asar の外に出したもの（asarUnpack）を指す
    appIconPath: ACCOUNT_ICON.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked'),
    appIconIndex: 0,
    relaunchCommand: [quote(process.execPath), ...args].join(' '),
    relaunchDisplayName: accounts.title,
  });
}
app.on('browser-window-created', (_event, target) => setAccountTaskbarIdentity(target));
// 画面側の preload が、読み込みの最初に番号と引き継ぐ設定を取りに来る
ipcMain.on('account:info', (event) => {
  event.returnValue = { number: accounts.number, leader: accounts.isLeader(), settings: accounts.sharedSettings() };
});
// 画面のボタンを押したときだけ呼ばれる
ipcMain.handle('account:open', (_event, n) => accounts.openAccount(n));
ipcMain.on('account:share-settings', (_event, settings) => accounts.saveSharedSettings(settings));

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

// 最小サイズはモード別。アイコンモードは絵＋状況説明だけなので
// チャット表示（300×380）よりずっと小さくできる。共通の最小値のままだと
// アイコンモードで 300×380 より縮められず、小さくした保存値も復元時に
// 300×380 へ戻されてしまう。
const CHAT_MIN_WIDTH = 300;
const CHAT_MIN_HEIGHT = 380;
const ICON_MIN_WIDTH = 160;
const ICON_MIN_HEIGHT = 220;
function loadWindowState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clampDim = (v, min, max) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined);
    parsed.width = clampDim(parsed.width, 300, 7680);
    parsed.height = clampDim(parsed.height, 380, 4320);
    if (!Number.isFinite(parsed.x) || Math.abs(parsed.x) >= 20000) delete parsed.x;
    if (!Number.isFinite(parsed.y) || Math.abs(parsed.y) >= 20000) delete parsed.y;
    const sanitizeBounds = (b, minWidth, minHeight) => {
      if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
      const out = {
        width: clampDim(b.width, minWidth, 7680),
        height: clampDim(b.height, minHeight, 4320),
      };
      if (!out.width || !out.height) return null;
      if (Number.isFinite(b.x) && Math.abs(b.x) < 20000) out.x = Math.round(b.x);
      if (Number.isFinite(b.y) && Math.abs(b.y) < 20000) out.y = Math.round(b.y);
      return out;
    };
    parsed.iconMode = parsed.iconMode === true;
    parsed.chatBounds = sanitizeBounds(parsed.chatBounds, CHAT_MIN_WIDTH, CHAT_MIN_HEIGHT);
    parsed.iconBounds = sanitizeBounds(parsed.iconBounds, ICON_MIN_WIDTH, ICON_MIN_HEIGHT);
    const op = Number(parsed.opacity);
    parsed.opacity = Number.isFinite(op) ? Math.min(100, Math.max(30, Math.round(op))) : 100;
    parsed.minimizeToTray = parsed.minimizeToTray === true;
    return parsed;
  } catch {
    return {};
  }
}

let win = null;
let tray = null;
let isQuitting = false;
let windowOpacityPercent = 100;
let minimizeToTray = false;
// アイコンだけのモード（ミューズ君の絵＋状況説明）。チャット表示時の
// 位置・大きさと、アイコンモード時の位置・大きさを別々に覚える。
let iconMode = false;
let chatBounds = null;
let chatMaximized = false;
let iconBounds = null;
let settingsWin = null;
let approvalFloatWin = null;
let bubbleWindow = null;
let approvalPendingState = false;
let approvalPendingSignature = '';
// 手動で閉じた承認と同じ署名の間は、定期通知でピルを出し直さない。
// 別の承認（署名が変わる）が来たら出し直す。
let approvalFloatSuppressSignature = '';
let approvalFloatSuppressApiSignature = '';
// 処理済み（approval:done）の抑止は短時間だけにする。同じ内容の承認が
// 続けて来たとき、「待ち→無し」の遷移を見逃すと、処理済みと同じ署名の
// 新しい承認まで抑止されてピルが出なくなるため。
let approvalFloatDoneSuppressSignature = '';
let approvalFloatDoneSuppressApiSignature = '';
let approvalFloatDoneSuppressUntil = 0;
// 承認待ちの間、メインプロセス側でも定期的にピルを出し直すタイマー。
// renderer の検知通知だけに頼ると、検知が止まったときにピルが
// MuseLink本体の後ろに隠れたまま／閉じたままになる。
let approvalRaiseTimer = null;
let saveTimer = null;
function saveWindowState(immediate = false) {
  if (!win || win.isDestroyed()) return;
  // 最大化・最小化中は、その画面いっぱいの大きさを通常時の位置・大きさとして
  // 保存しない。getNormalBounds() は復元先の位置・大きさを返すので、
  // 最大化したまま閉じても、次回は最大化状態と復元先の両方を再現できる。
  const b = win.getNormalBounds();
  if (iconMode) iconBounds = b;
  else chatBounds = b;
  const state = {
    ...(chatBounds || b),
    alwaysOnTop: win.isAlwaysOnTop(),
    maximized: iconMode ? false : win.isMaximized(),
    iconMode,
    chatBounds: chatBounds || b,
    iconBounds: iconBounds || null,
    opacity: windowOpacityPercent,
    minimizeToTray,
  };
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

// 設定ウィンドウ（表示タブ／音声タブ）。既に開いていれば前面に出す。
// 承認操作はチャットバー上のフロートウィンドウに一本化した。
// ---- 設定ウィンドウの位置・大きさの記憶 ----
function settingsWindowStatePath() {
  return path.join(app.getPath('userData'), 'settings-window.json');
}
function loadSettingsWindowBounds() {
  const parsed = readJsonFileSafe(settingsWindowStatePath());
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const clampDim = (v, min, max) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined);
  const out = {
    width: clampDim(parsed.width, 360, 3840),
    height: clampDim(parsed.height, 420, 2160),
  };
  if (!out.width || !out.height) return null;
  if (Number.isFinite(parsed.x) && Math.abs(parsed.x) < 20000) out.x = Math.round(parsed.x);
  if (Number.isFinite(parsed.y) && Math.abs(parsed.y) < 20000) out.y = Math.round(parsed.y);
  if (out.x !== undefined && out.y !== undefined) {
    // 画面の外にしかない位置は使わない（モニター構成が変わった場合の保険）
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return out.x + out.width > a.x + 40 && out.x < a.x + a.width - 40 &&
        out.y + 30 > a.y && out.y < a.y + a.height - 30;
    });
    if (!visible) { delete out.x; delete out.y; }
  }
  return out;
}
let settingsSaveTimer = null;
function saveSettingsWindowBounds() {
  if (!settingsWin || settingsWin.isDestroyed()) return;
  const b = settingsWin.getBounds();
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(settingsWindowStatePath()), { recursive: true });
      fs.writeFileSync(settingsWindowStatePath(), JSON.stringify(b, null, 2));
    } catch {
      // 保存失敗で落とさない
    }
  }, 300);
}

function createSettingsWindow(tab) {
  if (tab === 'approval') { clearApprovalSuppress(); return showApprovalFloat({ auto: false }); }
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.setAlwaysOnTop(win && !win.isDestroyed() ? win.isAlwaysOnTop() : false);
    settingsWin.show(); // focus-ok: 設定を開く操作
    settingsWin.focus(); // focus-ok: 設定を開く操作
    if (tab) settingsWin.webContents.send('settings:show-tab', tab);
    return settingsWin;
  }
  const savedSettingsBounds = loadSettingsWindowBounds();
  settingsWin = new BrowserWindow({
    width: savedSettingsBounds ? savedSettingsBounds.width : 520,
    height: savedSettingsBounds ? savedSettingsBounds.height : 640,
    ...(savedSettingsBounds && savedSettingsBounds.x !== undefined
      ? { x: savedSettingsBounds.x, y: savedSettingsBounds.y }
      : {}),
    minWidth: 360,
    minHeight: 420,
    parent: win && !win.isDestroyed() ? win : undefined,
    modal: false,
    frame: false,
    alwaysOnTop: win && !win.isDestroyed() ? win.isAlwaysOnTop() : false,
    autoHideMenuBar: true,
    backgroundColor: '#111827',
    title: t('MuseDisplay 設定'),
    icon: ACCOUNT_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  const query = tab ? { tab } : undefined;
  setupHostContents(settingsWin.webContents);
  // 設定ウィンドウの文字を1.3倍に拡大する（ユーザー指示 2026-12-21）
  const createdSettingsWin = settingsWin;
  createdSettingsWin.webContents.on('did-finish-load', () => {
    createdSettingsWin.webContents.setZoomFactor(1.3);
  });
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'), { query });
  settingsWin.on('resize', saveSettingsWindowBounds);
  settingsWin.on('move', saveSettingsWindowBounds);
  settingsWin.on('closed', () => { settingsWin = null; });
  return settingsWin;
}

// ---- 承認ピルウィンドウ ----
// 承認通知と、パスコード（承認PIN）入力を含む承認操作を、メインウィンドウの
// チャット入力欄の上に「メッセージ○件」と同じピル形式で表示する。
// ピルの中でそのまま許可／拒否のクリックとPIN入力ができる（⤢で詳細表示）。
// 中身は既存の承認コンソール（/approval）埋め込みで、agent token は使わない。
// 承認待ちが無くなったらフロート側の検知で閉じる（複数残っている間は閉じない）。
// ピルは2段（上段：承認内容、下段：大きい許可／拒否ボタン）。幅はメイン
// ウィンドウ（チャット入力欄）に合わせて決めるので、ここの width は既定値。
const APPROVAL_FLOAT_PILL = { width: 760, height: 140 };
const APPROVAL_FLOAT_PILL_WIDTH_MIN = 380;
const APPROVAL_FLOAT_PILL_WIDTH_MAX = 980;
const APPROVAL_FLOAT_PILL_RADIUS = 30;
const APPROVAL_FLOAT_INPUT_GAP = 12; // チャット入力欄との間隔
// チャット入力欄の位置（renderer から届く）。null なら位置不明で既定位置に出す。
// bottomGap: メインウィンドウ内容の下端から入力欄上端までの距離
// centerRatio: 入力欄の中心の横位置（内容の幅に対する割合）
// width: 入力欄の幅
let chatInputLayout = null;
const APPROVAL_FLOAT_DEFAULT = { width: 440, height: 400 };
const APPROVAL_FLOAT_EXPANDED = { width: 560, height: 660 };
let approvalFloatSize = { ...APPROVAL_FLOAT_PILL };
let approvalFloatExpanded = false;
let approvalFloatCollapsed = true; // 既定はピル表示（collapsed＝ピル、展開＝詳細）
let approvalFloatOffset = { x: 0, y: 0 }; // ユーザーがドラッグした分のずれ
let approvalFloatSuppressMove = false;
let approvalFloatMoveGeneration = 0;

// アクリル（すりガラス）素材はウィンドウ全体が四角く描かれるため、
// 丸いバーの四隅や円の外側にグレーの四角が残る。ウィンドウ自体の形を
// 角丸に切り抜いて、後ろのグレーが見えないようにする。
function roundedWindowShape(width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (r < 1) return [{ x: 0, y: 0, width, height }];
  const rects = [];
  for (let y = 0; y < height; y += 1) {
    const dy = y < r ? r - y - 0.5 : y >= height - r ? y - (height - r) + 0.5 : 0;
    const inset = dy > 0 ? Math.ceil(r - Math.sqrt(Math.max(0, r * r - dy * dy))) : 0;
    rects.push({ x: inset, y, width: Math.max(1, width - inset * 2), height: 1 });
  }
  return rects;
}
function applyRoundedWindowShape(targetWin, radius) {
  if (!targetWin || targetWin.isDestroyed() || typeof targetWin.setShape !== 'function') return;
  try {
    const b = targetWin.getBounds();
    targetWin.setShape(roundedWindowShape(b.width, b.height, radius));
  } catch {
    // 形の切り抜きが使えない環境では従来表示のままにする
  }
}
function applyApprovalFloatShape() {
  applyRoundedWindowShape(approvalFloatWin, approvalFloatCollapsed ? APPROVAL_FLOAT_PILL_RADIUS : 14);
}

function approvalFloatAnchor() {
  // チャットバーの上あたり：メインウィンドウ下端から少し上に、横は中央寄せ
  const main = win && !win.isDestroyed() && !win.isMinimized() ? win.getBounds() : null;
  const display = main ? screen.getDisplayMatching(main) : screen.getPrimaryDisplay();
  const area = display.workArea;
  let width = Math.min(approvalFloatSize.width, area.width);
  const height = Math.min(approvalFloatSize.height, area.height);
  let x;
  let y;
  const bubbleShown = iconMode && bubbleWindow && !bubbleWindow.isDestroyed() && bubbleWindow.isVisible();
  if (bubbleShown && approvalFloatCollapsed) {
    // ミニモード：メインウィンドウは隠れているので、吹き出しのすぐ下（入らなければ上）に出す
    const b = bubbleWindow.getBounds();
    const barea = screen.getDisplayMatching(b).workArea;
    width = Math.min(barea.width, Math.max(APPROVAL_FLOAT_PILL_WIDTH_MIN, 460));
    x = b.x + b.width - width;
    y = b.y + b.height + 8;
    if (y + height > barea.y + barea.height) y = b.y - height - 8;
    x = Math.min(Math.max(x, barea.x), barea.x + barea.width - width);
    y = Math.min(Math.max(y, barea.y), barea.y + barea.height - height);
    return { x, y, width, height };
  } else if (main && approvalFloatCollapsed) {
    // ピル：チャット入力欄のすぐ上に、入力欄（ウィンドウ）の幅いっぱいで出す
    const content = win.getContentBounds();
    const layout = chatInputLayout;
    const baseWidth = layout && layout.width > 0
      ? Math.max(layout.width + 24, content.width * 0.6)
      : content.width - 24;
    width = Math.round(Math.min(
      area.width,
      Math.max(APPROVAL_FLOAT_PILL_WIDTH_MIN, Math.min(APPROVAL_FLOAT_PILL_WIDTH_MAX, baseWidth, content.width - 16))
    ));
    const centerX = content.x + (layout ? layout.centerRatio : 0.5) * content.width;
    x = Math.round(centerX - width / 2);
    const inputTop = layout
      ? content.y + content.height - layout.bottomGap
      : content.y + content.height - 110; // 位置不明時：入力欄があるあたり
    y = Math.round(inputTop - height - APPROVAL_FLOAT_INPUT_GAP);
  } else if (main) {
    x = Math.round(main.x + (main.width - width) / 2);
    y = Math.round(main.y + main.height - height - 96);
  } else {
    x = Math.round(area.x + (area.width - width) / 2);
    y = Math.round(area.y + area.height - height - 96);
  }
  x += approvalFloatOffset.x;
  y += approvalFloatOffset.y;
  x = Math.min(Math.max(x, area.x), area.x + area.width - width);
  y = Math.min(Math.max(y, area.y), area.y + area.height - height);
  return { x, y, width, height };
}

function positionApprovalFloat() {
  if (!approvalFloatWin || approvalFloatWin.isDestroyed()) return;
  approvalFloatSuppressMove = true;
  const generation = ++approvalFloatMoveGeneration;
  approvalFloatWin.setBounds(approvalFloatAnchor());
  // setBounds 由来の move/resize イベントをユーザーのドラッグと誤認しない
  setTimeout(() => {
    if (generation === approvalFloatMoveGeneration) approvalFloatSuppressMove = false;
  }, 120);
}

function createApprovalFloatWindow() {
  approvalFloatWin = new BrowserWindow({
    ...approvalFloatAnchor(),
    minWidth: APPROVAL_FLOAT_PILL_WIDTH_MIN,
    minHeight: 72,
    // 親ウィンドウに付けると、メインがMuseLinkの後ろにあるときに
    // ピルも一緒に隠れる場合があるため、独立した最前面ウィンドウにする
    modal: false,
    frame: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    // ピル表示でもすりガラスで透けるようにする。
    // backgroundMaterial:'acrylic' はDWMがウィンドウ矩形全体にグレーの
    // アクリルを描くため、丸いピルの四隅・後ろにグレーが残る（setShapeでも
    // 消えなかった）。素材は使わず、完全透明＋CSSの薄いグラデーションにする。
    transparent: true,
    backgroundMaterial: 'none',
    backgroundColor: '#00000000',
    hasShadow: false,
    roundedCorners: false,
    thickFrame: false,
    title: t('MuseDisplay 承認'),
    icon: APP_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      autoplayPolicy: 'no-user-gesture-required',
      // 非表示・背面でも承認検知のタイマーを止めない
      backgroundThrottling: false,
    },
  });
  approvalFloatWin.setAlwaysOnTop(true, 'screen-saver');
  setupHostContents(approvalFloatWin.webContents);
  approvalFloatWin.loadFile(path.join(__dirname, 'renderer', 'approval-float.html'));
  approvalFloatWin.on('move', () => {
    if (approvalFloatSuppressMove || !approvalFloatWin || approvalFloatWin.isDestroyed()) return;
    // ユーザーがドラッグした位置を、メインウィンドウ追従時のずれとして覚える
    const b = approvalFloatWin.getBounds();
    const saved = approvalFloatOffset;
    approvalFloatOffset = { x: 0, y: 0 };
    const anchor = approvalFloatAnchor();
    approvalFloatOffset = { x: b.x - anchor.x, y: b.y - anchor.y };
    if (!Number.isFinite(approvalFloatOffset.x) || !Number.isFinite(approvalFloatOffset.y)) {
      approvalFloatOffset = saved;
    }
  });
  approvalFloatWin.on('resize', () => {
    applyApprovalFloatShape();
    if (approvalFloatSuppressMove || !approvalFloatWin || approvalFloatWin.isDestroyed()) return;
    const b = approvalFloatWin.getBounds();
    if (!approvalFloatCollapsed) approvalFloatSize = { width: b.width, height: b.height };
  });
  approvalFloatWin.on('closed', () => {
    approvalFloatWin = null;
    // OS操作で閉じられたら現在の承認は抑止する（1秒で復活させない）
    approvalFloatSuppressSignature = approvalPendingSignature;
    approvalFloatSuppressApiSignature = approvalApiSignature;
  });
  return approvalFloatWin;
}

function clearApprovalSuppress() {
  approvalFloatSuppressSignature = '';
  approvalFloatSuppressApiSignature = '';
  approvalFloatDoneSuppressSignature = '';
  approvalFloatDoneSuppressApiSignature = '';
  approvalFloatDoneSuppressUntil = 0;
}
function isApprovalSuppressed(signature) {
  if (!signature) return false;
  // renderer の署名（要約文）とAPI監視の署名（api:...）は別形式のため、
  // 手動で閉じた／処理済みの承認は両方の署名で抑止する。片方だけだと
  // もう片方の経路から同じ承認でピルが出し直されてしまう。
  if (signature === approvalFloatSuppressSignature ||
      signature === approvalFloatSuppressApiSignature) return true;
  return (signature === approvalFloatDoneSuppressSignature ||
      signature === approvalFloatDoneSuppressApiSignature) &&
    Date.now() < approvalFloatDoneSuppressUntil;
}
// 承認待ちの間は1秒ごとに、ピルが無ければ出し、あれば最前面へ出し直す。
// renderer からの定期通知が止まっても、ここで出し直せるようにする。
function ensureApprovalRaiseTimer() {
  if (approvalRaiseTimer) return;
  approvalRaiseTimer = setInterval(() => {
    if (!approvalPendingState) {
      clearInterval(approvalRaiseTimer);
      approvalRaiseTimer = null;
      return;
    }
    if (isApprovalSuppressed(approvalPendingSignature)) return;
    const visible = approvalFloatWin && !approvalFloatWin.isDestroyed() &&
      approvalFloatWin.isVisible() && !approvalFloatWin.isMinimized();
    if (!visible) showApprovalFloat({ auto: true });
    else raiseApprovalFloat();
  }, 1000);
}

// MuseLink本体の承認ダイアログが後から最前面に出ると、表示中のピルが
// その後ろに残る。表示中でも最前面を主張し直して前に出す（フォーカスは
// 奪わない。PIN入力中やチャット入力中の邪魔をしないため）。
function raiseApprovalFloat() {
  if (!approvalFloatWin || approvalFloatWin.isDestroyed() || !approvalFloatWin.isVisible()) return;
  approvalFloatWin.setAlwaysOnTop(true, 'screen-saver');
  if (typeof approvalFloatWin.moveTop === 'function') approvalFloatWin.moveTop();
}

function showApprovalFloat({ auto = true, focus = !auto } = {}) {
  const existed = Boolean(approvalFloatWin && !approvalFloatWin.isDestroyed());
  if (!existed) createApprovalFloatWindow();
  const wasVisible = approvalFloatWin.isVisible();
  if (!wasVisible) {
    // 出現時はピル表示。ピルの中でそのままクリックとPIN入力ができる。
    approvalFloatCollapsed = true;
    approvalFloatExpanded = false;
    approvalFloatSize = { ...APPROVAL_FLOAT_PILL };
  }
  positionApprovalFloat();
  applyApprovalFloatShape();
  if (approvalFloatWin.isMinimized()) approvalFloatWin.restore();
  // 自動表示ではフォーカスを奪わない（設定の入力中などに割り込むため。
  // ユーザー指示 2026-12-21）。手動で開いたときだけ通常表示する
  if (focus) approvalFloatWin.show(); // focus-ok: 手動で開いたときだけ
  else approvalFloatWin.showInactive();
  applyApprovalFloatShape();
  raiseApprovalFloat();
  approvalDiag('float-show', {
    auto, existed, wasVisible,
    visible: approvalFloatWin.isVisible(),
    minimized: approvalFloatWin.isMinimized(),
    ...approvalFloatWin.getBounds(),
  });
  if (focus) approvalFloatWin.focus(); // focus-ok: 手動で開いたときだけ
  // MuseLink側のダイアログが少し遅れて最前面に出る競合に備え、
  // 表示直後にもう一度だけ前に出し直す
  setTimeout(raiseApprovalFloat, 350);
  setTimeout(raiseApprovalFloat, 1200);
  // 隠れていた既存フロートは最新の承認状態を読み直す。
  // 表示中のフロートはパスコード入力等を消さないよう再読み込みしない。
  const reload = existed && !wasVisible;
  const sendMode = () => {
    if (approvalFloatWin && !approvalFloatWin.isDestroyed()) {
      approvalFloatWin.webContents.send('approval-float:mode', { auto, reload, collapsed: approvalFloatCollapsed });
    }
  };
  if (approvalFloatWin.webContents.isLoading()) {
    approvalFloatWin.webContents.once('did-finish-load', sendMode);
  } else {
    sendMode();
  }
  return approvalFloatWin;
}

function hideApprovalFloat() {
  if (approvalFloatWin && !approvalFloatWin.isDestroyed() && approvalFloatWin.isVisible()) {
    approvalFloatWin.hide();
  }
}

function setApprovalFloatCollapsed(collapsed, { focus = true } = {}) {
  approvalFloatCollapsed = Boolean(collapsed);
  approvalFloatExpanded = false;
  approvalFloatSize = { ...(approvalFloatCollapsed ? APPROVAL_FLOAT_PILL : APPROVAL_FLOAT_DEFAULT) };
  positionApprovalFloat();
  applyApprovalFloatShape();
  if (approvalFloatWin && !approvalFloatWin.isDestroyed()) {
    approvalFloatWin.webContents.send('approval-float:mode', { collapsed: approvalFloatCollapsed });
    if (focus) approvalFloatWin.focus(); // focus-ok: ⤢ を押したときだけ
  }
  return approvalFloatCollapsed;
}

function toggleApprovalFloatExpand() {
  if (approvalFloatCollapsed) { setApprovalFloatCollapsed(false); return false; }
  approvalFloatExpanded = !approvalFloatExpanded;
  approvalFloatSize = {
    ...(approvalFloatExpanded ? APPROVAL_FLOAT_EXPANDED : APPROVAL_FLOAT_DEFAULT),
  };
  positionApprovalFloat();
  applyApprovalFloatShape();
  return approvalFloatExpanded;
}


// ---- 登録フォルダーのドロップダウン（ウィンドウなし） ----
// 右上の📁アイコンをクリックすると、メイン画面内に大きい文字の
// ドロップダウンで登録フォルダーを一覧表示し、項目クリックでパスを
// チャット入力欄へ入れる（コピペ）。ネイティブメニューは文字サイズを
// 変えられないため使わない。一覧の取得は folders:registered、
// 挿入は renderer 側の insertTextToChat が行う。
// MuseLinkは、AIや承認コンソールから許可フォルダーを広げられない安全設計。
// そのため許可フォルダーの変更自体はMuseLink本体側で行う。
// 登録フォルダー一覧（📁ドロップダウンの項目）。
// MuseLinkの許可フォルダー自体は安全設計上こちらから変更できないため、
// 古いお気に入り登録ファイル。現在は使わず、残っていれば消す。
function registeredFoldersPath() {
  return path.join(app.getPath('userData'), 'registered-folders.json');
}
function loadRegisteredFolders() {
  // 古いお気に入り登録（初期候補含む）は使わない。残っていたら消して、
  // 一覧は MuseLink の許可フォルダーのみにする。
  try {
    const raw = fs.readFileSync(registeredFoldersPath(), 'utf8');
    if (raw.trim() && raw.trim() !== '[]') saveRegisteredFolders([]);
  } catch {
    // ファイルが無い／読めない場合はそのまま（初期候補は作らない）
  }
  return [];
}
function saveRegisteredFolders(list) {
  try {
    fs.mkdirSync(path.dirname(registeredFoldersPath()), { recursive: true });
    fs.writeFileSync(registeredFoldersPath(), JSON.stringify(list, null, 2));
  } catch {
    // 保存失敗で落とさない
  }
}
// ---- MuseLinkのファイル権限・フォルダー指定の読み取り（読み取り専用） ----
// 公式API /agent/v1/roots は agent トークンが必要で、このアプリにトークンを
// 持たせると承認コンソールとの分離（自己承認防止）が崩れるため使わない。
// 承認コンソールの状態APIもルートの別名と実行可否だけで、パスや
// フォルダーごとの権限は出ない。そのため同じPC上の MuseLink 本体の
// 設定ファイルのうち、許可ポリシー（file-access.json）と実行スイッチ
// （desktop-state.json の exec_enabled）だけを読み取る。トークン類の
// ファイル（agent-tokens.json 等）は開かないし、設定への書き込みや
// 許可範囲の変更も一切しない。トークンごとの絞り込み（接続画面の
// 個別範囲）は読まないため、表示は MuseLink 全体の許可範囲になる。
let museLinkPolicyCache = null;
function museLinkHomeDir() {
  if (process.env.MUSE_DISPLAY_MUSELINK_HOME) return process.env.MUSE_DISPLAY_MUSELINK_HOME;
  return path.join(app.getPath('home'), '.muse-bridge');
}
function readJsonFileSafe(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}
function museLinkPolicyItem(alias, target, grants, network) {
  // 末尾の区切りや相対表記でお気に入りと重複判定がずれないよう正規化する
  if (!network && path.isAbsolute(target)) target = path.resolve(target);
  let exists = false;
  try { exists = fs.statSync(target).isDirectory(); } catch { exists = false; }
  return {
    alias,
    name: path.basename(target) || alias || target,
    path: target,
    exists,
    search: Boolean(grants.search),
    read: Boolean(grants.read),
    write: Boolean(grants.write),
    exec: Boolean(grants.exec),
    network: Boolean(network),
  };
}
function readMuseLinkPolicy() {
  const homeDir = museLinkHomeDir();
  const desktopState = readJsonFileSafe(path.join(homeDir, 'desktop-state.json'));
  const execEnabled = Boolean(desktopState && desktopState.exec_enabled);
  const rawPolicy = readJsonFileSafe(path.join(homeDir, 'file-access.json'));
  // 実際の形式は { version, policy: { mode, roots, search, read, write, ... } }。
  // policy の中身を見る（外側を見ると roots が空になり一覧が取得できない）。
  const policy = rawPolicy && typeof rawPolicy === 'object' && !Array.isArray(rawPolicy)
    && rawPolicy.policy && typeof rawPolicy.policy === 'object' && !Array.isArray(rawPolicy.policy)
    ? rawPolicy.policy : rawPolicy;
  if (policy && typeof policy === 'object' && !Array.isArray(policy)) {
    const mode = policy.mode === 'full' ? 'full' : 'folders';
    const scopes = { search: policy.search, read: policy.read, write: policy.write };
    const folderGrants = policy.folder_grants && typeof policy.folder_grants === 'object'
      ? policy.folder_grants : null;
    // MuseLink本体の判定に合わせる：全体スイッチが folders のときだけ
    // フォルダー指定が効き、folder_grants がある場合は別名ごとの可否で決まる
    const folderGrant = (alias, op) => {
      if (scopes[op] !== 'folders') return false;
      if (!folderGrants) return true;
      const grant = folderGrants[alias];
      return Boolean(grant && grant[op]);
    };
    const items = [];
    const roots = policy.roots && typeof policy.roots === 'object' ? policy.roots : {};
    for (const [alias, target] of Object.entries(roots)) {
      if (typeof target !== 'string' || !target.trim()) continue;
      const grants = {
        search: folderGrant(alias, 'search'),
        read: folderGrant(alias, 'read'),
        write: folderGrant(alias, 'write'),
      };
      grants.exec = execEnabled && grants.read && grants.write;
      items.push(museLinkPolicyItem(alias, target.trim(), grants, false));
    }
    if (mode === 'full') {
      // ドライブ全体モード：disks が無ければ固定ドライブ全部が対象
      const aliases = Array.isArray(policy.disks)
        ? policy.disks.filter((a) => typeof a === 'string')
        : listLocalDrives().map((d) => 'drive-' + d.charAt(0).toLowerCase());
      for (const alias of aliases) {
        const m = /^drive-([a-z])$/i.exec(alias) || /^([a-z]):?$/i.exec(alias);
        if (!m) continue;
        const grants = {
          search: scopes.search === 'all_local',
          read: scopes.read === 'all_local',
          write: scopes.write === 'all_local',
        };
        grants.exec = execEnabled && grants.read && grants.write;
        items.push(museLinkPolicyItem(alias, m[1].toUpperCase() + ':\\', grants, false));
      }
      const networkRoots = policy.network_roots && typeof policy.network_roots === 'object'
        ? policy.network_roots : {};
      for (const [alias, target] of Object.entries(networkRoots)) {
        if (typeof target !== 'string' || !target.trim()) continue;
        const grants = {
          search: scopes.search === 'all_local',
          read: scopes.read === 'all_local',
          write: scopes.write === 'all_local',
          exec: false, // ネットワーク共有ではコマンド実行不可（MuseLink仕様）
        };
        items.push(museLinkPolicyItem(alias, target.trim(), grants, true));
      }
    }
    return { ok: true, source: 'file-access', mode, execEnabled, items };
  }
  // 旧形式（file-access.json が無い環境）：config.json の roots / read_only
  const config = readJsonFileSafe(path.join(homeDir, 'config.json'));
  if (config && typeof config === 'object' && config.roots && typeof config.roots === 'object') {
    const items = [];
    for (const [alias, target] of Object.entries(config.roots)) {
      if (typeof target !== 'string' || !target.trim()) continue;
      const grants = { search: false, read: true, write: !config.read_only };
      grants.exec = execEnabled && grants.read && grants.write;
      items.push(museLinkPolicyItem(alias, target.trim(), grants, false));
    }
    return { ok: true, source: 'config', mode: 'folders', execEnabled, items };
  }
  return {
    ok: false, source: 'none', mode: null, execEnabled, items: [],
    error: t('MuseLinkの設定（file-access.json）が見つかりませんでした。'),
  };
}
function refreshMuseLinkPolicy() {
  museLinkPolicyCache = readMuseLinkPolicy();
  return museLinkPolicyCache;
}
function museLinkPolicy() {
  return museLinkPolicyCache || refreshMuseLinkPolicy();
}
function registeredFolderItems() {
  // MuseLinkの許可フォルダーのみ（古いお気に入り登録は表示しない）
  return museLinkPolicy().items.map((item) => ({ ...item, favorite: false, muselink: true }));
}
function listLocalDrives() {
  if (process.platform !== 'win32') return ['/'];
  const drives = [];
  for (let code = 65; code <= 90; code += 1) {
    const root = String.fromCharCode(code) + ':\\';
    try { if (fs.statSync(root).isDirectory()) drives.push(root); } catch { /* 無いドライブ */ }
  }
  return drives;
}
async function openMuseLinkApp() {
  const candidates = [];
  if (process.env.MUSE_DISPLAY_MUSELINK_PATH) candidates.push(process.env.MUSE_DISPLAY_MUSELINK_PATH);
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local');
    const roaming = process.env.APPDATA || path.join(app.getPath('home'), 'AppData', 'Roaming');
    // MuseLink本体の実行ファイル名は muse-connector.exe（Tauriの mainBinaryName）。
    // 旧名・別名の MuseLink.exe も念のため候補に残す。
    const startMenu = path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const programData = process.env.ProgramData || 'C:\\ProgramData';
    const commonStartMenu = path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    candidates.push(
      path.join(startMenu, 'MuseLink.lnk'),
      path.join(startMenu, 'MuseLink', 'MuseLink.lnk'),
      path.join(commonStartMenu, 'MuseLink.lnk'),
      path.join(commonStartMenu, 'MuseLink', 'MuseLink.lnk')
    );
    const installDirs = [
      path.join(local, 'MuseLink'),
      path.join(local, 'Programs', 'MuseLink'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'MuseLink'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'MuseLink'),
    ];
    for (const dir of installDirs) {
      candidates.push(path.join(dir, 'muse-connector.exe'), path.join(dir, 'MuseLink.exe'));
    }
  } else if (process.platform === 'linux') {
    // MuseLink Linux版は deb（/usr/bin）か AppImage で配布される
    const home = app.getPath('home');
    candidates.push(
      '/usr/bin/muse-connector',
      '/usr/local/bin/muse-connector',
      path.join(home, '.local', 'bin', 'muse-connector'),
      path.join(home, 'Applications', 'MuseLink-x86_64.AppImage'),
      path.join(home, 'Applications', 'MuseLink.AppImage'),
      path.join(home, '.local', 'bin', 'MuseLink-x86_64.AppImage'),
      '/opt/MuseLink/muse-connector',
      '/opt/muse-connector'
    );
  }
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const err = await shell.openPath(candidate);
      if (!err) return { ok: true, path: candidate };
    } catch { /* 次の候補へ */ }
  }
  return { ok: false, error: t('MuseLinkの実行ファイルが見つかりませんでした。') };
}

// 承認フロートを閉じたあとの戻り先。承認が片付くと自動でも呼ばれるので、
// 設定ウィンドウを開いている間はメイン画面を前に出さない（出すと、開いている
// プルダウンが閉じ、文字入力が途切れる。実際にあったバグ、2026-12-22）。
function closeApprovalFloatAndReturn() {
  const floatHadFocus = Boolean(approvalFloatWin && !approvalFloatWin.isDestroyed() && approvalFloatWin.isFocused());
  hideApprovalFloat();
  if (settingsWin && !settingsWin.isDestroyed() && settingsWin.isVisible() && !settingsWin.isMinimized()) {
    if (floatHadFocus) settingsWin.focus(); // focus-ok: ピルを操作していたときだけ設定へ戻す
    return;
  }
  focusWindow(); // focus-ok: 設定ウィンドウを開いていないときだけ
}
// メイン画面を前に出す。ユーザーの操作からだけ呼ぶこと（自動の処理から呼ぶと、
// 入力中のウィンドウからフォーカスを奪う）
function focusWindow() {
  // メインウィンドウが閉じられていても、承認フロートなど他のウィンドウが残って
  // いるとアプリは終わらない。その状態でトレイ・二重起動・通知から呼ばれたら
  // メインウィンドウを作り直す（何もしないと二度と出せなくなる）
  if (!win || win.isDestroyed()) {
    if (!app.isReady() || isQuitting) return;
    createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  // 自アプリのどれかのウィンドウが既に前面にいるときだけ focus() する。
  // 他のアプリが前面にいるのに focus() を呼ぶと Windows に拒否され、
  // タスクバーのボタンが点滅し続けるため（ユーザー指示 2026-12-21：
  // タスクバーは一切点滅させない）。それ以外は表示だけにする。
  const appInFront = win.isFocused() ||
    (typeof approvalFloatWin !== 'undefined' && approvalFloatWin && !approvalFloatWin.isDestroyed() && approvalFloatWin.isFocused()) ||
    (typeof settingsWin !== 'undefined' && settingsWin && !settingsWin.isDestroyed() && settingsWin.isFocused());
  if (appInFront) {
    win.show(); // focus-ok: focusWindow の中
    win.focus(); // focus-ok: focusWindow の中
  } else {
    win.showInactive();
  }
  win.flashFrame(false);
}

// OS標準（Windowsトースト）通知。独自通知は使わない。
// 音はレンダラー側で同梱の音声ファイルを再生するので、トースト自体は無音にする。
// 表示中の通知への参照。参照が無いとガベージコレクションで回収され、
// 後から通知をクリックしてもイベントが届かなくなることがある。
const activeNotifications = new Set();
const ACTIVE_NOTIFICATIONS_MAX = 30;
// 同じ内容のトーストが短時間に繰り返し出ないようにする（検知側の署名の
// 揺れや定期通知で同じ通知が連続するのを防ぐ最後の歯止め）。
const recentNotificationAt = new Map();
const NOTIFICATION_DEDUPE_MS = 60 * 1000;
// 承認通知は経路（API監視／DOM検知）が違っても同じ承認で重ねて出さない。
// 文面も一番短い「コマンド承認が必要です」だけに統一する（ユーザー指示
// 2026-12-15：通知が3種類ほど一気に来るので一番短いやつだけに）。
let lastApprovalNotificationAt = 0;
let lastApprovalNotificationSignature = '';
let lastApprovalNotificationSource = '';
function resetApprovalNotificationCooldown() {
  lastApprovalNotificationAt = 0;
  lastApprovalNotificationSignature = '';
  lastApprovalNotificationSource = '';
}
const APPROVAL_NOTIFICATION_COOLDOWN_MS = 10 * 1000;
const RENOTIFY_APPROVAL_MS = 60 * 1000;
// API監視が正常な間は、通知はAPI監視側（最短文）だけが出す。DOM検知側は
// API監視が使えないときの予備に回す。
let approvalApiAuthenticated = false;
let approvalApiLastOkAt = 0;
function showNotification({ title, body, fallbackBody, urgency, timeoutType, onClick, kind, dedupeSuffix }) {
  // 通知は「コマンド承認が必要です」（承認）と、最前面でないときの
  // 作業完了（done）だけ出す。それ以外（チャット確認・読み上げエラー等）の
  // 通知は出さない（ユーザー指示 2026-12-15）。
  // 例外として、見張り（MuseLink が止まった・返信が進まない）は出す
  // （ユーザー指示 2026-12-17）。
  if (kind !== 'approval' && kind !== 'done' && kind !== 'health') return false;
  if (accounts.number > 1) title = `[${accounts.number}] ${title}`;
  if (!Notification.isSupported()) return false;
  const text = (body ? String(body) : '').slice(0, 160);
  const dedupeKey = title + '|' + (text || fallbackBody || '') + '|' + (dedupeSuffix || '');
  const now = Date.now();
  if (now - (recentNotificationAt.get(dedupeKey) || 0) < NOTIFICATION_DEDUPE_MS) return false;
  recentNotificationAt.set(dedupeKey, now);
  for (const [key, at] of recentNotificationAt) {
    if (now - at >= NOTIFICATION_DEDUPE_MS) recentNotificationAt.delete(key);
  }
  const notification = new Notification({
    title,
    body: text || fallbackBody,
    icon: APP_ICON,
    silent: true,
    urgency,
    timeoutType,
  });
  activeNotifications.add(notification);
  // 古いものから手放して、溜まり続けないようにする
  while (activeNotifications.size > ACTIVE_NOTIFICATIONS_MAX) {
    activeNotifications.delete(activeNotifications.values().next().value);
  }
  const release = () => { activeNotifications.delete(notification); };
  // 'close' はトーストが通知センターへ移ったときにも来ることがあり、その後の
  // クリックを拾えなくなるため、手放すのはクリック・失敗・上限超過のときだけ。
  notification.on('failed', release);
  notification.on('click', () => {
    release();
    focusWindow(); // focus-ok: 通知のクリック
    if (onClick) onClick();
  });
  notification.show();
  // タスクバーの点滅は承認ピルが出ているときだけ。点滅の制御は
  // approval:pending 側（ピルの表示状態）に一本化し、通知では一切
  // 点滅させない（承認・連携タスク・完了・異常のすべて。ユーザー指示
  // 2026-12-21、2026-12-19 の「承認待ち通知でも点滅」を置き換え）
  return true;
}

function showApprovalNotification(payload) {
  const source = payload && payload.source;
  if (source !== 'api' && approvalApiAuthenticated &&
      Date.now() - approvalApiLastOkAt < 5000) {
    return false;
  }
  const now = Date.now();
  if (lastApprovalNotificationAt &&
      now - lastApprovalNotificationAt < APPROVAL_NOTIFICATION_COOLDOWN_MS) {
    return false;
  }
  const shown = showNotification({
    kind: 'approval',
    title: t('コマンド承認が必要です'),
    body: '',
    fallbackBody: t('コマンド承認が必要です'),
    dedupeSuffix: payload && payload.dedupeSuffix,
    urgency: 'critical',
    timeoutType: 'never',
    onClick: () => { clearApprovalSuppress(); showApprovalFloat({ auto: true }); },
  });
  if (shown) {
    lastApprovalNotificationAt = now;
    lastApprovalNotificationSignature = (payload && payload.dedupeSuffix) || '';
    lastApprovalNotificationSource = source || '';
  }
  return shown;
}

// ---- 承認コンソールAPIの直接監視 ----
// 非表示WebViewの中では承認コンソールが自力更新せず、承認中もカードが
// DOMに出てこないことが診断ログで分かった。コンソール自身が読む
// /approval/api/state を、ペアリング済みセッション（persist:approval の
// クッキー）で直接監視する。agentトークンは使わない。読み取り専用で、
// 許可／拒否の操作は従来どおりピル（コンソール埋め込み）で行う。
let approvalApiPendingCount = 0;
let approvalApiSignature = '';
let approvalApiBusy = false;
let approvalApiDiagKey = '';
let approvalApiUnauthShown = false;
let approvalApiAbsentScans = 0;
let approvalApiFailures = 0;
let approvalApiNetFailures = 0; // 届かなかった回数（トンネルの見張り用。502〜504 も含める）
function approvalApiStateUrl() {
  try {
    if (APPROVAL_URL === 'https://example.invalid/approval') return '';
    return new URL('/approval/api/state', APPROVAL_URL).toString();
  } catch { return ''; }
}
function extractPendingFromState(data) {
  // 数えるのはコマンドの承認待ち（pending_approvals）だけ（MuseLinkの事実）。
  // v0.7.0 から同じ状態に連携タスクの承認待ち（pending_task_approvals）も
  // 入る。連携タスクはピルで操作しないため、数えるとピルが開いては
  // 「承認待ちなし」で閉じるのを繰り返してしまう。
  // 戻り値は {count, signature}。署名は内部の重複判定用でログに出さない。
  const signatureOf = (list) => {
    const ids = list.map((item) => (item && typeof item === 'object'
      ? item.id || item.request_id || item.requestId || item.approval_id || item.job_id || ''
      : '')).filter(Boolean);
    return 'api:' + list.length + ':' + ids.join(',');
  };
  if (data && typeof data === 'object' && Array.isArray(data.pending_approvals)) {
    const list = data.pending_approvals;
    return { count: list.length, signature: list.length ? signatureOf(list) : '' };
  }
  // pending_approvals が無い形（MuseLinkの古い版や将来の変更）の予備：
  // 候補キーの配列を再帰的に探す。連携タスク（task を含むキー）は除く。
  let best = null;
  const visit = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 4) return;
    if (Array.isArray(node)) return;
    for (const [key, value] of Object.entries(node)) {
      if (Array.isArray(value) && /pending|request|approval/i.test(key) && !/task/i.test(key)) {
        if (!best || value.length > best.count) {
          best = { count: value.length, signature: signatureOf(value) };
        }
      } else if (value && typeof value === 'object') {
        visit(value, depth + 1);
      }
    }
  };
  visit(data, 0);
  return best || { count: 0, signature: '' };
}
function extractTaskPendingFromState(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.pending_task_approvals)) return [];
  return data.pending_task_approvals.filter((item) => item && typeof item === 'object' && item.task_id)
    .map((item) => ({
      task_id: String(item.task_id),
      title: String(item.title || item.goal || ''),
      direction: item.direction === 'agent_to_muse' ? 'agent_to_muse' : 'muse_to_agent',
    }));
}
// 逆引き継ぎで「送信承認済み・Muse の受領待ち」のタスク（MuseLink の
// awaiting_muse_handoffs。approved かつ awaiting_muse_ack の agent_to_muse、
// archived は除外、created_at 順）。Muse は話しかけられないと動けないため、
// 画面に「Muse に知らせる」を出して一言を入力欄へ入れられるようにする。
// このフィールドが無い古い MuseLink では空として扱い、何も出さない。
function extractAwaitingMuseHandoffs(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.awaiting_muse_handoffs)) return [];
  return data.awaiting_muse_handoffs.filter((item) => item && typeof item === 'object' && item.task_id)
    .map((item) => ({
      task_id: String(item.task_id),
      title: String(item.title || ''),
      token_label: String(item.token_label || ''),
      created_at: String(item.created_at || ''),
    }));
}
// task_id -> 続けて一覧に無かった回数。知らせ（音・読み上げ）は task_id ごとに1回だけ。
// 一覧が一時的に欠けて見えても再度知らせないよう、30回（約30秒）続けて無いときだけ忘れる。
const museHandoffSeen = new Map();
// このウィンドウの「Muse に知らせる」に出す一覧を渡す
function showMuseHandoffs(handoffs) {
  if (!win || win.isDestroyed()) return;
  const ids = new Set(handoffs.map((h) => h.task_id));
  for (const h of handoffs) {
    if (!museHandoffSeen.has(h.task_id)) win.webContents.send('muse-handoff:new', h);
    museHandoffSeen.set(h.task_id, 0);
  }
  for (const [id, absent] of [...museHandoffSeen]) {
    if (ids.has(id)) continue;
    if (absent + 1 >= 30) museHandoffSeen.delete(id);
    else museHandoffSeen.set(id, absent + 1);
  }
  // 表示は今の一覧どおり（受領されて消えたら、すぐ表示も消す）
  win.webContents.send('muse-handoff:state', handoffs);
}
// 宛先の Muse を開いているアカウント番号。MuseLink に登録した Muse の名前の数字で決める
// （「MUSE2」「Muse 2」「2代目」→ 2。数字が無ければ 1。使える番号に無い数字は 0＝宛先の画面なし）
function accountOfMuse(label) {
  const m = /muse[\s_#-]*(\d+)|アカウント\s*(\d+)|(\d+)\s*(?:代目|台目|号|番)/i.exec(String(label).normalize('NFKC'));
  const n = m ? Number(m[1] || m[2] || m[3]) : 1;
  return n >= 1 && n <= accounts.ACCOUNT_MAX ? n : 0;
}
// 見張り（受け持ちの番号だけ）が見つけた逆引き継ぎを、宛先の Muse を開いている番号へ渡す。
// 続けて渡せない（起動していない）ものは、見落とさないようこのウィンドウに出す。
// そのときは宛先の番号（target_account）を付け、押してもこの画面の Muse には入れさせない。
const MUSE_HANDOFF_SEND_MISSES = 3;
const museHandoffRoutes = new Map(); // 番号 -> { busy, misses, sent }
function routeMuseHandoffs(handoffs) {
  const here = [];
  const routed = new Map();
  for (const h of handoffs) {
    const n = accountOfMuse(h.token_label);
    if (n === accounts.number) here.push(h);
    else if (!n) here.push({ ...h, target_account: 0 });
    else routed.set(n, [...(routed.get(n) || []), h]);
  }
  for (let n = 1; n <= accounts.ACCOUNT_MAX; n += 1) {
    if (n === accounts.number) continue;
    const list = routed.get(n) || [];
    const route = museHandoffRoutes.get(n) || { busy: false, misses: 0, sent: false };
    museHandoffRoutes.set(n, route);
    if (!list.length && !route.sent) { route.misses = 0; continue; }
    if (route.misses >= MUSE_HANDOFF_SEND_MISSES) here.push(...list.map((h) => ({ ...h, target_account: n })));
    if (route.busy) continue;
    route.busy = true;
    accounts.sendToAccount(n, { type: 'muse-handoffs', handoffs: list }).then((ok) => {
      route.busy = false;
      route.misses = ok ? 0 : route.misses + 1;
      route.sent = ok && list.length > 0; // 空の一覧が届けば、消し終わり
    });
  }
  showMuseHandoffs(here);
}
// 受け持ちの番号から届いた一覧。1秒ごとに届くので、途絶えたら古い表示を消す
const MUSE_HANDOFF_EXPIRE_MS = 10000;
let museHandoffExpireTimer = null;
function onAccountMessage(message) {
  if (accounts.isLeader() || !message || message.type !== 'muse-handoffs') return false;
  if (!win || win.isDestroyed()) return false;
  clearTimeout(museHandoffExpireTimer);
  const list = extractAwaitingMuseHandoffs({ awaiting_muse_handoffs: message.handoffs });
  showMuseHandoffs(list);
  if (list.length) museHandoffExpireTimer = setTimeout(() => showMuseHandoffs([]), MUSE_HANDOFF_EXPIRE_MS);
  return true;
}
// Muse が逆引き継ぎの結果を返したもの（MuseLink の recent_muse_results。直近24時間・
// アーカイブ除外・返した時刻順。要約は短く切られている）。無い古い MuseLink では空。
function extractRecentMuseResults(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.recent_muse_results)) return [];
  return data.recent_muse_results.filter((item) => item && typeof item === 'object' && item.task_id)
    .map((item) => ({
      task_id: String(item.task_id),
      title: String(item.title || ''),
      outcome: item.outcome === 'failed' ? 'failed' : 'completed',
      summary: String(item.summary || ''),
      summary_truncated: item.summary_truncated === true,
      submitted_at: String(item.submitted_at || ''),
    }));
}
// 知らせた結果の task_id は再起動しても覚えておく（同じ結果で何度も鳴らさない）。
// ファイルが無い初回は、その時点で一覧にある結果を知らせ済みとして扱う
// （入れた直後に、最大24時間前の結果までまとめて鳴らさないため）。
function museResultsSeenPath() {
  return path.join(app.getPath('userData'), 'muse-results-notified.json');
}
let museResultsSeen = null; // Set<task_id>。null は未読み込み
let museResultsSeenFresh = false; // ファイルが無かった（初回）
function loadMuseResultsSeen() {
  if (museResultsSeen) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(museResultsSeenPath(), 'utf8'));
    museResultsSeen = new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    museResultsSeen = new Set();
    museResultsSeenFresh = true;
  }
}
function saveMuseResultsSeen() {
  try { fs.writeFileSync(museResultsSeenPath(), JSON.stringify([...museResultsSeen])); } catch { /* 次回また試す */ }
}
function handleRecentMuseResults(results) {
  loadMuseResultsSeen();
  let changed = museResultsSeenFresh; // 初回は空でも記録ファイルを作る（次の起動を初回扱いにしない）
  for (const r of results) {
    if (museResultsSeen.has(r.task_id)) continue;
    museResultsSeen.add(r.task_id);
    changed = true;
    if (museResultsSeenFresh) continue;
    const title = r.outcome === 'failed'
      ? t('Muse が失敗を返しました：{title}', { title: r.title })
      : t('Muse から結果が戻りました：{title}', { title: r.title });
    // 作業完了の通知と同じく、メイン画面が前面に出ていないときだけトーストを出す
    if (!isMainWindowInFront()) {
      showNotification({
        kind: 'done',
        title,
        body: r.summary,
        fallbackBody: title,
        dedupeSuffix: 'muse-result:' + r.task_id,
        urgency: 'normal',
        timeoutType: 'default',
      });
    }
    if (win && !win.isDestroyed()) win.webContents.send('muse-result:new', r);
  }
  museResultsSeenFresh = false;
  // 24時間の窓から外れたものは一覧に出てこないので、覚えておく必要もない。
  // ただし一覧が一時的に空に見えたときに全部忘れると再通知になるため、空のときは消さない。
  if (results.length) {
    const ids = new Set(results.map((r) => r.task_id));
    for (const id of [...museResultsSeen]) {
      if (!ids.has(id)) { museResultsSeen.delete(id); changed = true; }
    }
  }
  if (changed) saveMuseResultsSeen();
  if (win && !win.isDestroyed()) win.webContents.send('muse-result:state', results);
}
let taskApprovalNotifiedIds = new Map(); // task_id -> 知らせた時刻。一時的に一覧から消えてもすぐ消さない
let taskApprovalAbsentScans = 0;
function showTaskApprovalNotification(task) {
  const title = task.direction === 'agent_to_muse'
    ? t('逆引き継ぎの確認待ち：{title}', { title: task.title })
    : t('連携タスクの確認待ち：{title}', { title: task.title });
  return showNotification({
    kind: 'approval',
    title,
    body: '',
    fallbackBody: title,
    dedupeSuffix: 'task:' + task.task_id,
    urgency: 'critical',
    timeoutType: 'never',
    onClick: () => { shell.openExternal(APPROVAL_URL); },
  });
}
function noteApprovalApiFailure() {
  approvalApiAuthenticated = false;
  approvalApiFailures += 1;
  if (approvalApiFailures >= 3 && approvalApiPendingCount > 0) {
    approvalApiPendingCount = 0;
    approvalApiSignature = '';
    if (approvalPendingSignature.startsWith('api:')) {
      approvalPendingState = false;
      approvalPendingSignature = '';
      if (win && !win.isDestroyed()) win.flashFrame(false);
    }
  }
}
async function pollApprovalApi() {
  if (approvalApiBusy || !accounts.isLeader()) return;
  const url = approvalApiStateUrl();
  if (!url) return;
  approvalApiBusy = true;
  try {
    const ses = session.fromPartition('persist:approval');
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), 4000);
    let res;
    try {
      res = await ses.fetch(url, {
        headers: { accept: 'application/json' }, cache: 'no-store', signal: controller.signal,
      });
    } finally {
      clearTimeout(abortTimer);
    }
    // 応答があればトンネルはつながっている。ただし 502〜504 は Funnel が
    // MuseLink に届けられなかったときの応答なので、届かなかったとして数える
    if (res.status >= 502 && res.status <= 504) approvalApiNetFailures += 1;
    else approvalApiNetFailures = 0;
    if (!res.ok) {
      // HTTPエラーも失敗として数える。数えないと承認待ちの記録が
      // 残り続け、DOM検知も止まっている場合にピルが消えなくなる。
      noteApprovalApiFailure();
      const key = 'http' + res.status;
      if (key !== approvalApiDiagKey) {
        approvalApiDiagKey = key;
        approvalDiag('api-error', { status: res.status });
      }
      if ((res.status === 401 || res.status === 403) && !approvalApiUnauthShown) {
        approvalApiUnauthShown = true;
        showApprovalFloat({ auto: false, focus: false });
        setApprovalFloatCollapsed(false, { focus: false });
      }
      return;
    }
    const data = await res.json().catch(() => null);
    if (!accounts.isLeader()) return; // 待っている間に、小さい番号が起動した
    approvalApiFailures = 0;
    const { count, signature } = extractPendingFromState(data);
    const keys = data && typeof data === 'object' ? Object.keys(data).join(',') : '';
    const authenticated = Boolean(data && data.authenticated);
    approvalApiAuthenticated = authenticated;
    approvalApiLastOkAt = Date.now();
    const diagKey = count + '|' + keys + '|' + authenticated;
    if (diagKey !== approvalApiDiagKey) {
      approvalApiDiagKey = diagKey;
      approvalDiag('api-state', { count, keys, authenticated });
    }
    // ペアリングが切れていると、承認待ちがあっても状態に出てこない。
    // その場合はピルではなく詳細表示でペアリングし直せるよう、
    // 起動後1回だけフロートを開く（毎回開いて邪魔しない）。
    if (authenticated) approvalApiUnauthShown = false;
    if (!authenticated && data && !approvalApiUnauthShown) {
      approvalApiUnauthShown = true;
      approvalDiag('api-unauthenticated', {});
      showApprovalFloat({ auto: false, focus: false });
      setApprovalFloatCollapsed(false, { focus: false });
    }
    const taskList = extractTaskPendingFromState(data);
    const taskIds = new Set(taskList.map((task) => task.task_id));
    if (taskList.length > 0) taskApprovalAbsentScans = 0;
    else taskApprovalAbsentScans += 1;
    for (const task of taskList) {
      if (!taskApprovalNotifiedIds.has(task.task_id)) {
        taskApprovalNotifiedIds.set(task.task_id, Date.now());
        showTaskApprovalNotification(task);
        showApprovalFloat({ auto: true });
        if (win && !win.isDestroyed()) win.webContents.send('task-approval:new', task);
      }
    }
    // 一覧が一時的に空／欠けて見えることがあるため、30回連続で不在のときだけ忘れる。
    // 併せて20分以上前の記録は掃除する（タスクの承認期限は10分）。
    if (taskApprovalAbsentScans >= 30) {
      for (const id of [...taskApprovalNotifiedIds.keys()]) {
        if (!taskIds.has(id)) taskApprovalNotifiedIds.delete(id);
      }
    }
    for (const [id, at] of [...taskApprovalNotifiedIds]) {
      // まだ承認待ちの一覧に居るタスクは消さない（消すと20分ごとに再通知される）
      if (!taskIds.has(id) && Date.now() - at > 20 * 60 * 1000) taskApprovalNotifiedIds.delete(id);
    }
    if (win && !win.isDestroyed()) win.webContents.send('task-approval:state', taskList);
    routeMuseHandoffs(extractAwaitingMuseHandoffs(data));
    // フィールドがある MuseLink でだけ見る（古い MuseLink や未ペアリングで知らせ済みの記録を消さない）
    if (data && typeof data === 'object' && Array.isArray(data.recent_muse_results)) {
      handleRecentMuseResults(extractRecentMuseResults(data));
    }
    approvalApiPendingCount = count;
    if (count > 0) approvalApiAbsentScans = 0;
    else approvalApiAbsentScans += 1;
    if (count > 0) {
      const changed = signature !== approvalApiSignature;
      approvalApiSignature = signature;
      if (!approvalPendingState || changed) {
        approvalPendingState = true;
        approvalPendingSignature = signature;
        approvalDiag('api-pending-on', { count });
        ensureApprovalRaiseTimer();
        if (!isApprovalSuppressed(signature)) {
          showApprovalFloat({ auto: true });
          showApprovalNotification({ source: 'api', dedupeSuffix: signature });
        }
      } else if (!isApprovalSuppressed(signature) &&
          (!lastApprovalNotificationAt ||
            Date.now() - lastApprovalNotificationAt >=
              // 別の承認がクールダウンで抑えられた場合は、1分待たず
              // クールダウン明けに出す（2件目の通知が消えないように）。
              // DOM経路で出した直後は同じ承認の可能性があるため1分待つ。
              (lastApprovalNotificationSource === 'api' &&
                signature !== lastApprovalNotificationSignature
                ? APPROVAL_NOTIFICATION_COOLDOWN_MS
                : RENOTIFY_APPROVAL_MS))) {
        // 同じ承認が残っていたら1分ごとに、最短文の通知だけ出し直す
        showApprovalNotification({ source: 'api', dedupeSuffix: signature });
      }
    } else {
      approvalApiSignature = '';
      // API監視で出した承認待ちは、API側で無くなったらここで消す。
      // renderer のDOM検知が止まっていると、待ち状態とピル出し直し
      // タイマーが残り続けてしまうため。一時的な揺れで消さないよう
      // 2回連続で無しを確認してからにする。DOM検知由来の待ちは消さない。
      if (authenticated && approvalApiAbsentScans >= 2 && approvalPendingState &&
          approvalPendingSignature.startsWith('api:')) {
        approvalPendingState = false;
        approvalPendingSignature = '';
        resetApprovalNotificationCooldown();
        clearApprovalSuppress();
        if (win && !win.isDestroyed()) win.flashFrame(false);
        approvalDiag('api-pending-off', {});
      }
    }
  } catch (err) {
    approvalApiNetFailures += 1;
    const key = 'err:' + String(err && err.message || err).slice(0, 60);
    if (key !== approvalApiDiagKey) {
      approvalApiDiagKey = key;
      approvalDiag('api-error', { error: key.slice(4) });
    }
    noteApprovalApiFailure();
  } finally {
    approvalApiBusy = false;
  }
}

// 承認・MuseLink の見張りを受け持つかどうかが変わった（accounts.js）。
// 受け持たなくなったら、出ている承認ピルと待ちの表示を片付ける。
function onAccountLeaderChanged(leader) {
  approvalDiag('account-leader', { account: accounts.number, leader });
  clearTimeout(museHandoffExpireTimer);
  museHandoffRoutes.clear();
  if (leader) {
    registerGlobalShortcuts();
  } else {
    clearTimeout(shortcutRetryTimer);
    globalShortcut.unregisterAll();
    approvalApiPendingCount = 0;
    approvalApiSignature = '';
    approvalApiAuthenticated = false;
    approvalApiNetFailures = 0;
    approvalPendingState = false;
    approvalPendingSignature = '';
    resetApprovalNotificationCooldown();
    clearApprovalSuppress();
    // 隠すだけだと、裏で承認の検知と自動許可が動き続けるので閉じる
    if (approvalFloatWin && !approvalFloatWin.isDestroyed()) approvalFloatWin.close();
  }
  if (leader && approvalFloatWin && !approvalFloatWin.isDestroyed()) {
    approvalFloatWin.webContents.send('account:leader', leader);
  }
  if (!win || win.isDestroyed()) return;
  win.webContents.send('account:leader', leader);
  if (!leader) {
    win.webContents.send('task-approval:state', []);
    win.webContents.send('muse-handoff:state', []);
  }
}

// 作業状態の状況通知。顔アイコン（APP_ICON）付きのWindows通知で出す。
// 作業完了（done）のときだけ、しかもメインウィンドウが最前面でない
// ときだけ出す（ユーザー指示 2026-12-15：最前面じゃない時だけ、
// 作業終わった時、通知して）。フォーカス中、または最前面固定で
// 見えている間は画面で分かるので出さない。最小化・非表示なら出す。
function isMainWindowInFront() {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return false;
  return win.isFocused() || win.isAlwaysOnTop();
}
function showStatusNotification(payload) {
  if (!payload || payload.state !== 'done') return false;
  if (isMainWindowInFront()) return false;
  return showNotification({
    kind: 'done',
    title: payload.title || t('Muse 完了'),
    body: payload.body,
    fallbackBody: t('作業が終わったよ。'),
    dedupeSuffix: payload.updatedAt || '',
    urgency: 'normal',
    timeoutType: 'default',
  });
}

// チャット側の選択肢・確認待ち。承認リクエストとは文言を分ける。
// メインウィンドウはチャット画面だけなので、クリックで前面に出すだけ。
function showChatNotification(payload) {
  return showNotification({
    title: t('Muse チャットで確認待ち'),
    body: payload && payload.body,
    fallbackBody: t('チャットに選択肢や確認が出てるよ。答えてね。'),
    urgency: 'normal',
    timeoutType: 'default',
  });
}


// ---- MuseLink の接続の見張り ----
// 12/15 に MuseLink の接続が止まり、Muse が「動作中」のまま固まったのに
// 画面に何も出なかったので見張る。
//   この PC の MuseLink：127.0.0.1 のポート（既定 18790、MuseLink の
//     core/access.rs の既定値）へ TCP でつなげるかだけ確かめる。HTTP で
//     叩くと MuseLink の監査ログに毎回残るのでしない。トークンも使わない。
//   トンネル（外から MuseLink へ届く道）：承認コンソールの監視（上の
//     pollApprovalApi）が応答をもらえているかで見る。
// 結果はメイン画面へ 'muselink:health' で送り、ボタン列に出す。止まったとき・
// 戻ったときは通知（トースト）も出す（ユーザー指示 2026-12-17）。
const MUSELINK_PORT = Number(process.env.MUSE_DISPLAY_MUSELINK_PORT) || 18790;
let museLinkLocalFails = 0;
let museLinkHealthState = 'unknown';
function checkMuseLinkPort() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: MUSELINK_PORT });
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(2000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}
function sendMuseLinkHealth() {
  if (win && !win.isDestroyed()) win.webContents.send('muselink:health', { state: museLinkHealthState });
}
async function pollMuseLinkHealth() {
  const ok = await checkMuseLinkPort();
  museLinkLocalFails = ok ? 0 : museLinkLocalFails + 1;
  // 一時的な失敗で騒がないよう、続けて失敗したときだけ「止まっている」とする
  // （この PC：5秒ごと×3回、トンネル：1秒ごと×15回）
  let state = 'ok';
  if (museLinkLocalFails >= 3) state = 'local-down';
  else if (approvalApiStateUrl() && approvalApiNetFailures >= 15) state = 'tunnel-down';
  if (state === museLinkHealthState) return;
  const prev = museLinkHealthState;
  museLinkHealthState = state;
  sendMuseLinkHealth();
  if (accounts.isLeader()) showHealthNotification(state, prev);
}
const HEALTH_NOTIFICATIONS = {
  'local-down': ['MuseLink が応答していません', 'MuseLink を開いて、接続が止まって（一時停止して）いないか確かめてね。'],
  'tunnel-down': ['MuseLink に外からつながりません', 'この PC の MuseLink は動いているけど、トンネル経由で届かないよ。Tailscale と MuseLink の接続を確かめてね。'],
  recovered: ['MuseLink の接続が戻りました', 'Muse からまた操作できるよ。'],
  stuck: ['Muse の返信が5分以上進んでいません', 'muse.ai 側で止まっているかも（長いコマンドの実行中のこともあるよ）。止めて送り直してね。'],
};
function showHealthNotification(state, prev) {
  let key = state;
  if (state === 'ok') {
    if (prev !== 'local-down' && prev !== 'tunnel-down') return false; // 起動直後の確認では出さない
    key = 'recovered';
  }
  const raw = HEALTH_NOTIFICATIONS[key];
  if (!raw) return false;
  const text = raw.map((v) => t(v));
  return showNotification({
    kind: 'health',
    title: text[0],
    body: text[1],
    dedupeSuffix: key,
    urgency: key === 'recovered' ? 'normal' : 'critical',
    timeoutType: 'default',
  });
}

// ---- 読み上げTTS設定（OpenAI APIキーは safeStorage で暗号化して userData に保存） ----
function ttsSettingsPath() {
  return path.join(app.getPath('userData'), 'tts-settings.json');
}
function loadTtsSettings() {
  try { return JSON.parse(fs.readFileSync(ttsSettingsPath(), 'utf8')); } catch { return {}; }
}
function saveTtsSettings(settings) {
  try {
    fs.mkdirSync(path.dirname(ttsSettingsPath()), { recursive: true });
    fs.writeFileSync(ttsSettingsPath(), JSON.stringify(settings, null, 2));
  } catch { /* 保存失敗で落とさない */ }
}
// APIキー（OpenAI TTS 用・Gemini 文字起こし用）は safeStorage で暗号化して
// tts-settings.json に保存する。暗号化できない環境では平文保存せず、
// この起動中だけ保持する。
function createSecretKey(field) {
  let memory = '';
  return {
    get() {
      if (memory) return memory;
      const enc = loadTtsSettings()[field];
      if (!enc) return '';
      try {
        if (safeStorage.isEncryptionAvailable()) {
          memory = safeStorage.decryptString(Buffer.from(enc, 'base64'));
        }
      } catch { memory = ''; }
      return memory;
    },
    set(key) {
      memory = String(key || '').trim();
      const settings = loadTtsSettings();
      if (memory && safeStorage.isEncryptionAvailable()) {
        settings[field] = safeStorage.encryptString(memory).toString('base64');
      } else {
        delete settings[field];
      }
      saveTtsSettings(settings);
      return Boolean(memory);
    },
  };
}
const openaiApiKey = createSecretKey('openaiKeyEnc');
const geminiApiKey = createSecretKey('geminiKeyEnc');
const approvalPinKey = createSecretKey('approvalPinEnc');

// OSにインストールされているフォント全部（ファミリー名）を取得する。
// Windowsでは System.Drawing の InstalledFontCollection を使う。結果はキャッシュする。
let cachedFonts = null;
function listOsFonts() {
  if (cachedFonts) return Promise.resolve(cachedFonts);
  if (process.platform !== 'win32') return Promise.resolve([]);
  const script =
    'Add-Type -AssemblyName System.Drawing; ' +
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ' +
    '(New-Object System.Drawing.Text.InstalledFontCollection).Families | ' +
    'ForEach-Object { $_.Name }';
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 20000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve([]);
        const names = [...new Set(
          String(stdout || '')
            .split(/\r?\n/)
            .map((n) => n.trim())
            .filter((n) => n && !n.startsWith('@'))
        )].sort((a, b) => a.localeCompare(b, 'ja'));
        cachedFonts = names;
        resolve(names);
      }
    );
  });
}

// アイコンだけのモードへ切り替える。小さいウィンドウに縮め、戻るときは
// チャット表示時の位置・大きさへ復元する。モード自体も保存するので、
// 次回起動時も同じモードで開く。
// ---- ミニモードの吹き出し ----
// ミニモード（メインウィンドウを隠す）の間だけ出す小さなウィンドウ。
// メイン画面から 0.4 秒ごとに届く状態（聞き取り中・送信まで何秒・読み上げ中・
// 承認待ち・聞き取った文・読み上げている文）を表示する。
// - 普段はマウスが通り抜ける。吹き出しにマウスを乗せたときだけ押せる
// - ドラッグで動かせて、画面の端に吸い付き、位置を覚える（bubble-position.json）
// - しばらく何も起きないと小さな点になる（吹き出し側が決めて知らせてくる）
// - 全画面のゲームや動画の間と、配信中モードの間は隠す
const BUBBLE_FULL = { width: 340, height: 240 };
const BUBBLE_DOT = { width: 60, height: 60 };
const BUBBLE_SNAP = 24;
let bubbleState = null;
let bubbleCollapsed = false;
let bubblePos = null; // 保存した左上の位置 { x, y, right }（right=true なら右端に揃える）
let bubbleSuppressMove = false;
let fullscreenBusy = false;
function bubblePosFile() {
  return path.join(app.getPath('userData'), 'bubble-position.json');
}
function loadBubblePos() {
  if (bubblePos) return bubblePos;
  try {
    const v = JSON.parse(fs.readFileSync(bubblePosFile(), 'utf8'));
    if (Number.isFinite(v.x) && Number.isFinite(v.y)) bubblePos = { x: v.x, y: v.y, right: v.right === true };
  } catch { /* 無ければ既定の位置 */ }
  return bubblePos;
}
function saveBubblePos() {
  try { fs.writeFileSync(bubblePosFile(), JSON.stringify(bubblePos)); } catch { /* 保存できなくても続行 */ }
}
function bubbleSize() {
  return bubbleCollapsed ? BUBBLE_DOT : BUBBLE_FULL;
}
function bubbleTargetBounds() {
  const size = bubbleSize();
  const pos = loadBubblePos();
  let x;
  let y;
  let area;
  if (pos) {
    area = screen.getDisplayNearestPoint({ x: Math.round(pos.x), y: Math.round(pos.y) }).workArea;
    // 右端に吸い付けた吹き出しは、点になっても右端に揃える
    x = pos.right ? area.x + area.width - size.width : pos.x;
    y = pos.y;
  } else {
    const main = win && !win.isDestroyed() ? win.getBounds() : null;
    area = main ? screen.getDisplayMatching(main).workArea : screen.getPrimaryDisplay().workArea;
    // 点になっても位置が跳ねないよう、広げたときの幅で左端を決める
    x = main ? main.x + main.width - BUBBLE_FULL.width : area.x + area.width - BUBBLE_FULL.width - 16;
    y = main ? main.y + 40 : area.y + 80;
  }
  x = Math.min(Math.max(x, area.x), area.x + area.width - size.width);
  y = Math.min(Math.max(y, area.y), area.y + area.height - size.height);
  return { x: Math.round(x), y: Math.round(y), width: size.width, height: size.height };
}
function placeBubble() {
  if (!bubbleWindow || bubbleWindow.isDestroyed()) return;
  bubbleSuppressMove = true;
  bubbleWindow.setBounds(bubbleTargetBounds());
  setTimeout(() => { bubbleSuppressMove = false; }, 300);
}
// ドラッグで動かし終わったら、画面の端に近ければ吸い付けて位置を覚える
function onBubbleMoved() {
  if (bubbleSuppressMove || !bubbleWindow || bubbleWindow.isDestroyed()) return;
  const b = bubbleWindow.getBounds();
  const area = screen.getDisplayMatching(b).workArea;
  let { x, y } = b;
  let right = false;
  if (x - area.x < BUBBLE_SNAP) x = area.x;
  if (area.x + area.width - (x + b.width) < BUBBLE_SNAP) { x = area.x + area.width - b.width; right = true; }
  if (y - area.y < BUBBLE_SNAP) y = area.y;
  if (area.y + area.height - (y + b.height) < BUBBLE_SNAP) y = area.y + area.height - b.height;
  bubblePos = { x, y, right };
  saveBubblePos();
  if (x !== b.x || y !== b.y) placeBubble();
  positionApprovalFloat();
}
function ensureBubbleWindow() {
  if (bubbleWindow && !bubbleWindow.isDestroyed()) return bubbleWindow;
  bubbleWindow = new BrowserWindow({
    ...bubbleTargetBounds(),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  bubbleWindow.setMenuBarVisibility(false);
  bubbleWindow.setIgnoreMouseEvents(true, { forward: true });
  bubbleWindow.loadFile(path.join(__dirname, 'renderer', 'bubble.html'));
  bubbleWindow.webContents.on('did-finish-load', () => sendBubbleState());
  bubbleWindow.on('moved', onBubbleMoved);
  bubbleWindow.on('closed', () => { bubbleWindow = null; });
  return bubbleWindow;
}
function sendBubbleState() {
  if (!bubbleWindow || bubbleWindow.isDestroyed() || bubbleWindow.webContents.isLoading()) return;
  bubbleWindow.webContents.send('bubble:state', bubbleState);
}
function updateBubbleVisibility() {
  const want = Boolean(iconMode && bubbleState && !bubbleState.streamMode && !fullscreenBusy);
  updateFullscreenWatcher();
  if (!want) {
    if (bubbleWindow && !bubbleWindow.isDestroyed() && bubbleWindow.isVisible()) {
      bubbleWindow.hide();
      positionApprovalFloat();
    }
    return;
  }
  ensureBubbleWindow();
  if (!bubbleWindow.isVisible()) {
    placeBubble();
    bubbleWindow.showInactive();
    bubbleWindow.setAlwaysOnTop(true, 'floating');
    // ミニモードで起動したときもメインウィンドウを隠す（吹き出しが出てから隠すので、
    // 何も見えなくなることはない）
    if (win && !win.isDestroyed() && win.isVisible()) win.hide();
    positionApprovalFloat();
  }
}
function setBubbleState(state) {
  if (!state || typeof state !== 'object') return false;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  bubbleState = {
    mode: str(state.mode, 20),
    label: str(state.label, 80),
    text: str(state.text, 500),
    subtitle: str(state.subtitle, 500),
    remainMs: Number.isFinite(state.remainMs) ? state.remainMs : null,
    totalMs: Number.isFinite(state.totalMs) ? state.totalMs : null,
    streamMode: state.streamMode === true,
  };
  updateBubbleVisibility();
  sendBubbleState();
  return true;
}
function setBubbleCollapsed(collapsed) {
  if (collapsed === bubbleCollapsed) return true;
  bubbleCollapsed = collapsed;
  placeBubble();
  positionApprovalFloat();
  return true;
}
// 全画面のアプリ（ゲーム・動画・プレゼン）が前にあるかを、Windows の
// SHQueryUserNotificationState で調べる。PowerShell を1つだけ常駐させ、
// 1.5秒ごとの結果を読む。ミニモードの間だけ動かす。
// 2=全画面アプリ、3=Direct3D の全画面、4=プレゼンテーション
let fullscreenWatcher = null;
function updateFullscreenWatcher() {
  const need = iconMode && process.platform === 'win32';
  if (need && !fullscreenWatcher) startFullscreenWatcher();
  if (!need && fullscreenWatcher) {
    try { fullscreenWatcher.kill(); } catch { /* 無視 */ }
    fullscreenWatcher = null;
    fullscreenBusy = false;
  }
}
function startFullscreenWatcher() {
  const script = [
    "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class MuseQuns { [DllImport(\"shell32.dll\")] public static extern int SHQueryUserNotificationState(out int s); }'",
    'while ($true) { $s = 0; [void][MuseQuns]::SHQueryUserNotificationState([ref]$s); [Console]::Out.WriteLine($s); [Console]::Out.Flush(); Start-Sleep -Milliseconds 1500 }',
  ].join('; ');
  let child;
  try {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
  } catch {
    return;
  }
  fullscreenWatcher = child;
  let buf = '';
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    const last = lines.filter(Boolean).pop();
    if (last === undefined) return;
    const busy = ['2', '3', '4'].includes(last.trim());
    if (busy !== fullscreenBusy) {
      fullscreenBusy = busy;
      updateBubbleVisibility();
    }
  });
  child.on('error', () => {});
  child.on('exit', () => {
    if (fullscreenWatcher !== child) return;
    fullscreenWatcher = null;
    fullscreenBusy = false;
    // 落ちたら少し待って入れ直す（ミニモードのままなら）
    setTimeout(() => { if (iconMode && !fullscreenWatcher) updateBubbleVisibility(); }, 5000);
  });
}

function setIconMode(enabled) {
  if (!win || win.isDestroyed()) return iconMode;
  const next = Boolean(enabled);
  if (next === iconMode) return iconMode;
  if (win.isMinimized()) win.restore();
  if (next) {
    chatMaximized = win.isMaximized();
    chatBounds = win.getNormalBounds();
    iconMode = true;
    // 先に隠してから最大化解除と縮小をする。見えたまま大きさを変えると、
    // 最大化解除の瞬間に標準のタイトルバーが名残のように出ることがある
    // （ユーザー指摘 2026-12-18）
    win.hide();
    if (chatMaximized) win.unmaximize();
    const target = { ...(iconBounds || { x: chatBounds.x, y: chatBounds.y, width: 340, height: 460 }) };
    try {
      const area = screen.getDisplayMatching(chatBounds).workArea;
      target.width = Math.min(target.width, area.width);
      target.height = Math.min(target.height, area.height);
      target.x = Math.min(Math.max(target.x ?? area.x, area.x), area.x + area.width - target.width);
      target.y = Math.min(Math.max(target.y ?? area.y, area.y), area.y + area.height - target.height);
    } catch { /* 画面情報が取れなければそのまま使う */ }
    win.setMinimumSize(ICON_MIN_WIDTH, ICON_MIN_HEIGHT);
    win.setBounds(target);
    // メインウィンドウは上で隠し済み。ミニモードでは吹き出しだけ残す
    updateBubbleVisibility();
  } else {
    iconBounds = win.getNormalBounds();
    iconMode = false;
    updateBubbleVisibility();
    win.setMinimumSize(CHAT_MIN_WIDTH, CHAT_MIN_HEIGHT);
    const restore = { ...(chatBounds || {}) };
    if (!restore.width || restore.width < CHAT_MIN_WIDTH) restore.width = 760;
    if (!restore.height || restore.height < CHAT_MIN_HEIGHT) restore.height = 860;
    // 大きさを戻してから見せる（ミニサイズのまま一瞬見せない）
    win.setBounds(restore);
    win.show(); // focus-ok: ミニモードから戻る操作
    chatBounds = restore;
    // setBounds直後はgetNormalBoundsが旧サイズを返すことがあり、保存で
    // chatBoundsが小さいサイズに上書きされる。少し待ってもう一度当てる。
    setTimeout(() => {
      if (!win || win.isDestroyed() || iconMode) return;
      win.setBounds(restore);
      chatBounds = restore;
      if (chatMaximized) win.maximize();
    }, 350);
  }
  saveWindowState(true);
  return iconMode;
}

function clampWindowOpacity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 100;
  return Math.min(100, Math.max(30, Math.round(n)));
}
function applyWindowOpacity(percent) {
  windowOpacityPercent = clampWindowOpacity(percent);
  if (win && !win.isDestroyed()) {
    try { win.setOpacity(windowOpacityPercent / 100); } catch { /* 非対応環境では無視 */ }
  }
  saveWindowState(true);
  return windowOpacityPercent;
}
let uiLanguageReported = false;
function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const triggerBtn = (id) => {
    if (win && !win.isDestroyed()) win.webContents.send('window-button:press', id);
  };
  const menu = Menu.buildFromTemplate([
    { label: t('MuseDisplay を表示'), click: () => focusWindow() }, // focus-ok: トレイの操作
    { label: t('承認フロートを開く（🛡️）'), click: () => { clearApprovalSuppress(); showApprovalFloat({ auto: false }); } },
    { type: 'separator' },
    { label: t('配信中モードの切替（📡）'), click: () => triggerBtn('btn-stream') },
    { label: t('返信の読み上げ オン／オフ（🗣）'), click: () => triggerBtn('btn-speech-toggle') },
    { label: t('音声入力 オン／オフ（🎤）'), click: () => triggerBtn('btn-voice-input') },
    { type: 'separator' },
    { label: t('設定を開く（⚙）'), click: () => createSettingsWindow() },
    { label: t('アカウント'), submenu: accountMenuItems() },
    { label: t('終了'), click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
}
// アカウント1〜8。起動していなければ起動し、起動中ならそのウィンドウを前に出す
function accountMenuItems() {
  return Array.from({ length: accounts.ACCOUNT_MAX }, (_v, i) => i + 1).map((n) => ({
    label: n === accounts.number ? t('アカウント {n}（この画面）', { n }) : t('アカウント {n} を開く', { n }),
    enabled: n !== accounts.number,
    click: () => accounts.openAccount(n),
  }));
}
function createTray() {
  if (tray && !tray.isDestroyed()) return tray;
  try {
    // 2〜8 は、どのアカウントのアイコンか見分けられるよう番号にする
    let icon = nativeImage.createFromPath(accounts.number === 1 ? APP_ICON : ACCOUNT_BADGE);
    if (!icon.isEmpty()) icon = icon.resize({ width: 16, height: 16 });
    tray = new Tray(icon.isEmpty() ? APP_ICON : icon);
    tray.setToolTip(accounts.title);
    tray.on('click', () => focusWindow()); // focus-ok: トレイの操作
    updateTrayMenu();
  } catch {
    tray = null;
  }
  return tray;
}

function createWindow() {
  const saved = loadWindowState();
  windowOpacityPercent = clampWindowOpacity(saved.opacity);
  minimizeToTray = saved.minimizeToTray === true;
  // --icon-mode / --chat-mode で起動時のモードを指定できる（指定は保存される）
  iconMode = process.argv.includes('--icon-mode')
    ? true
    : process.argv.includes('--chat-mode') ? false : saved.iconMode === true;
  chatBounds = saved.chatBounds || {
    x: saved.x, y: saved.y, width: saved.width || 400, height: saved.height || 620,
  };
  iconBounds = saved.iconBounds || null;
  const initial = iconMode
    ? (iconBounds || { x: saved.x, y: saved.y, width: 340, height: 460 })
    : saved;
  // モニター構成が変わって保存位置が画面外になっていたら、位置指定を外す
  if (Number.isFinite(initial.x) && Number.isFinite(initial.y)) {
    const w = initial.width || 400;
    const h = initial.height || 620;
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      initial.x < a.x + a.width - 40 && initial.x + w > a.x + 40 &&
      initial.y < a.y + a.height - 40 && initial.y + 40 > a.y);
    if (!visible) { delete initial.x; delete initial.y; }
  }
  win = new BrowserWindow({
    width: initial.width || 400,
    height: initial.height || 620,
    x: initial.x,
    y: initial.y,
    minWidth: iconMode ? ICON_MIN_WIDTH : CHAT_MIN_WIDTH,
    minHeight: iconMode ? ICON_MIN_HEIGHT : CHAT_MIN_HEIGHT,
    frame: false,
    alwaysOnTop: saved.alwaysOnTop !== false,
    autoHideMenuBar: true,
    backgroundColor: '#111827',
    title: accounts.title,
    icon: ACCOUNT_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      // 承認音をユーザー操作なしで鳴らせるように
      autoplayPolicy: 'no-user-gesture-required',
      // 背面・最小化中でも承認検知（1秒間隔）を止めない。
      // 既定のままだとタイマーが間引かれ、承認が終わるまで
      // ピルが出ないことがある。
      backgroundThrottling: false,
    },
  });
  // ページの <title> で、番号付きのウィンドウ名が上書きされないようにする
  win.on('page-title-updated', (event) => event.preventDefault());
  setupHostContents(win.webContents);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (windowOpacityPercent < 100) {
    try { win.setOpacity(windowOpacityPercent / 100); } catch { /* 無視 */ }
  }
  if (saved.maximized && !iconMode) win.maximize();
  if (process.argv.includes('--icon-mode') || process.argv.includes('--chat-mode')) {
    saveWindowState(true);
  }
  const notifyMaximized = () => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('window:maximized-changed', win.isMaximized());
    saveWindowState(true);
  };
  win.on('maximize', notifyMaximized);
  win.on('unmaximize', notifyMaximized);
  const onMainBoundsChanged = () => {
    saveWindowState();
    if (approvalFloatWin && !approvalFloatWin.isDestroyed() && approvalFloatWin.isVisible()) {
      positionApprovalFloat();
    }
  };
  win.on('move', onMainBoundsChanged);
  win.on('resize', onMainBoundsChanged);
  win.on('restore', () => {
    if (approvalPendingState && !isApprovalSuppressed(approvalPendingSignature)) {
      showApprovalFloat({ auto: true });
    }
  });
  win.on('close', (event) => {
    saveWindowState(true);
    if (minimizeToTray && !isQuitting && tray && !tray.isDestroyed()) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('focus', () => { win.flashFrame(false); });
  win.on('closed', () => {
    win = null;
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
    if (approvalFloatWin && !approvalFloatWin.isDestroyed()) approvalFloatWin.close();
    // 吹き出しはメイン画面の状態を映すだけなので一緒に閉じる。隠れた吹き出しが
    // 残ると、全ウィンドウが閉じたことにならずアプリが終わらない
    if (bubbleWindow && !bubbleWindow.isDestroyed()) bubbleWindow.close();
  });
}


function setupHostContents(contents) {
  // ホストrenderer（preloadブリッジ付き）が外部URLへ遷移しないようにする
  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', (event, webPreferences) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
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
  // 承認コンソール／チャットのゲスト側タイマーも止めない。
  // 非表示の承認検知WebViewは、ページ側の更新が止まると
  // 承認待ちがDOMに出てこず検知できない。
  try { contents.setBackgroundThrottling(false); } catch { /* 古い環境では無視 */ }
  // 承認コンソールのページ自身が鳴らす通知音（ピッ）は止める。検知は
  // DOM/APIで行い、通知音は MuseDisplay 側の音だけにする。
  try {
    if (contents.session === session.fromPartition('persist:approval')) contents.setAudioMuted(true);
  } catch { /* 判定できない環境では無視 */ }
  // チャットWebViewにフォーカスがあるときも Ctrl+＋/−/0 で文字サイズを変えられるよう、
  // ゲスト側のキー入力を拾ってレンダラーへ伝える（承認フロート側には効かせない）。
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
    try { parsed = new URL(url); } catch { event.preventDefault(); return; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      event.preventDefault();
      if (parsed.protocol === 'mailto:' || parsed.protocol === 'tel:') shell.openExternal(url);
      return;
    }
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
      description: t('MuseLink専用 Muse表示アプリ'),
      appUserModelId: 'jp.yukki.muse-display',
    });
  } catch {
    // ショートカット登録失敗でアプリを落とさない
  }
}


// ---- 右クリックコンテキストメニュー ----
// 一番上にユーザー設定の入力文を並べ、クリックでチャット入力欄へ挿入する
// （自動送信はしない）。入力文は設定ウィンドウ（入力文タブ）で編集し、
// レンダラーから IPC で受け取る。代表項目は文脈（選択・リンク・画像・
// 編集可否）に応じて出し分ける。
let customPhrases = [];
function normalizePhraseEntry(entry) {
  if (typeof entry === 'string') {
    const text = entry.slice(0, 2000);
    return text.trim() ? { text, autoSend: false, group: '' } : null;
  }
  if (!entry || typeof entry !== 'object') return null;
  const text = typeof entry.text === 'string' ? entry.text.slice(0, 2000) : '';
  if (!text.trim()) return null;
  const group = typeof entry.group === 'string' ? entry.group.trim().slice(0, 40) : '';
  return { text, autoSend: Boolean(entry.autoSend), group };
}
function setCustomPhrases(phrases) {
  if (!Array.isArray(phrases)) { customPhrases = []; return; }
  customPhrases = phrases
    .map(normalizePhraseEntry)
    .filter(Boolean)
    .slice(0, 50);
}
function openExternalSafe(url) {
  // リンク先が javascript: / file: 等でも既定ブラウザへ渡さない
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      shell.openExternal(url);
    }
  } catch { /* 不正なURLは開かない */ }
}
async function insertPhraseToChat(entry, contents, params) {
  const item = normalizePhraseEntry(entry);
  if (!item) return;
  const text = item.text;
  // 他のウィンドウの入力欄で右クリックした場合は、その入力欄へ入れる（安全のため自動送信はしない）。
  // 承認フロートのPIN欄（ピル／詳細表示の承認コンソール）でも登録文を
  // 使えるようにする。ただし設定のAPIキー欄や、それ以外のパスワード欄には入れない。
  const owner = contents ? BrowserWindow.fromWebContents(contents) : null;
  if (contents && !contents.isDestroyed() && params && params.isEditable &&
      owner && owner !== win) {
    const allowPin = owner === approvalFloatWin;
    let safe = false;
    try {
      safe = await contents.executeJavaScript(`(() => {
        const atPoint = document.elementFromPoint(${Number(params.x) || 0}, ${Number(params.y) || 0});
        const pointed = atPoint && atPoint.closest ? atPoint.closest('input, textarea') : null;
        const el = pointed || document.activeElement;
        if (!el) return false;
        if (el.id === 'speech-openai-key' || el.id === 'voice-gemini-key') return false;
        if (el.tagName === 'TEXTAREA') return true;
        if (el.tagName !== 'INPUT') return false;
        if (['text', 'search', ''].includes(el.type || '')) return true;
        if (!${allowPin ? 'true' : 'false'}) return false;
        return el.id === 'pill-pin' || el.type === 'password' ||
          el.autocomplete === 'one-time-code' || el.inputMode === 'numeric' ||
          /pin|passcode|パスコード/i.test(
            [el.id, el.name, el.placeholder, el.getAttribute('aria-label')].join(' '));
      })()`);
    } catch { safe = false; }
    if (safe && !contents.isDestroyed()) {
      contents.focus(); // focus-ok: 右クリックメニューの操作
      await contents.insertText(text);
      if (!owner.isDestroyed()) owner.focus(); // focus-ok: 右クリックメニューの操作
      return;
    }
    // PIN欄・APIキー欄など、入れてはいけない入力欄で右クリックした
    // 登録文をチャット入力欄へ流さない（PIN等がチャットに残る事故防止）。
    return;
  }
  if (!win || win.isDestroyed()) return;
  win.webContents.send('chat:insert-text', { text, quote: false, autoSend: item.autoSend });
  focusWindow(); // focus-ok: 右クリックメニューの操作
}
function truncateLabel(text, max = 40) {
  const oneLine = String(text).replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? oneLine.slice(0, max) + '…' : oneLine;
}
function setupContextMenu(contents) {
  // 全ウィンドウ・全WebView（メイン／設定／承認・フォルダーフロート／
  // ログイン用ポップアップ等）で同じ右クリックメニューを使えるようにする。
  if (contents.__museDisplayContextMenu) return;
  contents.__museDisplayContextMenu = true;
  contents.on('context-menu', (_event, params) => {
    const sections = [];
    // 一番上：ユーザー設定の入力文（グループ指定があればサブメニューにまとめる）
    if (customPhrases.length) {
      const phraseItems = [];
      const groupSubmenus = new Map();
      for (const phrase of customPhrases) {
        const item = {
          label: truncateLabel(phrase.text) + (phrase.autoSend ? ' ⏎' : ''),
          click: () => insertPhraseToChat(phrase, contents, params),
        };
        if (phrase.group) {
          let submenu = groupSubmenus.get(phrase.group);
          if (!submenu) {
            submenu = [];
            groupSubmenus.set(phrase.group, submenu);
            phraseItems.push({ label: phrase.group, submenu });
          }
          submenu.push(item);
        } else {
          phraseItems.push(item);
        }
      }
      sections.push(phraseItems);
    } else {
      sections.push([{
        label: t('入力文を設定…'),
        click: () => createSettingsWindow('phrases'),
      }]);
    }
    const selection = (params.selectionText || '').trim();
    const edit = params.editFlags || {};
    // 選択テキスト：Google検索・コピー
    if (selection) {
      sections.push([
        {
          label: t('ブラウザでGoogle検索「{text}」', { text: truncateLabel(selection, 24) }),
          click: () => shell.openExternal(
            'https://www.google.com/search?q=' + encodeURIComponent(selection)
          ),
        },
        { label: t('コピー'), accelerator: 'CmdOrCtrl+C', click: () => contents.copy() },
      ]);
    }
    // リンク
    if (params.linkURL) {
      sections.push([
        { label: t('リンクをブラウザで開く'), click: () => openExternalSafe(params.linkURL) },
        { label: t('リンクアドレスをコピー'), click: () => clipboard.writeText(params.linkURL) },
      ]);
    }
    // 画像・メディア
    if (params.mediaType === 'image' && params.srcURL) {
      sections.push([
        { label: t('画像をコピー'), click: () => contents.copyImageAt(params.x, params.y) },
        { label: t('画像を保存'), click: () => contents.downloadURL(params.srcURL) },
        { label: t('画像をブラウザで開く'), click: () => openExternalSafe(params.srcURL) },
        { label: t('画像アドレスをコピー'), click: () => clipboard.writeText(params.srcURL) },
      ]);
    } else if (params.srcURL && params.mediaType && params.mediaType !== 'none') {
      sections.push([
        { label: t('メディアをブラウザで開く'), click: () => openExternalSafe(params.srcURL) },
        { label: t('メディアアドレスをコピー'), click: () => clipboard.writeText(params.srcURL) },
      ]);
    }
    // 編集（入力欄）
    if (params.isEditable) {
      const items = [];
      if (edit.canUndo) items.push({ label: t('元に戻す'), accelerator: 'CmdOrCtrl+Z', click: () => contents.undo() });
      if (edit.canRedo) items.push({ label: t('やり直し'), accelerator: 'CmdOrCtrl+Y', click: () => contents.redo() });
      if (items.length) items.push({ type: 'separator' });
      if (edit.canCut) items.push({ label: t('切り取り'), accelerator: 'CmdOrCtrl+X', click: () => contents.cut() });
      if (edit.canCopy && !selection) items.push({ label: t('コピー'), accelerator: 'CmdOrCtrl+C', click: () => contents.copy() });
      if (edit.canPaste) items.push({ label: t('貼り付け'), accelerator: 'CmdOrCtrl+V', click: () => contents.paste() });
      if (edit.canDelete) items.push({ label: t('削除'), click: () => contents.delete() });
      if (edit.canSelectAll) items.push({ label: t('すべて選択'), accelerator: 'CmdOrCtrl+A', click: () => contents.selectAll() });
      if (items.length) sections.push(items);
    } else if (!selection) {
      sections.push([
        { label: t('すべて選択'), accelerator: 'CmdOrCtrl+A', click: () => contents.selectAll() },
      ]);
    }
    // ナビゲーション
    const nav = [];
    const history = contents.navigationHistory;
    const canBack = history ? history.canGoBack() : contents.canGoBack && contents.canGoBack();
    const canForward = history ? history.canGoForward() : contents.canGoForward && contents.canGoForward();
    if (canBack) nav.push({ label: t('戻る'), click: () => (history ? history.goBack() : contents.goBack()) });
    if (canForward) nav.push({ label: t('進む'), click: () => (history ? history.goForward() : contents.goForward()) });
    nav.push({ label: t('再読み込み'), accelerator: 'CmdOrCtrl+R', click: () => contents.reload() });
    const pageURL = params.pageURL || contents.getURL();
    if (/^https?:\/\//.test(pageURL || '')) {
      nav.push({ label: t('このページをブラウザで開く'), click: () => openExternalSafe(pageURL) });
    }
    sections.push(nav);
    sections.push([{ label: t('アカウント'), submenu: accountMenuItems() }]);
    const template = [];
    for (const section of sections) {
      if (!section.length) continue;
      if (template.length) template.push({ type: 'separator' });
      template.push(...section);
    }
    const owner = BrowserWindow.fromWebContents(contents) || win;
    Menu.buildFromTemplate(template).popup(owner && !owner.isDestroyed() ? { window: owner } : {});
  });
}

// ---- 通知音：ユーザーが追加した音声ファイル（userData にコピー保存） ----
const CUSTOM_SOUND_EXTS = new Set(['.wav', '.mp3', '.ogg', '.m4a', '.aac', '.flac', '.webm']);
const CUSTOM_SOUND_MIME = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
};
const CUSTOM_SOUND_MAX_BYTES = 10 * 1024 * 1024;
function customSoundsDir() {
  return path.join(accounts.baseUserData, 'notification-sounds'); // 全アカウント共通
}
function listCustomSounds() {
  try {
    return fs
      .readdirSync(customSoundsDir(), { withFileTypes: true })
      .filter((e) => e.isFile() && CUSTOM_SOUND_EXTS.has(path.extname(e.name).toLowerCase()))
      .map((e) => e.name)
      .sort()
      .map((name) => ({ name }));
  } catch {
    return [];
  }
}
async function addCustomSound() {
  try {
    const owner = settingsWin && !settingsWin.isDestroyed() ? settingsWin : win;
    const result = await dialog.showOpenDialog(
      owner && !owner.isDestroyed() ? owner : undefined,
      {
        title: t('通知音に使う音声ファイルを選ぶ'),
        properties: ['openFile'],
        filters: [
          { name: t('音声ファイル'), extensions: ['wav', 'mp3', 'ogg', 'm4a', 'aac', 'flac', 'webm'] },
        ],
      }
    );
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const src = result.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    if (!CUSTOM_SOUND_EXTS.has(ext)) {
      return { ok: false, error: t('対応していない形式です（wav / mp3 / ogg / m4a / aac / flac / webm）。') };
    }
    let stat;
    try {
      stat = fs.statSync(src);
    } catch {
      return { ok: false, error: t('ファイルを読めませんでした。') };
    }
    if (!stat.isFile()) return { ok: false, error: t('ファイルではありません。') };
    if (stat.size > CUSTOM_SOUND_MAX_BYTES) {
      return { ok: false, error: t('10MBまでのファイルにしてください。') };
    }
    const dir = customSoundsDir();
    fs.mkdirSync(dir, { recursive: true });
    const base = path.basename(src, ext).replace(/[\\/:*?"<>|]/g, '_').trim() || '通知音';
    let name = base + ext;
    let suffix = 2;
    while (fs.existsSync(path.join(dir, name))) {
      name = `${base} (${suffix})${ext}`;
      suffix += 1;
    }
    fs.copyFileSync(src, path.join(dir, name));
    return { ok: true, name, items: listCustomSounds() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
function customSoundPath(name) {
  if (typeof name !== 'string') return null;
  const base = path.basename(name);
  if (base !== name || !CUSTOM_SOUND_EXTS.has(path.extname(base).toLowerCase())) return null;
  return path.join(customSoundsDir(), base);
}
function removeCustomSound(name) {
  const target = customSoundPath(name);
  if (!target) return { ok: false, error: t('削除対象が不正です。') };
  try {
    fs.unlinkSync(target);
  } catch {
    // 既に無い場合も一覧を返して合わせる
  }
  return { ok: true, items: listCustomSounds() };
}
function customSoundData(name) {
  const target = customSoundPath(name);
  if (!target) return { ok: false, error: t('通知音が不正です。') };
  try {
    const buf = fs.readFileSync(target);
    if (buf.length > CUSTOM_SOUND_MAX_BYTES) {
      return { ok: false, error: t('追加した通知音ファイルが大きすぎます（10MBまで）。') };
    }
    const mime = CUSTOM_SOUND_MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
    return { ok: true, dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
  } catch {
    return { ok: false, error: t('追加した通知音ファイルが見つかりません。') };
  }
}


// マイク許可：音声入力（入れっぱなし）のマイク取得はメイン画面（file://）が
// 行うのでそれを許可し、チャット側（muse.ai）のマイクボタンも使えるよう
// そのオリジンも許可する。それ以外のオリジン・許可種別は許可しない。
function setupMediaPermissions() {
  const allowed = (permission, url) => permission === 'media'
    && (String(url || '').startsWith('https://muse.ai/')
      || String(url || '').startsWith('file://'));
  // persist:approval（承認コンソール）にも同じ制限を掛ける。ハンドラが無い
  // セッションでは Web 通知などが既定で許可され、承認コンソール自身が出す
  // 通知が MuseDisplay の通知として繰り返し表示されてしまうため。
  for (const ses of [session.defaultSession, session.fromPartition('persist:chat'), session.fromPartition('persist:approval')]) {
    ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
      callback(allowed(permission, details && details.requestingUrl));
    });
    ses.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) => (
      allowed(permission, (details && details.requestingUrl) || requestingOrigin)
    ));
  }
}

// 音声入力（入れっぱなし）。認識結果はメイン画面へ 'voice-input:event' で送る
const voiceInput = createVoiceInput((event) => {
  if (win && !win.isDestroyed()) win.webContents.send('voice-input:event', event);
}, accounts.baseUserData, () => geminiApiKey.get()); // 認識モデル（数GB）は全アカウント共通
ipcMain.handle('voice-input:set', (_event, on, engine, lang) => { voiceInput.setOn(on, engine, lang); });
ipcMain.handle('voice-input:pause', (_event, paused) => { voiceInput.setPaused(paused); });
// メイン画面で取得したマイク音声（16kHz mono Float32 PCM）を受け取る
ipcMain.on('voice-input:audio', (_event, chunk) => {
  if (chunk && chunk.byteLength) voiceInput.acceptAudio(Buffer.from(chunk));
});
app.on('before-quit', () => {
  isQuitting = true;
});
app.on('will-quit', () => {
  voiceInput.stop();
  if (fullscreenWatcher) { try { fullscreenWatcher.kill(); } catch { /* 無視 */ } }
  globalShortcut.unregisterAll();
  if (tray && !tray.isDestroyed()) tray.destroy();
});

// ---- ショートカットキー（ほかのアプリを使っている間も効く） ----
// ボタン列のボタンを押したのと同じ扱いにする（window-button:press で送る）。
// 承認の「許可」は押し間違いが危ないので割り当てない。
// ほかのアプリが先に使っているキーは登録できないので、その分は飛ばす。
const GLOBAL_SHORTCUTS = [
  ['Control+Alt+V', 'btn-voice-input'], // 🎤 音声入力のオン／オフ（M はほかのアプリが使っていた）
  ['Control+Alt+S', 'btn-speech-stop'], // ⏹ 読み上げを止める
  ['Control+Alt+N', 'btn-speech-skip'], // ⏭ 今の文をスキップ
  ['Control+Alt+P', 'btn-speech-replay'], // 🔁 直前の返信をもう一回読む
  ['Control+Alt+R', 'btn-speech-toggle'], // 🗣 読み上げのオン／オフ
  ['Control+Alt+B', 'btn-stream'], // 📡 配信中モード
];
let shortcutRetryTimer = null;
// 後から起動した小さい番号は、受け持ちを返してもらうまで（数秒）キーを登録できない。
// 登録できなかった分だけ、少し待って何度か試す
function registerGlobalShortcuts(retries = 4) {
  clearTimeout(shortcutRetryTimer);
  const failed = [];
  for (const [accelerator, buttonId] of GLOBAL_SHORTCUTS) {
    if (globalShortcut.isRegistered(accelerator)) continue;
    let ok = false;
    try {
      ok = globalShortcut.register(accelerator, () => {
        if (win && !win.isDestroyed()) win.webContents.send('window-button:press', buttonId);
      });
    } catch { ok = false; }
    if (!ok) failed.push(accelerator);
  }
  if (failed.length && retries > 0) {
    shortcutRetryTimer = setTimeout(() => {
      if (accounts.isLeader() && !isQuitting) registerGlobalShortcuts(retries - 1);
    }, 5000);
    return;
  }
  if (failed.length) console.warn('ショートカットキーを登録できませんでした:', failed.join(', '));
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  if (accounts.isLeader()) registerGlobalShortcuts();
  // Mac はウィンドウにアイコンが無いので、Dock のアイコンを番号入りにする（実機では未確認）
  if (process.platform === 'darwin' && app.dock) {
    try { app.dock.setIcon(ACCOUNT_ICON); } catch { /* 変えられなくても、元のアイコンで動く */ }
  }
  setupMediaPermissions();
  // 起動時に MuseLink のファイル権限とフォルダー指定を読み取る
  refreshMuseLinkPolicy();
  loadRegisteredFolders(); // 古いフォルダー登録が残っていれば消す
  ipcMain.handle('status:get', () => readStatus());
  ipcMain.handle('approval:url', () => APPROVAL_URL);
  ipcMain.handle('chat:url', () => CHAT_URL);
  ipcMain.handle('approval:notify', (_event, payload) => (accounts.isLeader() ? showApprovalNotification(payload) : false));
  ipcMain.handle('approval:diag', (_event, event, data) => {
    approvalDiag(typeof event === 'string' ? event.slice(0, 60) : 'renderer', data || {});
    return true;
  });
  ipcMain.handle('chat:notify', (_event, payload) => showChatNotification(payload));
  ipcMain.handle('status:notify', (_event, payload) => showStatusNotification(payload));
  ipcMain.handle('fonts:list', () => listOsFonts());
  ipcMain.handle('sounds:list-custom', () => ({ ok: true, items: listCustomSounds() }));
  ipcMain.handle('sounds:add-custom', () => addCustomSound());
  ipcMain.handle('sounds:remove-custom', (_event, name) => removeCustomSound(name));
  ipcMain.handle('sounds:custom-data', (_event, name) => customSoundData(name));
  ipcMain.handle('context-menu:set-phrases', (_event, phrases) => { setCustomPhrases(phrases); return true; });
  ipcMain.handle('tts:voices', async (_event, payload) => {
    try {
      return { ok: true, voices: await tts.getVoices(payload && payload.engine, payload && payload.baseUrl) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), voices: [] };
    }
  });
  ipcMain.handle('tts:synthesize', async (_event, payload) => {
    try {
      const result = await tts.synthesize({
        engine: payload && payload.engine,
        baseUrl: payload && payload.baseUrl,
        voiceId: payload && payload.voiceId,
        text: payload && payload.text,
        openaiApiKey: openaiApiKey.get(),
      });
      return { ok: true, ...result };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('tts:has-openai-key', () => Boolean(openaiApiKey.get()));
  ipcMain.handle('tts:set-openai-key', (_event, key) => openaiApiKey.set(key));
  ipcMain.handle('voice-input:has-gemini-key', () => Boolean(geminiApiKey.get()));
  ipcMain.handle('voice-input:set-gemini-key', (_event, key) => geminiApiKey.set(key));
  ipcMain.handle('approval-pin:has', () => Boolean(approvalPinKey.get()));
  ipcMain.handle('approval-pin:set', (_event, pin) => approvalPinKey.set(pin));
  ipcMain.handle('approval-pin:get', () => approvalPinKey.get());
  ipcMain.handle('voice-input:correct-text', async (_event, payload) => {
    const text = payload && typeof payload.text === 'string' ? payload.text : '';
    const model = payload && typeof payload.model === 'string' ? payload.model : '';
    const hints = payload && typeof payload.hints === 'string' ? payload.hints : '';
    const lang = payload && payload.lang === 'en' ? 'en' : 'ja';
    return correctTextWithGemini(text, geminiApiKey.get(), { model, hints, lang });
  });
  ipcMain.handle('approval:pending', (_event, pending, signature) => {
    if (!accounts.isLeader()) return true;
    const wasPending = approvalPendingState;
    const previousSignature = approvalPendingSignature;
    // API監視で承認待ちが見えている間は、古いDOMを見たrendererの
    // 「無し」で待ち状態を消さない（先に消してから判定すると、
    // 出し直しタイマーが止まってピルが隠れたままになる）。
    // API監視が認証済みで承認待ちを見ている間は、DOMの「無し」で消さない。
    // 以前は最終確認から3秒以内だけ守っていたが、API応答が遅い（最大4秒）
    // と守りが切れ、手動で閉じたピルの抑止や通知クールダウンまで消えて
    // ピル復活・通知重複が起きた。APIが失敗したら認証済みフラグが落ちる
    // ので、その場合はDOM側の判定で消せる。
    if (!pending && approvalApiPendingCount > 0 && approvalApiAuthenticated) {
      return true;
    }
    approvalPendingState = Boolean(pending);
    // タスクバーは一切点滅させない（ユーザー指示 2026-12-21）。
    // 状態が変わったタイミングで、点滅していたら止めるだけにする。
    if (win && !win.isDestroyed() &&
        (!pending || !wasPending || previousSignature !== (typeof signature === 'string' ? signature : ''))) {
      win.flashFrame(false);
    }
    if (!pending) {
      if (wasPending) approvalDiag('pending-off', {});
      approvalPendingSignature = '';
      resetApprovalNotificationCooldown();
      clearApprovalSuppress();
      return true;
    }
    if (!wasPending || previousSignature !== (typeof signature === 'string' ? signature : '')) {
      approvalDiag('pending-on', { sigLen: typeof signature === 'string' ? signature.length : 0 });
    }
    approvalPendingSignature = typeof signature === 'string' ? signature : '';
    // 承認待ちの間は定期的に届く。ピルが消えていたら出し直すが、
    // 表示中はフォーカスを奪い直さず、手動で閉じた同じ承認も出し直さない。
    // あわせてメインプロセス側の定期出し直しも始める（renderer の
    // 検知が止まってもピルが隠れたままにならないように）。
    ensureApprovalRaiseTimer();
    const floatVisible = approvalFloatWin && !approvalFloatWin.isDestroyed() &&
      approvalFloatWin.isVisible() && !approvalFloatWin.isMinimized();
    if (!isApprovalSuppressed(approvalPendingSignature)) {
      if (!floatVisible) {
        showApprovalFloat({ auto: true });
      } else {
        // 表示中でもMuseLink本体の後ろに隠れている場合があるため、
        // 承認待ちの間は定期通知のたびに最前面へ出し直す
        raiseApprovalFloat();
      }
    }
    return true;
  });
  ipcMain.handle('approval:chat-input-layout', (_event, layout) => {
    const valid = layout && typeof layout === 'object' &&
      Number.isFinite(layout.bottomGap) && Number.isFinite(layout.centerRatio) &&
      Number.isFinite(layout.width) && layout.bottomGap >= 0 &&
      layout.centerRatio > 0 && layout.centerRatio < 1;
    chatInputLayout = valid
      ? { bottomGap: layout.bottomGap, centerRatio: layout.centerRatio, width: layout.width }
      : null;
    // 表示中のピルは入力欄の位置に合わせて動かす
    if (approvalFloatCollapsed && approvalFloatWin && !approvalFloatWin.isDestroyed() &&
        approvalFloatWin.isVisible()) {
      positionApprovalFloat();
      applyApprovalFloatShape();
    }
    return true;
  });
  ipcMain.handle('approval:open-float', () => {
    clearApprovalSuppress();
    showApprovalFloat({ auto: false });
    return true;
  });
  ipcMain.handle('approval:close-float', () => {
    if (approvalPendingState) {
      approvalFloatSuppressSignature = approvalPendingSignature;
      approvalFloatSuppressApiSignature = approvalApiSignature;
    }
    closeApprovalFloatAndReturn();
    return true;
  });
  ipcMain.handle('approval:toggle-float-expand', () => toggleApprovalFloatExpand());
  ipcMain.handle('approval:set-float-collapsed', (_event, collapsed, auto) =>
    setApprovalFloatCollapsed(collapsed, { focus: auto !== true }));
  ipcMain.on('approval:allowed', () => {
    // ピルで許可できたらメイン画面へ知らせて「再開」を自動送信させる
    if (win && !win.isDestroyed()) win.webContents.send('approval:allowed');
  });
  ipcMain.handle('folders:registered', () => {
    // MuseLink側で許可範囲が変わっていたら、開くたびに読み直して反映する
    const policy = refreshMuseLinkPolicy();
    return {
      ok: true,
      items: registeredFolderItems(),
      muselink: { source: policy.source, mode: policy.mode, execEnabled: policy.execEnabled, error: policy.error || null },
    };
  });
  ipcMain.handle('folders:copy-path', (_event, target) => {
    if (typeof target !== 'string' || !target.trim()) return false;
    clipboard.writeText(target.trim());
    return true;
  });
  ipcMain.handle('folders:open-explorer', async (_event, target) => {
    if (typeof target !== 'string' || !target.trim()) return { ok: false, error: t('パスが空です。') };
    const clean = target.trim();
    const allowed = registeredFolderItems().some((item) => item.path === clean);
    if (!allowed) return { ok: false, error: t('許可フォルダー一覧に含まれないパスです。') };
    try {
      const err = await shell.openPath(clean);
      if (err) return { ok: false, error: err };
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('folders:open-muselink', () => openMuseLinkApp());
  // 承認類のボタンを押して承認待ちが無くなったら、フロートを閉じて
  // メインウィンドウ（チャット）へ戻る
  ipcMain.handle('approval:done', () => {
    // 処理済みの承認と同じ署名の定期通知で出し直さない。ただし抑止は
    // 10秒だけ。同じ内容の新しい承認が続けて来ても、遷移を見逃した
    // 場合にピルが出ないままにならないようにする。
    if (approvalPendingState) {
      approvalFloatDoneSuppressSignature = approvalPendingSignature;
      approvalFloatDoneSuppressApiSignature = approvalApiSignature;
      approvalFloatDoneSuppressUntil = Date.now() + 10 * 1000;
    }
    closeApprovalFloatAndReturn();
    return true;
  });
  ipcMain.handle('settings:open', (_event, tab) => {
    createSettingsWindow(typeof tab === 'string' ? tab : undefined);
    return true;
  });
  ipcMain.handle('settings:close', (event) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (senderWin && !senderWin.isDestroyed()) senderWin.close();
    return true;
  });
  // 設定変更を、送信元以外のウィンドウへ知らせて表示・挙動を合わせる
  ipcMain.handle('settings:changed', (event) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed() && w.webContents !== event.sender) {
        w.webContents.send('settings:changed');
      }
    }
    return true;
  });
  // 表示言語（ja / en）。メイン画面が起動時と設定の変更時に知らせる。
  // トレイメニューを作り直す（通知・右クリックメニューは出すたびに訳す）
  ipcMain.handle('app:set-language', (_event, lang) => {
    const next = lang === 'en' ? 'en' : 'ja';
    if (i18n.lang() === next && uiLanguageReported) return next;
    uiLanguageReported = true;
    i18n.setLang(next);
    updateTrayMenu();
    return next;
  });
  ipcMain.handle('window:focus-main', () => { focusWindow(); return true; }); // focus-ok: 🏠 の操作
  ipcMain.handle('window:get-icon-mode', () => iconMode);
  ipcMain.handle('window:set-icon-mode', (_event, enabled) => setIconMode(enabled));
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
  ipcMain.handle('app:relaunch', () => {
    // 今の起動引数（アプリのパスと --chat-mode 等）のまま起動し直す
    app.relaunch({ args: accounts.argsFor(accounts.number) });
    app.exit(0);
    return true;
  });
  ipcMain.handle('window:toggle-always-on-top', () => {
    if (!win) return false;
    win.setAlwaysOnTop(!win.isAlwaysOnTop());
    saveWindowState(true);
    return win.isAlwaysOnTop();
  });
  // ミニモードの吹き出し
  ipcMain.handle('bubble:set-state', (_event, state) => setBubbleState(state));
  ipcMain.handle('bubble:set-collapsed', (_event, collapsed) => setBubbleCollapsed(collapsed === true));
  ipcMain.handle('bubble:set-ignore-mouse', (_event, ignore) => {
    if (bubbleWindow && !bubbleWindow.isDestroyed()) {
      bubbleWindow.setIgnoreMouseEvents(ignore === true, { forward: true });
    }
    return true;
  });
  ipcMain.handle('bubble:move-by', (_event, dx, dy) => {
    if (!bubbleWindow || bubbleWindow.isDestroyed()) return false;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
    const b = bubbleWindow.getBounds();
    bubbleSuppressMove = true;
    bubbleWindow.setPosition(b.x + Math.round(dx), b.y + Math.round(dy));
    setTimeout(() => { bubbleSuppressMove = false; }, 100);
    return true;
  });
  ipcMain.handle('window:move-by', (event, dx, dy) => {
    const target = BrowserWindow.fromWebContents(event.sender);
    if (!target || target.isDestroyed()) return false;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
    const b = target.getBounds();
    target.setPosition(b.x + Math.round(dx), b.y + Math.round(dy));
    return true;
  });
  ipcMain.handle('bubble:drag-end', () => {
    onBubbleMoved();
    return true;
  });
  ipcMain.handle('bubble:action', (_event, name) => {
    if (!['send', 'clear', 'cancel'].includes(name)) return false;
    if (win && !win.isDestroyed()) win.webContents.send('bubble:action', name);
    return true;
  });
  ipcMain.handle('bubble:return', () => {
    // 先にこちらでミニモードを終える。メイン画面へ知らせるだけだと、その返事が
    // 来るまでの間に 0.4 秒ごとの状態送信が届き、吹き出しが出直してメイン
    // ウィンドウがまた隠れることがある。メイン画面には表示を合わせてもらう。
    setIconMode(false);
    if (win && !win.isDestroyed()) { win.webContents.send('bubble:return'); win.show(); win.focus(); } // focus-ok: ミニモードから戻る操作
    return true;
  });
  ipcMain.handle('window:always-on-top', () => (win ? win.isAlwaysOnTop() : false));
  ipcMain.handle('window:get-opacity', () => windowOpacityPercent);
  ipcMain.handle('window:set-opacity', (_event, percent) => applyWindowOpacity(percent));
  ipcMain.handle('window:get-minimize-to-tray', () => minimizeToTray);
  ipcMain.handle('window:set-minimize-to-tray', (_event, enabled) => {
    minimizeToTray = Boolean(enabled);
    saveWindowState(true);
    return minimizeToTray;
  });
  // Linuxでは Electron のログインアイテムが使えないため、XDG の
  // 自動起動（~/.config/autostart へ .desktop を置く）で代用する
  const xdgAutoStartPath = () => path.join(app.getPath('home'), '.config', 'autostart',
    accounts.number === 1 ? 'muse-display.desktop' : `muse-display-${accounts.number}.desktop`);
  const linuxAutoLaunchEnabled = () => {
    try { return fs.existsSync(xdgAutoStartPath()); } catch { return false; }
  };
  const setLinuxAutoLaunch = (enabled) => {
    const file = xdgAutoStartPath();
    if (!enabled) {
      try { fs.rmSync(file, { force: true }); } catch { /* 無くてもよい */ }
      return false;
    }
    const exec = process.env.APPIMAGE || process.execPath;
    const content = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=' + accounts.title,
      'Comment=MuseLink dedicated Muse display app',
      'Exec="' + exec + '" --chat-mode --account=' + accounts.number,
      'Icon=muse-display',
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      '',
    ].join('\n');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return true;
  };
  // 2〜8 の自動起動は、番号付きの別の項目として登録する（1 はこれまでの登録のまま）
  const accountLoginItem = accounts.number === 1 ? null : {
    name: accounts.appId,
    path: process.execPath,
    args: accounts.argsFor(accounts.number).map((a) => '"' + (a === '.' ? app.getAppPath() : a) + '"'),
  };
  const autoLaunchEnabled = () => {
    if (!accountLoginItem || process.platform !== 'win32') return Boolean(app.getLoginItemSettings().openAtLogin);
    const { path: exe, args } = accountLoginItem;
    return (app.getLoginItemSettings({ path: exe, args }).launchItems || [])
      .some((item) => item.name === accountLoginItem.name);
  };
  ipcMain.handle('window:get-auto-launch', () => {
    try {
      if (process.platform === 'linux') {
        return { ok: true, enabled: linuxAutoLaunchEnabled(), packaged: app.isPackaged };
      }
      return { ok: true, enabled: autoLaunchEnabled(), packaged: app.isPackaged };
    } catch {
      return { ok: false, enabled: false, packaged: app.isPackaged };
    }
  });
  ipcMain.handle('window:set-auto-launch', (_event, enabled) => {
    try {
      if (process.platform === 'linux') {
        return { ok: true, enabled: setLinuxAutoLaunch(Boolean(enabled)) };
      }
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled), ...accountLoginItem });
      return { ok: true, enabled: autoLaunchEnabled() };
    } catch (err) {
      return { ok: false, enabled: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('shell:open-approval', () => shell.openExternal(APPROVAL_URL));
  ipcMain.handle('shell:open-chat', () => shell.openExternal(CHAT_URL));
  ipcMain.handle('shell:open-external', async (_e, url) => {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u)) return false;
    await shell.openExternal(u);
    return true;
  });
  ipcMain.handle('shell:open-path', async (_e, p) => {
    const target = String(p || '').trim();
    if (!target) return false;
    const err = await shell.openPath(target);
    return !err;
  });
  app.on('web-contents-created', (_event, contents) => {
    setupContextMenu(contents);
    if (contents.getType() === 'webview') setupGuestContents(contents);
  });
  ensureStartMenuShortcut();
  setInterval(pollApprovalApi, 1000);
  setInterval(() => { pollMuseLinkHealth().catch(() => {}); }, 5000);
  ipcMain.handle('muselink:get-health', () => ({ state: museLinkHealthState }));
  // 診断タブ用：本文・URL・APIキーを含まない状態要約と直近ログを返す
  ipcMain.handle('diag:summary', () => {
    let approvalDiagTail = [];
    try {
      const file = path.join(app.getPath('userData'), 'approval-diag.log');
      const raw = fs.readFileSync(file, 'utf8');
      approvalDiagTail = raw.split(/\r?\n/).filter(Boolean).slice(-40);
    } catch { approvalDiagTail = []; }
    const policy = museLinkPolicy();
    return {
      version: app.getVersion(),
      packaged: app.isPackaged,
      approvalUrlConfigured: APPROVAL_URL !== 'https://example.invalid/approval',
      approvalApiAuthenticated,
      approvalApiPendingCount,
      approvalApiFailures,
      approvalApiNetFailures,
      museLinkHealthState,
      museLinkPort: MUSELINK_PORT,
      museLinkPolicyOk: Boolean(policy && policy.ok),
      museLinkPolicyCount: policy && Array.isArray(policy.items) ? policy.items.length : 0,
      approvalDiagTail,
    };
  });
  ipcMain.handle('diag:copy-text', (_event, text) => {
    if (typeof text !== 'string') return false;
    clipboard.writeText(text);
    return true;
  });
  // 返信が進まない（⏳）はメイン画面が判定して知らせてくる
  ipcMain.handle('health:notify', (_event, key) => (key === 'stuck' ? showHealthNotification('stuck') : false));
  pollApprovalApi();
  approvalDiag('app-start', {
    version: app.getVersion(),
    approvalUrlConfigured: APPROVAL_URL !== 'https://example.invalid/approval',
  });
  createWindow();
  createTray();
  accounts.startLeaderWatch(onAccountLeaderChanged, onAccountMessage);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
