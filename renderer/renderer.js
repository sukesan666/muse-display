'use strict';
const LABELS = {
  idle: '待機中',
  working: '作業中',
  waiting_approval: '承認待ち',
  done: '完了',
  error: 'エラー',
};

// メインウィンドウはチャット画面＋右上ボタンだけ。
// 承認操作はチャットバー上のフロート、状況表示はWindows通知（顔アイコン付き）。
const webview = document.getElementById('approval'); // 承認検知用の非表示WebView
const chatWebview = document.getElementById('chat');
const chatFallback = document.getElementById('chat-fallback');
const approvalBadge = document.getElementById('approval-badge');
const approvalBtn = document.getElementById('btn-approval');
const pinBtn = document.getElementById('btn-pin');
const maxBtn = document.getElementById('btn-max');
const soundBtn = document.getElementById('btn-sound');
const approvalSound = document.getElementById('approval-sound');
const settingsBtn = document.getElementById('btn-settings');
const foldersBtn = document.getElementById('btn-folders');
const folderDropdown = document.getElementById('folder-dropdown');
const iconModeEl = document.getElementById('icon-mode');
const iconModeStateEl = document.getElementById('icon-mode-state');
const iconModeMessageEl = document.getElementById('icon-mode-message');
const iconModeBtn = document.getElementById('btn-icon-mode');
const iconModeExitBtn = document.getElementById('btn-icon-mode-exit');
const iconModeVideoEl = document.getElementById('icon-mode-video');
const iconModeImageEl = document.getElementById('icon-mode-image');

// ---- 承認音（同梱の音声ファイル） ----
let soundMuted = localStorage.getItem('museDisplaySoundMuted') === '1';
const NOTIFICATION_SOUNDS = window.MUSE_NOTIFICATION_SOUNDS || [
  { id: 'voice-approval', label: '「承認お願いします」（音声）', src: '../assets/approval.wav' },
];
let currentNotificationSoundId = 'voice-approval'; // index.html の初期 src と一致
function selectedNotificationSoundId() {
  return localStorage.getItem('museDisplayNotificationSound') || 'voice-approval';
}
function notificationSoundLabel() {
  const id = selectedNotificationSoundId();
  const bundled = NOTIFICATION_SOUNDS.find((s) => s.id === id);
  if (bundled) return bundled.label;
  if (id.startsWith('custom:')) return id.slice('custom:'.length);
  return '「承認お願いします」（音声）';
}
async function applyNotificationSound() {
  const id = selectedNotificationSoundId();
  if (id === currentNotificationSoundId) return;
  const bundled = NOTIFICATION_SOUNDS.find((s) => s.id === id);
  if (bundled) {
    approvalSound.src = bundled.src;
    currentNotificationSoundId = id;
    return;
  }
  if (id.startsWith('custom:') && window.museDisplay.customSoundData) {
    try {
      const r = await window.museDisplay.customSoundData(id.slice('custom:'.length));
      if (r && r.ok && r.dataUrl && selectedNotificationSoundId() === id) {
        approvalSound.src = r.dataUrl;
        currentNotificationSoundId = id;
        return;
      }
    } catch {
      // 下の既定音へフォールバック
    }
  }
  approvalSound.src = '../assets/approval.wav';
  currentNotificationSoundId = 'voice-approval';
}
function notificationVolumePercent() {
  const saved = localStorage.getItem('museDisplayNotificationVolume');
  if (saved === null || saved === '') return 90; // 従来の音量を既定にする
  const n = Number(saved);
  if (!Number.isFinite(n)) return 90;
  return Math.min(100, Math.max(0, Math.round(n)));
}
function renderSoundBtn() {
  soundBtn.textContent = soundMuted ? '🔇' : '🔊';
  soundBtn.classList.toggle('active', !soundMuted);
  soundBtn.title = soundMuted
    ? '通知音：オフ（クリックでオン）'
    : `通知音：オン（${notificationSoundLabel()}／音量${notificationVolumePercent()}%、クリックでオフ。種類・音量は設定の音声タブ）`;
}
async function playApprovalSound() {
  if (soundMuted) return;
  // 追加した音の読み込みが終わる前に旧い音を鳴らさない
  await applyNotificationSound();
  if (soundMuted) return;
  try {
    approvalSound.currentTime = 0;
    approvalSound.volume = notificationVolumePercent() / 100;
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
applyNotificationSound();

// ---- チャットの文字サイズ（チャット専用ズーム、チャット専用） ----
const CHAT_ZOOM_MIN = 50;
const CHAT_ZOOM_MAX = 200;
const CHAT_ZOOM_STEP = 10;
let chatZoomPercent = (() => {
  const saved = Number(localStorage.getItem('museDisplayChatZoomPercent'));
  if (!Number.isFinite(saved) || saved <= 0) return 100;
  return Math.min(CHAT_ZOOM_MAX, Math.max(CHAT_ZOOM_MIN, Math.round(saved / CHAT_ZOOM_STEP) * CHAT_ZOOM_STEP));
})();
function applyChatZoom() {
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
  // 設定ウィンドウ側の倍率表示も合わせる
  if (window.museDisplay.notifySettingsChanged) {
    window.museDisplay.notifySettingsChanged().catch(() => {});
  }
}
function adjustChatZoom(action) {
  if (action === 'in') setChatZoomPercent(chatZoomPercent + CHAT_ZOOM_STEP);
  else if (action === 'out') setChatZoomPercent(chatZoomPercent - CHAT_ZOOM_STEP);
  else if (action === 'reset') setChatZoomPercent(100);
}
// 倍率のGUIは設定ウィンドウ（表示タブ）へ移動。Ctrl+＋/−/0 はここでも効く。
settingsBtn.addEventListener('click', () => {
  if (!window.museDisplay.openSettings) return;
  // 設定ウィンドウが既に開いている場合も、最後に開いた設定タブへ切り替える
  const savedTab = localStorage.getItem('museDisplaySettingsTab');
  const tab = ['audio', 'phrases'].includes(savedTab) ? savedTab : 'display';
  window.museDisplay.openSettings(tab).catch(() => {});
});
// ---- 登録フォルダーのドロップダウン（ウィンドウなし・大きい文字） ----
// ネイティブメニューは文字サイズを変えられないため、右上ボタン列の
// 下にカスタムドロップダウンを出す。項目クリックでパスがチャット
// 入力欄に入る（コピペ、自動送信なし、既存入力は消さない）。
let folderDropdownOpen = false;
let folderDropdownRequest = 0;
function folderPermissionLabel(item) {
  if (!item || !item.muselink) return '';
  const parts = [['search', '検'], ['read', '読'], ['write', '書'], ['exec', '実']]
    .filter(([key]) => item[key]).map(([, label]) => label);
  return parts.length ? parts.join('・') : '権限なし';
}
function closeFolderDropdown() {
  folderDropdownOpen = false;
  folderDropdownRequest += 1; // 読み込み中の古い応答で開き直さない
  folderDropdown.hidden = true;
  folderDropdown.replaceChildren();
  foldersBtn.classList.remove('active');
  foldersBtn.setAttribute('aria-expanded', 'false');
}
function folderDropdownFooter() {
  const separator = document.createElement('div');
  separator.className = 'folder-dropdown-separator';
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'folder-dropdown-footer';
  openBtn.setAttribute('role', 'menuitem');
  openBtn.textContent = 'MuseLinkを開く';
  openBtn.addEventListener('click', () => {
    closeFolderDropdown();
    if (window.museDisplay.openMuseLink) window.museDisplay.openMuseLink().catch(() => {});
  });
  return [separator, openBtn];
}
function renderFolderDropdown(result) {
  const nodes = [];
  const title = document.createElement('div');
  title.className = 'folder-dropdown-title';
  title.textContent = '登録フォルダー（クリックでパスをチャットへ）';
  nodes.push(title);
  const items = result && Array.isArray(result.items) ? result.items : [];
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'folder-dropdown-empty';
    const error = result && result.muselink && result.muselink.error;
    empty.textContent = error || '登録フォルダーがありません。追加はMuseLink側で行ってください。';
    nodes.push(empty);
  }
  for (const item of items) {
    if (!item || typeof item.path !== 'string' || !item.path) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'folder-dropdown-item';
    btn.setAttribute('role', 'menuitem');
    btn.title = item.path + '\nクリックでチャット入力欄へ入れる';
    const nameRow = document.createElement('span');
    nameRow.className = 'folder-dropdown-name';
    const name = document.createElement('span');
    name.textContent = '📁 ' + (item.name || item.path) + (item.exists ? '' : '（見つかりません）');
    nameRow.append(name);
    const perm = folderPermissionLabel(item);
    if (perm) {
      const chip = document.createElement('span');
      chip.className = 'folder-dropdown-perm';
      chip.textContent = perm;
      nameRow.append(chip);
    }
    const pathLabel = document.createElement('span');
    pathLabel.className = 'folder-dropdown-path';
    pathLabel.textContent = item.path;
    btn.append(nameRow, pathLabel);
    btn.addEventListener('click', () => {
      closeFolderDropdown();
      insertTextToChat(item.path);
    });
    nodes.push(btn);
  }
  nodes.push(...folderDropdownFooter());
  folderDropdown.replaceChildren(...nodes);
}
async function toggleFolderDropdown() {
  if (folderDropdownOpen) {
    closeFolderDropdown();
    return;
  }
  folderDropdownOpen = true;
  const request = ++folderDropdownRequest;
  foldersBtn.classList.add('active');
  foldersBtn.setAttribute('aria-expanded', 'true');
  const loading = document.createElement('div');
  loading.className = 'folder-dropdown-empty';
  loading.textContent = '読み込み中…';
  folderDropdown.replaceChildren(loading);
  folderDropdown.hidden = false;
  let result = null;
  try {
    result = await window.museDisplay.registeredFolders();
  } catch {
    result = null;
  }
  // 閉じられた／開き直された後の古い応答は捨てる
  if (!folderDropdownOpen || request !== folderDropdownRequest) return;
  renderFolderDropdown(result);
  const first = folderDropdown.querySelector('.folder-dropdown-item, .folder-dropdown-footer');
  if (first) first.focus();
}
foldersBtn.setAttribute('aria-haspopup', 'menu');
foldersBtn.setAttribute('aria-expanded', 'false');
foldersBtn.addEventListener('click', () => { toggleFolderDropdown(); });
// 外側クリック・Esc・チャット側へのフォーカス移動で閉じる
document.addEventListener('pointerdown', (event) => {
  if (!folderDropdownOpen) return;
  if (folderDropdown.contains(event.target) || foldersBtn.contains(event.target)) return;
  closeFolderDropdown();
});
document.addEventListener('keydown', (event) => {
  if (!folderDropdownOpen) return;
  if (event.key === 'Escape') {
    closeFolderDropdown();
    foldersBtn.focus();
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const buttons = [...folderDropdown.querySelectorAll('button')];
  if (!buttons.length) return;
  event.preventDefault();
  const index = buttons.indexOf(document.activeElement);
  const next = event.key === 'ArrowDown'
    ? buttons[(index + 1) % buttons.length]
    : buttons[(index - 1 + buttons.length) % buttons.length];
  next.focus();
});
chatWebview.addEventListener('focus', () => {
  if (folderDropdownOpen) closeFolderDropdown();
});
window.addEventListener('blur', () => {
  if (folderDropdownOpen) closeFolderDropdown();
});
approvalBtn.addEventListener('click', () => {
  if (window.museDisplay.openApprovalFloat) window.museDisplay.openApprovalFloat().catch(() => {});
});

// ---- 許可フォルダーのパスをチャット入力欄へ反映 ----
// フォルダーフロートで選んだパスを、チャットWebViewの入力欄の
// カーソル位置へ挿入する。既存の入力内容は消さず、自動送信もしない。
const CHAT_INSERT_SCRIPT = (text) => `(() => {
  const text = ${JSON.stringify(text)};
  const candidates = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')]
    .filter((el) => {
      if (el.disabled || el.readOnly) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 80 || rect.height < 16) return false;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') return false;
      if (el.closest('header, nav, aside, [role="navigation"], [role="banner"]')) return false;
      return true;
    })
    .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  const el = candidates[0];
  if (!el) return false;
  el.focus();
  // 既存入力を消さず末尾へ足すため、カーソルを末尾へ移す
  try {
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      el.selectionStart = el.selectionEnd = el.value.length;
    } else {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  } catch { /* カーソル移動失敗でも挿入は試す */ }
  // 既存入力の末尾が空白でなければ区切りの空白を足す
  const existing = el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' ? el.value : (el.innerText || '');
  const prefix = existing && !/[\s\u3000]$/.test(existing) ? ' ' : '';
  const insert = prefix + text + ' ';
  // execCommand は React 等の入力欄でも input イベント込みで反映される
  let ok = false;
  try { ok = document.execCommand('insertText', false, insert); } catch { ok = false; }
  if (!ok && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')) {
    const start = el.selectionStart == null ? el.value.length : el.selectionStart;
    const end = el.selectionEnd == null ? el.value.length : el.selectionEnd;
    const setter = Object.getOwnPropertyDescriptor(
      el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value'
    );
    if (setter && setter.set) setter.set.call(el, el.value.slice(0, start) + insert + el.value.slice(end));
    else el.value = el.value.slice(0, start) + insert + el.value.slice(end);
    el.selectionStart = el.selectionEnd = start + insert.length;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: insert }));
    ok = true;
  }
  return ok;
})()`;
async function insertTextToChat(rawPath) {
  // フォルダーパスは文字列、右クリックメニューの入力文は { text, quote: false }
  const payload = rawPath && typeof rawPath === 'object' ? rawPath : { text: rawPath, quote: true };
  // パスは前後の空白を落とし、入力文は書いたとおり入れる
  const target = typeof payload.text === 'string'
    ? (payload.quote === false ? payload.text : payload.text.trim()) : '';
  if (!target.trim()) return;
  // 空白を含むパスは引用符で囲んで、ひとまとまりとして読めるようにする
  // （入力文はそのまま入れる）
  const text = payload.quote !== false && /\s/.test(target) ? '"' + target + '"' : target;
  let ok = false;
  try {
    chatWebview.focus();
    ok = await chatWebview.executeJavaScript(CHAT_INSERT_SCRIPT(text), true);
  } catch {
    ok = false;
  }
  if (!ok) {
    // 入力欄が見つからない場合はクリップボードへ入れて手動貼り付けに回す
    try { await window.museDisplay.copyFolderPath(target); } catch { /* 無視 */ }
    if (window.museDisplay.notifyStatus) {
      window.museDisplay.notifyStatus({
        title: 'Muse 入力文',
        body: 'チャット入力欄へ入れられなかったため、コピーしました。貼り付けてください: ' + target,
      }).catch(() => {});
    }
  }
}
if (window.museDisplay.onChatInsertText) {
  window.museDisplay.onChatInsertText((text) => { insertTextToChat(text); });
}
// 右クリックメニュー一番上の入力文（設定ウィンドウの入力文タブで編集）を
// メインプロセスへ渡す
function syncContextMenuPhrases() {
  if (!window.museDisplay.setContextMenuPhrases) return;
  let phrases = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('museDisplayCustomPhrases') || '[]');
    if (Array.isArray(parsed)) phrases = parsed.filter((p) => typeof p === 'string' && p.trim());
  } catch { phrases = []; }
  window.museDisplay.setContextMenuPhrases(phrases).catch(() => {});
}
syncContextMenuPhrases();

// ---- フォント変更（設定ウィンドウ表示タブ） ----
// アプリ画面とチャットWebViewの両方に適用する。
let chatFontCssKey = null;
function currentFontFamily() {
  const custom = (localStorage.getItem('museDisplayFontFamilyCustom') || '').trim();
  const font = custom || localStorage.getItem('museDisplayFontFamily') || '';
  return font ? `"${font.replace(/["\\]/g, '')}", "Segoe UI", "Yu Gothic UI", sans-serif` : '';
}
let applyFontQueue = Promise.resolve();
function applyFont() {
  // 同時実行で古いCSSが残らないよう直列化する
  applyFontQueue = applyFontQueue.then(doApplyFont, doApplyFont);
  return applyFontQueue;
}
async function doApplyFont() {
  const family = currentFontFamily();
  document.body.style.fontFamily = family;
  try {
    if (chatFontCssKey) {
      await chatWebview.removeInsertedCSS(chatFontCssKey);
      chatFontCssKey = null;
    }
    if (family) {
      chatFontCssKey = await chatWebview.insertCSS(
        `body, body * { font-family: ${family} !important; }`
      );
    }
  } catch {
    // WebView準備前などは dom-ready / did-finish-load で再適用する
  }
}
// ホスト側にフォーカスがあるときの Ctrl+＋/−/0
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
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

// ---- 右上の「招待」を消す（設定の表示タブ） ----
// チャットWebView内の右上にある招待アイコンと、上部の「チャット」を隠す。
// 左サイドパネルの「チャット」アイコンは表示する（2026-12-15 ユーザー依頼で戻した）。
// 以前の版は上部と左サイドパネルの両方を隠していたため、戻す処理を
// 左サイドパネルだけに絞らないと上部の「チャット」まで戻ってしまう。
// 招待はアイコンのみで文字がないため、aria-label/title等と右上の位置でも判定する。
// ただし右サイドパネルを開くと招待ボタンがDOMから消え、位置推定が
// パネル右上の閉じるボタン（アイコンのみ・右上端）を招待と誤認して
// 隠してしまう（v0.3.52で報告）。パネル内と閉じる系ボタンは対象外にし、
// 誤って隠した分は次回適用で表示に戻す。
// Reactで再描画されても効くよう定期的に適用し、
// 設定をオフに戻したら隠した要素を元へ戻す。
const HIDE_CHAT_INVITE_SCRIPT = (hide) => `(() => {
  const hide = ${hide ? 'true' : 'false'};
  const normEarly = (v) => (v || '').replace(/\s+/g, ' ').trim();
  const attrTextEarly = (el) => [
    el.getAttribute && el.getAttribute('aria-label'),
    el.getAttribute && el.getAttribute('title'),
    el.getAttribute && el.getAttribute('data-tooltip'),
    el.getAttribute && el.getAttribute('data-title'),
    el.getAttribute && el.getAttribute('aria-description'),
    el.getAttribute && el.getAttribute('data-testid'),
  ].map(normEarly).filter(Boolean);
  const closeLabel = /閉じる|close|dismiss/i;
  const isCloseLike = (el) => closeLabel.test(normEarly(el.textContent))
    || attrTextEarly(el).some((a) => closeLabel.test(a));
  // 右サイドパネル（aside/complementary/dialog、または右端に張り付いた
  // 縦長のパネル状コンテナ）の中かどうか。招待ボタンはヘッダー側にあり、
  // その祖先は画面幅いっぱいか左寄りなので、ここには当たらない。
  const isInSidePanel = (el) => {
    if (el.closest('aside, [role="complementary"], [role="dialog"], [aria-modal="true"]')) return true;
    let node = el.parentElement;
    while (node && node !== document.body) {
      const r = node.getBoundingClientRect();
      if (r.right >= window.innerWidth - 8 && r.left > window.innerWidth * 0.4
          && r.width >= 220 && r.width <= 760 && r.height > window.innerHeight * 0.55) return true;
      node = node.parentElement;
    }
    return false;
  };
  const marked = document.querySelectorAll('[data-muse-display-hidden="1"]');
  if (!hide) {
    marked.forEach((el) => {
      el.style.display = el.getAttribute('data-muse-display-prev-display') || '';
      el.removeAttribute('data-muse-display-hidden');
      el.removeAttribute('data-muse-display-prev-display');
      el.removeAttribute('data-muse-display-invite-icon');
      el.removeAttribute('data-muse-display-top-chat');
    });
    return 0;
  }
  // 以前の版で隠した左サイドパネルの「チャット」だけ表示に戻す。
  // 上部の「チャット」（top-chatマーク付き）と招待は隠したままにする。
  marked.forEach((el) => {
    if (el.getAttribute('data-muse-display-invite-icon') === '1') {
      // 右サイドパネルの閉じるボタンを招待と誤認して隠していたら戻す
      if (isCloseLike(el) || isInSidePanel(el)) {
        el.style.display = el.getAttribute('data-muse-display-prev-display') || '';
        el.removeAttribute('data-muse-display-hidden');
        el.removeAttribute('data-muse-display-prev-display');
        el.removeAttribute('data-muse-display-invite-icon');
      }
      return;
    }
    // 上部「チャット」も毎回いったん戻して再判定する。サイドパネルを
    // 開いたときに、パネル側の「チャット」アイコンが隠れたままに
    // ならないようにするため（同じ実行内で隠し直すのでちらつかない）。
    el.style.display = el.getAttribute('data-muse-display-prev-display') || '';
    el.removeAttribute('data-muse-display-hidden');
    el.removeAttribute('data-muse-display-prev-display');
    el.removeAttribute('data-muse-display-top-chat');
  });
  // 「招待」は右上のアイコンのみ（文字・aria-labelなし）のことがある。
  // 表示文字／属性で判定するのに加え、右上ヘッダーのアイコンのみのボタンも対象にする。
  const inviteText = /^(招待(する|を送る|を送信)?|友達を招待|メンバーを招待|Invite( people| friends| members)?|Send invite)$/i;
  const inviteAttr = /招待|invite/i;
  // 必要な要素は消さない
  const keepText = /閉じる|close|dismiss|新しいチャット|新規|検索|search|ライブラリ|library|設定|settings|メニュー|menu|サイドバー|sidebar|戻る|back|ホーム|home|プロフィール|profile|アカウント|account|送信|send|添付|attach|音声|voice|停止|stop|通知|notification|ヘルプ|help|共有|share|その他|more|オプション|option/i;
  const norm = (v) => (v || '').replace(/\s+/g, ' ').trim();
  const attrText = (el) => [
    el.getAttribute && el.getAttribute('aria-label'),
    el.getAttribute && el.getAttribute('title'),
    el.getAttribute && el.getAttribute('data-tooltip'),
    el.getAttribute && el.getAttribute('data-title'),
    el.getAttribute && el.getAttribute('aria-description'),
    el.getAttribute && el.getAttribute('data-testid'),
    el.getAttribute && el.getAttribute('id'),
    el.getAttribute && el.getAttribute('href'),
  ].map(norm).filter(Boolean);
  const matchKind = (el) => {
    const text = norm(el.textContent);
    if (inviteText.test(text)) return 'invite';
    for (const a of attrText(el)) {
      if (inviteAttr.test(a)) return 'invite';
    }
    const inner = el.querySelectorAll ? el.querySelectorAll('svg title, svg[aria-label], [aria-label], [title]') : [];
    for (const n of inner) {
      const t = norm(n.textContent);
      if (inviteText.test(t)) return 'invite';
      for (const a of attrText(n)) {
        if (inviteAttr.test(a)) return 'invite';
        }
    }
    return null;
  };
  const isKeep = (el) => {
    if (keepText.test(norm(el.textContent))) return true;
    return attrText(el).some((a) => keepText.test(a));
  };
  let count = 0;
  const hideEl = (target) => {
    if (!target || target.getAttribute('data-muse-display-hidden') === '1') return;
    target.setAttribute('data-muse-display-prev-display', target.style.display || '');
    target.setAttribute('data-muse-display-hidden', '1');
    target.style.display = 'none';
    count += 1;
  };
  const els = document.querySelectorAll(
    'button, a, [role="button"], [role="tab"], h1, h2, h3, span, div, [aria-label], [title]'
  );
  for (const el of els) {
    const kind = matchKind(el);
    if (!kind || isKeep(el)) continue;
    if (isCloseLike(el) || isInSidePanel(el)) continue; // 右パネルの閉じる等は隠さない
    const rect = el.getBoundingClientRect();
    // 招待は右上を含む上部全体で判定する
    const inTop = rect.width > 0 && rect.height > 0 && rect.top <= 220 && rect.bottom >= 0;
    if (!inTop) continue;
    const target = el.closest('button, a, [role="button"], [role="tab"]') || el;
    const tRect = target.getBoundingClientRect();
    if (tRect.top > 240 || tRect.width > 360 || tRect.height > 96) continue;
    const tText = norm(target.textContent);
    if (tText.length > 24) continue;
    const isControl = target.matches('button, a, [role="button"], [role="tab"]');
    if (!isControl && target.querySelectorAll('button, a, [role="button"], [role="tab"]').length > 1) continue;
    hideEl(target);
    // 招待を文字・属性で見つけて隠せたら、下のアイコン推定では隠さない
    if (kind === 'invite') target.setAttribute('data-muse-display-invite-icon', '1');
  }
  // 上部（ヘッダー）の「チャット」だけ隠す。左サイドパネルの「チャット」
  // アイコンは表示したままにする。上部はアイコンのみ（文字なし、aria-label
  // 等だけ）のことがあり、サイドバー折りたたみ時は左寄りに来るため、
  // 文字完全一致・ボタン要素・左260px以上に絞ると当たらない（v0.3.40で
  // 消えなかった）。ラベルは文字／aria-label／title等で判定し、要素種別も
  // 広げる。サイドパネル側は aside/nav の中か、左寄りでヘッダー行より
  // 下（検索の下の行）にあるものとして残す。
  const chatLabel = /^(チャット|Chat)$/i;
  // 開いている左サイドパネルの右端。パネル内の「チャット」は隠さない。
  let sidePanelRight = 0;
  document.querySelectorAll('aside, nav, [role="navigation"], [role="complementary"]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.left < 60 && r.width >= 180 && r.width <= 520 && r.height > window.innerHeight * 0.5) {
      sidePanelRight = Math.max(sidePanelRight, r.right);
    }
  });
  document.querySelectorAll(
    'button, a, [role="button"], [role="tab"], [role="menuitem"], div, span, h1, h2'
  ).forEach((el) => {
    const labels = [norm(el.textContent), ...attrText(el)];
    if (!labels.some((t) => chatLabel.test(t))) return;
    if (el.closest('aside, nav, [role="navigation"], [role="complementary"]')) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    if (sidePanelRight && rect.left < sidePanelRight) return; // サイドパネル内は残す
    if (rect.top > 110) return; // 上部ヘッダーだけ
    if (rect.width > 220 || rect.height > 72) return;
    if (rect.left < 320 && rect.top > 40) return; // 左サイドパネルの行は残す
    const target = el.closest('button, a, [role="button"], [role="tab"]') || el;
    if (target.getAttribute('data-muse-display-hidden') === '1') {
      target.setAttribute('data-muse-display-top-chat', '1');
      return;
    }
    const tRect = target.getBoundingClientRect();
    if (tRect.width > 260 || tRect.height > 80 || tRect.top > 120) return;
    if (norm(target.textContent).length > 24) return;
    if (!target.matches('button, a, [role="button"], [role="tab"]')
        && target.querySelectorAll('button, a, [role="button"], [role="tab"]').length > 1) return;
    hideEl(target);
    target.setAttribute('data-muse-display-top-chat', '1');
  });
  // 右上ヘッダーのアイコンのみのボタン＝招待アイコンとして隠す。
  // 属性が何も無くても効くよう、右上端に最も近いSVGアイコンのみの
  // ボタン1つだけを対象にする。アバター画像（img）や必要なボタンは除外する。
  // 既にこの方法で1つ隠していれば、次に右端になったボタンを続けて隠さない
  // （隠したボタンは幅0になって候補から外れるため、毎回1つずつ消えてしまう）。
  if (!document.querySelector('[data-muse-display-invite-icon="1"]')) {
    const candidates = [];
    document.querySelectorAll('button, a, [role="button"], [role="tab"]').forEach((el) => {
      if (el.getAttribute('data-muse-display-hidden') === '1') return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      if (rect.top > 88 || rect.bottom < 0) return;
      if (rect.right < window.innerWidth - 260) return;
      if (rect.width > 64 || rect.height > 64) return;
      if (norm(el.textContent).length > 2) return; // アイコンのみ
      if (!el.querySelector('svg') || el.querySelector('img')) return;
      if (isKeep(el)) return;
      // 右サイドパネル内のボタン（閉じる等）は招待ではない。
      // パネルを開くと招待がDOMから消えてこの推定が走るため、ここが本丸。
      if (isCloseLike(el) || isInSidePanel(el)) return;
      candidates.push({ el, rect });
    });
    candidates.sort((a, b) => (b.rect.right - a.rect.right) || (a.rect.top - b.rect.top));
    if (candidates.length) {
      hideEl(candidates[0].el);
      candidates[0].el.setAttribute('data-muse-display-invite-icon', '1');
    }
  }
  return count;
})()`;
let hideChatInviteBusy = false;
async function applyHideChatInvite() {
  if (hideChatInviteBusy) return;
  hideChatInviteBusy = true;
  try {
    const hide = localStorage.getItem('museDisplayHideChatInvite') !== '0';
    await withDetectTimeout(chatWebview.executeJavaScript(HIDE_CHAT_INVITE_SCRIPT(hide), true), 3000);
  } catch {
    // WebView準備前などは次回の定期適用で効く
  } finally {
    hideChatInviteBusy = false;
  }
}

// ---- 作業状態の状況通知（status.json → Windows通知） ----
// 左上の状況表示は廃止。状態やメッセージが変わったら、顔アイコン付きの
// Windows通知（トースト）で知らせる。起動直後の既存状態では鳴らさない。
let fileStatus = null; // status.json の内容
// アイコンだけのモード（ミューズ君の絵＋状況説明）。モードの保存と
// ウィンドウの縮小・復元はメインプロセス側。ここでは表示だけ切り替える。
let iconMode = false;
// 打鍵動画は手元用ファイル（公開版には無い）。読めなければアイコン画像に戻す
let iconModeVideoOk = true;
function showIconModeFallback() {
  iconModeVideoOk = false;
  iconModeVideoEl.hidden = true;
  iconModeImageEl.hidden = false;
}
iconModeVideoEl.addEventListener('error', showIconModeFallback, true);
function renderIconMode() {
  iconModeEl.hidden = !iconMode;
  if (iconModeVideoOk) {
    if (iconMode) iconModeVideoEl.play().catch(() => {});
    else iconModeVideoEl.pause();
  }
  document.body.classList.toggle('icon-mode', iconMode);
  iconModeBtn.classList.toggle('active', iconMode);
  iconModeBtn.setAttribute('aria-pressed', String(iconMode));
}
async function setIconMode(enabled) {
  try {
    iconMode = Boolean(await window.museDisplay.setIconMode(enabled));
  } catch {
    iconMode = Boolean(enabled);
  }
  renderIconMode();
  if (iconMode) refreshStatus();
}
iconModeBtn.addEventListener('click', () => setIconMode(true));
iconModeExitBtn.addEventListener('click', () => setIconMode(false));
iconModeEl.addEventListener('dblclick', (event) => {
  if (event.target !== iconModeExitBtn) setIconMode(false);
});
function renderIconModeStatus(state, message) {
  // 承認待ちを検知している間は、status.json よりそちらを優先して出す
  const shownState = approvalPending ? 'waiting_approval' : state;
  iconModeEl.dataset.state = shownState; // 動きの速さ・揺れをCSS側で切り替える
  iconModeStateEl.textContent = LABELS[shownState] || LABELS.idle;
  iconModeMessageEl.textContent = message || '';
}
let approvalPending = false; // 承認コンソール側で検知した承認待ち
let statusBaselineDone = false;
let lastStatusSignature = '';

async function refreshStatus() {
  try {
    fileStatus = await window.museDisplay.getStatus();
  } catch {
    return; // 状態取得失敗で壊さない
  }
  if (!fileStatus) {
    renderIconModeStatus('idle', '');
    return;
  }
  const state = LABELS[fileStatus.state] ? fileStatus.state : 'idle';
  const message = fileStatus.message || '';
  renderIconModeStatus(state, message);
  const signature = state + '|' + message;
  if (!statusBaselineDone) {
    statusBaselineDone = true;
    lastStatusSignature = signature;
    return;
  }
  if (signature === lastStatusSignature) return;
  lastStatusSignature = signature;
  // 承認待ちは承認通知（音＋トースト＋承認ウィンドウ表示）で知らせるので重ねない。
  // 状況通知は作業完了（done）だけ。最前面かどうかはメインプロセス側で
  // 判定し、最前面のときは出さない（ユーザー指示 2026-12-15）。
  if (state !== 'done') return;
  if (window.museDisplay.notifyStatus) {
    window.museDisplay
      .notifyStatus({
        title: 'Muse ' + LABELS[state],
        body: message,
        state,
        updatedAt: fileStatus.updatedAt || '',
      })
      .catch(() => {});
  }
}

// ---- 承認リクエスト検知 ----
// ペアリング済みセッションを持つ WebView の DOM を監視する。
// 「許可／承認」と「拒否」のボタンが同時に見えたら承認待ちと判定する。
// agentトークンは使わない（承認コンソールは Authorization を拒否する設計）。
const DETECT_SCRIPT = `(() => {
  // 許可／拒否ボタンのクリックを記録する（フロート側の自動クローズ判定用）。
  // ページ遷移でリスナーが消えても、次の監視で張り直す。
  if (!window.__museDisplayApprovalClickHook) {
    window.__museDisplayApprovalClickHook = true;
    document.addEventListener('click', (event) => {
      const btn = event.target && event.target.closest ? event.target.closest('button') : null;
      if (btn && /(許可|承認|拒否|allow|approve|deny|reject)/i.test(btn.textContent || '')) {
        window.__museDisplayApprovalClickedAt = Date.now();
      }
    }, true);
  }
  const clickedAt = window.__museDisplayApprovalClickedAt || 0;
  // offsetParent は position:fixed の要素や祖先の都合で null になるため
  // 使わない。矩形と計算済みスタイルで「出ている」かを判定する。
  // 無効化された許可ボタン（PIN入力前など）も承認待ちの証拠として数える。
  const shown = (el) => {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };
  const btns = [...document.querySelectorAll('button')].filter(shown);
  const allowBtns = btns.filter((b) => /(許可|承認|allow|approve)/i.test(b.textContent || '') &&
    !/(しない|拒否|deny|reject)/i.test(b.textContent || ''));
  const denyBtns = btns.filter((b) => /(拒否|許可しない|承認しない|deny|reject)/i.test(b.textContent || ''));
  const allow = allowBtns[0];
  const pin = [...document.querySelectorAll('input')].find(
    (i) => shown(i) &&
      (i.type === 'password' || i.autocomplete === 'one-time-code' ||
       i.inputMode === 'numeric' || /pin|passcode|パスコード/i.test(
         (i.name || '') + ' ' + (i.id || '') + ' ' + (i.placeholder || '') +
         ' ' + (i.getAttribute('aria-label') || '')))
  );
  // 承認待ちカードは #pending-list に並ぶ（MuseLinkの事実）。
  // ボタン判定が外れても、カードがあれば承認待ちとして扱う。
  const pendingList = document.querySelector('#pending-list');
  // #pending-list には承認待ちが無いときの空状態メッセージ
  // （「承認待ちはありません」等）も子要素として入る。それをカードと
  // 数えると承認が無くても常時 pending になり、右上の承認バッジが
  // 点滅し続ける。許可／拒否ボタンかPIN欄を持つ子だけをカードとする。
  const pendingCards = pendingList
    ? [...pendingList.children].filter((el) => {
        const text = (el.innerText || '').trim();
        if (!text) return false;
        if (/(承認待ち|リクエスト|pending|request)[^。]*?(ありません|なし|none|no )|no (pending|requests)/i.test(text) &&
            !el.querySelector('button, [role="button"], input')) return false;
        return Boolean(el.querySelector('button, [role="button"], input'));
      })
    : [];
  const diag = {
    path: location.pathname,
    ready: document.readyState,
    hidden: document.hidden,
    btns: btns.length,
    allow: allowBtns.length,
    deny: denyBtns.length,
    pin: pin ? 1 : 0,
    cards: pendingCards.length,
    bodyLen: (document.body && document.body.innerText || '').length,
    // 承認コンソールが裏で通信しているか（ポーリング先のパスだけ）
    resources: performance.getEntriesByType('resource').slice(-6)
      .map((r) => { try { return new URL(r.name).pathname; } catch { return '?'; } }).join(','),
  };
  if (!allow || !denyBtns.length) {
    if (pin) {
      return { pending: true, summary: '承認コンソールのパスコード入力が必要です', clickedAt, diag };
    }
    if (pendingCards.length) {
      const summary = (pendingCards[0].innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 300);
      return { pending: true, summary: summary || '承認待ち', clickedAt, diag };
    }
    return { pending: false, summary: '', clickedAt, diag };
  }
  let el = allow;
  let summary = '';
  for (let i = 0; i < 7 && el; i++) {
    el = el.parentElement;
    if (!el) break;
    const t = (el.innerText || '').trim().replace(/\\s+/g, ' ');
    if (t.length > 40 && t.length < 700) { summary = t; break; }
    if (t.length >= 700) break;
  }
  if (!summary && pendingCards.length) {
    summary = (pendingCards[0].innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 300);
  }
  return { pending: true, summary: summary.slice(0, 300), clickedAt, diag };
})()`;

let lastSignature = '';
let lastNotifiedAt = 0;
let approvalAbsentSince = 0;
let approvalAbsentScans = 0; // 一瞬の「無し」でバッジ・ピルを消さないための連続回数
const RENOTIFY_MS = 60 * 1000; // 同じ承認が残っていたら1分ごとに再通知（有効期限3分）
// 承認コンソールは状態更新のたびにカードを作り直すため、検知が一瞬だけ
// 「無し」に振れたり、要約文（署名）が少し変わったりすることがある。
// そのたびに音＋トーストを出すと通知が連続するので、一時的な不在では
// 通知済み記録を消さず、署名が変わっても短時間は再通知しない。
const APPROVAL_ABSENT_CLEAR_MS = 5000;
const APPROVAL_NOTIFY_MIN_INTERVAL_MS = 30000;

// ---- チャット入力欄の位置（承認ピルをその上に出すため） ----
// 画面下部の一番下にある入力欄を探し、ウィンドウ下端からの距離・横位置・幅を
// メインプロセスへ渡す。ウィンドウの高さが変わっても入力欄は下端に付いて
// 動くので、上端の座標ではなく下端からの距離で渡す。
const CHAT_INPUT_RECT_SCRIPT = `(() => {
  const els = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')]
    .filter((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 80 || rect.height < 16) return false;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') return false;
      return !el.closest('header, nav, aside, [role="navigation"], [role="banner"]');
    })
    .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  if (!els.length) return null;
  // 入力欄の枠（送信ボタン等を含む外側の箱）があれば、その上端を使う
  let box = els[0];
  for (let i = 0, node = els[0].parentElement; i < 4 && node; i += 1, node = node.parentElement) {
    const r = node.getBoundingClientRect();
    if (r.height > 220 || r.width > window.innerWidth * 0.98) break;
    box = node;
  }
  const r = box.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, innerWidth: window.innerWidth, innerHeight: window.innerHeight };
})()`;
let lastChatInputLayoutKey = '';
async function reportChatInputLayout() {
  if (!window.museDisplay.setChatInputLayout) return;
  let rect = null;
  try {
    rect = await withDetectTimeout(chatWebview.executeJavaScript(CHAT_INPUT_RECT_SCRIPT, true), 3000);
  } catch {
    rect = null;
  }
  let layout = null;
  if (rect && rect.innerWidth > 0 && rect.innerHeight > 0) {
    // ゲスト側のCSSピクセルを、ホスト側（ウィンドウ）の大きさに合わせる（ズーム分）
    const zoomX = chatWebview.clientWidth / rect.innerWidth;
    const zoomY = chatWebview.clientHeight / rect.innerHeight;
    if (Number.isFinite(zoomX) && Number.isFinite(zoomY) && zoomX > 0 && zoomY > 0) {
      layout = {
        bottomGap: Math.round(chatWebview.clientHeight - rect.top * zoomY),
        centerRatio: (rect.left + rect.width / 2) / rect.innerWidth,
        width: Math.round(rect.width * zoomX),
      };
    }
  }
  const key = JSON.stringify(layout);
  if (key === lastChatInputLayoutKey) return;
  lastChatInputLayoutKey = key;
  try { await window.museDisplay.setChatInputLayout(layout); } catch { /* 位置が分からなくても既定位置に出る */ }
}

// executeJavaScript が返ってこないと検知が止まったままになるため、
// 時間切れで次回に回す（承認ピルが出なくなる原因の一つ）。
function withDetectTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('detect timeout')), ms);
  });
  // 時間切れ後に元の Promise が失敗しても未処理の拒否にしない
  Promise.resolve(promise).catch(() => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let detectApprovalBusy = false;
let lastApprovalDiagAt = 0;
let lastApprovalDiagKey = '';
let lastDetectOkAt = Date.now();
let lastApprovalReloadAt = 0;
function approvalDiagSend(event, data) {
  if (window.museDisplay.approvalDiag) {
    window.museDisplay.approvalDiag(event, data || {}).catch(() => {});
  }
}
async function detectApproval() {
  if (detectApprovalBusy) return;
  detectApprovalBusy = true;
  try { await detectApprovalInner(); } finally { detectApprovalBusy = false; }
}
async function detectApprovalInner() {
  let result = null;
  try {
    result = await withDetectTimeout(webview.executeJavaScript(DETECT_SCRIPT, true), 3000);
  } catch (err) {
    // 検知が失敗し続けたら、非表示WebViewを読み込み直して回復させる。
    // 失敗したまま放置するとピルが一切出なくなる。
    const now = Date.now();
    if (now - lastApprovalDiagAt >= 15000) {
      lastApprovalDiagAt = now;
      approvalDiagSend('detect-error', { error: String(err && err.message || err).slice(0, 80) });
    }
    if (now - lastDetectOkAt >= 20000 && now - lastApprovalReloadAt >= 20000) {
      lastApprovalReloadAt = now;
      approvalDiagSend('detect-reload', { staleMs: now - lastDetectOkAt });
      try { webview.reload(); } catch { /* 準備前は次回 */ }
    }
    return;
  }
  lastDetectOkAt = Date.now();
  // 診断ログ：状態が変わったときと15秒ごとの生存確認だけ残す
  {
    const diag = (result && result.diag) || {};
    const key = [Boolean(result && result.pending), diag.path, diag.btns, diag.allow,
      diag.deny, diag.pin, diag.cards, diag.hidden].join('|');
    const now = Date.now();
    if (key !== lastApprovalDiagKey || now - lastApprovalDiagAt >= 15000) {
      lastApprovalDiagKey = key;
      lastApprovalDiagAt = now;
      approvalDiagSend('detect', { pending: Boolean(result && result.pending), ...diag });
    }
  }
  const pending = Boolean(result && result.pending);
  if (pending) {
    approvalAbsentScans = 0;
  } else if (approvalPending) {
    // カード再描画中の一瞬の「無し」でバッジを消したり、承認コンソールを
    // reload してPIN入力等を消したりしない。2回連続で無ければ確定する。
    approvalAbsentScans += 1;
    if (approvalAbsentScans < 2) return;
  }
  approvalPending = pending;
  approvalBadge.hidden = !pending;
  renderIconModeStatus(
    fileStatus && LABELS[fileStatus.state] ? fileStatus.state : 'idle',
    (fileStatus && fileStatus.message) || ''
  );
  if (!pending) {
    // 遷移時だけでなく毎回知らせる。メインプロセス側の抑止や
    // 定期出し直しが、見逃した遷移で残ったままにならないようにする。
    window.museDisplay.setApprovalPending(false).catch(() => {});
    // カード再描画中の一時的な「無し」で通知済み記録を消すと、直後に
    // 同じ承認を新規として音＋トーストで知らせ直してしまう。不在が
    // 続いたときだけ記録を消す。
    // 承認コンソール側の更新が止まっていると、承認待ちがDOMに
    // 出てこない。待ちが無い間は定期的に読み込み直して最新化する
    // （待ちの間はPIN入力等を消さないよう読み込み直さない）。
    // 承認コンソールは非表示WebViewの中で自力更新しない場合がある
    // （診断ログで、承認中もカード0件のままだった）。待ちが無い間は
    // 短い間隔で読み込み直し、数秒以内にカードを拾えるようにする。
    let approvalLoading = false;
    try { approvalLoading = webview.isLoading(); } catch { approvalLoading = false; }
    if (!approvalLoading && Date.now() - lastApprovalReloadAt >= 4000) {
      lastApprovalReloadAt = Date.now();
      try { webview.reload(); } catch { /* 準備前は次回 */ }
    }
    if (!approvalAbsentSince) approvalAbsentSince = Date.now();
    if (Date.now() - approvalAbsentSince >= APPROVAL_ABSENT_CLEAR_MS) {
      lastSignature = '';
      lastNotifiedAt = 0;
    }
    return;
  }
  approvalAbsentSince = 0;
  // カウントダウンの数字で署名が変わらないよう数字を除いて比較する
  const cardCount = result.diag && Number(result.diag.cards) ? Number(result.diag.cards) : 0;
  const signature = (result.summary || 'approval').replace(/\d+/g, '#') + '|cards:' + cardCount;
  // 承認が連続すると「待ち→無し」の遷移を2秒間隔の監視が見逃し、
  // ピルが閉じたまま再表示されなくなる。遷移時だけでなく、承認待ちの
  // 間は毎回メインプロセスへ知らせ、ピルが消えていたら出し直させる
  // （手動で閉じた同じ承認はメインプロセス側で抑止する）。
  // 先に承認待ちを知らせてピルを出す。入力欄の位置取得を待つと、
  // チャット側が重いときにピルの表示まで遅れるため、位置は後から渡す
  // （届いた時点でメインプロセスが表示中のピルを動かす）。
  window.museDisplay.setApprovalPending(true, signature).catch(() => {});
  reportChatInputLayout().catch(() => {});
  const now = Date.now();
  const signatureChanged = signature !== lastSignature;
  const renotifyDue = now - lastNotifiedAt >= RENOTIFY_MS;
  if (signatureChanged || renotifyDue) {
    // 署名の揺れや承認の連続で音＋トーストが連打にならないよう、
    // 前回の通知から短時間はピル表示だけにして再通知しない。
    // このとき lastSignature を進めないことで、間隔が過ぎてもまだ
    // 承認待ちなら次回スキャンで通知される（2件目が無音で消えない）。
    if (lastNotifiedAt && now - lastNotifiedAt < APPROVAL_NOTIFY_MIN_INTERVAL_MS) return;
    lastSignature = signature;
    lastNotifiedAt = now;
    playApprovalSound();
    // トーストは一番短い「コマンド承認が必要です」だけ。API監視が正常な
    // 間はメインプロセス側でこちらを抑え、API監視側の1件だけにする。
    window.museDisplay.notifyApproval({ source: 'dom', dedupeSuffix: signature }).catch(() => {});
  }
}

// ---- チャットの選択肢・確認検知 ----
// muse.ai の DOM を監視し、選択肢ボタン（点線枠や縦並びのボタン群）や
// 確認ボタン（許可／拒否、はい／いいえ等）が新しく現れたら音とトーストで知らせる。
// 初回スキャンで既に表示されていたものは基準として記録するだけで鳴らさない
// （起動・再起動のたびに過去の選択肢で鳴らないようにするため）。
const CHAT_DETECT_SCRIPT = `(() => {
  const norm = (t) => (t || '').trim().replace(/\\s+/g, ' ');
  const EXCLUDE_TEXTS = new Set([
    '送信', '停止', '添付', '音声入力', '新しいチャット', '設定', 'ライブラリ',
    'コピー', '再生成', '編集', '削除', '共有', 'Send', 'Stop', 'Attach',
    'New chat', 'Settings', 'Library', 'Copy', 'Regenerate', 'Edit', 'Delete', 'Share',
  ]);
  const CONFIRM_RE = /^(許可|承認|拒否|はい|いいえ|実行する|実行しない|キャンセル|OK|Yes|No|Allow|Approve|Deny|Reject|Cancel)$/i;
  const candidates = [];
  for (const el of document.querySelectorAll('button, [role="button"], [role="radio"], [role="option"]')) {
    const text = norm(el.innerText || el.textContent);
    if (!text || text.length > 100 || EXCLUDE_TEXTS.has(text)) continue;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    if (el.closest('header, nav, aside, footer, [role="navigation"], [role="banner"]')) continue;
    const form = el.closest('form');
    if (form && form.querySelector('textarea, [contenteditable="true"]')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 16) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const dotted = /(dotted|dashed)/.test(
      [style.borderTopStyle, style.borderRightStyle, style.borderBottomStyle, style.borderLeftStyle].join(' ')
    );
    candidates.push({ el, text, rect, dotted, confirm: CONFIRM_RE.test(text) });
  }
  // 近い祖先を共有する候補同士を1つの選択肢グループとしてまとめる
  const groups = new Map();
  for (const c of candidates) {
    let container = c.el.parentElement;
    for (let i = 0; i < 4 && container; i++) {
      const inside = candidates.filter((o) => container.contains(o.el));
      if (inside.length >= 2) break;
      container = container.parentElement;
    }
    const key = container || c.el;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const prompts = [];
  for (const [container, items] of groups) {
    const stacked =
      items.length >= 2 &&
      items.every((c) => c.rect.width >= 180) &&
      Math.max(...items.map((c) => c.rect.left)) - Math.min(...items.map((c) => c.rect.left)) <= 12 &&
      new Set(items.map((c) => Math.round(c.rect.top))).size >= 2;
    const isPrompt =
      items.some((c) => c.dotted) ||
      items.filter((c) => c.confirm).length >= 2 ||
      stacked;
    if (!isPrompt) continue;
    let context = '';
    let el = container;
    for (let i = 0; i < 5 && el; i++) {
      el = el.parentElement;
      if (!el) break;
      const t = norm(el.innerText || '');
      if (t.length > 60 && t.length < 900) { context = t; break; }
      if (t.length >= 900) break;
    }
    const labels = items.map((c) => c.text).join(' / ');
    prompts.push({
      signature: (labels + '|' + context).replace(/\\d+/g, '#').slice(0, 400),
      summary: labels,
    });
  }
  const ready = Boolean(document.querySelector('textarea, [contenteditable="true"]'));
  return { prompts, ready, url: location.href };
})()`;

let chatPromptBaselineDone = false;
let chatPromptBaselineKey = '';
let chatPromptBaselineScans = 0;
let chatPromptLastUrl = '';
let knownChatPrompts = new Map(); // signature -> 最後に見えた時刻
const CHAT_PROMPT_SUPPRESS_MS = 10 * 60 * 1000; // 同じ選択肢の再表示では鳴らさない

let detectChatPromptBusy = false;
let lastChatPromptNotifiedAt = 0;
const CHAT_PROMPT_NOTIFY_MIN_INTERVAL_MS = 15000; // 署名の揺れで通知が連続しないようにする
async function detectChatPrompt() {
  if (detectChatPromptBusy) return;
  detectChatPromptBusy = true;
  try { await detectChatPromptInner(); } finally { detectChatPromptBusy = false; }
}
async function detectChatPromptInner() {
  let result = null;
  try {
    result = await withDetectTimeout(chatWebview.executeJavaScript(CHAT_DETECT_SCRIPT, true), 3000);
  } catch {
    return; // ページ遷移中などは次回に回す
  }
  const prompts = Array.isArray(result) ? result : result && result.prompts;
  if (!Array.isArray(prompts)) return;
  const now = Date.now();
  // チャット切替・ログイン後の履歴にある過去の選択肢で鳴らさないよう、
  // URLが変わったら基準化し直す。
  const url = result && typeof result.url === 'string' ? result.url : '';
  if (url && url !== chatPromptLastUrl) {
    chatPromptLastUrl = url;
    chatPromptBaselineDone = false;
    chatPromptBaselineKey = '';
    chatPromptBaselineScans = 0;
  }
  // 読み込み途中の空画面を基準にすると、履歴の選択肢で鳴ってしまう。
  // 入力欄が出て、同じ選択肢の組が2回続けて見えてから基準にする。
  if (!chatPromptBaselineDone && result && !result.ready) return;
  if (!chatPromptBaselineDone) {
    const key = prompts.map((p) => p.signature).join('\n');
    if (key === chatPromptBaselineKey) chatPromptBaselineScans += 1;
    else { chatPromptBaselineKey = key; chatPromptBaselineScans = 1; }
    if (chatPromptBaselineScans < 2) return;
    chatPromptBaselineDone = true;
    for (const p of prompts) knownChatPrompts.set(p.signature, now);
    return;
  }
  for (const p of prompts) {
    const lastSeen = knownChatPrompts.get(p.signature);
    if (lastSeen && now - lastSeen <= CHAT_PROMPT_SUPPRESS_MS) {
      knownChatPrompts.set(p.signature, now);
      continue;
    }
    // 最小間隔で抑制した選択肢は既知化しない。間隔が過ぎてもまだ
    // 見えていれば次回スキャンで通知される（2件目が永久に消えない）。
    if (lastChatPromptNotifiedAt && now - lastChatPromptNotifiedAt < CHAT_PROMPT_NOTIFY_MIN_INTERVAL_MS) continue;
    knownChatPrompts.set(p.signature, now);
    lastChatPromptNotifiedAt = now;
    // 通知は「コマンド承認が必要です」だけ出すため、チャットの選択肢・
    // 確認では音もトーストも出さない（ユーザー指示 2026-12-15）。
  }
  // 古い記録を掃除する
  for (const [signature, lastSeen] of knownChatPrompts) {
    if (now - lastSeen > CHAT_PROMPT_SUPPRESS_MS) knownChatPrompts.delete(signature);
  }
}

// トーストのクリックでメインウィンドウが前面に出る（メインプロセス側で処理）


// ---- Museの返信の読み上げ ----
// チャットDOMからアシスタント側の本文ブロックだけを集め、
// 前回スナップショットとの差分（新しく増えた分）が安定したら読み上げる。
// 起動直後の既存返信・チャット切替時の履歴は基準化して読まない。
const SPEECH_ENGINES = [
  ['edge-tts', 'Microsoft Edge TTS（無料）', 'https://speech.platform.bing.com', 'ja-JP-NanamiNeural'],
  ['google-tts', 'Google TTS（無料）', 'https://translate.googleapis.com', 'ja'],
  ['voicevox', 'VOICEVOX', 'http://127.0.0.1:50021', '0'],
  ['voicevox-nemo', 'VOICEVOX Nemo', 'http://127.0.0.1:50121', '0'],
  ['aivisspeech', 'AivisSpeech', 'http://127.0.0.1:10101', '0'],
  ['sharevox', 'SHAREVOX', 'http://127.0.0.1:50025', '0'],
  ['coeiroink', 'COEIROINK (v2)', 'http://127.0.0.1:50032', ''],
  ['style-bert-vits2', 'Style-Bert-VITS2', 'http://127.0.0.1:5000', '0::0::Neutral'],
  ['voiceger', 'Voiceger', 'http://127.0.0.1:9880', 'gpt::ja'],
  ['kokoro', 'Kokoro TTS', 'http://127.0.0.1:8880/v1', 'jf_alpha'],
  ['openai-tts', 'OpenAI TTS（有料）', 'https://api.openai.com/v1', 'tts-1::nova'],
];
const speechToggleBtn = document.getElementById('btn-speech-toggle');
const speechStopBtn = document.getElementById('btn-speech-stop');

let speechAudio = null;
let speechAudioUrl = null;
let speechAudioResolve = null;
let speechQueue = [];
let speechPlaying = false;
let speechGeneration = 0;
let speechConsecutiveFailures = 0;
let speechEnabled = localStorage.getItem('museDisplaySpeechEnabled') !== '0'; // 既定オン
let speechStartupCycleActive = false;
let speechStartupCycleTimer = null;
// 起動直後の履歴を読み上げないための抑制。基準化が終わるまで続け、
// 基準化できない場合でもこの上限で自動復帰する。
const SPEECH_STARTUP_SUPPRESS_MAX_MS = 20 * 1000;
function finishSpeechStartupCycle() {
  if (!speechStartupCycleActive) return;
  speechStartupCycleActive = false;
  if (speechStartupCycleTimer) clearTimeout(speechStartupCycleTimer);
  speechStartupCycleTimer = null;
  speechEnabled = localStorage.getItem('museDisplaySpeechEnabled') !== '0';
  renderSpeechToggle();
}
let speechEngine = localStorage.getItem('museDisplaySpeechEngine') || 'edge-tts';
if (!SPEECH_ENGINES.some(([id]) => id === speechEngine)) speechEngine = 'edge-tts';
let speechVolume = 80;
let speechRatePercent = 100; // 読み上げ速度（%）。再生速度で反映する
function loadSpeechSettings() {
  speechEnabled = localStorage.getItem('museDisplaySpeechEnabled') !== '0';
  speechEngine = localStorage.getItem('museDisplaySpeechEngine') || 'edge-tts';
  if (!SPEECH_ENGINES.some(([id]) => id === speechEngine)) speechEngine = 'edge-tts';
  const vRaw = localStorage.getItem('museDisplaySpeechVolume');
  const v = vRaw === null || vRaw === '' ? NaN : Number(vRaw);
  speechVolume = Number.isFinite(v) && v >= 0 && v <= 100 ? v : 80;
  const r = Number(localStorage.getItem('museDisplaySpeechRate'));
  speechRatePercent = Number.isFinite(r) && r >= 50 && r <= 200 ? r : 100;
  speechVoicesByEngine = speechStore('museDisplaySpeechVoices');
  speechBaseUrlsByEngine = speechStore('museDisplaySpeechBaseUrls');
  if (speechAudio) {
    speechAudio.volume = speechVolume / 100;
    speechAudio.playbackRate = speechRatePercent / 100;
  }
}
function speechStore(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
let speechVoicesByEngine = speechStore('museDisplaySpeechVoices');
let speechBaseUrlsByEngine = speechStore('museDisplaySpeechBaseUrls');
function speechEngineInfo() {
  return SPEECH_ENGINES.find(([id]) => id === speechEngine) || SPEECH_ENGINES[0];
}
function speechBaseUrl() {
  return speechBaseUrlsByEngine[speechEngine] || speechEngineInfo()[2];
}
function speechVoiceId() {
  return speechVoicesByEngine[speechEngine] || speechEngineInfo()[3];
}
let lastSpeechStatusText = '';
let lastSpeechStatusAt = 0;
function setSpeechStatus(text) {
  // 状況表示は廃止したため、読み上げエラーはWindows通知で知らせる（連投は抑制）
  if (!text || !window.museDisplay.notifyStatus) return;
  const now = Date.now();
  if (text === lastSpeechStatusText && now - lastSpeechStatusAt < 30 * 1000) return;
  lastSpeechStatusText = text;
  lastSpeechStatusAt = now;
  window.museDisplay.notifyStatus({ title: 'Muse 読み上げ', body: text }).catch(() => {});
}
function renderSpeechToggle() {
  speechToggleBtn.classList.toggle('active', speechEnabled);
  speechToggleBtn.textContent = speechEnabled ? '🗣' : '🤐';
  speechToggleBtn.title = speechEnabled
    ? '返信の読み上げ：オン（クリックでオフ）'
    : '返信の読み上げ：オフ（クリックでオン）';
}
speechToggleBtn.addEventListener('click', () => {
  // 起動直後の一時停止中に手動操作したら、その操作を優先して自動復帰を取り消す。
  speechStartupCycleActive = false;
  if (speechStartupCycleTimer) clearTimeout(speechStartupCycleTimer);
  speechStartupCycleTimer = null;
  speechEnabled = !speechEnabled;
  localStorage.setItem('museDisplaySpeechEnabled', speechEnabled ? '1' : '0');
  renderSpeechToggle();
  if (!speechEnabled) stopSpeech();
  if (window.museDisplay.notifySettingsChanged) {
    window.museDisplay.notifySettingsChanged().catch(() => {});
  }
});
speechStopBtn.addEventListener('click', stopSpeech);
// 設定ウィンドウ側の変更（音声・表示とも）を即時反映する
if (window.museDisplay.onSettingsChanged) {
  window.museDisplay.onSettingsChanged(() => {
    const wasEnabled = speechEnabled;
    loadSpeechSettings();
    if (speechStartupCycleActive) {
      if (speechEnabled) {
        // 保存値がオンの間は、起動直後の一時停止をタイマーまで続ける。
        speechEnabled = false;
      } else {
        // 設定でオフにされたら、自動でオンへ戻さない。
        speechStartupCycleActive = false;
        if (speechStartupCycleTimer) clearTimeout(speechStartupCycleTimer);
        speechStartupCycleTimer = null;
      }
    }
    renderSpeechToggle();
    if (wasEnabled && !speechEnabled) stopSpeech();
    const savedZoom = Number(localStorage.getItem('museDisplayChatZoomPercent'));
    if (Number.isFinite(savedZoom) && savedZoom > 0) {
      chatZoomPercent = Math.min(
        CHAT_ZOOM_MAX,
        Math.max(CHAT_ZOOM_MIN, Math.round(savedZoom / CHAT_ZOOM_STEP) * CHAT_ZOOM_STEP)
      );
      applyChatZoom();
    }
    applyFont();
    applyNotificationSound();
    renderSoundBtn();
    syncContextMenuPhrases();
    applyHideChatInvite();
  });
}
loadSpeechSettings();
renderSpeechToggle();

// 起動時は、保存値がオンの場合だけ読み上げを一度止めてからオンへ戻す。
// 復帰は履歴の基準化が終わった時点（上限20秒）。固定1秒だと、遅れて
// 描画された履歴が復帰後に新着返信として読まれてしまうため。
// 中間のオフは保存しないため、この間に終了しても次回起動時の設定は変わらない。
// 保存値がオフの場合は、勝手にオンにしない。
if (speechEnabled) {
  speechStartupCycleActive = true;
  speechEnabled = false;
  stopSpeech();
  renderSpeechToggle();
  speechStartupCycleTimer = setTimeout(finishSpeechStartupCycle, SPEECH_STARTUP_SUPPRESS_MAX_MS);
}

// 読み上げ用テキスト整形：URL・パス・記号を自然に省略する
function cleanSpeechText(raw) {
  let text = String(raw || '');
  text = text.replace(/https?:\/\/\S+/g, 'リンク省略');
  text = text.replace(/[A-Za-z]:\\[^\s、。）)]+/g, 'パス省略');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/[*_#>|~]/g, '');
  text = text.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}️]/gu, '');
  text = text.replace(/\s+/g, ' ').trim();
  const MAX = 3000;
  if (text.length > MAX) text = text.slice(0, MAX) + '。以下省略します。';
  return text;
}
function splitSpeechChunks(text, maxLen = 240) {
  const chunks = [];
  let rest = text;
  // 最初の塊を小さくして、合成待ちを短くし喋り始めを早くする
  if (rest.length > 90) {
    let firstBreak = -1;
    for (let i = 89; i >= 30; i--) {
      if ('。！？.!?、, '.includes(rest[i])) { firstBreak = i + 1; break; }
    }
    if (firstBreak === -1) firstBreak = 90;
    chunks.push(rest.slice(0, firstBreak).trim());
    rest = rest.slice(firstBreak).trim();
  }
  while (rest.length > maxLen) {
    let breakAt = -1;
    for (let i = maxLen - 1; i >= Math.floor(maxLen * 0.4); i--) {
      if ('。！？.!?、, '.includes(rest[i])) { breakAt = i + 1; break; }
    }
    if (breakAt === -1) breakAt = maxLen;
    chunks.push(rest.slice(0, breakAt).trim());
    rest = rest.slice(breakAt).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

function stopSpeech() {
  speechGeneration += 1;
  speechConsecutiveFailures = 0;
  speechQueue = [];
  speechPlaying = false;
  const audio = speechAudio;
  const url = speechAudioUrl;
  const resolve = speechAudioResolve;
  speechAudio = null;
  speechAudioUrl = null;
  speechAudioResolve = null;
  if (audio) {
    try { audio.pause(); } catch { /* 無視 */ }
  }
  if (url) URL.revokeObjectURL(url);
  // pause() では ended が発火せず再生待ちが残るため、明示的に解決する
  if (resolve) resolve();
}
function enqueueSpeech(rawText, force = false) {
  if (!force && speechStartupCycleActive) {
    // 起動抑制中に溜まった読み上げ待ちは履歴として捨てる。
    replyDiag('enqueue-suppressed', null, { toReadLen: String(rawText || '').length });
    return;
  }
  if (!force && !speechEnabled) return;
  const text = cleanSpeechText(rawText);
  if (!text) return;
  for (const chunk of splitSpeechChunks(text)) speechQueue.push(chunk);
  playNextSpeech();
}
async function synthesizeChunk(text) {
  const payload = {
    engine: speechEngine,
    baseUrl: speechBaseUrl(),
    voiceId: speechVoiceId(),
    text,
  };
  let result = null;
  try {
    result = await window.museDisplay.ttsSynthesize(payload);
  } catch (err) {
    result = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if ((!result || !result.ok) && speechEngine !== 'google-tts') {
    // 選んだエンジンで失敗したら、無料のGoogle TTSで読み上げを続ける
    setSpeechStatus(
      '読み上げに失敗したためGoogle TTSで代替しました：' +
        ((result && result.error) || '不明なエラー')
    );
    try {
      result = await window.museDisplay.ttsSynthesize({
        engine: 'google-tts',
        baseUrl: 'https://translate.googleapis.com',
        voiceId: 'ja',
        text,
      });
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  if (!result || !result.ok) {
    throw new Error((result && result.error) || '音声合成に失敗しました');
  }
  return result;
}
async function playNextSpeech() {
  if (speechPlaying) return;
  const text = speechQueue.shift();
  if (!text) return;
  speechPlaying = true;
  const generation = speechGeneration;
  try {
    const result = await synthesizeChunk(text);
    speechConsecutiveFailures = 0;
    if (generation !== speechGeneration) return;
    const bytes = Uint8Array.from(atob(result.audioBase64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: result.mimeType || 'audio/mpeg' }));
    const audio = new Audio(url);
    speechAudio = audio;
    speechAudioUrl = url;
    audio.volume = speechVolume / 100;
    audio.playbackRate = speechRatePercent / 100;
    await new Promise((resolve) => {
      speechAudioResolve = resolve;
      audio.onended = resolve;
      audio.onerror = resolve;
      const p = audio.play();
      if (p && p.catch) p.catch(resolve);
    });
    if (speechAudio === audio) {
      speechAudio = null;
      speechAudioUrl = null;
      speechAudioResolve = null;
      URL.revokeObjectURL(url);
    }
  } catch (err) {
    setSpeechStatus('読み上げに失敗しました：' + (err instanceof Error ? err.message : String(err)));
    // 1チャンクの失敗で後続の返信まで捨てない。連続で失敗する場合だけ
    // キューを空にして、壊れたエンジンで延々と試し続けないようにする。
    speechConsecutiveFailures += 1;
    if (speechConsecutiveFailures >= 3) {
      speechQueue = [];
      speechConsecutiveFailures = 0;
    }
  } finally {
    if (generation === speechGeneration) {
      speechPlaying = false;
      playNextSpeech();
    }
  }
}

// アシスタント本文ブロックの収集。ユーザーの吹き出し（右寄せ）は除く。
const CHAT_REPLY_SCRIPT = `(() => {
  const norm = (t) => (t || '').replace(/[ \\t]+/g, ' ').trim();
  const blocks = [];
  let userBlocks = 0;
  const userTexts = [];
  const els = document.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, table');
  for (const el of els) {
    if (el.closest('header, nav, aside, footer, form, [role="navigation"], [role="banner"], [contenteditable="true"]')) continue;
    if (el.closest('[data-message-author-role="user"]')) {
      const t = norm(el.innerText || el.textContent);
      if (t) userTexts.push(t);
      continue;
    }
    // 入れ子のブロック（liの中のp等）は外側だけ数える
    let nested = false;
    let parent = el.parentElement;
    while (parent) {
      if (/^(P|LI|BLOCKQUOTE|PRE|TABLE)$/.test(parent.tagName)) { nested = true; break; }
      parent = parent.parentElement;
    }
    if (nested) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 30 || rect.height < 8) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    // 右寄せの吹き出しはユーザーの発言とみなして除く
    // （アシスタント側に明示ロールがある場合は除かない）
    if (!el.closest('[data-message-author-role="assistant"]')) {
      let node = el;
      let userBubble = false;
      for (let i = 0; i < 6 && node; i++) {
        const r = node.getBoundingClientRect();
        if (r.width > 0 && r.width < window.innerWidth * 0.78 &&
            r.left > window.innerWidth * 0.24 && r.right > window.innerWidth * 0.86) {
          userBubble = true;
          break;
        }
        node = node.parentElement;
      }
      if (userBubble) {
        userBlocks += 1;
        const t = norm(el.innerText || el.textContent);
        if (t) userTexts.push(t);
        continue;
      }
    }
    let text;
    if (el.tagName === 'PRE') text = 'コードは省略します。';
    else if (el.tagName === 'TABLE') text = '表は省略します。';
    else text = norm(el.innerText || el.textContent);
    if (!text || text.length < 2) continue;
    blocks.push(text);
  }
  const hasInput = Boolean(document.querySelector('textarea, [contenteditable="true"]'));
  // 推測: 生成中は停止ボタン等が出る。文末だけ読む事故（生成の合間に
  // 途中までを完成とみなして確定し、残りだけ後で読む）を防ぐため使う。
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0;
  };
  let generating = [...document.querySelectorAll('[aria-busy="true"]')].some(visible);
  if (!generating) {
    for (const el of document.querySelectorAll('button, [role="button"]')) {
      if (!visible(el)) continue;
      const label = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText]
        .filter(Boolean).join(' ');
      if (/停止|中断|stop generating|stop response|cancel response/i.test(label)) {
        generating = true;
        break;
      }
    }
  }
  const roleUsers = document.querySelectorAll('[data-message-author-role="user"]').length;
  const userCount = roleUsers > 0 ? roleUsers : userBlocks;
  const userKey = userTexts.length ? userTexts[userTexts.length - 1].slice(-120) : '';
  return { url: location.href, hasInput, generating, userCount, userKey, text: blocks.join('\\n'), count: blocks.length };
})()`;

let replyBaselineDone = false;
let replySnapshot = '';
let replyPending = '';
let replyStableScans = 0;
let replyLastUrl = '';
let replyBaselineCandidate = null;
let replyBaselineStableScans = 0;
let replyBaselineStartText = null;
let replyBaselineStartedAt = 0;
let replyBaselineUserKey = null;
let replyUserKey = null;
let replyAwaitingReply = false; // このセッションでユーザーの送信を見たか
let replyAwaitingSince = 0; // 送信を見た時刻（失効判定用）
const REPLY_AWAITING_EXPIRY_MS = 15 * 60 * 1000;
let replyPendingConfirmed = false; // 送信、または生成中の複数回成長を見たか
let replyPendingSawGenerating = false;
let replyPendingGrowthScans = 0; // 読みかけ本文が伸びたスキャン数
let replyBaselineGrowthScans = 0; // 基準化中に増分が伸びたスキャン数
function clearReplyAwaiting() {
  replyAwaitingReply = false;
  replyAwaitingSince = 0;
}
function markReplyAwaiting(now) {
  replyAwaitingReply = true;
  replyAwaitingSince = now;
}

// 読み上げ判定の診断ログ（本文は残さず、件数と長さだけ）。
// 再起動後に履歴を読んでしまう問題の証拠を残すため、直近80件を保持する。
function replyDiag(event, result, extra = {}) {
  try {
    const key = 'museDisplaySpeechDiag';
    const log = JSON.parse(localStorage.getItem(key) || '[]');
    log.push({
      t: new Date().toISOString(),
      event,
      len: result && typeof result.text === 'string' ? result.text.length : null,
      count: result ? result.count : null,
      userCount: result ? result.userCount : null,
      generating: result ? Boolean(result.generating) : null,
      pendingLen: replyPending.length,
      confirmed: replyPendingConfirmed,
      awaiting: replyAwaitingReply,
      growthScans: replyPendingGrowthScans,
      baselineGrowthScans: replyBaselineGrowthScans,
      startupSuppressed: speechStartupCycleActive,
      ...extra,
    });
    localStorage.setItem(key, JSON.stringify(log.slice(-80)));
  } catch { /* 診断ログの失敗で読み上げを止めない */ }
}

function resetReplyState() {
  replyBaselineDone = false;
  replyPending = '';
  replyStableScans = 0;
  replyBaselineCandidate = null;
  replyBaselineStableScans = 0;
  replyBaselineStartText = null;
  replyBaselineStartedAt = 0;
  replyBaselineUserKey = null;
  replyUserKey = null;
  clearReplyAwaiting();
  replyPendingConfirmed = false;
  replyPendingSawGenerating = false;
  replyPendingGrowthScans = 0;
  replyBaselineGrowthScans = 0;
}

let detectChatReplyBusy = false;
async function detectChatReply() {
  if (detectChatReplyBusy) return;
  detectChatReplyBusy = true;
  try { await detectChatReplyInner(); } finally { detectChatReplyBusy = false; }
}
async function detectChatReplyInner() {
  let result = null;
  try {
    result = await withDetectTimeout(chatWebview.executeJavaScript(CHAT_REPLY_SCRIPT, true), 3000);
  } catch {
    return;
  }
  if (!result || typeof result.text !== 'string') return;
  const current = result.text;
  const now = Date.now();
  const userKey = typeof result.userKey === 'string' ? result.userKey : '';

  // チャット切替・ページ遷移では履歴を読まずに基準化し直す。
  // ただし空のチャットから遷移した場合は、送信直後の遷移の可能性が高い。
  if (result.url !== replyLastUrl) {
    const fromEmptyChat = replyBaselineDone && replySnapshot === '';
    replyLastUrl = result.url;
    resetReplyState();
    if (fromEmptyChat) markReplyAwaiting(now);
    replyDiag('url-change', result, { fromEmptyChat });
  }

  if (replyAwaitingReply && replyAwaitingSince &&
      now - replyAwaitingSince > REPLY_AWAITING_EXPIRY_MS) {
    clearReplyAwaiting();
    replyDiag('awaiting-expired', result);
  }

  if (!replyBaselineDone) {
    if (!result.hasInput) {
      replyBaselineCandidate = null;
      replyBaselineStableScans = 0;
      replyBaselineStartText = null;
      replyBaselineStartedAt = 0;
      replyBaselineUserKey = null;
      replyBaselineGrowthScans = 0;
      return;
    }
    if (replyBaselineStartText === null) {
      replyBaselineStartText = current;
      replyBaselineStartedAt = now;
      replyBaselineUserKey = userKey;
      replyDiag('baseline-start', result);
    }
    // 最後のユーザー発言が変わったら送信とみなす。基準化開始時に
    // まだ履歴が描画されていない（空）場合は、履歴の到着と区別できない
    // ため送信扱いにしない。
    const userSent =
      Boolean(replyBaselineUserKey) && Boolean(userKey) && userKey !== replyBaselineUserKey;
    if (userSent) markReplyAwaiting(now);

    // 基準化の途中で送信を見た増分、または生成中に複数スキャンで
    // 実際に伸び続けた増分だけを新しい返信として読みかけ処理へ渡す。
    // 「生成中」表示だけでは確定しない（再起動直後に履歴が一括描画
    // されたタイミングで生成中と判定され、履歴を読んでしまうため）。
    // 起動抑制中は、送信を見ていない増分を履歴として基準に含める。
    const start = replyBaselineStartText;
    const added = current.startsWith(start) ? current.slice(start.length).trim() : '';
    const candidateAdded = replyBaselineCandidate !== null &&
      replyBaselineCandidate.startsWith(start)
      ? replyBaselineCandidate.slice(start.length).trim() : '';
    const grew = Boolean(added) && Boolean(candidateAdded) &&
      current.length > replyBaselineCandidate.length &&
      current.startsWith(replyBaselineCandidate);
    if (grew) replyBaselineGrowthScans += 1;
    else if (!added) replyBaselineGrowthScans = 0;
    const growthConfirmed = Boolean(result.generating) && replyBaselineGrowthScans >= 2;
    if (added && (replyAwaitingReply || (growthConfirmed && !speechStartupCycleActive)) &&
        !(added.length > 4000 && !result.generating)) {
      replyBaselineDone = true;
      replySnapshot = start;
      replyPending = added;
      replyPendingConfirmed = true;
      replyPendingSawGenerating = Boolean(result.generating);
      replyPendingGrowthScans = replyBaselineGrowthScans;
      replyStableScans = 0;
      replyUserKey = userKey;
      replyDiag('baseline-to-pending', result, { grew });
      finishSpeechStartupCycle();
      return;
    }

    if (current === replyBaselineCandidate) {
      replyBaselineStableScans += 1;
    } else {
      replyBaselineCandidate = current;
      replyBaselineStableScans = 1;
    }
    // 証拠の無い増分は後から現れても履歴として吸収する（下記）ため、
    // 基準化を長く待つ必要はない。安定2回・最低2秒で基準にする。
    if (replyBaselineStableScans >= 2 && now - replyBaselineStartedAt >= 2000) {
      replyBaselineDone = true;
      replySnapshot = current;
      replyUserKey = userKey;
      replyDiag('baseline-done', result);
      finishSpeechStartupCycle();
    }
    return;
  }

  if (replyUserKey && userKey && userKey !== replyUserKey) {
    markReplyAwaiting(now);
    replyDiag('user-sent', result);
  }
  if (userKey) replyUserKey = userKey;

  if (current === replySnapshot) {
    if (replyPending) {
      // 読みかけが消えて基準に戻った。古い送信観測も一緒に捨てる。
      // （送信直後で返信がまだ無い間は読みかけが無いので消さない）
      replyPending = '';
      replyPendingConfirmed = false;
      replyPendingSawGenerating = false;
      replyPendingGrowthScans = 0;
      replyStableScans = 0;
      clearReplyAwaiting();
      replyDiag('pending-vanished', result);
    }
    return;
  }

  if (current.startsWith(replySnapshot)) {
    const added = current.slice(replySnapshot.length).trim();
    if (!added) return;
    if (!replyPending && added.length > 4000 && !replyAwaitingReply && !result.generating) {
      replySnapshot = current;
      replyPendingGrowthScans = 0;
      clearReplyAwaiting();
      replyDiag('absorb-large', result);
      return;
    }
    if (added === replyPending) {
      if (result.generating) {
        // 生成中表示だけでは確定しない。確定は送信観測か、
        // 生成中の複数回成長（下の増分処理）でのみ行う。
        replyPendingSawGenerating = true;
        if (replyAwaitingReply) replyPendingConfirmed = true;
        replyStableScans = 0;
        return;
      }
      replyStableScans += 1;
      // 確認済みの返信は、生成が止まって安定1回（約1秒）で読む。
      // 未確認の増分は生成・送信の証拠を3回待ち、無ければ
      // 遅れて描画された履歴として吸収する（時間制限なし）。
      const needed = replyPendingConfirmed ? 1 : 3;
      if (replyStableScans >= needed) {
        replySnapshot = current;
        const toRead = replyPending;
        const confirmed = replyPendingConfirmed;
        replyPending = '';
        replyPendingConfirmed = false;
        replyPendingSawGenerating = false;
        replyPendingGrowthScans = 0;
        replyStableScans = 0;
        clearReplyAwaiting();
        if (confirmed) {
          replyDiag('enqueue', result, { toReadLen: toRead.length });
          enqueueSpeech(toRead);
        } else {
          replyDiag('absorb-history', result, { absorbedLen: toRead.length });
        }
      }
    } else {
      const grew = Boolean(replyPending) && added.length > replyPending.length &&
        added.startsWith(replyPending);
      if (grew) replyPendingGrowthScans += 1;
      else replyPendingGrowthScans = 0;
      if (result.generating) replyPendingSawGenerating = true;
      // 初出の増分は、送信を見ていない限り未確認のままにする。
      // 生成中に複数スキャンで伸び続けた場合だけ新しい返信と確定する。
      if (replyAwaitingReply ||
          (replyPendingSawGenerating && replyPendingGrowthScans >= 2)) {
        replyPendingConfirmed = true;
      }
      replyDiag('pending-change', result, { grew, addedLen: added.length });
      replyPending = added;
      replyStableScans = 0;
    }
    return;
  }

  // 前方一致しない（編集・仮想スクロール・履歴差し替え等）。
  // 生成中は基準を進めない。読みかけは確認済みの場合だけ読み、
  // 未確認のものは履歴として吸収する（再起動後の読み直し防止）。
  if (result.generating) return;
  if (replyPending && replyPendingConfirmed) {
    replyDiag('enqueue-nonprefix', result, { toReadLen: replyPending.length });
    enqueueSpeech(replyPending);
  } else if (replyPending) {
    replyDiag('absorb-nonprefix', result, { absorbedLen: replyPending.length });
  }
  replyPending = '';
  replyPendingConfirmed = false;
  replyPendingSawGenerating = false;
  replyPendingGrowthScans = 0;
  replyStableScans = 0;
  clearReplyAwaiting();
  replySnapshot = current;
}

function isRestorableChatUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'muse.ai' &&
      !/(?:login|auth)/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

async function init() {
  const url = await window.museDisplay.approvalUrl();
  // 承認検知用WebViewは非表示なので、読み込みに失敗したまま放置すると
  // 承認待ちを検知できなくなる（MuseLinkやトンネルより先に起動した場合など）。
  // 失敗したら少し待って読み込み直す。
  let approvalRetryTimer = null;
  webview.addEventListener('did-fail-load', (e) => {
    if (e.errorCode === -3 || !e.isMainFrame || approvalRetryTimer) return;
    approvalRetryTimer = setTimeout(() => {
      approvalRetryTimer = null;
      try { webview.loadURL(url); } catch { /* 準備前は次の失敗で再試行 */ }
    }, 15 * 1000);
  });
  webview.addEventListener('did-finish-load', () => {
    // エラーページの読み込み完了では再試行を取り消さない
    let current = '';
    try { current = webview.getURL(); } catch { current = ''; }
    if (current.startsWith('chrome-error:')) return;
    if (approvalRetryTimer) {
      clearTimeout(approvalRetryTimer);
      approvalRetryTimer = null;
    }
  });
  webview.src = url;
  // 再起動時に毎回トップから開き直さず、前回表示していたチャットへ戻る。
  // ログイン情報は persist:chat のセッションに残るが、表示URL自体は
  // WebViewを閉じると保持されないため、ここで保存・復元する。
  const rememberChatUrl = (event) => {
    if (event && isRestorableChatUrl(event.url)) {
      localStorage.setItem('museDisplayLastChatUrl', event.url);
    }
  };
  chatWebview.addEventListener('did-navigate', rememberChatUrl);
  chatWebview.addEventListener('did-navigate-in-page', rememberChatUrl);
  const lastChatUrl = localStorage.getItem('museDisplayLastChatUrl');
  chatWebview.src = isRestorableChatUrl(lastChatUrl)
    ? lastChatUrl
    : await window.museDisplay.chatUrl();
  chatWebview.addEventListener('did-fail-load', (e) => {
    if (e.errorCode !== -3 && e.isMainFrame) chatFallback.hidden = false;
  });
  chatWebview.addEventListener('did-finish-load', () => {
    chatFallback.hidden = true;
    applyChatZoom();
    applyFont();
    applyHideChatInvite();
  });
  chatWebview.addEventListener('dom-ready', () => {
    applyChatZoom();
    applyFont();
    applyHideChatInvite();
  });
  // 承認検知用WebViewの読み込み失敗は、次回の監視で自然に回復するのを待つ

  const renderPinBtn = (on) => {
    pinBtn.classList.toggle('active', on);
    pinBtn.setAttribute('aria-pressed', String(on));
    pinBtn.title = on ? '常に最前面：オン（クリックで解除）' : '常に最前面：オフ（クリックでオン）';
  };
  renderPinBtn(await window.museDisplay.isAlwaysOnTop());
  pinBtn.addEventListener('click', async () => {
    renderPinBtn(await window.museDisplay.toggleAlwaysOnTop());
  });
  document.getElementById('btn-reload').addEventListener('click', () => chatWebview.reload());
  document.getElementById('btn-browser').addEventListener('click', () =>
    window.museDisplay.openChatInBrowser()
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
  // ドラッグハンドルのダブルクリックでも最大化⇄復元
  document.getElementById('drag-handle').addEventListener('dblclick', async () => {
    renderMaxBtn(await window.museDisplay.toggleMaximize());
  });
  document.getElementById('btn-close').addEventListener('click', () => window.museDisplay.close());

  try {
    iconMode = Boolean(await window.museDisplay.getIconMode());
  } catch {
    iconMode = false;
  }
  renderIconMode();
  refreshStatus();
  setInterval(refreshStatus, 2000);
  setInterval(detectApproval, 1000);
  setInterval(detectChatPrompt, 2000);
  setInterval(detectChatReply, 1000);
  setInterval(applyHideChatInvite, 2000);
}

init();
