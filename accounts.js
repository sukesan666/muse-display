'use strict';
// アカウント別の多重起動（1〜8）。
// アカウントごとに userData を分けるので、muse.ai のログイン・開いていたチャット・
// ウィンドウの位置・設定が混ざらない。二重起動の防止（requestSingleInstanceLock）も
// userData 単位なので、同じ番号は1つだけ、違う番号は同時に起動できる。
//   アカウント1：これまでと同じ場所（%APPDATA%\MuseDisplay）
//   アカウント2〜8：隣の MuseDisplay-2 〜 MuseDisplay-8
// 番号は --account=2 で指定する。指定が無ければ、空いている一番小さい番号で起動する。
const { app } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const ACCOUNT_MAX = 8; // 増やすときは assets/account-N.*、renderer.js の ACCOUNT_COLORS、bubble.html の色も足す
const BASE_APP_ID = 'jp.yukki.muse-display';
const LEADER_CHECK_MS = 3000;
const LEADER_TAKEOVER_CHECKS = 5; // 小さい番号が何回続けて居なければ、受け持ちを引き継ぐか（約15秒）
const baseUserData = app.getPath('userData');

function userDataOf(n) {
  return n === 1 ? baseUserData : path.join(path.dirname(baseUserData), path.basename(baseUserData) + '-' + n);
}
function requestedAccount() {
  for (const arg of process.argv) {
    const m = /^--account=([1-9])$/.exec(arg);
    if (m && Number(m[1]) <= ACCOUNT_MAX) return Number(m[1]);
  }
  return 0;
}
function tryLock(n, probe) {
  const dir = userDataOf(n);
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* 作れなければ下のロックが失敗する */ }
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
  // probe：空き番号を探しているだけ。起動中の側は前面に出てこない
  return app.requestSingleInstanceLock({ probe });
}
let locked = false;
let number = requestedAccount();
if (number) {
  locked = tryLock(number, false);
} else {
  for (let n = 1; n <= ACCOUNT_MAX && !locked; n += 1) {
    locked = tryLock(n, true);
    if (locked) number = n;
  }
  if (!locked) {
    // 全部起動中：アカウント1を前に出して終わる
    number = 1;
    tryLock(1, false);
  }
}

const appId = BASE_APP_ID + '.' + number; // タスクバーのボタンの ID（ウィンドウごと）
const title = number === 1 ? 'MuseDisplay' : 'MuseDisplay ' + number;

// 今の起動のしかた（ソースから／パッケージ版、--chat-mode 等）のまま、番号だけ変えた引数
function argsFor(n) {
  return [...process.argv.slice(1).filter((a) => !/^--account=/.test(a)), '--account=' + n];
}
// 起動中なら、その番号のウィンドウが前に出る（second-instance）
function openAccount(n) {
  if (!Number.isInteger(n) || n < 1 || n > ACCOUNT_MAX || n === number) return false;
  const child = spawn(process.execPath, argsFor(n), { detached: true, stdio: 'ignore', cwd: process.cwd() });
  child.on('error', () => { /* 起動できなくても、こちらは続ける */ });
  child.unref();
  return true;
}

// ---- 初めて使う番号に、アカウント1の設定を引き継ぐ ----
const sharedSettingsPath = path.join(baseUserData, 'shared-settings.json');
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
// APIキーは暗号化したまま写す（承認PINは写さない）。Windows では暗号化の鍵が
// Local State の os_crypt（Windows のユーザーに紐づけて保護済み）にあるため、それも写す。
// Electron が Local State を読む前（このファイルの読み込み時）に行う。
function seedFiles() {
  const dir = userDataOf(number);
  const ttsFile = path.join(dir, 'tts-settings.json');
  const stateFile = path.join(dir, 'Local State');
  if (fs.existsSync(ttsFile) || fs.existsSync(stateFile)) return;
  try {
    const tts = readJson(path.join(baseUserData, 'tts-settings.json'));
    const state = readJson(path.join(baseUserData, 'Local State'));
    if (tts) {
      delete tts.approvalPinEnc;
      if (process.platform !== 'win32') {
        fs.writeFileSync(ttsFile, JSON.stringify(tts, null, 2));
      } else if (state && state.os_crypt) {
        fs.writeFileSync(stateFile, JSON.stringify({ os_crypt: state.os_crypt }));
        fs.writeFileSync(ttsFile, JSON.stringify(tts, null, 2));
      }
    }
    // 同じ場所に重なって隠れないよう、少しずらした位置で開く
    const win = readJson(path.join(baseUserData, 'window-state.json'));
    const winFile = path.join(dir, 'window-state.json');
    if (win && !fs.existsSync(winFile)) {
      const shift = 40 * (number - 1);
      const moved = (b) => (b && Number.isFinite(b.x) && Number.isFinite(b.y) ? { ...b, x: b.x + shift, y: b.y + shift } : b);
      fs.writeFileSync(winFile, JSON.stringify({
        ...moved(win), chatBounds: moved(win.chatBounds), iconBounds: moved(win.iconBounds), maximized: false, iconMode: false,
      }));
    }
  } catch { /* 引き継げなくても、初期設定で起動する */ }
}
if (locked && number > 1) seedFiles();

// 画面側の設定（localStorage）：アカウント1の preload が送ってきたものを保存しておき、
// 2〜8 の preload が初回に読む
let savedSharedSettings = '';
function saveSharedSettings(settings) {
  if (number !== 1 || !settings || typeof settings !== 'object') return;
  const text = JSON.stringify(settings);
  if (text === savedSharedSettings) return;
  try {
    // 書きかけをほかの番号が読まないよう、別名で書いてから置き換える
    fs.writeFileSync(sharedSettingsPath + '.tmp', text);
    fs.renameSync(sharedSettingsPath + '.tmp', sharedSettingsPath);
    savedSharedSettings = text;
  } catch { /* 次回また保存する */ }
}
function sharedSettings() {
  return number === 1 ? null : readJson(sharedSettingsPath);
}

// ---- 承認・MuseLink の通知を受け持つ1つを決める ----
// MuseLink は PC に1つなので、全部で見張ると承認ピルや通知が起動した数だけ重なる。
// 起動中で一番小さい番号だけが受け持つ。各番号は自分のパイプを開いておき、
// 小さい番号のパイプにつながるかどうかで、起動中かを見分ける（終了すれば必ず消える）。
function pipePath(n) {
  const key = crypto.createHash('sha256').update(baseUserData.toLowerCase()).digest('hex').slice(0, 16);
  return process.platform === 'win32'
    ? '\\\\.\\pipe\\muse-display-' + key + '-' + n
    : path.join(os.tmpdir(), 'muse-display-' + key + '-' + n + '.sock');
}
function isRunning(n) {
  return new Promise((resolve) => {
    const socket = net.connect(pipePath(n));
    const done = (ok) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(1000, () => done(true)); // パイプはあるが応答が遅いだけ
    socket.once('connect', () => done(true));
    socket.once('error', (err) => done(Boolean(err && err.code === 'EBUSY')));
  });
}
// 起動中の別の番号へ伝言を送る。相手が受け取ったときだけ true
// （起動していない・受け取れない古い版・相手が断ったときは false）
function sendToAccount(n, message) {
  return new Promise((resolve) => {
    const socket = net.connect(pipePath(n));
    let reply = '';
    const done = (ok) => { socket.destroy(); resolve(ok); };
    socket.setEncoding('utf8');
    socket.setTimeout(2000, () => done(false));
    socket.once('connect', () => socket.write(JSON.stringify(message) + '\n'));
    socket.on('data', (chunk) => {
      reply += chunk;
      if (reply.includes('\n')) done(reply === 'ok\n');
    });
    socket.once('error', () => done(false));
    socket.once('close', () => done(false));
  });
}
const MESSAGE_MAX_CHARS = 256 * 1024;
// 起動中かの確認（つないですぐ切る）と、伝言（1行の JSON）の両方を受ける
function handleConnection(socket, onMessage) {
  let text = '';
  socket.setEncoding('utf8');
  socket.setTimeout(3000, () => socket.destroy());
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    text += chunk;
    if (text.length > MESSAGE_MAX_CHARS) { socket.destroy(); return; }
    const end = text.indexOf('\n');
    if (end < 0) return;
    let accepted = false;
    try { accepted = onMessage(JSON.parse(text.slice(0, end))) === true; } catch { /* 壊れた伝言は断る */ }
    text = '';
    socket.end(accepted ? 'ok\n' : 'no\n');
  });
}
let leader = number === 1;
function startLeaderWatch(onChange, onMessage) {
  if (process.platform !== 'win32') {
    try { fs.unlinkSync(pipePath(number)); } catch { /* 前回の残りが無ければそれでよい */ }
  }
  const server = net.createServer((socket) => handleConnection(socket, onMessage));
  server.on('error', () => { /* 開けなくても、この番号の動作には影響しない */ });
  server.listen(pipePath(number));
  if (number === 1) return; // 1 は常に受け持つ
  let busy = false;
  let absent = 0;
  const check = async () => {
    if (busy) return;
    busy = true;
    try {
      let lower = false;
      for (let n = 1; n < number && !lower; n += 1) lower = await isRunning(n);
      absent = lower ? 0 : absent + 1;
      // 返すのはすぐ。引き継ぐのは、しばらく居ないと分かってから
      // （アプリの再起動中の数秒で引き継ぐと、そのたびに承認画面が出てしまう）
      const next = lower ? false : leader || absent >= LEADER_TAKEOVER_CHECKS;
      if (next === leader) return;
      leader = next;
      onChange(leader);
    } finally {
      busy = false;
    }
  };
  check();
  setInterval(check, LEADER_CHECK_MS);
}

module.exports = {
  ACCOUNT_MAX, number, locked, appId, title, baseUserData, argsFor, openAccount,
  saveSharedSettings, sharedSettings, startLeaderWatch, sendToAccount, isLeader: () => leader,
};
