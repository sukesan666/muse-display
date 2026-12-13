'use strict';
const LABELS = {
  idle: '待機中',
  working: '作業中',
  waiting_approval: '承認待ち',
  done: '完了',
  error: 'エラー',
};

const titlebar = document.getElementById('titlebar');
const dot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const statusMessage = document.getElementById('status-message');
const statusTime = document.getElementById('status-time');
const webview = document.getElementById('approval');
const chatWebview = document.getElementById('chat');
const fallback = document.getElementById('approval-fallback');
const chatFallback = document.getElementById('chat-fallback');
const mainEl = document.querySelector('main');
const tabApprovalBtn = document.getElementById('tab-approval');
const tabChatBtn = document.getElementById('tab-chat');
const approvalBadge = document.getElementById('approval-badge');
const pinBtn = document.getElementById('btn-pin');
const maxBtn = document.getElementById('btn-max');
const soundBtn = document.getElementById('btn-sound');
const approvalSound = document.getElementById('approval-sound');
const chatZoomEl = document.getElementById('chat-zoom');
const zoomOutBtn = document.getElementById('btn-zoom-out');
const zoomResetBtn = document.getElementById('btn-zoom-reset');
const zoomInBtn = document.getElementById('btn-zoom-in');

// ---- 承認音（同梱の音声ファイル） ----
let soundMuted = localStorage.getItem('museDisplaySoundMuted') === '1';
function renderSoundBtn() {
  soundBtn.textContent = soundMuted ? '🔇' : '🔊';
  soundBtn.classList.toggle('active', !soundMuted);
  soundBtn.title = soundMuted ? '承認音：オフ（クリックでオン）' : '承認音：オン（クリックでオフ）';
}
function playApprovalSound() {
  if (soundMuted) return;
  try {
    approvalSound.currentTime = 0;
    approvalSound.volume = 0.9;
    const p = approvalSound.play();
    if (p && p.catch) p.catch(() => {});
  } catch {
    // 再生失敗で落とさない
  }
}
soundBtn.addEventListener('click', () => {
  soundMuted = !soundMuted;
  localStorage.setItem('museDisplaySoundMuted', soundMuted ? '1' : '0');
  renderSoundBtn();
  if (!soundMuted) playApprovalSound(); // オンにしたときは試し鳴らし
});
renderSoundBtn();

// ---- タブ切替（承認／チャット） ----
// 承認待ちを見逃さないよう、検知したら自動で承認タブへ切り替える。
// チャット表示中でも承認DOM監視は続く（visibility で隠す方式のため）。
let activeTab = localStorage.getItem('museDisplayTab') === 'chat' ? 'chat' : 'approval';
function renderTabs() {
  mainEl.dataset.tab = activeTab;
  tabApprovalBtn.setAttribute('aria-selected', String(activeTab === 'approval'));
  tabChatBtn.setAttribute('aria-selected', String(activeTab === 'chat'));
  approvalBadge.hidden = !(approvalPending && activeTab !== 'approval');
  chatZoomEl.hidden = activeTab !== 'chat';
}
function switchTab(tab) {
  activeTab = tab;
  localStorage.setItem('museDisplayTab', tab);
  renderTabs();
}
tabApprovalBtn.addEventListener('click', () => switchTab('approval'));
tabChatBtn.addEventListener('click', () => switchTab('chat'));

// ---- チャットの文字サイズ（チャット専用ズーム、承認タブには影響しない） ----
const CHAT_ZOOM_MIN = 50;
const CHAT_ZOOM_MAX = 200;
const CHAT_ZOOM_STEP = 10;
let chatZoomPercent = (() => {
  const saved = Number(localStorage.getItem('museDisplayChatZoomPercent'));
  if (!Number.isFinite(saved) || saved <= 0) return 100;
  return Math.min(CHAT_ZOOM_MAX, Math.max(CHAT_ZOOM_MIN, Math.round(saved / CHAT_ZOOM_STEP) * CHAT_ZOOM_STEP));
})();
function applyChatZoom() {
  zoomResetBtn.textContent = chatZoomPercent + '%';
  try {
    chatWebview.setZoomFactor(chatZoomPercent / 100);
  } catch {
    // WebView準備前などは dom-ready / did-finish-load で再適用する
  }
}
function setChatZoomPercent(percent) {
  chatZoomPercent = Math.min(
    CHAT_ZOOM_MAX,
    Math.max(CHAT_ZOOM_MIN, Math.round(percent / CHAT_ZOOM_STEP) * CHAT_ZOOM_STEP)
  );
  localStorage.setItem('museDisplayChatZoomPercent', String(chatZoomPercent));
  applyChatZoom();
}
function adjustChatZoom(action) {
  if (action === 'in') setChatZoomPercent(chatZoomPercent + CHAT_ZOOM_STEP);
  else if (action === 'out') setChatZoomPercent(chatZoomPercent - CHAT_ZOOM_STEP);
  else if (action === 'reset') setChatZoomPercent(100);
}
zoomOutBtn.addEventListener('click', () => adjustChatZoom('out'));
zoomInBtn.addEventListener('click', () => adjustChatZoom('in'));
zoomResetBtn.addEventListener('click', () => adjustChatZoom('reset'));
// ホスト側にフォーカスがあるときの Ctrl+＋/−/0（チャットタブ表示中のみ）
document.addEventListener('keydown', (event) => {
  if (activeTab !== 'chat' || !(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (event.key === '+' || event.key === '=') adjustChatZoom('in');
  else if (event.key === '-' || event.key === '_') adjustChatZoom('out');
  else if (event.key === '0') adjustChatZoom('reset');
  else return;
  event.preventDefault();
});
// チャットWebView内にフォーカスがあるときはメインプロセス経由で届く
if (window.museDisplay.onChatZoomKey) {
  window.museDisplay.onChatZoomKey((action) => adjustChatZoom(action));
}
applyChatZoom();

// ---- 作業状態表示（status.json） ----
let fileStatus = null; // status.json の内容
let approvalPending = false; // 承認コンソール側で検知した承認待ち

function relativeTime(iso, mtimeMs) {
  const t = iso ? Date.parse(iso) : mtimeMs;
  if (!t || Number.isNaN(t)) return '';
  const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (sec < 5) return 'たった今';
  if (sec < 60) return sec + '秒前';
  const min = Math.round(sec / 60);
  if (min < 60) return min + '分前';
  const h = Math.round(min / 60);
  return h + '時間前';
}

function renderStatus() {
  // 承認待ちを実際に検知したら、status.json より優先して表示する
  if (approvalPending) {
    titlebar.dataset.state = 'waiting_approval';
    dot.className = 'dot waiting_approval';
    statusText.textContent = LABELS.waiting_approval;
    statusMessage.textContent = '承認リクエストが来てるよ。承認タブで許可／拒否してね。';
    statusTime.textContent = '';
    return;
  }
  const s = fileStatus;
  if (!s) {
    titlebar.dataset.state = 'idle';
    dot.className = 'dot idle';
    statusText.textContent = LABELS.idle;
    statusMessage.textContent = '';
    statusTime.textContent = '';
    return;
  }
  const state = LABELS[s.state] ? s.state : 'idle';
  titlebar.dataset.state = state;
  dot.className = 'dot ' + state;
  statusText.textContent = LABELS[state];
  statusMessage.textContent = s.message || '';
  statusTime.textContent = relativeTime(s.updatedAt, s._mtimeMs);
}

async function refreshStatus() {
  try {
    fileStatus = await window.museDisplay.getStatus();
  } catch {
    // 状態取得失敗で表示を壊さない
  }
  renderStatus();
}

// ---- 承認リクエスト検知 ----
// ペアリング済みセッションを持つ WebView の DOM を監視する。
// 「許可／承認」と「拒否」のボタンが同時に見えたら承認待ちと判定する。
// agentトークンは使わない（承認コンソールは Authorization を拒否する設計）。
const DETECT_SCRIPT = `(() => {
  const btns = [...document.querySelectorAll('button')].filter(
    (b) => b.offsetParent !== null && !b.disabled
  );
  const allow = btns.find((b) => /(許可|承認|allow|approve)/i.test(b.textContent || ''));
  const deny = btns.find((b) => /(拒否|deny|reject)/i.test(b.textContent || ''));
  if (!allow || !deny) return { pending: false, summary: '' };
  let el = allow;
  let summary = '';
  for (let i = 0; i < 7 && el; i++) {
    el = el.parentElement;
    if (!el) break;
    const t = (el.innerText || '').trim().replace(/\\s+/g, ' ');
    if (t.length > 40 && t.length < 700) { summary = t; break; }
    if (t.length >= 700) break;
  }
  return { pending: true, summary: summary.slice(0, 300) };
})()`;

let lastSignature = '';
let lastNotifiedAt = 0;
const RENOTIFY_MS = 60 * 1000; // 同じ承認が残っていたら1分ごとに再通知（有効期限3分）

async function detectApproval() {
  let result = null;
  try {
    result = await webview.executeJavaScript(DETECT_SCRIPT, true);
  } catch {
    return; // ページ遷移中などは次回に回す
  }
  const pending = Boolean(result && result.pending);
  if (pending !== approvalPending) {
    approvalPending = pending;
    window.museDisplay.setApprovalPending(pending).catch(() => {});
    renderStatus();
    if (pending && activeTab !== 'approval') switchTab('approval'); // 見逃し防止
    renderTabs();
  }
  if (!pending) {
    lastSignature = '';
    lastNotifiedAt = 0;
    return;
  }
  // カウントダウンの数字で署名が変わらないよう数字を除いて比較する
  const signature = (result.summary || 'approval').replace(/\d+/g, '#');
  const now = Date.now();
  if (signature !== lastSignature || now - lastNotifiedAt >= RENOTIFY_MS) {
    lastSignature = signature;
    lastNotifiedAt = now;
    playApprovalSound();
    const body = (result.summary || '').replace(/\s+/g, ' ').slice(0, 140);
    window.museDisplay.notifyApproval({ body }).catch(() => {});
  }
}

async function init() {
  const url = await window.museDisplay.approvalUrl();
  webview.src = url;
  chatWebview.src = await window.museDisplay.chatUrl();
  chatWebview.addEventListener('did-fail-load', (e) => {
    if (e.errorCode !== -3 && e.isMainFrame) chatFallback.hidden = false;
  });
  chatWebview.addEventListener('did-finish-load', () => {
    chatFallback.hidden = true;
    applyChatZoom();
  });
  chatWebview.addEventListener('dom-ready', applyChatZoom);
  renderTabs();
  webview.addEventListener('did-fail-load', (e) => {
    // -3 は中断（リダイレクト等）なので無視
    if (e.errorCode !== -3) fallback.hidden = false;
  });
  webview.addEventListener('did-finish-load', () => {
    fallback.hidden = true;
  });

  const renderPinBtn = (on) => {
    pinBtn.classList.toggle('active', on);
    pinBtn.setAttribute('aria-pressed', String(on));
    pinBtn.title = on ? '常に最前面：オン（クリックで解除）' : '常に最前面：オフ（クリックでオン）';
  };
  renderPinBtn(await window.museDisplay.isAlwaysOnTop());
  pinBtn.addEventListener('click', async () => {
    renderPinBtn(await window.museDisplay.toggleAlwaysOnTop());
  });
  document.getElementById('btn-reload').addEventListener('click', () =>
    (activeTab === 'chat' ? chatWebview : webview).reload()
  );
  document.getElementById('btn-browser').addEventListener('click', () =>
    activeTab === 'chat'
      ? window.museDisplay.openChatInBrowser()
      : window.museDisplay.openApprovalInBrowser()
  );
  document.getElementById('btn-min').addEventListener('click', () => window.museDisplay.minimize());
  const renderMaxBtn = (maximized) => {
    maxBtn.textContent = maximized ? '❐' : '□';
    maxBtn.setAttribute('aria-pressed', String(Boolean(maximized)));
    maxBtn.title = maximized ? '元のサイズに戻す' : '最大化';
  };
  renderMaxBtn(await window.museDisplay.isMaximized());
  window.museDisplay.onMaximizedChanged(renderMaxBtn);
  maxBtn.addEventListener('click', async () => {
    renderMaxBtn(await window.museDisplay.toggleMaximize());
  });
  // タイトルバーのダブルクリックでも最大化⇄復元（ボタン上は除く）
  titlebar.addEventListener('dblclick', async (event) => {
    if (event.target.closest('button')) return;
    renderMaxBtn(await window.museDisplay.toggleMaximize());
  });
  document.getElementById('btn-close').addEventListener('click', () => window.museDisplay.close());

  refreshStatus();
  setInterval(refreshStatus, 2000);
  setInterval(detectApproval, 2000);
}

init();
