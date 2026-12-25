'use strict';
// 表示言語（renderer/i18n.js）。日本語の文言をそのまま渡すと、英語のときは訳を返す
const t = (ja, vars) => window.i18n.t(ja, vars);
// 音声入力の自動再開などより先に、メインプロセスへ表示言語を知らせる
if (window.museDisplay && window.museDisplay.setLanguage) window.museDisplay.setLanguage(window.i18n.lang()).catch(() => {});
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
const iconModeBtn = document.getElementById('btn-icon-mode');
const windowButtonsEl = document.getElementById('window-buttons');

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
  if (bundled) return t(bundled.label);
  if (id.startsWith('custom:')) return id.slice('custom:'.length);
  return t('「承認お願いします」（音声）');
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
    ? t('通知音：オフ（クリックでオン）')
    : t('通知音：オン（{sound}／音量{volume}%、クリックでオフ。種類・音量は設定の音声タブ）', { sound: notificationSoundLabel(), volume: notificationVolumePercent() });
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
    // 通知音の頭を音声入力が拾わないよう即座に一時停止する
    try { updateVoiceInputPause(); } catch { /* 起動直後は未初期化 */ }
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
// ミニモード中は、裏のチャットを縮小表示にして入力欄が画面内に収まるようにする
// （収まらないと音声入力の文字を入れられない）。renderIconMode が切り替える。
const CHAT_ZOOM_MINI_FACTOR = 0.4;
let chatZoomMiniMode = false;
function applyChatZoom() {
  try {
    chatWebview.setZoomFactor(chatZoomMiniMode ? CHAT_ZOOM_MINI_FACTOR : chatZoomPercent / 100);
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

// ---- アイコンボタンの大きさ（入力欄の上のボタン列） ----
const ICON_SCALE_MIN = 50;
const ICON_SCALE_MAX = 150;
const ICON_SCALE_STEP = 10;
let iconScalePercent = (() => {
  const saved = Number(localStorage.getItem('museDisplayIconScalePercent'));
  if (!Number.isFinite(saved) || saved <= 0) return 100;
  return Math.min(ICON_SCALE_MAX, Math.max(ICON_SCALE_MIN, Math.round(saved / ICON_SCALE_STEP) * ICON_SCALE_STEP));
})();
function iconScaleFactor() { return iconScalePercent / 100; }
function overlayStep() { return Math.round(36 * iconScaleFactor()) + 6; }
function overlayRowStep() { return Math.round(34 * iconScaleFactor()); }
function applyIconScale() {
  const saved = Number(localStorage.getItem('museDisplayIconScalePercent'));
  if (Number.isFinite(saved) && saved > 0) {
    iconScalePercent = Math.min(ICON_SCALE_MAX, Math.max(ICON_SCALE_MIN, Math.round(saved / ICON_SCALE_STEP) * ICON_SCALE_STEP));
  }
  document.body.style.setProperty('--icon-scale', String(iconScaleFactor()));
  if (typeof reportChatInputLayout === 'function') reportChatInputLayout().catch(() => {});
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
  const tab = ['audio', 'phrases', 'diag'].includes(savedTab) ? savedTab : 'display';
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
  const parts = [['search', t('検')], ['read', t('読')], ['write', t('書')], ['exec', t('実')]]
    .filter(([key]) => item[key]).map(([, label]) => label);
  return parts.length ? parts.join(t('・')) : t('権限なし');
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
  openBtn.textContent = t('MuseLinkを開く');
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
  title.textContent = t('登録フォルダー（クリックでパスをチャットへ）');
  nodes.push(title);
  const items = result && Array.isArray(result.items) ? result.items : [];
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'folder-dropdown-empty';
    const error = result && result.muselink && result.muselink.error;
    empty.textContent = error || t('登録フォルダーがありません。追加はMuseLink側で行ってください。');
    nodes.push(empty);
  }
  for (const item of items) {
    if (!item || typeof item.path !== 'string' || !item.path) continue;
    const row = document.createElement('div');
    row.className = 'folder-dropdown-row';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'folder-dropdown-item';
    btn.setAttribute('role', 'menuitem');
    btn.title = item.path + t('\nクリックでチャット入力欄へ入れる');
    const nameRow = document.createElement('span');
    nameRow.className = 'folder-dropdown-name';
    const name = document.createElement('span');
    name.textContent = '📁 ' + (item.name || item.path) + (item.exists ? '' : t('（見つかりません）'));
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
    row.append(btn);
    if (item.exists && window.museDisplay.openFolderInExplorer) {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'folder-dropdown-open';
      openBtn.setAttribute('role', 'menuitem');
      openBtn.textContent = '📂';
      openBtn.title = t('エクスプローラーで開く\n') + item.path;
      openBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        closeFolderDropdown();
        window.museDisplay.openFolderInExplorer(item.path).catch(() => {});
      });
      row.append(openBtn);
    }
    nodes.push(row);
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
  loading.textContent = t('読み込み中…');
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

// ---- トレイのメニュー・ショートカットキーからのボタン操作 ----
// ボタン列（#window-buttons、表示はしない）のボタンを押したのと同じ扱いにする。
if (window.museDisplay.onWindowButtonPress) {
  window.museDisplay.onWindowButtonPress((id) => {
    const el = typeof id === 'string' ? document.getElementById(id) : null;
    if (el && windowButtonsEl.contains(el)) el.click();
  });
}

// ---- 許可フォルダーのパスをチャット入力欄へ反映 ----
// フォルダーフロートで選んだパスを、チャットWebViewの入力欄の
// カーソル位置へ挿入する。既存の入力内容は消さず、自動送信もしない。
const CHAT_INSERT_SCRIPT = (text, addSpacing = true) => `(() => {
  const text = ${JSON.stringify(text)};
  const addSpacing = ${addSpacing ? 'true' : 'false'};
  const visible = (el) => {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.closest('[hidden], [aria-hidden="true"]')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 30 || rect.height < 16) return false;
    if (rect.bottom < 0 || rect.top > innerHeight + 400) return false;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
    if (el.closest('header, nav, [role="navigation"], [role="banner"]')) return false;
    return true;
  };
  const score = (el) => {
    const rect = el.getBoundingClientRect();
    const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('data-placeholder') || ''));
    let v = rect.bottom + Math.min(rect.width, 900) * 0.2;
    if (/メッセージ|message|入力|chat|prompt/i.test(label)) v += 2000;
    if (el.closest('form, main')) v += 300;
    if (el.closest('aside, [role="complementary"], [role="dialog"]')) v -= 1500;
    return v;
  };
  const candidates = [...document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"], [contenteditable=""], [role="textbox"]')]
    .filter(visible).sort((a, b) => score(b) - score(a));
  const el = candidates[0];
  if (!el) return { ok: false, reason: 'no-candidate', candidates: 0 };
  const isField = el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';
  const readText = () => isField ? el.value : (el.innerText || el.textContent || '');
  const before = readText();
  const prefix = addSpacing && before && !/[\s\u3000]$/.test(before) ? ' ' : '';
  const insert = prefix + text + (addSpacing ? ' ' : '');
  const inserted = () => readText().includes(text);
  el.focus();
  try {
    if (isField) el.selectionStart = el.selectionEnd = el.value.length;
    else {
      const range = document.createRange();
      range.selectNodeContents(el); range.collapse(false);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    }
  } catch { /* 続行 */ }
  // 1) execCommand（React/ProseMirror等で通常反映される）
  try { document.execCommand('insertText', false, insert); } catch { /* 次へ */ }
  if (inserted()) return { ok: true, via: 'execCommand', candidates: candidates.length };
  // 2) beforeinput イベント（ProseMirror系が拾う）
  try {
    el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: insert }));
  } catch { /* 次へ */ }
  if (inserted()) return { ok: true, via: 'beforeinput', candidates: candidates.length };
  // 3) 直接書き込み＋inputイベント
  if (isField) {
    const setter = Object.getOwnPropertyDescriptor(
      el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value');
    const next = el.value + insert;
    if (setter && setter.set) setter.set.call(el, next); else el.value = next;
    try { el.selectionStart = el.selectionEnd = next.length; } catch { /* 無視 */ }
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: insert }));
  } else {
    const sel = getSelection();
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const node = document.createTextNode(insert);
      range.insertNode(node);
      range.setStartAfter(node); range.collapse(true);
      sel.removeAllRanges(); sel.addRange(range);
    } else {
      el.appendChild(document.createTextNode(insert));
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: insert }));
  }
  return { ok: inserted(), via: 'direct', candidates: candidates.length };
})()`;
const CHAT_FOCUS_SCRIPT = `(() => {
  const visible = (el) => {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.closest('[hidden], [aria-hidden="true"]')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 30 || rect.height < 16) return false;
    if (rect.bottom < 0 || rect.top > innerHeight + 400) return false;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
    if (el.closest('header, nav, [role="navigation"], [role="banner"]')) return false;
    return true;
  };
  const score = (el) => {
    const rect = el.getBoundingClientRect();
    const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('data-placeholder') || ''));
    let v = rect.bottom + Math.min(rect.width, 900) * 0.2;
    if (/メッセージ|message|入力|chat|prompt/i.test(label)) v += 2000;
    if (el.closest('form, main')) v += 300;
    if (el.closest('aside, [role="complementary"], [role="dialog"]')) v -= 1500;
    return v;
  };
  const candidates = [...document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"], [contenteditable=""], [role="textbox"]')]
    .filter(visible).sort((a, b) => score(b) - score(a));
  const el = candidates[0];
  if (!el) return { ok: false, reason: 'no-candidate', candidates: 0, text: '' };
  const isField = el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';
  el.focus();
  try {
    if (isField) el.selectionStart = el.selectionEnd = el.value.length;
    else {
      const range = document.createRange();
      range.selectNodeContents(el); range.collapse(false);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    }
  } catch { /* 続行 */ }
  return { ok: true, candidates: candidates.length,
    text: isField ? el.value : (el.innerText || el.textContent || '') };
})()`;
async function insertTextToChat(rawPath) {
  // フォルダーパスは文字列、右クリックメニューの入力文は { text, quote: false }
  const payload = rawPath && typeof rawPath === 'object' ? rawPath : { text: rawPath, quote: true };
  // パスは前後の空白を落とし、入力文は書いたとおり入れる
  const target = typeof payload.text === 'string'
    ? (payload.quote === false ? payload.text : payload.text.trim()) : '';
  if (!target.trim()) return false;
  // 空白を含むパスは引用符で囲んで、ひとまとまりとして読めるようにする
  // （入力文はそのまま入れる）
  const text = payload.quote !== false && /\s/.test(target) ? '"' + target + '"' : target;
  let ok = false;
  let typed = false; // キー入力で入力欄が変わった（二重入力を防ぐため別経路に回さない）
  // まず本物のキー入力（sendInputEvent）で入れる。合成イベントやDOM直接
  // 書き込みは、React/ProseMirror系の入力欄に一瞬入ったように見えて
  // すぐ巻き戻されることがあり、「成功したのに何も入っていない」になる。
  // 改行を含む文はEnter送信の恐れがあるため従来経路に回す。
  if (!/[\r\n]/.test(text) && typeof chatWebview.sendInputEvent === 'function') {
    try {
      chatWebview.focus();
      const focused = await chatWebview.executeJavaScript(CHAT_FOCUS_SCRIPT, true);
      if (focused && focused.ok) {
        const before = String(focused.text || '');
        const spacing = payload.spacing !== false;
        const insert = (spacing && before && !/[\s\u3000]$/.test(before) ? ' ' : '')
          + text + (spacing ? ' ' : '');
        for (const ch of insert) {
          chatWebview.sendInputEvent({ type: 'char', keyCode: ch });
        }
        // 長い文は反映に時間がかかるので、入るまで少し待つ
        let afterText = before;
        for (let i = 0; i < 8; i += 1) {
          await new Promise((r) => setTimeout(r, 200));
          const after = await chatWebview.executeJavaScript(CHAT_FOCUS_SCRIPT, true);
          if (!after || !after.ok) continue; // 読み戻せなかった回は判断に使わない
          afterText = String(after.text || '');
          if (afterText.length - before.length >= text.length) break;
        }
        ok = afterText.includes(text);
        // 一部でも入っていれば、別の方法で入れ直すと同じ文が二重に入るので
        // ここで終える（入りきらなかった分は手で直してもらう）
        if (afterText !== before) typed = true;
      }
    } catch {
      ok = false;
    }
  }
  if (!ok && !typed) {
    try {
      chatWebview.focus();
      const result = await chatWebview.executeJavaScript(CHAT_INSERT_SCRIPT(text, payload.spacing !== false), true);
      ok = result === true || !!(result && result.ok);
      if (ok) {
        // DOM直接書き込みは巻き戻されることがあるので、少し待って
        // 実際に残っているか読み戻して確かめる。消えていれば失敗扱い。
        await new Promise((r) => setTimeout(r, 400));
        const after = await chatWebview.executeJavaScript(CHAT_FOCUS_SCRIPT, true);
        ok = !!(after && after.ok && String(after.text || '').includes(text));
      }
    } catch {
      ok = false;
    }
  }
  if (!ok && !typed) {
    // 入力欄が見つからない場合はクリップボードへ入れて手動貼り付けに回す
    try { await window.museDisplay.copyFolderPath(target); } catch { /* 無視 */ }
    if (window.museDisplay.notifyStatus) {
      window.museDisplay.notifyStatus({
        title: t('Muse 入力文'),
        body: t('チャット入力欄へ入れられなかったため、コピーしました。貼り付けてください: ') + target,
      }).catch(() => {});
    }
  }
  if ((ok || typed) && payload.autoSend === true && typeof chatWebview.sendInputEvent === 'function') {
    try {
      await new Promise((r) => setTimeout(r, 150));
      chatWebview.focus();
      chatWebview.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      chatWebview.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    } catch { /* 送信失敗時は入力欄に残す */ }
  }
  return ok || typed;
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
    if (Array.isArray(parsed)) {
      phrases = parsed
        .map((p) => {
          if (typeof p === 'string') return p.trim() ? { text: p, autoSend: false, group: '' } : null;
          if (!p || typeof p !== 'object' || typeof p.text !== 'string' || !p.text.trim()) return null;
          return { text: p.text, autoSend: Boolean(p.autoSend), group: typeof p.group === 'string' ? p.group.trim() : '' };
        })
        .filter(Boolean);
    }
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

// ---- Muse の残りクレジット（トークン）を、muse.ai の左パネルの一番上に数字だけ出す ----
// 数字は muse.ai の設定「利用状況」と同じもの。設定画面が使う読み取り専用の Server Action
// （fetchSubscriptionAction）を同じページから呼ぶ。ID はデプロイごとに変わるので、
// ページが読み込んでいるスクリプトから探す（2026-12-23 実際の画面で確認）。
// 2秒ごとに呼ばれる。表示の作り直しは毎回、問い合わせは3分ごと（失敗したら1分後）。
const MUSE_CREDIT_SCRIPT = `(() => {
  const st = window.__museDisplayCredit || (window.__museDisplayCredit = { next: 0, busy: false, id: '', text: '', title: '', okAt: 0 });
  const findActionId = async () => {
    const urls = [...new Set([...document.querySelectorAll('script[src]')].map((s) => s.src))]
      .filter((u) => u.includes('/_next/static/') && u.startsWith(location.origin));
    for (let i = 0; i < urls.length; i += 20) {
      const found = await Promise.all(urls.slice(i, i + 20).map(async (u) => {
        try {
          const src = await (await fetch(u)).text();
          const m = /createServerReference\\)?\\("([0-9a-f]{20,})"[^)]{0,120}?"fetchSubscriptionAction"/.exec(src);
          return m ? m[1] : '';
        } catch { return ''; }
      }));
      const id = found.find(Boolean);
      if (id) return id;
    }
    return '';
  };
  // 「51%使用済み(残り2.4億トークン)」から「2.4億」を取り出す
  const amountOf = (label) => {
    const m = /[(（][^)）]*?([0-9][0-9.,]*\\s*(?:[KMBT](?![a-z])|千|万|億|兆)?)/.exec(String(label || ''));
    return m ? m[1].trim() : '';
  };
  const refresh = async () => {
    if (!st.id) st.id = await findActionId();
    if (!st.id) return false;
    const res = await fetch('/', {
      method: 'POST',
      headers: { 'Next-Action': st.id, Accept: 'text/x-component', 'Content-Type': 'text/plain;charset=UTF-8' },
      body: '[]',
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) { st.id = ''; return false; }
    for (const line of (await res.text()).split('\\n')) {
      let data = null;
      try { data = JSON.parse(line.slice(line.indexOf(':') + 1)); } catch { continue; }
      const sub = data && data.subscription;
      if (!sub) continue;
      const text = amountOf(sub.usageRowValueLabel) || amountOf(sub.topupRowValueLabel);
      if (!text) return false;
      st.text = text;
      st.title = [[sub.usageRowLabel, sub.usageRowValueLabel], [sub.topupRowLabel, sub.topupRowValueLabel]]
        .filter((r) => r[1]).map((r) => (r[0] ? r[0] + ': ' : '') + r[1]).join('\\n');
      return true;
    }
    return false;
  };
  if (!st.busy && Date.now() >= st.next) {
    st.busy = true;
    refresh().catch(() => false).then((ok) => {
      if (ok) st.okAt = Date.now();
      st.next = Date.now() + (ok ? 180000 : 60000);
      st.busy = false;
    });
  }
  // 左パネル：「チャット」のリンクを含む、画面の左端で上から下まである細い帯
  let rail = null;
  for (let el = document.querySelector('a[href="/"]'); el && el !== document.body; el = el.parentElement) {
    const r = el.getBoundingClientRect();
    if (r.left < 5 && r.top < 5 && r.width >= 40 && r.width <= 400 && r.height > window.innerHeight * 0.8) { rail = r; break; }
  }
  let box = document.getElementById('muse-display-credit');
  // 15分以上取れていない数字は、古いので出さない
  const show = Boolean(rail && st.text && Date.now() - st.okAt < 900000);
  if (!show) { if (box) box.remove(); return false; }
  if (!box) {
    box = document.createElement('aside'); // aside の中は、返信などの検知の対象外
    box.id = 'muse-display-credit';
    box.style.cssText = 'position:fixed;top:30px;left:0;z-index:30;text-align:center;font:600 14px/20px system-ui,sans-serif;'
      + 'color:var(--color-text-primary,inherit);white-space:nowrap;overflow:hidden;cursor:default;user-select:none;';
    document.body.appendChild(box);
  }
  box.style.width = Math.round(rail.width) + 'px';
  if (box.textContent !== st.text) box.textContent = st.text;
  if (box.title !== st.title) box.title = st.title;
  return true;
})()`;
// ---- アカウントの番号（1〜8）を、チャット画面の上の中央にいる Muse の横に出す ----
// Muse の絵は、動画か画像を含む role="button"（2026-12-24 実際の画面で確認：56px の丸）。
// 絵が無い画面（ログインなど）では、上の中央に出す。2秒ごとに呼ばれ、位置を合わせ直す。
const ACCOUNT_COLORS = { // assets/account-N.png・bubble.html と同じ色
  1: '#2563eb', 2: '#16a34a', 3: '#ea580c', 4: '#9333ea', 5: '#db2777', 6: '#0891b2', 7: '#854d0e', 8: '#475569',
};
const ACCOUNT_BADGE_SCRIPT = (number, color) => `(() => {
  const avatar = [...document.querySelectorAll('[role="button"]')].find((el) => {
    const r = el.getBoundingClientRect();
    return r.top > -10 && r.top < 60 && r.width >= 32 && r.width <= 96 && Math.abs(r.width - r.height) < 6
      && r.left > window.innerWidth * 0.2 && r.right < window.innerWidth * 0.8 && el.querySelector('video, img, canvas');
  });
  let box = document.getElementById('muse-display-account');
  if (!box) {
    box = document.createElement('aside'); // aside の中は、返信などの検知の対象外
    box.id = 'muse-display-account';
    box.style.cssText = 'position:fixed;z-index:31;width:28px;height:28px;border-radius:50%;text-align:center;'
      + 'font:700 17px/28px system-ui,sans-serif;color:#fff;background:${color};box-shadow:0 1px 4px rgba(0,0,0,.4);'
      + 'pointer-events:none;user-select:none;';
    box.textContent = '${number}';
    document.body.appendChild(box);
  }
  const r = avatar && avatar.getBoundingClientRect();
  box.style.left = Math.round(r ? r.right + 6 : window.innerWidth / 2 - 14) + 'px';
  box.style.top = Math.round(r ? r.top + r.height / 2 - 14 : 12) + 'px';
  return Boolean(avatar);
})()`;
async function showAccountBadge() {
  if (!chatWebview) return;
  const n = Number(window.museDisplay.accountNumber) || 1;
  try {
    await withDetectTimeout(chatWebview.executeJavaScript(ACCOUNT_BADGE_SCRIPT(n, ACCOUNT_COLORS[n])), 3000);
  } catch { /* 次の周期で再試行 */ }
}
// 承認・MuseLink の状況は、起動中で一番小さい番号だけが受け持つ（accounts.js）
let accountLeader = window.museDisplay.accountLeader !== false;
if (window.museDisplay.onAccountLeader) window.museDisplay.onAccountLeader((leader) => {
  accountLeader = leader;
  if (leader) return;
  approvalPending = false;
  approvalBadge.hidden = true;
  // 📬 も、受け持つ側の画面だけに出す（クリア済みの記録は変えない）
  museResultsShown = [];
  renderMuseResultBtn();
});
async function showMuseCredit() {
  if (!chatWebview) return;
  try { await withDetectTimeout(chatWebview.executeJavaScript(MUSE_CREDIT_SCRIPT), 3000); } catch { /* 次の周期で再試行 */ }
}
// ---- チャット画面の空白を掴んでウィンドウを動かす ----
// メインウィンドウは枠なしで全面がチャットWebViewのため、掴む場所が無い。
// WebView内の -webkit-app-region: drag はホストのウィンドウ移動に効かない
// （2026-12-21 実験で確認）ため、吹き出しと同じ手動ドラッグにする：
// チャット画面の「空白」（文字=直接のテキストを持たず、ボタンやリンクや
// 入力欄でもない要素）を押したら、ポインタの移動量を console.log の
// 合図（__muse_display_drag__）でホストへ送り、ホストが window:move-by で
// ウィンドウを動かす。文字の上では文字選択、操作要素の上では
// クリック、スクロールバーの上ではスクロールが今まで通り効く。
const CHAT_WINDOW_DRAG_SCRIPT = `(() => {
  if (window.__museDisplayWindowDrag) return true;
  window.__museDisplayWindowDrag = true;
  const interactiveSelector = 'button, a, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [contenteditable="true"], [contenteditable=""]';
  const hasDirectText = (el) => {
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.textContent.trim()) return true;
    }
    return false;
  };
  const onScrollbar = (el, e) => {
    const r = el.getBoundingClientRect();
    if (el.scrollHeight > el.clientHeight && e.clientX > r.right - 18) return true;
    if (el.scrollWidth > el.clientWidth && e.clientY > r.bottom - 18) return true;
    return false;
  };
  let drag = null;
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const el = e.target;
    if (!(el instanceof Element)) return;
    if (el.closest(interactiveSelector) || hasDirectText(el) || onScrollbar(el, e)) return;
    drag = { lx: e.screenX, ly: e.screenY };
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (e.buttons === 0) { drag = null; return; }
    const dx = e.screenX - drag.lx;
    const dy = e.screenY - drag.ly;
    drag.lx = e.screenX;
    drag.ly = e.screenY;
    if (dx || dy) console.log('__muse_display_drag__:' + dx + ',' + dy);
  }, true);
  const end = () => { drag = null; };
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
  return true;
})()`;
async function applyChatWindowDrag() {
  try {
    await withDetectTimeout(chatWebview.executeJavaScript(CHAT_WINDOW_DRAG_SCRIPT, true), 3000);
  } catch {
    // WebView準備前などは dom-ready / did-finish-load で再適用する
  }
}

// ---- 作業状態の状況通知（status.json → Windows通知） ----
// 左上の状況表示は廃止。状態やメッセージが変わったら、顔アイコン付きの
// Windows通知（トースト）で知らせる。起動直後の既存状態では鳴らさない。
let fileStatus = null; // status.json の内容
// アイコンだけのモード（ミューズ君の絵＋状況説明）。モードの保存と
// ウィンドウの縮小・復元はメインプロセス側。ここでは表示だけ切り替える。
let iconMode = false;
function renderIconMode() {
  document.body.classList.toggle('icon-mode', iconMode);
  // ミニモードでは裏のチャットを縮小表示にして、入力欄が画面内に収まるようにする
  // （収まらないと音声入力の文字を入れられない）
  // （倍率の実体は applyChatZoom。再読み込み時の再適用でも縮小のままにするため）
  chatZoomMiniMode = iconMode;
  applyChatZoom();
  iconModeBtn.classList.toggle('active', iconMode);
  iconModeBtn.setAttribute('aria-pressed', String(iconMode));
}
async function setIconMode(enabled) {
  const wasIconMode = iconMode;
  try {
    iconMode = Boolean(await window.museDisplay.setIconMode(enabled));
  } catch {
    iconMode = Boolean(enabled);
  }
  renderIconMode();
  if (iconMode) {
    refreshStatus();
    // ミニモードではマイク入れっぱなしをオンにする（配信中モードの間は除く）
    const streaming = localStorage.getItem('museDisplayStreamMode') === '1';
    if (!streaming && typeof setVoiceInputOn === 'function') setVoiceInputOn(true);
  } else if (wasIconMode && typeof setVoiceInputOn === 'function') {
    // ミニモードから戻ったらマイク入れっぱなしを解除する（ユーザー指示 2026-12-18）。
    // チャット画面のままで呼ばれたとき（切り替わっていない）は、手で入れたマイクを切らない
    setVoiceInputOn(false);
  }
  if (typeof pushBubbleState === 'function') pushBubbleState(true);
}
iconModeBtn.addEventListener('click', () => setIconMode(true));
if (window.museDisplay.onBubbleReturn) window.museDisplay.onBubbleReturn(() => setIconMode(false));
// ---- 作業中表示（経過時間つき、作業中の間だけ出し続ける） ----
let workingSince = 0;
let workingTimer = null;
const workingIndicatorEl = document.getElementById('working-indicator');
const workingIndicatorTextEl = document.getElementById('working-indicator-text');
function formatWorkingElapsed(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(sec / 60);
  if (min < 60) return min + ':' + String(sec % 60).padStart(2, '0');
  return Math.floor(min / 60) + ':' + String(min % 60).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
function renderWorkingIndicator() {
  if (!workingIndicatorEl) return;
  workingIndicatorEl.hidden = !workingSince;
  if (workingSince && workingIndicatorTextEl) {
    workingIndicatorTextEl.textContent = t('作業中') + ' ' + formatWorkingElapsed(Date.now() - workingSince);
  }
}
function setWorkingIndicator(active, updatedAt) {
  if (active) {
    if (!workingSince) {
      const parsed = updatedAt ? Date.parse(updatedAt) : NaN;
      workingSince = Number.isFinite(parsed) && parsed <= Date.now() ? parsed : Date.now();
      if (!workingTimer) workingTimer = setInterval(renderWorkingIndicator, 1000);
    }
  } else {
    workingSince = 0;
    if (workingTimer) { clearInterval(workingTimer); workingTimer = null; }
  }
  renderWorkingIndicator();
}

let approvalPending = false; // 承認コンソール側で検知した承認待ち
let statusBaselineDone = false;
let lastStatusSignature = '';

async function refreshStatus() {
  if (!accountLeader) { setWorkingIndicator(false); return; }
  try {
    fileStatus = await window.museDisplay.getStatus();
  } catch {
    return; // 状態取得失敗で壊さない
  }
  if (!fileStatus) {
    setWorkingIndicator(false);
    return;
  }
  const state = LABELS[fileStatus.state] ? fileStatus.state : 'idle';
  const message = fileStatus.message || '';
  const signature = state + '|' + message;
  const wasWorking = workingSince > 0;
  setWorkingIndicator(state === 'working', fileStatus.updatedAt);
  if (statusBaselineDone && wasWorking && state === 'done') {
    playApprovalSound().catch(() => {});
  }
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
        title: 'Muse ' + t(LABELS[state]),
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
      // 連携タスクのカード等のクリックは数えない（#pending-list の中だけ）
      const inScope = !document.querySelector('#pending-list') || (btn && btn.closest('#pending-list'));
      if (btn && inScope && /(許可|承認|拒否|allow|approve|deny|reject)/i.test(btn.textContent || '')) {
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
  // 探す範囲はコマンド承認のカードが並ぶ #pending-list の中だけ（MuseLinkの事実）。
  // 同じ画面の連携タスクのカード（#task-pending-list、v0.7.0〜）や
  // 期限付き許可の「許可を取り消す」を承認待ちと数えないため。
  // #pending-list が無い画面（MuseLink以外）だけ画面全体を探す。
  // approval-float.js の APPROVAL_COMMON_SCRIPT と同じ範囲にそろえる。
  const pendingList = document.querySelector('#pending-list');
  const root = pendingList || document;
  const inTaskArea = (el) => Boolean(el.closest && el.closest('#task-pending-list, #task-pending-section'));
  const btns = [...root.querySelectorAll('button')].filter((b) => shown(b) && !inTaskArea(b));
  const allowBtns = btns.filter((b) => /(許可|承認|allow|approve)/i.test(b.textContent || '') &&
    !/(しない|拒否|deny|reject)/i.test(b.textContent || ''));
  const denyBtns = btns.filter((b) => /(拒否|許可しない|承認しない|deny|reject)/i.test(b.textContent || ''));
  const allow = allowBtns[0];
  const pin = [...root.querySelectorAll('input')].find(
    (i) => shown(i) && !inTaskArea(i) &&
      (i.type === 'password' || i.autocomplete === 'one-time-code' ||
       i.inputMode === 'numeric' || /pin|passcode|パスコード/i.test(
         (i.name || '') + ' ' + (i.id || '') + ' ' + (i.placeholder || '') +
         ' ' + (i.getAttribute('aria-label') || '')))
  );
  // 承認待ちカードは #pending-list に並ぶ（MuseLinkの事実）。
  // ボタン判定が外れても、カードがあれば承認待ちとして扱う。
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
        if (inTaskArea(el) || el.id === 'task-pending-section') return false;
        return [...el.querySelectorAll('button, [role="button"], input')].some((x) => !inTaskArea(x));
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
    // #pending-list の外（連携タスクのカード等）まではさかのぼらない
    if (!el || (pendingList && !pendingList.contains(el))) break;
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
      if (rect.width < 30 || rect.height < 16) return false;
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
  return { top: r.top, left: r.left, width: r.width,
    innerWidth: window.innerWidth, innerHeight: window.innerHeight };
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
  positionVoiceOverlay(rect);
  const key = JSON.stringify(layout);
  if (key === lastChatInputLayoutKey) return;
  lastChatInputLayoutKey = key;
  try { await window.museDisplay.setChatInputLayout(layout); } catch { /* 位置が分からなくても既定位置に出る */ }
}

// ---- ボタンの表示・非表示（設定の表示タブで個別に切り替え） ----
function loadButtonVisibility() {
  try {
    const parsed = JSON.parse(localStorage.getItem('museDisplayButtonVisibility') || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}
window.__buttonVisibility = loadButtonVisibility();
function buttonVisible(key) { return window.__buttonVisibility[key] !== false; }
if (window.museDisplay.onSettingsChanged) {
  window.museDisplay.onSettingsChanged(() => { window.__buttonVisibility = loadButtonVisibility(); });
}

// 入力欄の枠の上に🎤などのボタン列を重ねる。
function positionVoiceOverlay(rect) {
  const btn = document.getElementById('btn-voice-input-overlay');
  if (!btn) return;
  // ドラッグ中は再配置しない。掴んだアイコンは pointermove が直接動かす。
  // 途中で再配置が走ると、他のアイコンまで動いたり隠れたりして見える。
  if (window.__overlayDragging) return;
  // 入力欄が一時的に見つからないとき（muse.ai のマイク録音中は textarea が消える、
  // 読み込み中など）は、ボタン列を前の位置のまま残す。一部だけ隠すと、
  // 録音中に🎤（入れっぱなしのオフ）を押せなくなる。
  if (!rect || !(rect.innerWidth > 0) || !(rect.innerHeight > 0)) return;
  const zoomX = chatWebview.clientWidth / rect.innerWidth;
  const zoomY = chatWebview.clientHeight / rect.innerHeight;
  if (!Number.isFinite(zoomX) || !Number.isFinite(zoomY) || zoomX <= 0 || zoomY <= 0) return;
  // ボタン列はメッセージ入力欄の枠の上に1列で貼り付ける。
  // 入力欄が2列分に伸びても枠の上端に追従する。掴んで動かした分は足す。
  const step = overlayStep();
  const rowStep = overlayRowStep();
  const micLeft = Math.round(rect.left * zoomX + 50);
  const micTop = Math.round(Math.max(4, rect.top * zoomY - (36 * iconScaleFactor() + 10)));
  const off = (el) => (window.__overlayOffsets && window.__overlayOffsets[el.id || el.dataset.target]) || { x: 0, y: 0 };
  btn.style.left = (micLeft + off(btn).x) + 'px';
  btn.style.top = (micTop + off(btn).y) + 'px';
  btn.hidden = !buttonVisible('voice');
  const approvalBtn = document.getElementById('btn-approval-overlay');
  if (approvalBtn) {
    // 承認ボタンは🎤の左隣
    const approvalLeft = micLeft - step + off(approvalBtn).x;
    const approvalTop = micTop + off(approvalBtn).y;
    approvalBtn.style.left = Math.round(Math.max(4, Math.min(approvalLeft, chatWebview.clientWidth - step))) + 'px';
    approvalBtn.style.top = Math.round(Math.max(4, Math.min(approvalTop, chatWebview.clientHeight - step))) + 'px';
    approvalBtn.hidden = !buttonVisible('approval');
    const badge = document.getElementById('approval-overlay-badge');
    if (badge) badge.hidden = approvalBadge.hidden;
  }
  const taskBtn = document.getElementById('btn-task-approval-overlay');
  if (taskBtn) {
    const count = window.__taskApprovalCount || 0;
    // アイコンの列に重ならないよう、📣・📬と同じく上の段に出す（ピルの中では一番下）
    const maxLeft = Math.max(4, chatWebview.clientWidth - (taskBtn.offsetWidth || 200) - 4);
    taskBtn.style.left = Math.round(Math.min(maxLeft, Math.max(4, micLeft - 2 * step + off(taskBtn).x))) + 'px';
    taskBtn.style.top = Math.round(Math.max(4, micTop - rowStep + off(taskBtn).y)) + 'px';
    taskBtn.hidden = count === 0;
  }
  // 📣・📬などの段の基準。🤝が出ているときは、その1段上から積む
  const pillTop = micTop - (taskBtn && !taskBtn.hidden ? rowStep : 0);
  const tidyBtn = document.getElementById('btn-tidy-overlay');
  if (tidyBtn) {
    // 整頓ボタンは承認ボタンの左隣
    tidyBtn.style.left = Math.round(Math.max(4, micLeft - 2 * step + off(tidyBtn).x)) + 'px';
    tidyBtn.style.top = (micTop + off(tidyBtn).y) + 'px';
    tidyBtn.hidden = !buttonVisible('tidy');
  }
  const saveLayoutBtn = document.getElementById('btn-memorize-layout-overlay');
  if (saveLayoutBtn) {
    // 記憶ボタンも他のアイコンと同じく、固定の基準位置＋自分のずらし量
    // だけで決める。整頓ボタンの位置に連動させると、🧩を動かしたときに
    // 💾まで一緒に動いてしまうため（ユーザー指示 2026-12-21）
    saveLayoutBtn.style.left = Math.round(Math.max(4, micLeft - 3 * step + off(saveLayoutBtn).x)) + 'px';
    saveLayoutBtn.style.top = Math.round(micTop + off(saveLayoutBtn).y) + 'px';
    saveLayoutBtn.hidden = !buttonVisible('memorize');
  }
  const handoffBtn = document.getElementById('btn-muse-handoff-overlay');
  if (handoffBtn) {
    // ボタン列の左端の固定位置を基準に、その1段上へ左端をそろえて出し、
    // 掴んで動かした分を足す（🧩の位置には連動させない）
    const count = window.__museHandoffCount || 0;
    const rowLeft = micLeft - 2 * step;
    const rowTop = pillTop;
    const maxLeft = Math.max(4, chatWebview.clientWidth - (handoffBtn.offsetWidth || 200) - 4);
    handoffBtn.style.left = Math.round(Math.min(maxLeft, Math.max(4, rowLeft + off(handoffBtn).x))) + 'px';
    handoffBtn.style.top = Math.round(Math.max(4, rowTop - rowStep + off(handoffBtn).y)) + 'px';
    handoffBtn.hidden = count === 0;
  }
  const resultBtn = document.getElementById('btn-muse-result-overlay');
  if (resultBtn) {
    // 「📣 Muse に知らせる」と同じく🧩の上。両方出ているときは、さらに1段上に出す
    const show = Boolean(window.__museResultShown);
    const handoffShown = Boolean(handoffBtn && !handoffBtn.hidden);
    const rowLeft = micLeft - 2 * step;
    const rowTop = pillTop;
    const clearWidth = museResultClearBtn ? (museResultClearBtn.offsetWidth || 28) + 4 : 0; // 右隣の ✕ の分
    const maxLeft = Math.max(4, chatWebview.clientWidth - (resultBtn.offsetWidth || 200) - clearWidth - 4);
    resultBtn.style.left = Math.round(Math.min(maxLeft, Math.max(4, rowLeft + off(resultBtn).x))) + 'px';
    resultBtn.style.top = Math.round(Math.max(4, rowTop - (handoffShown ? 2 * rowStep : rowStep) + off(resultBtn).y)) + 'px';
    resultBtn.hidden = !show;
    placeMuseResultClearBtn();
  }
  const resumeBtn = document.getElementById('btn-resume-overlay');
  if (resumeBtn) {
    // 「▶ 再開」は常時表示。📣・📬と同じく🧩の上の段に置き、
    // 出ているピルの数だけさらに上へずらして重ならないようにする
    const handoffShownNow = Boolean(handoffBtn && !handoffBtn.hidden);
    const resultShownNow = Boolean(resultBtn && !resultBtn.hidden);
    const rowLeft = micLeft - 2 * step;
    const rowTop = pillTop;
    const maxLeft = Math.max(4, chatWebview.clientWidth - (resumeBtn.offsetWidth || 120) - 4);
    resumeBtn.style.left = Math.round(Math.min(maxLeft, Math.max(4, rowLeft + off(resumeBtn).x))) + 'px';
    resumeBtn.style.top = Math.round(Math.max(4, rowTop - rowStep - (handoffShownNow ? rowStep : 0) - (resultShownNow ? rowStep : 0) + off(resumeBtn).y)) + 'px';
    resumeBtn.hidden = !buttonVisible('resume');
  }
  const appRestartLastBtnPos = document.getElementById('btn-app-restart-last-overlay');
  if (appRestartLastBtnPos) {
    // 「🔁 アプリ再起動」は「▶ 再開」のさらに上の段に置く
    const handoffShownNow = Boolean(handoffBtn && !handoffBtn.hidden);
    const resultShownNow = Boolean(resultBtn && !resultBtn.hidden);
    const rowLeft = micLeft - 2 * step;
    const rowTop = pillTop;
    const maxLeft = Math.max(4, chatWebview.clientWidth - (appRestartLastBtnPos.offsetWidth || 120) - 4);
    appRestartLastBtnPos.style.left = Math.round(Math.min(maxLeft, Math.max(4, rowLeft + off(appRestartLastBtnPos).x))) + 'px';
    appRestartLastBtnPos.style.top = Math.round(Math.max(4, rowTop - 2 * rowStep - (handoffShownNow ? rowStep : 0) - (resultShownNow ? rowStep : 0) + off(appRestartLastBtnPos).y)) + 'px';
    appRestartLastBtnPos.hidden = !buttonVisible('restart');
  }
  const bugfixBtnPos = document.getElementById('btn-bugfix-overlay');
  if (bugfixBtnPos) {
    // 「🐛 バグ探してバグ直して」は「🔁 アプリ再起動」のさらに上の段に置く
    const handoffShownNow = Boolean(handoffBtn && !handoffBtn.hidden);
    const resultShownNow = Boolean(resultBtn && !resultBtn.hidden);
    const rowLeft = micLeft - 2 * step;
    const rowTop = pillTop;
    const maxLeft = Math.max(4, chatWebview.clientWidth - (bugfixBtnPos.offsetWidth || 120) - 4);
    bugfixBtnPos.style.left = Math.round(Math.min(maxLeft, Math.max(4, rowLeft + off(bugfixBtnPos).x))) + 'px';
    bugfixBtnPos.style.top = Math.round(Math.max(4, rowTop - 3 * rowStep - (handoffShownNow ? rowStep : 0) - (resultShownNow ? rowStep : 0) + off(bugfixBtnPos).y)) + 'px';
    bugfixBtnPos.hidden = !buttonVisible('bugfix');
  }
  document.querySelectorAll('.custom-overlay-btn').forEach((customBtn, i) => {
    // 自作ボタンは「🐛 バグ探してバグ直して」の上の段から順に積む
    const handoffShownNow = Boolean(handoffBtn && !handoffBtn.hidden);
    const resultShownNow = Boolean(resultBtn && !resultBtn.hidden);
    const rowLeft = micLeft - 2 * step;
    const rowTop = pillTop;
    const maxLeft = Math.max(4, chatWebview.clientWidth - (customBtn.offsetWidth || 120) - 4);
    customBtn.style.left = Math.round(Math.min(maxLeft, Math.max(4, rowLeft + off(customBtn).x))) + 'px';
    customBtn.style.top = Math.round(Math.max(4, rowTop - (4 + i) * rowStep - (handoffShownNow ? rowStep : 0) - (resultShownNow ? rowStep : 0) + off(customBtn).y)) + 'px';
    customBtn.hidden = Boolean(window.__customButtonHidden && window.__customButtonHidden[i]);
  });
  const stopBtn = document.getElementById('btn-speech-stop-overlay');
  if (stopBtn) {
    stopBtn.style.left = (micLeft + step + off(stopBtn).x) + 'px';
    stopBtn.style.top = (micTop + off(stopBtn).y) + 'px';
    stopBtn.hidden = !buttonVisible('stop');
  }
  // 読み上げ停止の右に、ボタン列（表示しない #window-buttons）の代わりのボタンを並べる
  const overlayBtns = document.querySelectorAll('.overlay-btn');
  // 承認・🎤・⏹を含めて1列に並べる
  const perRow = overlayBtns.length + 3;
  overlayBtns.forEach((overlayBtn, index) => {
    const pos = index + 3;
    const col = pos % perRow;
    const row = Math.floor(pos / perRow);
    overlayBtn.style.left = (micLeft - step + col * step + off(overlayBtn).x) + 'px';
    overlayBtn.style.top = (micTop + row * step + off(overlayBtn).y) + 'px';
    const overlayVisKey = overlayBtn.dataset.target === 'btn-app-restart' ? 'appRestart'
      : (overlayBtn.id || overlayBtn.dataset.target) === 'btn-clear-input' ? 'clear' : null;
    overlayBtn.hidden = overlayVisKey ? !buttonVisible(overlayVisKey) : false;
    const target = document.getElementById(overlayBtn.dataset.target);
    if (target) {
      overlayBtn.classList.toggle('active', target.classList.contains('active'));
      overlayBtn.title = target.title || overlayBtn.title;
    }
  });
  // マイクレベルの表示も入力欄の枠の上（ボタン列の上）に貼り付ける。
  // ドラッグで動かした保存位置があるときはそちらを優先する。
  const interim = document.getElementById('voice-input-interim');
  if (interim && !interim.hidden && !document.body.classList.contains('icon-mode') && !localStorage.getItem('museDisplayVoiceInputInterimPos')) {
    const inputLeft = rect.left * zoomX;
    const inputRight = (rect.left + rect.width) * zoomX;
    interim.style.left = Math.round((inputLeft + inputRight) / 2) + 'px';
    interim.style.top = 'auto';
    interim.style.bottom = Math.round(chatWebview.clientHeight - (rect.top * zoomY - (36 * iconScaleFactor() + 16))) + 'px';
    interim.style.transform = 'translateX(-50%)';
  }
}
setInterval(() => { reportChatInputLayout().catch(() => {}); }, 1000);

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
  if (detectApprovalBusy || !accountLeader) return;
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
    'Voice input',
  ]);
  const CONFIRM_RE = /^(許可|承認|拒否|はい|いいえ|実行する|実行しない|キャンセル|OK|Yes|No|Allow|Approve|Deny|Reject|Cancel|Run|Don't run|Do not run)$/i;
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
  // [id, 表示名, 既定の接続先, 既定の話者, 英語の文の既定の話者（'' は同じ話者で読む）]
  ['edge-tts', 'Microsoft Edge TTS（無料）', 'https://speech.platform.bing.com', 'ja-JP-NanamiNeural', 'en-US-AvaMultilingualNeural'],
  ['google-tts', 'Google TTS（無料）', 'https://translate.googleapis.com', 'ja', 'en-US'],
  ['voicevox', 'VOICEVOX', 'http://127.0.0.1:50021', '0', ''],
  ['voicevox-nemo', 'VOICEVOX Nemo', 'http://127.0.0.1:50121', '0', ''],
  ['aivisspeech', 'AivisSpeech', 'http://127.0.0.1:10101', '0', ''],
  ['sharevox', 'SHAREVOX', 'http://127.0.0.1:50025', '0', ''],
  ['coeiroink', 'COEIROINK (v2)', 'http://127.0.0.1:50032', '', ''],
  ['style-bert-vits2', 'Style-Bert-VITS2', 'http://127.0.0.1:5000', '0::0::Neutral', ''],
  ['voiceger', 'Voiceger', 'http://127.0.0.1:9880', 'gpt::ja', 'gpt::en'],
  ['kokoro', 'Kokoro TTS', 'http://127.0.0.1:8880/v1', 'jf_alpha', 'af_heart'],
  ['openai-tts', 'OpenAI TTS（有料）', 'https://api.openai.com/v1', 'tts-1::nova', ''],
];
const speechToggleBtn = document.getElementById('btn-speech-toggle');
const speechStopBtn = document.getElementById('btn-speech-stop');
const speechSkipBtn = document.getElementById('btn-speech-skip');
const speechReplayBtn = document.getElementById('btn-speech-replay');

let speechAudio = null;
let speechAudioUrl = null;
let speechAudioResolve = null;
let speechQueue = [];
let speechPlaying = false;
// ミニモードの吹き出し用（下の「ミニモードの吹き出し」）。上の方で使うので先に宣言する
let speechNowText = ''; // 今読み上げている文
let bubbleTranscript = ''; // 最後に聞き取った文
let speechGeneration = 0;
let speechConsecutiveFailures = 0;
let lastSpokenReplyText = '';
let speechDictionary = [];
function loadSpeechDictionary() {
  try {
    const parsed = JSON.parse(localStorage.getItem('museDisplaySpeechDictionary') || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r.from === 'string' && r.from.trim() && typeof r.to === 'string')
      .slice(0, 200)
      .map((r) => ({ from: r.from.trim(), to: r.to }));
  } catch { return []; }
}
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
  speechVoicesEnByEngine = speechStore('museDisplaySpeechVoicesEn');
  speechBaseUrlsByEngine = speechStore('museDisplaySpeechBaseUrls');
  speechDictionary = loadSpeechDictionary();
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
// 英語の文の話者（エンジンごと）。'same' は日本語と同じ話者、未設定は一覧の既定
let speechVoicesEnByEngine = speechStore('museDisplaySpeechVoicesEn');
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
// かな・漢字を含まず英字の単語がある塊を英語とみなす
function isEnglishSpeechText(text) {
  const s = String(text || '');
  return !/[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/.test(s) && /[A-Za-z]{2,}/.test(s);
}
function speechVoiceIdFor(text) {
  if (!isEnglishSpeechText(text)) return speechVoiceId();
  const saved = speechVoicesEnByEngine[speechEngine];
  if (saved === 'same') return speechVoiceId();
  return saved || speechEngineInfo()[4] || speechVoiceId();
}
let lastSpeechStatusText = '';
let lastSpeechStatusAt = 0;
function setSpeechStatus(text) {
  // 通知は承認と作業完了だけという方針のため、読み上げエラーで
  // トーストは出さない。代わりに🗣ボタンのtitleと診断ログに残す
  // （以前は notifyStatus 経由で送っていたが、メイン側が done 以外を
  // 捨てるため無言で消えていた）。
  if (!text) return;
  const now = Date.now();
  if (text === lastSpeechStatusText && now - lastSpeechStatusAt < 30 * 1000) return;
  lastSpeechStatusText = text;
  lastSpeechStatusAt = now;
  speechToggleBtn.title = text;
  replyDiag('speech-status', null, { statusLen: text.length });
}
function renderSpeechToggle() {
  speechToggleBtn.classList.toggle('active', speechEnabled);
  speechToggleBtn.textContent = speechEnabled ? '🗣' : '🤐';
  speechToggleBtn.title = speechEnabled
    ? t('返信の読み上げ：オン（クリックでオフ）')
    : t('返信の読み上げ：オフ（クリックでオン）');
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
if (speechSkipBtn) speechSkipBtn.addEventListener('click', skipCurrentSpeech);
if (speechReplayBtn) speechReplayBtn.addEventListener('click', replayLastSpeech);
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
    applyIconScale();
    applyNotificationSound();
    renderSoundBtn();
    syncContextMenuPhrases();
    applyHideChatInvite();
  });
}
loadSpeechSettings();
renderSpeechToggle();
applyIconScale();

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


// ---- 音声入力（入れっぱなし） ----
// 🎤ボタンで開始すると、喋り終わっても止まらず、無音・エラーで認識が
// 終わっても自動で入れ直す。止まるのは🎤をもう一度押したときだけ。
// 確定した文はチャット入力欄へ入れ、喋り終わって5秒無音が続いたら
// Enterで送信する（設定の音声タブでオフにできる）。オンの状態は
// 保存し、次回起動時も自動で再開する。読み上げ・通知音の再生中は、
// 自分の声を拾って入力欄へ入れてしまうため一時停止し、終わってから
// 自動で再開する。
const voiceInputBtn = document.getElementById('btn-voice-input');
const voiceInputInterimEl = document.getElementById('voice-input-interim');
const voiceInputInterimTextEl = document.getElementById('voice-input-interim-text');
const voiceInputMeterEl = document.getElementById('voice-input-meter');
const voiceInputMeterBarEl = document.getElementById('voice-input-meter-bar');
let lastVoiceInsertedText = '';
// 認識は main.js → voice-input.js → voice-worker.js（sherpa-onnx + Silero VAD）。
// エンジンは設定（音声タブ）で選択式：既定 ReazonSpeech（軽くて速い）、
// 高精度 Whisper large-v3-turbo（句読点あり、初回約1GB）、この2つは音声が
// PCの外へ出ない。Gemini Transcribe 1 はクラウド（有料・APIキー必須）で、
// 話した区間の音声を Google へ送る。muse.ai は muse.ai 自身のマイクを操作し、
// 音声は Meta の音声認識へ送られる（下の「muse.ai 自身のマイク」）。
// マイク取得はここで行い、16kHz mono Float32 PCM をメインプロセスへ送る。
const VOICE_INPUT_ENGINES = {
  reazon: 'ReazonSpeech',
  'kanaria-v1.0': 'Kanaria v1.0',
  'whisper-turbo': 'Whisper large-v3-turbo',
  'haas-ja-v1.5': 'Haas-ja-v1.5',
  'gemini-transcribe': 'Gemini Transcribe 1',
  'muse-ai': 'muse.ai',
};
let voiceInputEngine = localStorage.getItem('museDisplayVoiceInputEngine');
if (!VOICE_INPUT_ENGINES[voiceInputEngine]) voiceInputEngine = 'reazon';
function voiceInputEngineLabel() { return VOICE_INPUT_ENGINES[voiceInputEngine]; }
// 音声入力で認識する言語（ja / en）。設定が auto（既定）なら表示言語に合わせる
function voiceInputLang() {
  const v = localStorage.getItem('museDisplayVoiceInputLanguage');
  if (v === 'ja' || v === 'en') return v;
  return window.i18n.lang();
}
let voiceInputWantOn = localStorage.getItem('museDisplayVoiceInputAlwaysOn') === '1';
let voiceInputInterimTimer = null;
let voiceInputPausedForSpeech = false;
let voiceInputLastOutputAt = 0;
let voiceInputResumeAt = 0; // 読み上げ後に聞き取りを再開した時刻
let voiceInputInsertChain = Promise.resolve();
let voiceInputStatusText = '';
let voiceInputStickyUntil = 0;
// 5秒無音でEnter送信するための状態。発話（マイク音量・VAD検知）で
// 無音タイマーを数え直し、確定文の挿入が終わってから送信判定する。
const VOICE_AUTO_SEND_SILENCE_MS = 5000;
const VOICE_ACTIVITY_RMS = 0.006;
let voiceInputLastActivityAt = 0;
let voiceAutoSendPending = false;
let voiceAutoSendSnapshot = '';
let voiceAutoSendSending = false;
let voiceAutoSendCountdownSec = null;
let voiceFinalInsertPending = 0;
function voiceAutoSendEnabled() {
  return localStorage.getItem('museDisplayVoiceInputAutoSend') !== '0';
}
function cancelVoiceAutoSend(reason) {
  if (voiceAutoSendPending) voiceInputDiag('auto-send-cancelled', { reason });
  voiceAutoSendPending = false;
  voiceAutoSendSnapshot = '';
  voiceAutoSendCountdownSec = null;
}
function noteVoiceActivity() {
  voiceInputLastActivityAt = Date.now();
  voiceAutoSendCountdownSec = null;
}
async function readChatInputText() {
  chatWebview.focus();
  const result = await chatWebview.executeJavaScript(CHAT_FOCUS_SCRIPT, true);
  if (!result || !result.ok) return null;
  return String(result.text || '');
}
async function armVoiceAutoSend(insertedText) {
  if (!voiceAutoSendEnabled() || !voiceInputWantOn) {
    cancelVoiceAutoSend('disabled');
    return;
  }
  let snapshot = '';
  try {
    // 入力欄の反映が落ち着いてから、送信直前の照合用に控える。
    // 手で直された／手で送信された場合は、この控えと違うので送らない。
    await new Promise((r) => setTimeout(r, 150));
    snapshot = await readChatInputText() || '';
  } catch { snapshot = ''; }
  if (!voiceInputWantOn || !voiceAutoSendEnabled()) {
    cancelVoiceAutoSend('disabled');
    return;
  }
  voiceAutoSendPending = true;
  voiceAutoSendSnapshot = snapshot.includes(insertedText) ? snapshot : '';
  voiceAutoSendCountdownSec = null;
  voiceInputDiag('auto-send-armed', { len: insertedText.length });
}
async function maybeVoiceAutoSend() {
  if (!voiceAutoSendPending || voiceAutoSendSending) return;
  if (!voiceInputWantOn || !voiceAutoSendEnabled()) {
    cancelVoiceAutoSend('disabled');
    return;
  }
  if (voiceInputPausedForSpeech || voiceOutputPlaying()) {
    // 読み上げが始まったら、古い発話のタイマーで送らない
    cancelVoiceAutoSend('output');
    return;
  }
  // 次の確定文を入れている間は待つ（入る前にEnterしない）
  if (voiceFinalInsertPending > 0) return;
  const silenceMs = Date.now() - voiceInputLastActivityAt;
  if (silenceMs < VOICE_AUTO_SEND_SILENCE_MS) {
    const remainSec = Math.ceil((VOICE_AUTO_SEND_SILENCE_MS - silenceMs) / 1000);
    if (remainSec !== voiceAutoSendCountdownSec) {
      voiceAutoSendCountdownSec = remainSec;
      showVoiceInputInterim(t('🎤 あと{n}秒無音で送信します（喋ると数え直し）', { n: remainSec }));
    }
    return;
  }
  const snapshot = voiceAutoSendSnapshot;
  voiceAutoSendPending = false;
  voiceAutoSendSnapshot = '';
  voiceAutoSendCountdownSec = null;
  await voiceSendChat(snapshot);
}
// 入力欄の文を送る（5秒無音の自動送信と、声の「送信」で使う）。
// snapshot が空でなければ、入力欄がその控えと違う（手で直された）とき送らない。
async function voiceSendChat(snapshot) {
  if (voiceAutoSendSending) return;
  voiceAutoSendSending = true;
  try {
    // muse.ai エンジンで録音中なら、録音バーの「送信」で送る
    if (museMicEngine() && await museMicAutoSend(museMicLastText)) return;
    const before = await readChatInputText();
    if (before === null || !before.trim()) {
      voiceInputDiag('auto-send-cancelled', { reason: 'empty' });
      return;
    }
    if (snapshot && before !== snapshot) {
      voiceInputDiag('auto-send-cancelled', { reason: 'changed' });
      showVoiceInputInterim(t('🎤 入力欄が変わったので自動送信しませんでした'), 5000);
      return;
    }
    if (typeof chatWebview.sendInputEvent !== 'function') {
      throw new Error('sendInputEvent unavailable');
    }
    chatWebview.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    chatWebview.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    await new Promise((r) => setTimeout(r, 600));
    const after = await readChatInputText();
    if (after !== null && after === before) {
      voiceInputDiag('auto-send-failed', { reason: 'not-cleared', len: before.length });
      showVoiceInputInterim(t('🎤 自動送信できませんでした。Enterを押してください'), 8000);
      return;
    }
    voiceInputDiag('auto-send-ok', { len: before.length });
    lastVoiceInsertedText = '';
    showVoiceInputInterim(t('🎤 送信しました（聞き取り中）'));
  } catch (err) {
    voiceInputDiag('auto-send-error', { error: String(err && err.name || err) });
    showVoiceInputInterim(t('🎤 自動送信できませんでした。Enterを押してください'), 8000);
  } finally {
    voiceAutoSendSending = false;
  }
}
// ---- 声で操作する（入れっぱなしの音声入力の途中で） ----
// 1回の発話がまるごと合図の言葉のときだけ操作として扱い、入力欄には入れない
// （文の途中に出てくる「送信」などでは動かない）。英語でも言える（send / clear / undo /
// stop / skip / repeat / open approval / stream mode。下の voiceCommandOf）。
//   送信／送って → すぐ送る（5秒待たない。自動送信の設定がオフでも送る）
//   消して／クリア → 入力欄を空にする
//   取り消し／1つ戻す → 直前に音声入力で入れた1文だけ消す
//   止めて／ストップ → 読み上げを止める（読み上げ中も、ローカル認識なら聞こえる）
//   次へ／スキップ → 読み上げ中の今の文を飛ばして次へ（読み上げ中も、ローカル認識なら聞こえる）
//   もう一回／聞き直す → 直前の返信をもう一回読み上げる
//   承認開いて → 承認フロートを開く（許可ボタンは押さない）
//   配信モード → 配信中モードのオン／オフを切り替える
function voiceCommandOf(text) {
  // 英語は空白・アポストロフィ・ハイフンを除いて小文字で比べる（"Send it." → sendit）
  const k = String(text || '').replace(/[\s、。，．,.!！?？「」『』'’-]/g, '').toLowerCase();
  if (/^(送信|送信して|送信します|送って|そうしん|send|sendit|sendmessage|submit)$/.test(k)) return 'send';
  if (/^(消して|けして|消す|クリア|全部消して|ぜんぶけして|clear|clearit|clearall|eraseit|eraseall)$/.test(k)) return 'clear';
  if (/^(取り消し|とりけし|取り消して|とりけして|1つ戻す|ひとつもどす|一つ戻す|戻して|もどして|undo|undothat|undoit)$/.test(k)) return 'undo';
  if (/^(止めて|とめて|止まって|ストップ|読み上げ止めて|よみあげとめて|stop|stopit|stopreading|stopspeaking|bequiet)$/.test(k)) return 'stop';
  if (/^(次へ|つぎへ|スキップ|飛ばして|とばして|次の文|つぎのぶん|skip|skipit|skipthat|nextsentence)$/.test(k)) return 'skip';
  if (/^(もう一回|もういっかい|もう1回|聞き直す|ききなおす|もういちど|もう一度|repeat|repeatthat|replay|sayitagain|readitagain|onemoretime)$/.test(k)) return 'replay';
  if (/^(承認開いて|しょうにんひらいて|承認画面|しょうにんがめん|承認を見せて|openapproval|openapprovals|showapproval|showapprovals)$/.test(k)) return 'open-approval';
  if (/^(配信モード|はいしんもーど|配信中モード|streammode|streamingmode)$/.test(k)) return 'stream-mode';
  return null;
}
// 入力欄の文を置き換える（React の入力欄でも反映されるよう、値の設定と
// input イベントを本物の入力と同じ形で行う）
function chatSetInputScript(text) {
  return `(() => {
    const el = document.querySelector('textarea');
    if (!el) return { ok: false };
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(String(text))});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true, text: el.value };
  })()`;
}
async function setChatInputText(text) {
  try {
    const r = await chatWebview.executeJavaScript(chatSetInputScript(text), true);
    return Boolean(r && r.ok);
  } catch { return false; }
}
async function runVoiceCommand(cmd) {
  voiceInputDiag('command', { cmd });
  if (cmd === 'stop') {
    stopSpeech();
    showVoiceInputInterim(t('🎤 読み上げを止めました'), 3000);
    return;
  }
  if (cmd === 'skip') {
    const skipped = skipCurrentSpeech();
    showVoiceInputInterim(skipped ? t('🎤 次の文へ飛ばしました') : t('🎤 読み上げ中ではありません'), 2500);
    return;
  }
  if (cmd === 'replay') {
    replayLastSpeech();
    return;
  }
  if (cmd === 'open-approval') {
    if (window.museDisplay.openApprovalFloat) {
      window.museDisplay.openApprovalFloat().catch(() => {});
    }
    showVoiceInputInterim(t('🎤 承認フロートを開きました'), 3000);
    return;
  }
  if (cmd === 'stream-mode') {
    setStreamMode(!streamModeOn());
    return;
  }
  cancelVoiceAutoSend('command');
  if (cmd === 'undo') {
    if (!lastVoiceInsertedText) {
      showVoiceInputInterim(t('🎤 戻せる直前の入力がありません'), 3000);
      return;
    }
    const current = await readChatInputText();
    if (current === null || !current.endsWith(lastVoiceInsertedText)) {
      showVoiceInputInterim(t('🎤 入力欄が変わっているため戻せませんでした'), 3000);
      return;
    }
    const next = current.slice(0, current.length - lastVoiceInsertedText.length);
    const ok = await setChatInputText(next);
    if (ok) lastVoiceInsertedText = '';
    showVoiceInputInterim(ok ? t('🎤 直前の1文を取り消しました') : t('🎤 取り消せませんでした'), 3000);
    return;
  }
  if (cmd === 'clear') {
    const ok = await setChatInputText('');
    if (ok) lastVoiceInsertedText = '';
    showVoiceInputInterim(ok ? t('🎤 入力欄を消しました') : t('🎤 入力欄を消せませんでした'), 3000);
    return;
  }
  if (cmd === 'send') {
    const text = await readChatInputText();
    if (text === null || !text.trim()) {
      showVoiceInputInterim(t('🎤 入力欄が空なので送りませんでした'), 3000);
      return;
    }
    await voiceSendChat('');
  }
}
function voiceCorrectEnabled() {
  return localStorage.getItem('museDisplayVoiceCorrectEnabled') === '1';
}
async function maybeCorrectVoiceText(text) {
  if (!text || !voiceCorrectEnabled() || !window.museDisplay.correctVoiceText) return text;
  showVoiceInputInterim(t('🎤 Gemini で文字起こしを補正中…'));
  noteVoiceActivity();
  try {
    const model = localStorage.getItem('museDisplayVoiceCorrectModel') || 'gemini-2.5-flash-lite';
    const hints = localStorage.getItem('museDisplayVoiceCorrectHints') || '';
    const r = await window.museDisplay.correctVoiceText({ text, model, hints, lang: voiceInputLang() });
    noteVoiceActivity();
    if (r && r.ok && typeof r.text === 'string' && r.text.trim()) {
      voiceInputDiag('correct-ok', { inLen: text.length, outLen: r.text.trim().length });
      return r.text.trim();
    }
    voiceInputDiag('correct-fallback', { error: (r && r.error) || 'unknown' });
    if (r && (r.error === 'no-key' || r.error === 'bad-key')) {
      showVoiceInputInterim(t('🎤 Gemini APIキーを確認してください（原文のまま入力しました）'), 6000);
    }
    return text;
  } catch (err) {
    voiceInputDiag('correct-error', { error: String(err && err.name || err) });
    return text;
  }
}
async function insertVoiceTextToChat(text) {
  const finalText = await maybeCorrectVoiceText(text);
  // 補正待ちの間に音声入力をオフにした場合は入力欄へ入れない
  if (!voiceInputWantOn) return false;
  // insertTextToChat が2通りの方法を試し、だめならコピーと通知まで行う。
  // ここで丸ごと再試行すると、遅れて入った文が二重になるのでしない。
  const ok = await insertTextToChat({ text: finalText, quote: false, spacing: false });
  voiceInputDiag(ok ? 'insert-ok' : 'insert-failed', { len: finalText.length });
  if (ok) {
    lastVoiceInsertedText = finalText;
    noteVoiceActivity();
    bubbleTranscript = finalText; // 吹き出しには確定した文を出す
    showVoiceInputInterim(iconMode ? finalText : t('🎤 聞き取り中（入れっぱなし）'));
    await armVoiceAutoSend(finalText);
  } else {
    showVoiceInputInterim(t('🎤 入力欄へ入れられませんでした（コピー済み）: ') + finalText, 8000);
  }
  return ok;
}
function voiceInputDiag(event, extra = {}) {
  // 本文は残さず、イベント名とエラー種別だけを診断ログに残す
  try {
    const key = 'museDisplayVoiceInputDiag';
    const log = JSON.parse(localStorage.getItem(key) || '[]');
    log.push({ t: new Date().toISOString(), event, ...extra });
    localStorage.setItem(key, JSON.stringify(log.slice(-80)));
  } catch { /* 診断ログの失敗で落とさない */ }
}
function renderVoiceInputBtn() {
  const overlayBtn = document.getElementById('btn-voice-input-overlay');
  if (overlayBtn) {
    overlayBtn.classList.toggle('listening', voiceInputWantOn);
    overlayBtn.setAttribute('aria-pressed', voiceInputWantOn ? 'true' : 'false');
    overlayBtn.title = voiceInputWantOn
      ? t('音声入力：入れっぱなし中（クリックで止める）')
      : t('音声入力を入れっぱなしにする');
  }
  if (!voiceInputBtn) return;
  voiceInputBtn.classList.toggle('listening', voiceInputWantOn);
  voiceInputBtn.classList.toggle('active', voiceInputWantOn);
  voiceInputBtn.setAttribute('aria-pressed', voiceInputWantOn ? 'true' : 'false');
  voiceInputBtn.title = voiceInputWantOn
    ? t('音声入力：入れっぱなし中（{engine}）{status}（クリックで止める）', {
      engine: voiceInputEngineLabel(),
      status: voiceInputStatusText ? t('（{text}）', { text: voiceInputStatusText }) : '',
    })
    : t('音声入力を入れっぱなしにする（{engine}、喋り終わっても止まらず、確定した文がチャット入力欄に入り、5秒無音で送信します。エンジンと自動送信は設定の音声タブで変更）', { engine: voiceInputEngineLabel() });
}
function updateVoiceInputMeter(rms) {
  if (!voiceInputMeterEl || !voiceInputMeterBarEl) return;
  const show = Boolean(voiceInputWantOn && !voiceInputPausedForSpeech && voiceMicStream);
  voiceInputMeterEl.hidden = !show;
  if (!show) {
    voiceInputMeterBarEl.style.width = '0%';
    voiceInputMeterBarEl.classList.remove('active');
    return;
  }
  // 通常発話の RMS（0.006〜0.08程度）が見やすく振れるよう対数寄りに伸ばす
  const level = Math.max(0, Math.min(1, Math.sqrt(Math.max(0, Number(rms) || 0) / 0.08)));
  voiceInputMeterBarEl.style.width = Math.round(level * 100) + '%';
  voiceInputMeterBarEl.classList.toggle('active', rms >= VOICE_ACTIVITY_RMS);
}
function showVoiceInputInterim(text, stickyMs = 0, isTranscript = false) {
  if (!voiceInputInterimEl) return;
  // 失敗表示（sticky）は、途中経過・聞き取り中表示で上書きしない
  if (!stickyMs && text && Date.now() < voiceInputStickyUntil) return;
  if (stickyMs > 0) voiceInputStickyUntil = Date.now() + stickyMs;
  clearTimeout(voiceInputInterimTimer);
  voiceInputInterimTimer = null;
  if (!text) {
    voiceInputInterimEl.hidden = true;
    if (voiceInputInterimTextEl) voiceInputInterimTextEl.textContent = '';
    else voiceInputInterimEl.textContent = '';
    return;
  }
  voiceInputInterimEl.hidden = false;
  if (voiceInputInterimTextEl) voiceInputInterimTextEl.textContent = text;
  else voiceInputInterimEl.textContent = text;
  // 吹き出しには、聞き取った文だけを出す（状態の文言は吹き出しの見出しが出す）
  if (isTranscript) {
    bubbleTranscript = text.replace(/^🎤 /, '');
  }
  clampVoiceInputInterimPos();
  if (stickyMs > 0) {
    voiceInputInterimTimer = setTimeout(() => showVoiceInputInterim(''), stickyMs);
  }
}
// 途中経過表示の位置。既定は入力欄の上の中央（CSS）。ドラッグで
// 動かした位置は保存し、次回も同じ場所に出す。ダブルクリックで既定に戻す。
const VOICE_INPUT_INTERIM_POS_KEY = 'museDisplayVoiceInputInterimPos';
function clampVoiceInputInterimPos() {
  if (!voiceInputInterimEl || voiceInputInterimEl.hidden) return;
  if (!voiceInputInterimEl.style.left) return; // 既定位置（CSS任せ）
  const rect = voiceInputInterimEl.getBoundingClientRect();
  const maxLeft = Math.max(0, window.innerWidth - rect.width);
  const maxTop = Math.max(0, window.innerHeight - rect.height);
  const left = Math.min(Math.max(0, rect.left), maxLeft);
  const top = Math.min(Math.max(0, rect.top), maxTop);
  voiceInputInterimEl.style.left = left + 'px';
  voiceInputInterimEl.style.top = top + 'px';
}
function applyVoiceInputInterimPos(left, top) {
  voiceInputInterimEl.style.left = left + 'px';
  voiceInputInterimEl.style.top = top + 'px';
  voiceInputInterimEl.style.bottom = 'auto';
  voiceInputInterimEl.style.transform = 'none';
  clampVoiceInputInterimPos();
}
function initVoiceInputInterimDrag() {
  if (!voiceInputInterimEl) return;
  voiceInputInterimEl.title = t('ドラッグで移動、ダブルクリックで元の位置に戻る');
  // 位置リセット（2026-12-17依頼）: 一度だけ保存位置を消して既定位置へ
  if (!localStorage.getItem('museDisplayVoicePosReset20261217')) {
    localStorage.removeItem(VOICE_INPUT_INTERIM_POS_KEY);
    localStorage.setItem('museDisplayVoicePosReset20261217', '1');
  }
  try {
    const saved = JSON.parse(localStorage.getItem(VOICE_INPUT_INTERIM_POS_KEY) || 'null');
    if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
      applyVoiceInputInterimPos(saved.left, saved.top);
    }
  } catch { /* 壊れた保存値は既定位置で開く */ }
  let drag = null;
  voiceInputInterimEl.addEventListener('pointerdown', (event) => {
    const rect = voiceInputInterimEl.getBoundingClientRect();
    drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    voiceInputInterimEl.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  voiceInputInterimEl.addEventListener('pointermove', (event) => {
    if (!drag) return;
    applyVoiceInputInterimPos(event.clientX - drag.dx, event.clientY - drag.dy);
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    const rect = voiceInputInterimEl.getBoundingClientRect();
    try {
      localStorage.setItem(VOICE_INPUT_INTERIM_POS_KEY,
        JSON.stringify({ left: Math.round(rect.left), top: Math.round(rect.top) }));
    } catch { /* 保存できなくても今回の位置は保つ */ }
  };
  voiceInputInterimEl.addEventListener('pointerup', endDrag);
  voiceInputInterimEl.addEventListener('pointercancel', endDrag);
  voiceInputInterimEl.addEventListener('dblclick', () => {
    try { localStorage.removeItem(VOICE_INPUT_INTERIM_POS_KEY); } catch { /* 無視 */ }
    voiceInputInterimEl.style.left = '';
    voiceInputInterimEl.style.top = '';
    voiceInputInterimEl.style.bottom = '';
    voiceInputInterimEl.style.transform = '';
  });
  window.addEventListener('resize', clampVoiceInputInterimPos);
}
initVoiceInputInterimDrag();
function voiceOutputPlaying() {
  // 読み上げ中・通知音再生中はマイクを止める（自分の声の拾い直し防止）。
  // 合成待ち・チャンクの合間も含めるため、キューに残りがあれば再生中扱い。
  if (speechPlaying || speechQueue.length > 0) return true;
  return Boolean(approvalSound && !approvalSound.paused && !approvalSound.ended);
}
// ---- マイク取得（16kHz mono Float32 PCM をメインプロセスへ送る） ----
let voiceMicStream = null;
let voiceMicContext = null;
let voiceMicNode = null;
let voiceMicStarting = null;
async function startVoiceMic() {
  if (voiceMicStream || voiceMicStarting) return voiceMicStarting;
  voiceMicStarting = (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (!voiceInputWantOn) { stream.getTracks().forEach((t) => t.stop()); return; }
    const context = new AudioContext({ sampleRate: 16000 });
    // トレイ・ショートカットキーからのオンでは、この画面に
    // ユーザー操作が無いため suspended で始まる場合がある。明示的に再開する。
    if (context.state === 'suspended') context.resume().catch(() => {});
    const source = context.createMediaStreamSource(stream);
    // ScriptProcessor は非推奨だが、AudioWorklet の別ファイル無しで
    // 確実に PCM を取り出せる。バッファは 4096（16kHz で約0.25秒）。
    const node = context.createScriptProcessor(4096, 1, 1);
    const silent = context.createGain();
    silent.gain.value = 0;
    node.onaudioprocess = (event) => {
      if (!voiceInputWantOn) return;
      // 読み上げ中は止める。ただしローカル認識では「止めて」を聞くため流し続ける
      // （確定文は「止めて」以外捨てる。下の final の処理）
      if (voiceInputPausedForSpeech && !voiceListensDuringOutput()) return;
      const input = event.inputBuffer.getChannelData(0);
      // 5秒無音判定用に、発話らしい音量なら無音タイマーを数え直す
      let sumSq = 0;
      let peak = 0;
      for (let i = 0; i < input.length; i += 1) {
        sumSq += input[i] * input[i];
        peak = Math.max(peak, Math.abs(input[i]));
      }
      const rms = Math.sqrt(sumSq / Math.max(1, input.length));
      updateVoiceInputMeter(rms);
      if (rms >= VOICE_ACTIVITY_RMS || (rms >= 0.004 && peak >= 0.025)) {
        noteVoiceActivity();
      }
      let samples = input;
      if (context.sampleRate !== 16000) {
        // 16kHz で開けなかった環境向けの簡易リサンプル（線形補間）
        const ratio = context.sampleRate / 16000;
        const out = new Float32Array(Math.floor(input.length / ratio));
        for (let i = 0; i < out.length; i += 1) {
          const pos = i * ratio;
          const idx = Math.floor(pos);
          const frac = pos - idx;
          out[i] = input[idx] * (1 - frac) + (input[idx + 1] || 0) * frac;
        }
        samples = out;
      }
      // IPC で送るためコピーする（元のバッファは再利用される）
      window.museDisplay.sendVoiceAudio(samples.slice().buffer);
    };
    source.connect(node);
    node.connect(silent);
    silent.connect(context.destination);
    voiceMicStream = stream;
    voiceMicContext = context;
    voiceMicNode = node;
    // マイクが抜ける等で止まったら、入れっぱなしのまま開き直す
    stream.getAudioTracks().forEach((track) => {
      track.addEventListener('ended', () => {
        if (!voiceInputWantOn) return;
        stopVoiceMic();
        voiceInputDiag('mic-ended');
        setTimeout(() => { if (voiceInputWantOn) startVoiceMic().catch(() => {}); }, 1000);
      });
    });
  })();
  try {
    await voiceMicStarting;
  } catch (err) {
    voiceInputDiag('mic-failed', { error: String(err && err.name || err) });
    voiceInputFailed(t('マイクを開けません。マイクの接続とWindowsのマイク設定を確認してください'));
    window.museDisplay.setVoiceInput(false, voiceInputEngine, voiceInputLang()).catch(() => {});
  } finally {
    voiceMicStarting = null;
  }
}
function stopVoiceMic() {
  if (voiceMicNode) { try { voiceMicNode.disconnect(); } catch { /* 無視 */ } voiceMicNode = null; }
  if (voiceMicStream) { voiceMicStream.getTracks().forEach((t) => t.stop()); voiceMicStream = null; }
  if (voiceMicContext) { voiceMicContext.close().catch(() => {}); voiceMicContext = null; }
  updateVoiceInputMeter(0);
}
function setVoiceInputOn(on) {
  voiceInputWantOn = on;
  cancelVoiceAutoSend(on ? 'restart' : 'off');
  if (on) voiceInputLastActivityAt = Date.now();
  localStorage.setItem('museDisplayVoiceInputAlwaysOn', on ? '1' : '0');
  voiceInputPausedForSpeech = false;
  voiceInputStatusText = on ? t('起動中') : '';
  voiceInputDiag(on ? 'toggle-on' : 'stop');
  renderVoiceInputBtn();
  showVoiceInputInterim(on ? t('🎤 音声入力を起動しています') : '');
  if (on) startVoiceMic(); else stopVoiceMic();
  if (!on && museMicEngine()) museMicRelease().catch(() => {});
  window.museDisplay.setVoiceInput(on, voiceInputEngine, voiceInputLang()).catch((err) => {
    voiceInputDiag('set-failed', { error: String(err && err.name || err) });
  });
}
function voiceInputFailed(message) {
  voiceInputWantOn = false;
  cancelVoiceAutoSend('failed');
  localStorage.setItem('museDisplayVoiceInputAlwaysOn', '0');
  voiceInputStatusText = '';
  renderVoiceInputBtn();
  showVoiceInputInterim('🎤 ' + message, 10000);
}
// ---- 音声入力：muse.ai 自身のマイクを使うエンジン（muse-ai） ----
// muse.ai のマイク（入力欄右の「メッセージを音声入力」）は、音声を Meta の
// 音声認識（wss://shortwave.meta.ai/voyager/...）へ流して文字にする
// （2026-12-17 実機で確認）。録音中は入力欄が消え、「録音をキャンセル」
// 「録音を停止」「送信」が出る。「録音を停止」で認識した文が入力欄に入り、
// 録音中の「送信」は録音を止めてそのまま送信する（muse.ai のコードで確認）。
// ここでは話し終わり（ワーカーの VAD が出す utterance）で「録音を停止」を
// 押し、文が入ったらすぐ録音を始め直して入れっぱなしにする。
// ボタンは aria-label で探す。muse.ai の画面が変わると動かなくなる。
function museMicScript(action, sentText = '') {
  return `(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
    // 見えているものを優先。アイコンモードでチャット画面が隠れているときは
    // 大きさが0になるので、見えるものが無ければ最後の一致を使う
    // 日本語の aria-label は実機で確認済み（2026-12-17）。英語表示のときの
    // aria-label は未確認（推測）で、ありそうな言い方を正規表現で受ける
    const byLabel = (re) => {
      const all = [...document.querySelectorAll('[aria-label]')]
        .filter((el) => re.test((el.getAttribute('aria-label') || '').trim()));
      return all.filter(vis).pop() || all.pop() || null;
    };
    const mic = byLabel(/^(メッセージを音声入力|(start )?voice (input|typing|message)( for message)?|dictate( message)?|use microphone|start recording)$/i);
    const stop = byLabel(/^(録音を停止|stop recording|stop dictation)$/i);
    const cancel = byLabel(/^(録音をキャンセル|cancel recording|cancel dictation|discard recording)$/i);
    const ta = document.querySelector('textarea');
    const state = { recording: Boolean(stop), canStart: Boolean(mic) && !stop, text: ta ? ta.value : null, clicked: false };
    const action = ${JSON.stringify(action)};
    if (action === 'start' && state.canStart) { mic.click(); state.clicked = true; }
    if (action === 'stop' && stop) { stop.click(); state.clicked = true; }
    if (action === 'cancel' && cancel) { cancel.click(); state.clicked = true; }
    if (action === 'send' && stop) {
      const send = byLabel(/^(送信|send( message)?)$/i);
      if (send) {
        // 録音中は入力欄が無く送った文を控えられないので、ここで控える
        // （読み上げで自分の発言を読まないため。CHAT_REPLY_SCRIPT が使う）
        const sent = ${JSON.stringify(sentText)}.replace(/\\s+/g, '');
        if (sent && Array.isArray(window.__museDisplaySentTexts)) {
          window.__museDisplaySentTexts.push({ t: sent, at: Date.now() });
        }
        send.click();
        state.clicked = true;
      }
    }
    return state;
  })()`;
}
let museMicBusy = false; // 開始・停止・送信の操作中
let museMicRecording = false;
let museMicSpeechSinceStart = false; // 録音を始めてから発話を検知したか
let museMicStartClickedAt = 0;
let museMicDraftAtStart = ''; // 録音を始めた時点の入力欄（足された分を求める用）
let museMicMissing = 0;
let museMicLastText = ''; // 最後に確定した時点の入力欄（自動送信で控える用）
function museMicEngine() { return voiceInputEngine === 'muse-ai'; }
async function museMicRun(action, sentText) {
  try {
    return await chatWebview.executeJavaScript(museMicScript(action, sentText), true);
  } catch { return null; }
}
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
async function museMicEnsureRecording() {
  if (museMicBusy || !voiceInputWantOn || !museMicEngine()) return;
  if (voiceInputPausedForSpeech || voiceOutputPlaying() || voiceAutoSendSending) return;
  museMicBusy = true;
  try {
    const st = await museMicRun('state');
    if (!st) return;
    if (st.recording) { museMicRecording = true; museMicMissing = 0; return; }
    museMicRecording = false;
    // 押した直後は録音の画面に変わるまで少しかかる（押し直すと止まる）
    if (Date.now() - museMicStartClickedAt < 5000) return;
    if (!st.canStart) {
      museMicMissing += 1;
      if (museMicMissing === 5) {
        voiceInputDiag('muse-no-button');
        showVoiceInputInterim(t('🎤 muse.ai のマイクボタンが見つかりません（チャット画面を開いてください）'), 8000);
      }
      return;
    }
    museMicDraftAtStart = st.text || '';
    const res = await museMicRun('start');
    if (res && res.clicked) {
      museMicStartClickedAt = Date.now();
      museMicSpeechSinceStart = false;
      museMicMissing = 0;
      voiceInputDiag('muse-start');
      voiceInputStatusText = t('聞き取り中');
      renderVoiceInputBtn();
    }
  } finally {
    museMicBusy = false;
  }
}
// 話し終わり：「録音を停止」を押して、認識した文を入力欄に入れる。
// keepGoing=false（読み上げ・オフ・エンジン切替）のときは始め直さない。
async function museMicCommit(keepGoing = true) {
  for (let i = 0; i < 20 && museMicBusy; i += 1) await sleepMs(250);
  if (museMicBusy) return;
  museMicBusy = true;
  voiceFinalInsertPending += 1;
  try {
    const st = await museMicRun('stop');
    if (!st || !st.clicked) return;
    museMicRecording = false;
    voiceInputDiag('muse-stop');
    // 認識の確定を待つ（入力欄が戻ってくるまで。最大15秒）
    let text = null;
    for (let i = 0; i < 60; i += 1) {
      await sleepMs(250);
      const s = await museMicRun('state');
      if (s && !s.recording && s.text !== null) { text = s.text; break; }
    }
    if (text === null) {
      voiceInputDiag('muse-stop-timeout');
      return;
    }
    museMicLastText = text;
    const draft = museMicDraftAtStart;
    let added = (text.startsWith(draft) ? text.slice(draft.length) : text).trim();
    museMicSpeechSinceStart = false;
    if (!added) return;
    const command = voiceCommandOf(added);
    if (command && keepGoing) {
      // 合図の言葉は入力欄から取り除いてから操作する（録音の再開前なので入力欄が見えている）
      await setChatInputText(draft);
      museMicLastText = draft;
      await runVoiceCommand(command);
      return;
    }
    voiceInputDiag('final', { len: added.length });
    bubbleTranscript = added;
    if (keepGoing) {
      if (voiceCorrectEnabled()) {
        const corrected = await maybeCorrectVoiceText(added);
        if (corrected && corrected !== added) {
          const sep = draft && !/[\s\u3000]$/.test(draft) ? ' ' : '';
          const replaced = draft + sep + corrected;
          if (await setChatInputText(replaced)) {
            museMicLastText = replaced;
            added = corrected;
          }
        }
      }
      lastVoiceInsertedText = added;
      showVoiceInputInterim('🎤 ' + added, 0, true);
      await armVoiceAutoSend(added);
    }
  } finally {
    voiceFinalInsertPending -= 1;
    museMicBusy = false;
  }
  if (keepGoing) museMicEnsureRecording();
}
// 読み上げ・オフ・エンジン切替で録音をやめる。喋った分があれば入力欄に
// 入れ（送らない）、無ければ取り消す。
async function museMicRelease() {
  if (!museMicRecording && !museMicBusy) {
    const st = await museMicRun('state');
    if (!st || !st.recording) return;
  }
  if (museMicSpeechSinceStart) {
    await museMicCommit(false);
    return;
  }
  for (let i = 0; i < 20 && museMicBusy; i += 1) await sleepMs(250);
  const st = await museMicRun('cancel');
  if (st && st.clicked) voiceInputDiag('muse-cancel');
  museMicRecording = false;
}
// 録音中の自動送信は、録音バーの「送信」を押す（入力欄が無いため）。
// 録音中でなければ false を返し、通常どおり Enter で送る。
async function museMicAutoSend(draft) {
  const st = await museMicRun('state');
  if (!st || !st.recording) return false;
  museMicBusy = true;
  try {
    const res = await museMicRun('send', draft);
    if (!res || !res.clicked) {
      voiceInputDiag('auto-send-failed', { reason: 'muse-no-send' });
      showVoiceInputInterim(t('🎤 自動送信できませんでした。送信ボタンを押してください'), 8000);
      return true;
    }
    museMicRecording = false;
    for (let i = 0; i < 40; i += 1) {
      await sleepMs(250);
      const s = await museMicRun('state');
      if (s && !s.recording && s.text !== null) {
        if (s.text.trim()) {
          voiceInputDiag('auto-send-failed', { reason: 'not-cleared', len: s.text.length });
          showVoiceInputInterim(t('🎤 自動送信できませんでした。Enterを押してください'), 8000);
        } else {
          voiceInputDiag('auto-send-ok', { len: draft.length, via: 'muse' });
          showVoiceInputInterim(t('🎤 送信しました（聞き取り中）'));
        }
        return true;
      }
    }
    voiceInputDiag('auto-send-failed', { reason: 'muse-timeout' });
    return true;
  } finally {
    museMicBusy = false;
  }
}
setInterval(() => {
  if (voiceInputWantOn && museMicEngine()) museMicEnsureRecording().catch(() => {});
}, 1000);
window.museDisplay.onVoiceInputEvent((ev) => {
  if (!voiceInputWantOn || !ev) return;
  if (ev.type === 'ready') {
    voiceInputStatusText = voiceInputPausedForSpeech ? t('読み上げ中は一時停止') : t('聞き取り中');
    voiceInputDiag('start');
    renderVoiceInputBtn();
    if (!voiceInputPausedForSpeech) showVoiceInputInterim(t('🎤 聞き取り中（入れっぱなし）'));
  } else if (ev.type === 'status') {
    // モデルの初回ダウンロード等
    voiceInputStatusText = t('モデル準備中');
    renderVoiceInputBtn();
    showVoiceInputInterim('🎤 ' + String(ev.text || ''));
  } else if (ev.type === 'notice') {
    // 起動後に知らせたいこと（英語なのに日本語専用のエンジン、など）。しばらく残す
    showVoiceInputInterim('🎤 ' + String(ev.text || ''), 8000);
  } else if (ev.type === 'hypothesis') {
    if (voiceInputPausedForSpeech || voiceOutputPlaying()) return;
    noteVoiceActivity(); // VADが発話を検知したので無音タイマーを数え直す
    if (museMicEngine()) museMicSpeechSinceStart = true;
    const text = String(ev.text || '').trim();
    if (text) showVoiceInputInterim('🎤 ' + text, 0, true);
  } else if (ev.type === 'utterance') {
    // muse.ai エンジン：話し終わり。録音を止めて文を入力欄に入れる
    if (!museMicEngine() || voiceInputPausedForSpeech || voiceOutputPlaying()) return;
    noteVoiceActivity();
    museMicCommit(true).catch(() => {});
  } else if (ev.type === 'final') {
    const text = String(ev.text || '').trim();
    if (!text) return;
    const command = voiceCommandOf(text);
    if (command === 'stop' || command === 'skip') {
      // 読み上げ中でも受け付ける（ローカル認識は読み上げ中も聞いている）
      runVoiceCommand(command).catch(() => {});
      return;
    }
    if (voiceInputPausedForSpeech || voiceOutputPlaying()) {
      // 読み上げの声を拾った可能性が高いので入れない
      voiceInputDiag('drop-during-output', { len: text.length });
      return;
    }
    if (voiceInputResumeAt && Date.now() - voiceInputResumeAt < 1500) {
      // 再開直後に届いた確定文は、読み上げの残響を認識したものが
      // 遅れて届いた可能性が高い（再開後の発話は確定までもっとかかる）
      voiceInputDiag('drop-after-output', { len: text.length });
      return;
    }
    if (command) {
      // 入力中の確定文が入り終わってから操作する
      voiceInputInsertChain = voiceInputInsertChain.then(() => runVoiceCommand(command)).catch(() => {});
      return;
    }
    voiceInputDiag('final', { len: text.length });
    showVoiceInputInterim(t('🎤 聞き取り中（入れっぱなし）'));
    // 確定文が続けて来ても順番どおり入るよう直列化する。
    // 挿入が終わるまでは5秒無音でもEnterしない。
    voiceFinalInsertPending += 1;
    voiceInputInsertChain = voiceInputInsertChain
      .then(() => insertVoiceTextToChat(text))
      .catch((err) => {
        voiceInputDiag('insert-error', { error: String(err && err.name || err) });
        showVoiceInputInterim(t('🎤 入力欄へ入れられませんでした: ') + text, 8000);
      })
      .finally(() => { voiceFinalInsertPending -= 1; });
  } else if (ev.type === 'dropped') {
    // ワーカー側で幻聴・残響として捨てた区間（本文は残さない）
    voiceInputDiag('dropped', {
      reason: String(ev.reason || 'unknown'),
      len: ev.len || 0,
      seconds: ev.seconds || 0,
      rms: ev.rms || 0,
    });
  } else if (ev.type === 'error') {
    voiceInputDiag('error', { error: String(ev.error || 'unknown') });
    const cloudMessages = {
      'no-key': t('Gemini APIキーが未設定です。設定の音声タブで登録してください'),
      'bad-key': t('Gemini APIキーが無効か、権限がありません'),
      quota: t('Gemini の利用上限に達しました。しばらく待つか、プランを確認してください'),
      cloud: t('Gemini での文字起こしに失敗しました'),
    };
    voiceInputStatusText = ev.error === 'model'
      ? t('モデルのダウンロードに失敗しました。ネット接続を確認してください')
      : cloudMessages[ev.error] || t('再開待ち（{error}）', { error: ev.error });
    renderVoiceInputBtn();
    if (ev.error === 'model' || ev.error === 'init' || ev.error === 'load'
      || ev.error === 'exited' || ev.error === 'decode' || ev.error === 'spawn'
      || cloudMessages[ev.error]) {
      showVoiceInputInterim('🎤 ' + voiceInputStatusText
        + (ev.message ? '（' + String(ev.message).slice(0, 120) + '）' : ''), 8000);
    }
  } else if (ev.type === 'restarting') {
    voiceInputStatusText = t('自動で入れ直します');
    renderVoiceInputBtn();
    showVoiceInputInterim(t('🎤 音声入力を入れ直しています'));
  }
});
if (voiceInputBtn) {
  voiceInputBtn.addEventListener('click', () => setVoiceInputOn(!voiceInputWantOn));
}
const voiceOverlayBtn = document.getElementById('btn-voice-input-overlay');
if (voiceOverlayBtn) {
  voiceOverlayBtn.addEventListener('click', () => setVoiceInputOn(!voiceInputWantOn));
}
const approvalOverlayBtn = document.getElementById('btn-approval-overlay');
if (approvalOverlayBtn) {
  approvalOverlayBtn.addEventListener('click', () => {
    const target = document.getElementById('btn-approval');
    if (target) target.click();
  });
}
const speechStopOverlayBtn = document.getElementById('btn-speech-stop-overlay');
if (speechStopOverlayBtn) {
  speechStopOverlayBtn.addEventListener('click', () => {
    const target = document.getElementById('btn-speech-stop');
    if (target) target.click();
  });
}
document.querySelectorAll('.overlay-btn').forEach((overlayBtn) => {
  overlayBtn.addEventListener('click', () => {
    const target = document.getElementById(overlayBtn.dataset.target);
    if (target) target.click();
  });
});
// アイコンは個別に掴んで自由に移動できる（位置は保存、ダブルクリックでそのアイコンだけ戻る）
try {
  const saved = JSON.parse(localStorage.getItem('overlayOffsets') || 'null');
  if (saved && typeof saved === 'object') window.__overlayOffsets = saved;
} catch { /* 続行 */ }
if (!window.__overlayOffsets) window.__overlayOffsets = {};
// 初期状態：今の並びを初期状態として保存しておき、🧩整頓ボタンで
// この状態に戻す（ユーザー指示 2026-12-18）。未保存のときだけ今の並びを取り込む。
try {
  if (!localStorage.getItem('museDisplayDefaultLayout')) {
    localStorage.setItem('museDisplayDefaultLayout', JSON.stringify(window.__overlayOffsets || {}));
  }
} catch { /* 続行 */ }
window.__defaultOverlayLayout = () => {
  try {
    const saved = JSON.parse(localStorage.getItem('museDisplayDefaultLayout') || 'null');
    if (saved && typeof saved === 'object') return saved;
  } catch { /* 続行 */ }
  return {};
};
(() => {
  let drag = null;
  const selector = '#btn-voice-input-overlay, #btn-approval-overlay, #btn-speech-stop-overlay, #btn-tidy-overlay, #btn-task-approval-overlay, #btn-muse-handoff-overlay, #btn-muse-result-overlay, #btn-resume-overlay, #btn-app-restart-last-overlay, #btn-bugfix-overlay, #btn-memorize-layout-overlay, .overlay-btn';
  const bindOverlayDrag = (el) => {
    const key = el.id || el.dataset.target;
    el.style.cursor = 'grab';
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => {
      window.__overlayDragging = true;
      drag = { key, el, x: e.clientX, y: e.clientY, moved: false,
        base: { ...(window.__overlayOffsets[key] || { x: 0, y: 0 }) },
        startLeft: parseFloat(el.style.left) || 0, startTop: parseFloat(el.style.top) || 0 };
      el.style.cursor = 'grabbing';
      el.style.zIndex = '40';
      el.style.transform = 'scale(1.15)';
      try { el.setPointerCapture(e.pointerId); } catch { /* 続行 */ }
    });
    el.addEventListener('dblclick', () => {
      delete window.__overlayOffsets[key];
      try { localStorage.setItem('overlayOffsets', JSON.stringify(window.__overlayOffsets)); } catch { /* 続行 */ }
      reportChatInputLayout().catch(() => {});
    });
  };
  window.__bindOverlayDrag = bindOverlayDrag;
  document.querySelectorAll(selector).forEach(bindOverlayDrag);
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    window.__overlayOffsets[drag.key] = { x: drag.base.x + dx, y: drag.base.y + dy };
    // 非同期の再配置を待たず、その場で直接動かす（掴んだ感を出す）
    drag.el.style.left = (drag.startLeft + dx) + 'px';
    drag.el.style.top = (drag.startTop + dy) + 'px';
    if (drag.el === museResultBtn) placeMuseResultClearBtn();
  });
  const finishOverlayDrag = (completed) => {
    if (!drag) return;
    drag.el.style.cursor = 'grab';
    drag.el.style.zIndex = '';
    drag.el.style.transform = '';
    if (completed && drag.moved) {
      try { localStorage.setItem('overlayOffsets', JSON.stringify(window.__overlayOffsets)); } catch { /* 続行 */ }
      const block = (e) => { e.stopPropagation(); e.preventDefault(); window.removeEventListener('click', block, true); };
      window.addEventListener('click', block, true);
      setTimeout(() => window.removeEventListener('click', block, true), 300);
    }
    // pointerup が来ないまま終わる経路（pointercancel・ウィンドウの
    // フォーカス喪失）でも必ずドラッグ中フラグを下ろす。下ろし忘れると
    // positionVoiceOverlay が二度と動かず、アイコンが固まったままになる
    window.__overlayDragging = false;
    drag = null;
    reportChatInputLayout().catch(() => {});
  };
  window.addEventListener('pointerup', () => finishOverlayDrag(true));
  window.addEventListener('pointercancel', () => finishOverlayDrag(false));
  window.addEventListener('blur', () => finishOverlayDrag(false));
})();
// ---- ユーザーが自作する送信ボタン（設定の入力文タブで編集） ----
function loadCustomButtons() {
  if (typeof window.seedDefaultCustomButtons === 'function') window.seedDefaultCustomButtons();
  try {
    const parsed = JSON.parse(localStorage.getItem('museDisplayCustomButtons') || '[]');
    if (!Array.isArray(parsed)) return [];
    const TEXT_ACTIONS = ['send', 'insert', 'openUrl', 'openPath'];
    return parsed.filter((b) => {
      if (!b || typeof b !== 'object') return false;
      const action = typeof b.action === 'string' ? b.action : 'send';
      if (TEXT_ACTIONS.includes(action)) return typeof b.text === 'string' && Boolean(b.text.trim());
      return true;
    });
  } catch { return []; }
}
const CUSTOM_ACTION_LABELS = {
  'send': 'テキストを送信',
  'insert': 'テキストを入力だけ',
  'resume': '「再開」を送信',
  'enter': 'Enterで送信',
  'clear': '入力欄をクリア',
  'datetime': '日時を入力',
  'paste': 'クリップボードを貼り付け',
  'speechToggle': '読み上げON/OFF',
  'speechStop': '読み上げ停止',
  'speechSkip': '読み上げを次へ',
  'speechReplay': '読み上げをもう一度',
  'voiceToggle': '音声入力ON/OFF',
  'soundToggle': '効果音ON/OFF',
  'settings': '設定を開く',
  'iconMode': 'アイコンモードにする',
  'pin': '最前面の固定ON/OFF',
  'minimize': '最小化',
  'maximize': '最大化／戻す',
  'reload': 'チャットを再読み込み',
  'browser': 'チャットをブラウザで開く',
  'relaunch': 'アプリを再起動',
  'openUrl': 'URLを開く',
  'openPath': 'ファイル・アプリを開く',
  'approval': '承認を表示',
  'stream': '配信中モードON/OFF',
  'folders': '許可フォルダーを開く',
  'closeApp': 'アプリを閉じる',
  'memorize': 'アイコンの今の位置を記憶する',
  'restoreLayout': 'アイコン整列順序と位置を戻す',
  'tidy': 'ボタンを整頓',
  'recallText': '文字入りボタンを呼び戻す',
};
// 文字入りボタンを画面内へ呼び戻す。配置の基準（入力枠まわり）が動くと、
// 大きなずらし量を持つ文字入りボタンが画面外へ出て見えなくなることが
// あるため（2026-12-22 実機で発生）、元のアイコン列のすぐ下の段へ、
// 今の左右の順番のまま並べ直す。
function recallTextButtons() {
  const textEls = [...document.querySelectorAll('.custom-overlay-btn:not(.custom-btn-iconstyle)')]
    .filter((el) => !el.hidden && el.style.left && el.style.top);
  if (textEls.length === 0) return;
  const items = textEls.map((el) => {
    const r = el.getBoundingClientRect();
    return { el, key: el.id || el.dataset.target, left: r.left, width: r.width || 60, height: r.height || 22 };
  }).filter((it) => it.key);
  if (items.length === 0) return;
  items.sort((a, b) => a.left - b.left);
  let targetTop = null;
  const voiceBtn = document.getElementById('btn-voice-input-overlay');
  if (voiceBtn && !voiceBtn.hidden) {
    const vr = voiceBtn.getBoundingClientRect();
    if (vr.height > 0) targetTop = Math.round(vr.bottom + 4);
  }
  if (targetTop === null) targetTop = window.innerHeight - 110;
  const rowHeight = items[0].height;
  if (targetTop + rowHeight > window.innerHeight - 4) targetTop = window.innerHeight - rowHeight - 4;
  if (targetTop < 4) targetTop = 4;
  const offsets = window.__overlayOffsets || (window.__overlayOffsets = {});
  const maxRight = window.innerWidth - 4;
  const maxStart = Math.max(4, maxRight - items[0].width);
  let nextLeft = Math.min(Math.max(4, Math.round(items[0].left)), maxStart);
  let rowTop = targetTop;
  for (const it of items) {
    if (nextLeft + it.width > maxRight && nextLeft > 4) {
      rowTop += it.height + 6;
      nextLeft = 4;
    }
    const curLeft = parseFloat(it.el.style.left);
    const curTop = parseFloat(it.el.style.top);
    if (!Number.isFinite(curLeft) || !Number.isFinite(curTop)) continue;
    const cur = offsets[it.key] || { x: 0, y: 0 };
    offsets[it.key] = {
      x: Math.round(cur.x + (nextLeft - curLeft)),
      y: Math.round(cur.y + (rowTop - curTop)),
    };
    nextLeft += it.width + 6;
  }
  try { localStorage.setItem('overlayOffsets', JSON.stringify(offsets)); } catch { /* 続行 */ }
  if (typeof reportChatInputLayout === 'function') reportChatInputLayout().catch(() => {});
}

async function runCustomButtonAction(entry) {
  const action = typeof entry.action === 'string' ? entry.action : 'send';
  const text = typeof entry.text === 'string' ? entry.text : '';
  const clickById = (id) => { const el = document.getElementById(id); if (el) el.click(); };
  try {
    switch (action) {
      case 'insert': await insertTextToChat({ text, quote: false, spacing: false, autoSend: false }); break;
      case 'resume': await sendResumeMessage(); break;
      case 'enter': {
        chatWebview.focus();
        const focused = await chatWebview.executeJavaScript(CHAT_FOCUS_SCRIPT, true);
        if (focused && focused.ok) {
          chatWebview.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
          chatWebview.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
        }
        break;
      }
      case 'clear': if (typeof setChatInputText === 'function') await setChatInputText(''); break;
      case 'datetime': {
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const s = d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        await insertTextToChat({ text: s, quote: false, spacing: false, autoSend: false });
        break;
      }
      case 'paste': {
        const clip = await navigator.clipboard.readText();
        if (clip) await insertTextToChat({ text: clip, quote: false, spacing: false, autoSend: false });
        break;
      }
      case 'speechToggle': clickById('btn-speech-toggle'); break;
      case 'speechStop': stopSpeech(); break;
      case 'speechSkip': skipCurrentSpeech(); break;
      case 'speechReplay': replayLastSpeech(); break;
      case 'voiceToggle': setVoiceInputOn(!voiceInputWantOn); break;
      case 'soundToggle': clickById('btn-sound'); break;
      case 'settings': clickById('btn-settings'); break;
      case 'iconMode': setIconMode(true); break;
      case 'pin': clickById('btn-pin'); break;
      case 'minimize': window.museDisplay.minimize(); break;
      case 'maximize': clickById('btn-max'); break;
      case 'reload': chatWebview.reload(); break;
      case 'browser': window.museDisplay.openChatInBrowser(); break;
      case 'relaunch': window.museDisplay.relaunchApp(); break;
      case 'openUrl': if (window.museDisplay.openExternalUrl) await window.museDisplay.openExternalUrl(text); break;
      case 'openPath': if (window.museDisplay.openPath) await window.museDisplay.openPath(text); break;
      case 'approval': clickById('btn-approval-overlay'); break;
      case 'stream': clickById('btn-stream'); break;
      case 'folders': clickById('btn-folders'); break;
      case 'closeApp': window.museDisplay.close(); break;
      case 'memorize': memorizeOverlayLayout(); break;
      case 'tidy': tidyOverlayLayout(); break;
      case 'recallText': recallTextButtons(); break;
      case 'restoreLayout': {
        window.__overlayOffsets = JSON.parse(JSON.stringify(window.__defaultOverlayLayout()));
        try { localStorage.setItem('overlayOffsets', JSON.stringify(window.__overlayOffsets)); } catch { /* 続行 */ }
        if (typeof reportChatInputLayout === 'function') { try { await reportChatInputLayout(); } catch { /* 続行 */ } }
        break;
      }
      default: await insertTextToChat({ text, quote: false, spacing: false, autoSend: true }); break;
    }
  } catch { /* 失敗しても落とさない */ }
}
const customButtonTimers = new WeakMap();
function buildCustomButtons() {
  document.querySelectorAll('.custom-overlay-btn').forEach((el) => el.remove());
  const customEntries = loadCustomButtons();
  // 位置のキーを並び順（btn-custom-<番号>）からボタン固定のIDへ移す。
  // 番号で覚えていると、ボタンの追加・削除で保存位置が別のボタンへずれる。
  // 固定IDのボタンに番号キーの保存位置があれば、一度だけ引き継ぐ
  // （現在の並びと💾記憶レイアウトの両方）。
  try {
    const adopt = (offs) => {
      let changed = false;
      customEntries.forEach((entry, i) => {
        if (!entry || typeof entry.id !== 'string' || !entry.id) return;
        const newKey = 'btn-custom-' + entry.id;
        const oldKey = 'btn-custom-' + i;
        if (offs[newKey] === undefined && offs[oldKey] !== undefined) {
          offs[newKey] = offs[oldKey];
          delete offs[oldKey];
          changed = true;
        }
      });
      return changed;
    };
    if (!window.__overlayOffsets) window.__overlayOffsets = {};
    if (adopt(window.__overlayOffsets)) {
      try { localStorage.setItem('overlayOffsets', JSON.stringify(window.__overlayOffsets)); } catch { /* 続行 */ }
    }
    try {
      const memo = JSON.parse(localStorage.getItem('museDisplayDefaultLayout') || 'null');
      if (memo && typeof memo === 'object' && adopt(memo)) {
        localStorage.setItem('museDisplayDefaultLayout', JSON.stringify(memo));
      }
    } catch { /* 続行 */ }
  } catch { /* 続行 */ }
  customEntries.forEach((entry, i) => {
    const btn = document.createElement('button');
    btn.className = 'custom-overlay-btn';
    btn.id = entry.id ? 'btn-custom-' + entry.id : 'btn-custom-' + i;
    const entryAction = typeof entry.action === 'string' ? entry.action : 'send';
    const labelText = (entry.label && entry.label.trim()) || entry.text || t(CUSTOM_ACTION_LABELS[entryAction] || 'カスタムボタン');
    const mode = entry.display === 'icon' || entry.display === 'text' ? entry.display : 'both';
    const bundledIcon = Boolean(entry.icon) && Array.isArray(window.MUSE_ICON_CODES) && window.MUSE_ICON_CODES.includes(entry.icon);
    const showIcon = mode !== 'text' && Boolean(entry.icon && entry.icon.trim());
    const showText = mode !== 'icon' || !showIcon;
    if (bundledIcon && showIcon) {
      const im = document.createElement('img');
      im.src = '../assets/icons/' + entry.icon + '.png';
      im.alt = '';
      im.className = 'custom-btn-icon';
      im.draggable = false;
      btn.appendChild(im);
      if (showText) btn.appendChild(document.createTextNode(labelText));
    } else {
      const parts = [];
      if (showIcon) parts.push(entry.icon.trim());
      if (showText) parts.push(labelText);
      btn.textContent = parts.join(' ');
    }
    if (mode === 'icon' && showIcon && !showText) btn.classList.add('custom-btn-iconstyle');
    if (entry.color) btn.style.background = entry.color;
    btn.title = entry.text || labelText;
    btn.hidden = true;
    let inserting = false;
    btn.addEventListener('click', (e) => {
      const old = customButtonTimers.get(btn);
      if (old) clearTimeout(old);
      if (e.detail > 1) return;
      customButtonTimers.set(btn, setTimeout(async () => {
        if (inserting) return;
        inserting = true;
        try {
          await runCustomButtonAction(entry);
        } finally {
          inserting = false;
        }
      }, 350));
    });
    btn.addEventListener('dblclick', () => {
      const old = customButtonTimers.get(btn);
      if (old) clearTimeout(old);
    });
    document.body.appendChild(btn);
    if (window.__bindOverlayDrag) window.__bindOverlayDrag(btn);
  });
  window.__customButtonHidden = customEntries.map((entry) => entry.hidden === true);
  reportChatInputLayout().catch(() => {});
}
buildCustomButtons();
if (window.museDisplay.onSettingsChanged) {
  window.museDisplay.onSettingsChanged(() => buildCustomButtons());
}

// 設定（音声タブ）でエンジンか認識言語が変わったら即時反映する。オンの最中なら
// 新しいエンジンで起動し直す（初回はモデルのダウンロード進捗が出る）。
let voiceInputLastLang = voiceInputLang();
if (window.museDisplay.onSettingsChanged) {
  window.museDisplay.onSettingsChanged(() => {
    if (!voiceAutoSendEnabled()) cancelVoiceAutoSend('disabled');
    const nextLang = voiceInputLang();
    const langChanged = nextLang !== voiceInputLastLang;
    voiceInputLastLang = nextLang;
    const next = localStorage.getItem('museDisplayVoiceInputEngine');
    if (!VOICE_INPUT_ENGINES[next] || next === voiceInputEngine) {
      // エンジンはそのままで言語だけ変わった（Whisper はメイン側で起動し直す）
      if (langChanged && voiceInputWantOn) {
        voiceInputDiag('lang-change', { lang: nextLang });
        window.museDisplay.setVoiceInput(true, voiceInputEngine, nextLang).catch(() => {});
      }
      return;
    }
    if (museMicEngine()) museMicRelease().catch(() => {}); // muse.ai から切り替えるときは録音をやめる
    voiceInputEngine = next;
    voiceInputDiag('engine-change', { engine: next });
    renderVoiceInputBtn();
    if (voiceInputWantOn) {
      voiceInputStatusText = t('起動中');
      renderVoiceInputBtn();
      showVoiceInputInterim(t('🎤 音声入力エンジンを{name}に切り替えています', { name: voiceInputEngineLabel() }));
      window.museDisplay.setVoiceInput(true, voiceInputEngine, nextLang).catch(() => {});
    }
  });
}
// 読み上げ・通知音の再生中は認識を一時停止する（自分の声の拾い直し防止）。
// 再生開始の合図（enqueueSpeech / playNextSpeech / playApprovalSound）でも
// 即座に呼び、ポーリング待ちの間に読み上げの頭を拾わないようにする。
// 読み上げ中も聞き続けるエンジン（「止めて」を受け付けるため）。クラウドの
// エンジンは読み上げの声まで送ってしまうので止める。
function voiceListensDuringOutput() {
  return voiceInputEngine === 'reazon' || voiceInputEngine === 'kanaria-v1.0' || voiceInputEngine === 'whisper-turbo' || voiceInputEngine === 'haas-ja-v1.5';
}
function updateVoiceInputPause() {
  if (!voiceInputWantOn) return;
  if (voiceOutputPlaying()) {
    voiceInputLastOutputAt = Date.now();
    if (!voiceInputPausedForSpeech) {
      voiceInputPausedForSpeech = true;
      const listens = voiceListensDuringOutput();
      // 聞き続ける場合も、再開時の resume で区切りの途中経過は捨てられる
      if (!listens) window.museDisplay.setVoiceInputPaused(true).catch(() => {});
      updateVoiceInputMeter(0);
      // muse.ai の録音も止める（読み上げの声を認識させない）。再開は1秒ごとの見張りが行う
      if (museMicEngine()) museMicRelease().catch(() => {});
      voiceInputStatusText = listens ? t('読み上げ中（「止めて」で止まる）') : t('読み上げ中は一時停止');
      renderVoiceInputBtn();
      showVoiceInputInterim(listens
        ? t('🎤 読み上げ中です（「止めて」と言うと止まります）')
        : t('🎤 読み上げ中は一時停止しています'));
    }
    return;
  }
  // 読み上げの余韻・残響を拾わないよう、終わって3秒待ってから再開する
  if (voiceInputPausedForSpeech && Date.now() - voiceInputLastOutputAt >= 3000) {
    voiceInputPausedForSpeech = false;
    voiceInputResumeAt = Date.now();
    window.museDisplay.setVoiceInputPaused(false).catch(() => {});
    voiceInputStatusText = t('聞き取り中');
    renderVoiceInputBtn();
    showVoiceInputInterim(t('🎤 聞き取り中（入れっぱなし）'));
  }
}
setInterval(() => {
  if (!voiceInputWantOn) return;
  if (voiceMicContext && voiceMicContext.state === 'suspended') {
    voiceMicContext.resume().catch(() => {});
  }
  updateVoiceInputPause();
  maybeVoiceAutoSend().catch(() => {});
}, 100);
renderVoiceInputBtn();
if (voiceInputWantOn) setVoiceInputOn(true); // 前回オンのままなら自動で再開する

// ---- 配信中モード（📡、Ctrl+Alt+B） ----
// ツイキャス等の配信中に、🎤（配信の音やコメント読み上げを拾う）と
// 返信の読み上げ（配信に Muse の声が乗る）をまとめて止める。
// 入る前の状態を保存しておき、出るときに元へ戻す。保存は localStorage
// なので、配信中モードのまま再起動しても止まったまま開く。
// 承認の通知音は、承認に気づけなくなると困るので止めない。
const streamBtn = document.getElementById('btn-stream');
const STREAM_MODE_KEY = 'museDisplayStreamMode';
const STREAM_SAVED_KEY = 'museDisplayStreamSaved';
function streamModeOn() { return localStorage.getItem(STREAM_MODE_KEY) === '1'; }
function setSpeechEnabledSaved(on) {
  speechStartupCycleActive = false;
  if (speechStartupCycleTimer) clearTimeout(speechStartupCycleTimer);
  speechStartupCycleTimer = null;
  speechEnabled = on;
  localStorage.setItem('museDisplaySpeechEnabled', on ? '1' : '0');
  renderSpeechToggle();
  if (!on) stopSpeech();
  if (window.museDisplay.notifySettingsChanged) {
    window.museDisplay.notifySettingsChanged().catch(() => {});
  }
}
function renderStreamBtn() {
  if (!streamBtn) return;
  const on = streamModeOn();
  streamBtn.classList.toggle('active', on);
  streamBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  streamBtn.title = on
    ? t('配信中モード：オン（🎤と読み上げを止めています。クリックか Ctrl+Alt+B で元に戻す）')
    : t('配信中モード：🎤と読み上げをまとめて止める（Ctrl+Alt+B）');
}
function setStreamMode(on) {
  if (on === streamModeOn()) return;
  if (on) {
    const savedSpeech = localStorage.getItem('museDisplaySpeechEnabled') !== '0';
    localStorage.setItem(STREAM_SAVED_KEY, JSON.stringify({ voice: voiceInputWantOn, speech: savedSpeech }));
    localStorage.setItem(STREAM_MODE_KEY, '1');
    if (voiceInputWantOn) setVoiceInputOn(false);
    setSpeechEnabledSaved(false);
    showVoiceInputInterim(t('📡 配信中モード：🎤と読み上げを止めました'), 4000);
  } else {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STREAM_SAVED_KEY) || 'null'); } catch { saved = null; }
    localStorage.setItem(STREAM_MODE_KEY, '0');
    localStorage.removeItem(STREAM_SAVED_KEY);
    if (saved && saved.speech) setSpeechEnabledSaved(true);
    if (saved && saved.voice && !voiceInputWantOn) setVoiceInputOn(true);
    showVoiceInputInterim(t('📡 配信中モードを終えて、元に戻しました'), 4000);
  }
  renderStreamBtn();
}
if (streamBtn) streamBtn.addEventListener('click', () => setStreamMode(!streamModeOn()));
renderStreamBtn();

// 読み上げ用テキスト整形：URL・パス・記号を自然に省略し、単語読み替え辞書を適用する
function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
// english が true（英語の文）のときは、日本語へ読み替えるルール（例：MuseLink →
// ミューズリンク）を使わない。かなが混ざると日本語の話者で読まれてしまうため
function applySpeechDictionary(text, english = false) {
  if (!speechDictionary.length) return text;
  // 長い語から順に置換して部分一致の食い違いを防ぐ
  const rules = [...speechDictionary].sort((a, b) => b.from.length - a.from.length);
  let out = text;
  for (const rule of rules) {
    if (!rule.from) continue;
    if (english && /[\u3040-\u30ff\u3400-\u9fff]/.test(rule.to)) continue;
    const isAscii = /^[A-Za-z0-9_.-]+$/.test(rule.from);
    const re = new RegExp(escapeRegExp(rule.from), isAscii ? 'gi' : 'g');
    out = out.replace(re, () => rule.to);
  }
  return out;
}
function cleanSpeechText(raw) {
  let text = String(raw || '');
  // 置き換え文は、元の文が英語なら英語にする（英語の話者で読むため）。CHAT_REPLY_SCRIPT が
  // コード・表を置き換えた日本語の決まり文句は、英語の判定から外して後で訳す
  const english = isEnglishSpeechText(text.replace(/コードは省略します。|表は省略します。/g, ''));
  if (english) text = text.replace(/コードは省略します。/g, ' Code omitted. ').replace(/表は省略します。/g, ' Table omitted. ');
  text = text.replace(/https?:\/\/\S+/g, english ? 'link omitted' : 'リンク省略');
  text = text.replace(/[A-Za-z]:\\[^\s、。）)]+/g, english ? 'path omitted' : 'パス省略');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = applySpeechDictionary(text, english);
  text = text.replace(/[*_#>|~]/g, '');
  text = text.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}️]/gu, '');
  text = text.replace(/\s+/g, ' ').trim();
  const MAX = 3000;
  if (text.length > MAX) text = text.slice(0, MAX) + (english ? '. The rest is omitted.' : '。以下省略します。');
  return text;
}
// 区切る位置を from〜to の間で後ろから探す。文末 → 読点・カンマ → 空白の順に
// 優先する（英語は単語ごとに空白があるので、空白を先に見ると文の途中で切れる）
function findSpeechBreak(text, from, to) {
  for (const marks of ['。！？.!?', '、,', ' ']) {
    for (let i = from; i >= to; i--) {
      if (marks.includes(text[i])) return i + 1;
    }
  }
  return -1;
}
function splitSpeechChunks(text, maxLen = 240) {
  const chunks = [];
  let rest = text;
  // 最初の塊を小さくして、合成待ちを短くし喋り始めを早くする
  if (rest.length > 60) {
    let firstBreak = findSpeechBreak(rest, 59, 20);
    if (firstBreak === -1) firstBreak = 60;
    chunks.push(rest.slice(0, firstBreak).trim());
    rest = rest.slice(firstBreak).trim();
  }
  while (rest.length > maxLen) {
    let breakAt = findSpeechBreak(rest, maxLen - 1, Math.floor(maxLen * 0.4));
    if (breakAt === -1) breakAt = maxLen;
    chunks.push(rest.slice(0, breakAt).trim());
    rest = rest.slice(breakAt).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

function stopSpeech() {
  // 止めた直後の残響を拾わないよう、再開までの待ちをここから数える
  try {
    if (speechPlaying || speechQueue.length > 0) voiceInputLastOutputAt = Date.now();
  } catch { /* 起動直後は未初期化 */ }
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
function skipCurrentSpeech() {
  if (!speechPlaying && !speechQueue.length) return false;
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
  if (resolve) {
    resolve();
    return true;
  }
  // 合成待ち中など：世代を進めて次のチャンクへ移る
  if (speechQueue.length) {
    speechGeneration += 1;
    speechPlaying = false;
    playNextSpeech();
    return true;
  }
  stopSpeech();
  return true;
}
function replayLastSpeech() {
  if (!lastSpokenReplyText || !lastSpokenReplyText.trim()) {
    showVoiceInputInterim(t('🔁 読み上げる直前の返信がありません'), 3000);
    return false;
  }
  stopSpeech();
  enqueueSpeech(lastSpokenReplyText, true);
  showVoiceInputInterim(t('🔁 直前の返信をもう一回読みます'), 3000);
  return true;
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
  for (const chunk of splitSpeechChunks(text)) {
    speechQueue.push({ text: chunk, promise: null });
  }
  // 再生中なら次のチャンクを先に合成しておき、文の合間の無音を無くす
  if (speechPlaying) startSpeechPrefetch(speechQueue[0]);
  // 合成が終わって鳴り始める前にマイクを止める（返事の拾い直し防止）
  try { updateVoiceInputPause(); } catch { /* 起動直後は未初期化 */ }
  playNextSpeech();
}
async function synthesizeChunk(text) {
  const payload = {
    engine: speechEngine,
    baseUrl: speechBaseUrl(),
    voiceId: speechVoiceIdFor(text),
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
      t('読み上げに失敗したためGoogle TTSで代替しました：') +
        ((result && result.error) || t('不明なエラー'))
    );
    try {
      result = await window.museDisplay.ttsSynthesize({
        engine: 'google-tts',
        baseUrl: 'https://translate.googleapis.com',
        voiceId: isEnglishSpeechText(text) ? 'en-US' : 'ja',
        text,
      });
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  if (!result || !result.ok) {
    throw new Error((result && result.error) || t('音声合成に失敗しました'));
  }
  return result;
}
// 次チャンクの先行合成。失敗は再生側で拾うため、ここでは
// { result } / { error } に包んで未処理の拒否にしない。
function startSpeechPrefetch(item) {
  if (!item || item.promise) return;
  item.promise = synthesizeChunk(item.text).then(
    (result) => ({ result }),
    (error) => ({ error })
  );
}
async function playNextSpeech() {
  if (speechPlaying) return;
  const item = speechQueue.shift();
  if (!item) { speechNowText = ''; return; }
  speechPlaying = true;
  speechNowText = item.text; // ミニモードの吹き出しに字幕で出す
  const generation = speechGeneration;
  try {
    startSpeechPrefetch(item);
    const { result, error } = await item.promise;
    if (error) throw error;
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
      // 再生が始まったら次のチャンクを先行合成する
      startSpeechPrefetch(speechQueue[0]);
    });
    if (speechAudio === audio) {
      speechAudio = null;
      speechAudioUrl = null;
      speechAudioResolve = null;
      URL.revokeObjectURL(url);
    }
  } catch (err) {
    setSpeechStatus(t('読み上げに失敗しました：') + (err instanceof Error ? err.message : String(err)));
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
  // 送信の記録：Enter（変換中・Shift+Enterは除く）と送信ボタンのクリックを
  // 数える。画面の見た目（吹き出しの位置）から送信を推し量ると外れるため。
  // ページを読み込み直すと数は0に戻る。送信ボタンの見分け方
  // （aria-label等に「送信」「send」、または type=submit）は推測。
  if (!window.__museDisplaySendHook) {
    window.__museDisplaySendHook = true;
    window.__museDisplaySendCount = 0;
    const editableOf = (el) => el && el.closest &&
      el.closest('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"]');
    const textOf = (el) => (typeof el.value === 'string' ? el.value : (el.innerText || el.textContent || ''));
    // 送った文も覚えておき、画面に出たユーザーの吹き出しを読み上げから外す
    // （吹き出しの位置での見分けは外れることがある）
    window.__museDisplaySentTexts = [];
    const rememberSent = (el) => {
      const t = el ? textOf(el).replace(/\\s+/g, '') : '';
      if (!t) return false;
      const list = window.__museDisplaySentTexts;
      list.push({ t, at: Date.now() });
      if (list.length > 20) list.shift();
      return true;
    };
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
      if (rememberSent(editableOf(e.target))) window.__museDisplaySendCount += 1;
    }, true);
    document.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest && e.target.closest('button, [role="button"]');
      if (!btn) return;
      const label = [btn.getAttribute('aria-label'), btn.getAttribute('title'), btn.innerText]
        .filter(Boolean).join(' ');
      if (/送信|send/i.test(label) || btn.getAttribute('type') === 'submit') {
        rememberSent(document.querySelector('textarea, [contenteditable="true"], [role="textbox"]'));
        window.__museDisplaySendCount += 1;
      }
    }, true);
  }
  // 30分以内に送った文。短い段落は一致したときだけ、長い段落は送った文に
  // 含まれていればユーザーの発言とみなす（返信の短い相づちを消さないため）
  const sentTexts = (window.__museDisplaySentTexts || [])
    .filter((x) => Date.now() - x.at < 30 * 60 * 1000).map((x) => x.t);
  const isSentText = (t) => {
    const k = t.replace(/\\s+/g, '');
    if (!k) return false;
    return sentTexts.some((s) => s === k || (k.length >= 8 && s.includes(k)));
  };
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
    if (sentTexts.length && el.tagName !== 'PRE' && el.tagName !== 'TABLE') {
      const t = norm(el.innerText || el.textContent);
      if (isSentText(t)) {
        userTexts.push(t);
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
  return { url: location.href, hasInput, generating, userCount, userKey, text: blocks.join('\\n'), count: blocks.length,
    sendCount: window.__museDisplaySendCount || 0 };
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
let replyPendingReadText = ''; // 生成中に先行して読み上げた分（読みかけの前方部分）
let replyBaselineGrowthScans = 0; // 基準化中に増分が伸びたスキャン数
let replyLastSendCount = 0; // チャット画面で数えた送信回数（前回スキャン時）
// 起動・チャット切替の直後は、遅れて描画された履歴が「増えた本文」に見える。
// 証拠（送信・生成中の成長）の無い増分を履歴として捨てるのは、基準化してから
// この時間だけにする。過ぎた後の増分は、送信を見逃していても返信として読む。
const REPLY_HISTORY_GUARD_MS = 30 * 1000;
let replyBaselineDoneAt = 0;
function replyHistoryGuardOver(now) {
  return replyBaselineDoneAt > 0 && now - replyBaselineDoneAt >= REPLY_HISTORY_GUARD_MS;
}
// 前回の基準（snapshot）の末尾を今の本文（current）の中で探し、
// そこまでを新しい基準として返す。見つからなければ null。
// 同じ文が複数あるときは後ろを選ぶ（履歴を読み直すより、読み落とす方を選ぶ）。
function alignReplySnapshot(snapshot, current) {
  // 目印は基準の最後の段落（短すぎれば1つ前の段落も足す）。長くすると
  // 画面から外れた段落を含んでしまい見つからなくなる。
  const blocks = snapshot.split('\n');
  let tail = '';
  while (blocks.length && tail.length < 20) {
    tail = blocks.pop() + (tail ? '\n' + tail : '');
  }
  if (tail.length < 20) return null;
  const idx = current.lastIndexOf(tail);
  if (idx < 0) return null;
  return current.slice(0, idx + tail.length);
}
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
  replyPendingReadText = '';
  replyBaselineDoneAt = 0;
}

// 確定済みの返信は、生成が終わるのを待たず、文末まで届いた分から
// 順に読み始める。全文完成＋安定待ち＋合成で喋り出しが数秒〜
// それ以上遅れるのを避けるため。読みかけの前方部分が書き換わった
// 場合は前提が崩れるので、その返信では先行読み上げを止めて
// 最終確定時の差分だけ読む。
function maybeEnqueueReplyIncremental(result) {
  if (!replyPendingConfirmed || !result.generating) return;
  if (!speechEnabled || speechStartupCycleActive) return;
  if (replyPendingReadText && !replyPending.startsWith(replyPendingReadText)) return;
  const rest = replyPending.slice(replyPendingReadText.length);
  let cut = -1;
  for (let i = 0; i < rest.length; i++) {
    if ('。！？\n'.includes(rest[i])) cut = i + 1;
  }
  if (cut < 4) return; // 短い断片は次の文と一緒に読む
  const toRead = rest.slice(0, cut).trim();
  replyPendingReadText += rest.slice(0, cut);
  if (!toRead) return;
  lastSpokenReplyText = replyPending;
  replyDiag('enqueue-incremental', result, { toReadLen: toRead.length });
  enqueueSpeech(toRead);
}

// 先行読み上げ済みの分を除いた残り。書き換わりで前方一致しない
// 場合は共通部分より後ろだけを残りとみなし、二重に読まない。
function replyPendingRemainder() {
  if (!replyPendingReadText) return replyPending;
  if (replyPending.startsWith(replyPendingReadText)) {
    return replyPending.slice(replyPendingReadText.length).trim();
  }
  let i = 0;
  while (i < replyPending.length && i < replyPendingReadText.length &&
         replyPending[i] === replyPendingReadText[i]) i++;
  return replyPending.slice(i).trim();
}

let detectChatReplyBusy = false;
// ---- 見張り（ボタン列の 🟢／⚠／⏳） ----
// MuseLink の接続（main.js の pollMuseLinkHealth が送る）と、Muse の返信が
// 進んでいるかを1つのボタンで見せる。12/15 に「動作中」のまま固まったとき、
// MuseLink が止まったのか muse.ai 側なのかが画面から分からなかったため。
// ボタンの色と画面内の表示に加えて、通知（トースト）も出す。MuseLink の分は
// main.js が出し、返信が進まない（⏳）分はここから頼む（ユーザー指示 2026-12-17）。
const healthBtn = document.getElementById('btn-health');
const REPLY_STUCK_MS = 5 * 60 * 1000;
let museLinkHealthState = 'unknown';
let replyProgressSig = null; // 返信の本文の長さと末尾（変わったら進んだとみなす）
let replyProgressAt = Date.now();
let replySentWaitingSince = 0; // 送信してから返信が増え始めるまで
let replyStuck = false;
let healthLastKey = '';
// 返信が進んでいるか：送ったのに5分増えない、または生成中のまま5分増えない。
// 長いコマンドを実行中でも本文が増えないことがあるので、5分と長めにしている。
// 長さが増えたかではなく、本文が変わったかで見る。muse.ai は返信を足すのと
// 同時に上の古い発言を外すことがあり、長さが増えないまま返信が来るため。
// （本文にユーザーの発言は含まれないので、変わったら返信が来たとみなせる）
function noteReplyProgress(result, sentByHook, now) {
  const text = String(result.text || '');
  const sig = text.length + '|' + text.slice(-200);
  if (sentByHook) replySentWaitingSince = now;
  if (sig !== replyProgressSig) {
    if (replyProgressSig !== null && now > replySentWaitingSince) {
      replySentWaitingSince = 0; // 返信が来た
    }
    replyProgressSig = sig;
    replyProgressAt = now;
  }
  const since = Math.max(replyProgressAt, replySentWaitingSince);
  const waiting = replySentWaitingSince > 0 || Boolean(result.generating);
  const stuck = waiting && now - since >= REPLY_STUCK_MS;
  if (stuck !== replyStuck) {
    replyStuck = stuck;
    renderHealthBtn();
  }
}
function healthInfo() {
  if (museLinkHealthState === 'local-down') {
    return { key: 'local-down', text: '⚠', alert: true,
      title: t('MuseLink が応答していません。MuseLink を開いて、接続が止まって（一時停止して）いないか確かめてください') };
  }
  if (museLinkHealthState === 'tunnel-down') {
    return { key: 'tunnel-down', text: '⚠', alert: true,
      title: t('この PC の MuseLink は動いていますが、外（トンネル）からつながりません。Tailscale と MuseLink の接続を確かめてください') };
  }
  if (replyStuck) {
    return { key: 'stuck', text: '⏳', alert: true,
      title: t('Muse の返信が5分以上進んでいません。MuseLink は応答しているので、muse.ai 側で止まっているかもしれません（長いコマンドの実行中のこともあります）。止めて送り直してください') };
  }
  return { key: 'ok', text: '🟢', alert: false,
    title: museLinkHealthState === 'ok'
      ? t('MuseLink は応答しています。Muse の返信も止まっていません（クリックで詳細）')
      : t('MuseLink の接続を確かめています') };
}
function renderHealthBtn() {
  const info = healthInfo();
  const dot = document.getElementById('health-dot');
  if (dot) {
    dot.textContent = info.text;
    dot.title = info.title;
    dot.classList.toggle('alert', info.alert);
  }
  if (!healthBtn) return;
  healthBtn.textContent = info.text;
  healthBtn.title = info.title;
  healthBtn.classList.toggle('alert', info.alert);
  if (info.key !== healthLastKey) {
    const wasAlert = healthLastKey !== '' && healthLastKey !== 'ok';
    healthLastKey = info.key;
    try {
      if (info.alert) showVoiceInputInterim(info.text + ' ' + info.title, 15000);
      if (info.key === 'stuck' && window.museDisplay.notifyHealth) {
        window.museDisplay.notifyHealth('stuck').catch(() => {});
      }
      else if (wasAlert) showVoiceInputInterim(t('🟢 元に戻りました'), 5000);
    } catch { /* 起動直後で表示の準備ができていない */ }
  }
}
if (healthBtn) {
  healthBtn.addEventListener('click', () => {
    const info = healthInfo();
    showVoiceInputInterim(info.text + ' ' + info.title, 8000);
  });
}
const healthDot = document.getElementById('health-dot');
if (healthDot && healthBtn) {
  healthDot.addEventListener('click', () => healthBtn.click());
}
if (window.museDisplay.onMuseLinkHealth) {
  window.museDisplay.onMuseLinkHealth((v) => {
    museLinkHealthState = v && typeof v.state === 'string' ? v.state : 'unknown';
    renderHealthBtn();
  });
  window.museDisplay.getMuseLinkHealth().then((v) => {
    if (v && typeof v.state === 'string') museLinkHealthState = v.state;
    renderHealthBtn();
  }).catch(() => {});
}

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

  // チャット画面で数えた送信（Enter・送信ボタン）。読み込み直しで0に戻る。
  const sendCount = Number(result.sendCount) || 0;
  const sentByHook = sendCount > replyLastSendCount;
  replyLastSendCount = sendCount;
  noteReplyProgress(result, sentByHook, now);

  // チャット切替・ページ遷移では履歴を読まずに基準化し直す。
  // ただし空のチャットから遷移した場合は、送信直後の遷移の可能性が高い。
  if (result.url !== replyLastUrl) {
    const fromEmptyChat = replyBaselineDone && replySnapshot === '';
    replyLastUrl = result.url;
    resetReplyState();
    if (fromEmptyChat) markReplyAwaiting(now);
    replyDiag('url-change', result, { fromEmptyChat });
  }
  if (sentByHook) {
    markReplyAwaiting(now);
    replyDiag('user-sent-hook', result);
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
    const growthConfirmed = Boolean(result.generating) && replyBaselineGrowthScans >= 3;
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
      replyPendingReadText = '';
      replyBaselineDoneAt = now;
      replyDiag('baseline-to-pending', result, { grew });
      finishSpeechStartupCycle();
      maybeEnqueueReplyIncremental(result);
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
      replyBaselineDoneAt = now;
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

  // muse.ai は古い発言を画面から外しながら新しい発言を下へ足すため、
  // 返信が出たときに前方一致しなくなることがある（2026-12-15、診断ログで
  // 確認）。前回の基準の末尾が今の本文のどこにあるかを探し、そこまでを
  // 基準とみなして、後ろを増分として扱う。見つからなければ下の
  // 「前方一致しない」処理に任せる。
  if (!current.startsWith(replySnapshot)) {
    const aligned = alignReplySnapshot(replySnapshot, current);
    if (aligned !== null) {
      replyDiag('realign', result, { droppedLen: replySnapshot.length - aligned.length });
      replySnapshot = aligned;
    }
  }

  if (current === replySnapshot) {
    if (replyPending) {
      // 読みかけが消えて基準に戻った。古い送信観測も一緒に捨てる。
      // （送信直後で返信がまだ無い間は読みかけが無いので消さない）
      replyPending = '';
      replyPendingConfirmed = false;
      replyPendingSawGenerating = false;
      replyPendingGrowthScans = 0;
      replyStableScans = 0;
      replyPendingReadText = '';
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
        maybeEnqueueReplyIncremental(result);
        return;
      }
      if (replyHistoryGuardOver(now)) replyPendingConfirmed = true;
      replyStableScans += 1;
      // 確認済みの返信は、生成が止まって安定1回（約0.5秒）で残りを読む。
      // 未確認の増分は生成・送信の証拠を3回待ち、無ければ
      // 遅れて描画された履歴として吸収する（基準化から REPLY_HISTORY_GUARD_MS の間だけ）。
      const needed = replyPendingConfirmed ? 1 : 3;
      if (replyStableScans >= needed) {
        replySnapshot = current;
        const fullReply = replyPending;
        const toRead = replyPendingRemainder();
        const confirmed = replyPendingConfirmed;
        replyPending = '';
        replyPendingConfirmed = false;
        replyPendingSawGenerating = false;
        replyPendingGrowthScans = 0;
        replyStableScans = 0;
        replyPendingReadText = '';
        clearReplyAwaiting();
        if (confirmed) {
          if (fullReply || toRead) lastSpokenReplyText = fullReply || toRead;
          replyDiag('enqueue', result, { toReadLen: toRead.length });
          if (toRead) enqueueSpeech(toRead);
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
      if (replyAwaitingReply || replyHistoryGuardOver(now) ||
          (replyPendingSawGenerating && replyPendingGrowthScans >= 3)) {
        replyPendingConfirmed = true;
      }
      replyDiag('pending-change', result, { grew, addedLen: added.length });
      replyPending = added;
      replyStableScans = 0;
      maybeEnqueueReplyIncremental(result);
    }
    return;
  }

  // 前方一致しない（編集・仮想スクロール・履歴差し替え等）。
  // 生成中は基準を進めない。読みかけは確認済みの場合だけ読み、
  // 未確認のものは履歴として吸収する（再起動後の読み直し防止）。
  if (result.generating) return;
  if (replyPending && (replyPendingConfirmed || replyHistoryGuardOver(now))) {
    const toRead = replyPendingRemainder();
    lastSpokenReplyText = replyPending;
    replyDiag('enqueue-nonprefix', result, { toReadLen: toRead.length });
    if (toRead) enqueueSpeech(toRead);
  } else if (replyPending) {
    replyDiag('absorb-nonprefix', result, { absorbedLen: replyPending.length });
  } else {
    // 返信がまだ来ていない（送信直後に前の発言が入れ替わった等）。
    // 基準だけ取り直し、送信の観測（返信待ち）は残す。ここで消すと、
    // 直後に来る返信が「証拠の無い増分」になり履歴として捨てられる
    // （2026-12-15、送信後の返信が読まれない原因として診断ログで確認）。
    replyDiag('rebase-nonprefix', result);
    replySnapshot = current;
    replyStableScans = 0;
    return;
  }
  replyPending = '';
  replyPendingConfirmed = false;
  replyPendingSawGenerating = false;
  replyPendingGrowthScans = 0;
  replyStableScans = 0;
  replyPendingReadText = '';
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
  chatWebview.addEventListener('console-message', (e) => {
    const m = /^__muse_display_drag__:(-?\d+),(-?\d+)$/.exec(e.message || '');
    if (m) window.museDisplay.windowMoveBy(Number(m[1]), Number(m[2]));
  });
  chatWebview.addEventListener('did-fail-load', (e) => {
    if (e.errorCode !== -3 && e.isMainFrame) chatFallback.hidden = false;
  });
  chatWebview.addEventListener('did-finish-load', () => {
    chatFallback.hidden = true;
    applyChatZoom();
    applyFont();
    applyHideChatInvite();
    applyChatWindowDrag();
  });
  chatWebview.addEventListener('dom-ready', () => {
    applyChatZoom();
    applyFont();
    applyHideChatInvite();
    applyChatWindowDrag();
  });
  // 承認検知用WebViewの読み込み失敗は、次回の監視で自然に回復するのを待つ

  const renderPinBtn = (on) => {
    pinBtn.classList.toggle('active', on);
    pinBtn.setAttribute('aria-pressed', String(on));
    pinBtn.title = on ? t('常に最前面：オン（クリックで解除）') : t('常に最前面：オフ（クリックでオン）');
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
    maxBtn.title = maximized ? t('元のサイズに戻す') : t('最大化');
  };
  renderMaxBtn(await window.museDisplay.isMaximized());
  window.museDisplay.onMaximizedChanged(renderMaxBtn);
  maxBtn.addEventListener('click', async () => {
    renderMaxBtn(await window.museDisplay.toggleMaximize());
  });
  document.getElementById('btn-close').addEventListener('click', () => window.museDisplay.close());
  document.getElementById('btn-app-restart').addEventListener('click', () => window.museDisplay.relaunchApp());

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
  setInterval(detectChatReply, 500);
  setInterval(applyHideChatInvite, 2000);
  setInterval(showMuseCredit, 2000);
  setInterval(showAccountBadge, 2000);
}


// ---- ミニモードの吹き出し（main.js の「ミニモードの吹き出し」） ----
// 0.4秒ごとに今の状態をまとめて吹き出しへ送る。変わっていなければ送らない。
let bubbleLastJson = '';
function bubbleStateNow() {
  const streamMode = localStorage.getItem('museDisplayStreamMode') === '1';
  let mode = 'listening';
  let label = t('🎤 聞き取り中');
  let remainMs = null;
  let totalMs = null;
  if (approvalPending) {
    mode = 'approval'; label = t('🔔 承認待ち（下のピルで許可／拒否）');
  } else if (!voiceInputWantOn) {
    mode = 'off'; label = streamMode ? t('📡 配信中モード（マイク停止中）') : t('🎤 マイクは止まっています');
  } else if (voiceOutputPlaying() || voiceInputPausedForSpeech) {
    mode = 'speaking'; label = t('🗣 Muse が話しています');
  } else if (voiceAutoSendSending) {
    mode = 'sending'; label = t('📨 送信しています');
  } else if (voiceAutoSendPending && voiceAutoSendEnabled()) {
    totalMs = VOICE_AUTO_SEND_SILENCE_MS;
    remainMs = Math.max(0, VOICE_AUTO_SEND_SILENCE_MS - (Date.now() - voiceInputLastActivityAt));
    mode = 'countdown'; label = t('⏱ あと{n}秒黙ると送信', { n: Math.ceil(remainMs / 1000) });
  } else if (Date.now() - voiceInputLastActivityAt < 1500) {
    mode = 'recognizing'; label = t('💬 聞き取っています…');
  }
  return {
    mode, label, remainMs, totalMs, streamMode,
    text: bubbleTranscript,
    subtitle: speechNowText && (speechPlaying || voiceOutputPlaying()) ? speechNowText : '',
  };
}
function pushBubbleState(force = false) {
  if (!window.museDisplay.setBubbleState) return;
  const state = bubbleStateNow();
  // 残り時間は100ms単位に丸めて、送る回数を抑える
  const key = JSON.stringify({ ...state, remainMs: state.remainMs === null ? null : Math.round(state.remainMs / 100) });
  if (!force && key === bubbleLastJson) return;
  bubbleLastJson = key;
  window.museDisplay.setBubbleState(state).catch(() => {});
}
setInterval(() => { if (iconMode) pushBubbleState(); }, 400);
// 吹き出しのボタン
if (window.museDisplay.onBubbleAction) {
  window.museDisplay.onBubbleAction((name) => {
    if (name === 'send') runVoiceCommand('send').catch(() => {});
    else if (name === 'clear') {
      bubbleTranscript = '';
      runVoiceCommand('clear').catch(() => {});
    } else if (name === 'cancel') {
      cancelVoiceAutoSend('bubble');
      showVoiceInputInterim(t('🎤 自動送信をやめました（入力欄の文はそのまま）'), 3000);
    }
    pushBubbleState(true);
  });
}

init();

// ---- 表示言語 ----
// 固定の文言（index.html）を訳し、メインプロセスへ言語を知らせる（トレイ・通知用）。
// 設定で言語が変わったら、ボタンの説明など動的な文言も描き直す。
let uiLanguageApplied = null;
function applyUiLanguage() {
  const lang = window.i18n.lang();
  const changed = uiLanguageApplied !== null && uiLanguageApplied !== lang;
  uiLanguageApplied = lang;
  if (window.museDisplay.setLanguage) window.museDisplay.setLanguage(lang).catch(() => {});
  if (changed) {
    for (const fn of [renderSoundBtn, renderSpeechToggle, renderVoiceInputBtn, renderStreamBtn, renderHealthBtn]) {
      try { fn(); } catch { /* 起動直後で未初期化のものは次の描画で直る */ }
    }
  }
  window.i18n.applyDom(document.body);
}
applyUiLanguage();
if (window.museDisplay.onSettingsChanged) window.museDisplay.onSettingsChanged(applyUiLanguage);

const clearInputBtn = document.getElementById('btn-clear-input');
if (clearInputBtn) clearInputBtn.addEventListener('click', async () => {
  if (typeof setChatInputText === 'function') await setChatInputText('');
});

const tidyOverlayBtn = document.getElementById('btn-tidy-overlay');
// 整頓処理（🧩）。元のボタンは削除したので、カスタムボタンの動作から直接呼ぶ。
async function tidyOverlayLayout() {
  // 文字入りのカスタムボタンは整頓の対象外（ユーザー指定 2026-12-22）。
  // 下の「記憶した並びに戻す」でも動かないよう、今のずらし量を退避する。
  const keepTextCustom = {};
  document.querySelectorAll('.custom-overlay-btn:not(.custom-btn-iconstyle)').forEach((el) => {
    const key = el.id || el.dataset.target;
    const cur = (window.__overlayOffsets || {})[key];
    if (key && cur) keepTextCustom[key] = { x: cur.x, y: cur.y };
  });
  // まず💾で記憶した並びに戻す
  window.__overlayOffsets = JSON.parse(JSON.stringify(window.__defaultOverlayLayout()));
  Object.assign(window.__overlayOffsets, keepTextCustom);
  try { localStorage.setItem('overlayOffsets', JSON.stringify(window.__overlayOffsets)); } catch { /* 続行 */ }
  if (typeof reportChatInputLayout === 'function') {
    try { await reportChatInputLayout(); } catch { /* 続行 */ }
  }
  // 記憶した場所を元に、見た目をそろえる（連携タスク tsk_cmJ2rO8xRjD7）：
  // ・縦の位置がほぼ同じ（12px以内）ボタンは、同じ高さにそろえる
  // ・横に並んだボタンは、前のボタンの幅＋6pxで等間隔に並べ直す
  // ・重なっているボタンは、その等間隔化で重ならないようにずれる
  const keyOf = (el) => el.id || el.dataset.target;
  // 並べ直しの対象はアイコン列だけにする。ピル型ボタン（▶再開・🔁・🐛・
  // カスタム・📣・📬・🤝）は縦に積む専用の配置が別にあるのに、ここで
  // 横一列に並べ直すと積み位置から外れて保存までされてしまい、
  // 「ボタンが消えた」ように見える事故になる（2026-12-21 実機で発生）。
  // ピル型は上の「記憶した並びに戻す」までで十分。
  const els = [
    document.getElementById('btn-approval-overlay'),
    document.getElementById('btn-tidy-overlay'),
    document.getElementById('btn-memorize-layout-overlay'),
    document.getElementById('btn-voice-input-overlay'),
    document.getElementById('btn-speech-stop-overlay'),
    ...document.querySelectorAll('.overlay-btn'),
  ].filter((el) => el && !el.hidden && el.style.left && el.style.top);
  const items = els.map((el) => ({
    el,
    key: keyOf(el),
    left: parseFloat(el.style.left),
    top: parseFloat(el.style.top),
    width: el.offsetWidth || 36,
  })).filter((it) => it.key && Number.isFinite(it.left) && Number.isFinite(it.top));
  items.sort((a, b) => a.top - b.top || a.left - b.left);
  const rows = [];
  for (const it of items) {
    const row = rows.find((r) => Math.abs(r.top - it.top) <= 12);
    if (row) {
      row.items.push(it);
      row.top = row.items.reduce((s, x) => s + x.top, 0) / row.items.length;
    } else {
      rows.push({ top: it.top, items: [it] });
    }
  }
  // 揃えはクリックのたびに 中央→左→右→中央… と切り替える（ユーザー指示 2026-12-22）。
  // 基準はチャット入力欄の枠。枠が取れなければ今の左端のままにする。
  const ALIGN_CYCLE = ['center', 'left', 'right'];
  let alignMode = 'center';
  try {
    const prev = localStorage.getItem('museDisplayTidyAlign');
    alignMode = ALIGN_CYCLE[(ALIGN_CYCLE.indexOf(prev) + 1) % ALIGN_CYCLE.length];
    localStorage.setItem('museDisplayTidyAlign', alignMode);
  } catch { /* 続行 */ }
  let frameLeft = null;
  let frameWidth = null;
  try {
    const r = await withDetectTimeout(chatWebview.executeJavaScript(CHAT_INPUT_RECT_SCRIPT, true), 3000);
    if (r && r.innerWidth > 0) {
      const zx = chatWebview.clientWidth / r.innerWidth;
      if (Number.isFinite(zx) && zx > 0) { frameLeft = r.left * zx; frameWidth = r.width * zx; }
    }
  } catch { /* 続行 */ }
  // 主なアイコン列（🎤のある段）の高さ。カスタム列を同じ高さにそろえると
  // 列同士が重なるため、カスタム側の配置で避けるのに使う。
  let iconRowTop = null;
  for (const row of rows) {
    if (row.items.some((it) => it.key === 'btn-voice-input-overlay')) { iconRowTop = row.top; break; }
  }
  if (iconRowTop === null && rows.length > 0) iconRowTop = Math.max(...rows.map((r) => r.top));
  const target = new Map();
  for (const row of rows) {
    row.items.sort((a, b) => a.left - b.left);
    let nextLeft = row.items[0].left;
    if (frameLeft !== null && frameWidth !== null) {
      const totalWidth = row.items.reduce((s, it) => s + it.width, 0) + 6 * (row.items.length - 1);
      if (alignMode === 'left') nextLeft = frameLeft;
      else if (alignMode === 'right') nextLeft = frameLeft + frameWidth - totalWidth;
      else nextLeft = frameLeft + (frameWidth - totalWidth) / 2;
      nextLeft = Math.max(4, Math.round(nextLeft));
    }
    for (const it of row.items) {
      target.set(it.key, { left: Math.round(nextLeft), top: Math.round(row.top) });
      nextLeft += it.width + 6;
    }
  }
  // 目標の絶対位置を、ずらし量（基準＋ずらし量＝絶対位置）に直して保存する
  const offsets = window.__overlayOffsets || {};
  for (const it of items) {
    const t = target.get(it.key);
    if (!t) continue;
    // 全アイコンとも基準位置は固定なので、今の表示位置から目標位置までの
    // 差分をずらし量へ足すだけでよい（💾も🧩に連動しないので同じ計算）
    const cur = offsets[it.key] || { x: 0, y: 0 };
    offsets[it.key] = {
      x: Math.round(cur.x + (t.left - it.left)),
      y: Math.round(cur.y + (t.top - it.top)),
    };
  }
  window.__overlayOffsets = offsets;
  try { localStorage.setItem('overlayOffsets', JSON.stringify(offsets)); } catch { /* 続行 */ }
  // カスタムボタンも整頓する：今の左右の順番のまま、画面下に横一列へ
  // 等間隔にそろえる（縦積みには戻さない。ボタンが多いと縦では画面に
  // 収まらないため。並べ方はユーザー指定 2026-12-22）。
  // ・文字入りのボタンは対象外（ユーザー指定）。アイコンだけのボタン
  //   （custom-btn-iconstyle）だけをそろえる。
  // ・横幅に収まらない分は下の段へ折り返し、重ならないようにする
  //   （ユーザー指定）。
  // 横位置はアイコン列と同じ揃え（中央／左／右）を使う。
  const customEls = [...document.querySelectorAll('.custom-overlay-btn')]
    .filter((el) => !el.hidden && el.style.left && el.style.top && el.classList.contains('custom-btn-iconstyle'));
  if (customEls.length > 0) {
    const cItems = customEls.map((el) => ({
      el,
      key: el.id || el.dataset.target,
      left: parseFloat(el.style.left),
      top: parseFloat(el.style.top),
      width: el.offsetWidth || 54,
      height: el.offsetHeight || 54,
    })).filter((it) => it.key && Number.isFinite(it.left) && Number.isFinite(it.top));
    cItems.sort((a, b) => a.left - b.left);
    if (cItems.length > 0) {
      const hasFrame = frameLeft !== null && frameWidth !== null;
      const availLeft = hasFrame ? frameLeft : Math.min(...cItems.map((it) => it.left));
      // 配置側には画面右端で止める制限があるので、使える幅は入力枠と
      // 画面右端の小さい方にする。これを超える位置を付けると、右端で
      // 止められたボタン同士が重なってしまう（中央揃えで発生）。
      const webviewRight = (typeof chatWebview !== 'undefined' && chatWebview && chatWebview.clientWidth > 0)
        ? chatWebview.clientWidth - 4 : null;
      const availWidth = hasFrame
        ? (webviewRight !== null ? Math.min(frameWidth, Math.max(webviewRight - frameLeft, 60)) : frameWidth)
        : Math.max(document.documentElement.clientWidth - availLeft - 4, 60);
      // 収まる分だけ1段に入れ、はみ出す分は下の段へ
      const rows = [];
      let rowItems = [];
      let rowWidth = 0;
      for (const it of cItems) {
        const add = (rowItems.length > 0 ? 6 : 0) + it.width;
        if (rowItems.length > 0 && rowWidth + add > availWidth) {
          rows.push(rowItems);
          rowItems = [];
          rowWidth = 0;
        }
        rowItems.push(it);
        rowWidth += (rowItems.length > 1 ? 6 : 0) + it.width;
      }
      if (rowItems.length > 0) rows.push(rowItems);
      const tops = cItems.map((it) => it.top).sort((a, b) => a - b);
      const medianTop = Math.round(tops[Math.floor(tops.length / 2)]);
      const customHeight = Math.max(...cItems.map((it) => it.height));
      // 元のアイコン列とほぼ同じ高さだと、列同士が重なってぐちゃぐちゃに
      // なる（ユーザー指摘 2026-12-22）。その場合はカスタム列をアイコン列の
      // 1段上に置く。もともと離れた高さに置かれている場合はそのまま。
      let rowTop = medianTop;
      if (iconRowTop !== null && Math.abs(medianTop - iconRowTop) < customHeight + 6) {
        rowTop = Math.max(4, Math.round(iconRowTop - customHeight - 6));
      }
      // 折り返した段は上の方へ積む。下には文字入りのボタンが置かれて
      // いることが多く、下へ積むと重なってしまうため。
      for (const items of rows) {
        const totalWidth = items.reduce((sum, it) => sum + it.width, 0) + 6 * (items.length - 1);
        let nextLeft = availLeft;
        if (hasFrame) {
          if (alignMode === 'right') nextLeft = availLeft + availWidth - totalWidth;
          else if (alignMode === 'center') nextLeft = availLeft + (availWidth - totalWidth) / 2;
          nextLeft = Math.max(4, Math.round(nextLeft));
        }
        let rowHeight = 0;
        for (const it of items) {
          const cur = offsets[it.key] || { x: 0, y: 0 };
          offsets[it.key] = {
            x: Math.round(cur.x + (nextLeft - it.left)),
            y: Math.round(cur.y + (rowTop - it.top)),
          };
          nextLeft += it.width + 6;
          rowHeight = Math.max(rowHeight, it.height);
        }
        rowTop = Math.max(4, rowTop - rowHeight - 6);
      }
      window.__overlayOffsets = offsets;
      try { localStorage.setItem('overlayOffsets', JSON.stringify(offsets)); } catch { /* 続行 */ }
    }
  }
  if (typeof reportChatInputLayout === 'function') reportChatInputLayout().catch(() => {});
  // どの揃えになったか一瞬だけ表示する（💾の✅表示と同じやり方）
  if (tidyOverlayBtn) {
    tidyOverlayBtn.textContent = alignMode === 'left' ? '左' : alignMode === 'right' ? '右' : '中央';
    clearTimeout(tidyAlignFlashTimer);
    tidyAlignFlashTimer = setTimeout(() => { tidyOverlayBtn.textContent = '🧩'; }, 1200);
  }
}
if (tidyOverlayBtn) tidyOverlayBtn.addEventListener('click', tidyOverlayLayout);
let tidyAlignFlashTimer = null;

// ---- 位置を記憶する（💾）：今の並びを初期状態として記憶する ----
// 元のボタンは削除したので、カスタムボタンの動作から直接呼ぶ。
const saveLayoutOverlayBtn = document.getElementById('btn-memorize-layout-overlay');
let saveLayoutDoneTimer = null;
function memorizeOverlayLayout() {
  try {
    localStorage.setItem('museDisplayDefaultLayout', JSON.stringify(window.__overlayOffsets || {}));
  } catch { /* 続行 */ }
  if (saveLayoutOverlayBtn) {
    // 戻す絵は固定にする（今の表示を覚えて戻すと、✅ の間にもう一度押したとき
    // ✅ のまま戻らなくなる）
    saveLayoutOverlayBtn.textContent = '✅';
    clearTimeout(saveLayoutDoneTimer);
    saveLayoutDoneTimer = setTimeout(() => { saveLayoutOverlayBtn.textContent = '💾'; }, 1200);
  }
}
if (saveLayoutOverlayBtn) saveLayoutOverlayBtn.addEventListener('click', memorizeOverlayLayout);

// ---- 連携タスクの確認待ち（作業B） ----
const taskApprovalBtn = document.getElementById('btn-task-approval');
if (taskApprovalBtn) taskApprovalBtn.addEventListener('click', () => {
  if (window.museDisplay.openApprovalInBrowser) window.museDisplay.openApprovalInBrowser().catch(() => {});
});
if (window.museDisplay.onTaskApprovalState) window.museDisplay.onTaskApprovalState((tasks) => {
  const list = Array.isArray(tasks) ? tasks : [];
  window.__taskApprovalCount = list.length;
  const label = t('🤝 連携タスク確認待ち {n}件', { n: list.length });
  if (taskApprovalBtn) {
    taskApprovalBtn.hidden = list.length === 0;
    if (list.length > 0) taskApprovalBtn.textContent = label;
  }
  const overlayBtn = document.getElementById('btn-task-approval-overlay');
  if (overlayBtn) {
    overlayBtn.hidden = list.length === 0;
    if (list.length > 0) overlayBtn.textContent = label;
  }
});
const taskApprovalOverlayBtn = document.getElementById('btn-task-approval-overlay');
if (taskApprovalOverlayBtn) taskApprovalOverlayBtn.addEventListener('click', () => {
  if (window.museDisplay.openApprovalInBrowser) window.museDisplay.openApprovalInBrowser().catch(() => {});
});
if (window.museDisplay.onTaskApprovalNew) window.museDisplay.onTaskApprovalNew((task) => {
  playApprovalSound();
  const title = task && task.title ? String(task.title) : '';
  const text = task && task.direction === 'agent_to_muse'
    ? t('逆引き継ぎの確認待ち：{title}', { title })
    : t('連携タスクの確認待ち：{title}', { title });
  enqueueSpeech(text);
});

// ---- 逆引き継ぎを Muse に知らせる ----
// MuseLink の承認コンソールで送信を承認した逆引き継ぎは、Muse が受け取るまで
// awaiting_muse_handoffs に残る。Muse は話しかけられないと動けないため、
// 押すと一言をチャット入力欄に入れるピルを出す。入力欄に入れたら、受領を待たずに消す
// （Muse が受け取らないあいだ、押しても残って見えるため）。受領されて一覧から消えたときも消す。
let museHandoffs = [];
// このピルで入力欄に入れた task_id。一覧は一時的に欠けて見えることがあり、忘れると
// また出てしまうので、起動中はずっと覚えておく（未受領のものは、起動し直すとまた出る）
const museHandoffInserted = new Set();
const museHandoffBtn = document.getElementById('btn-muse-handoff-overlay');
function museHandoffMessage(h) {
  return t('MuseLink に逆引き継ぎ「{title}」（task_id: {task_id}）が届いています。GET /agent/v1/agent-tasks/{task_id} で本文を読んで対応し、終わったら POST /agent/v1/agent-tasks/{task_id}/muse-result で結果を返してください。',
    { title: h.title, task_id: h.task_id });
}
function museHandoffAutoSend() {
  return localStorage.getItem('museDisplayMuseHandoffAutoSend') === '1';
}
// 別の Muse 宛て（宛先の画面が開いていないので、受け持ちのこの画面に出ている）
function isForeignHandoff(h) { return Number.isInteger(h.target_account); }
function nextMuseHandoff() {
  return museHandoffs.find((h) => !isForeignHandoff(h)) || museHandoffs[0] || null;
}
function renderMuseHandoffBtn() {
  if (!museHandoffBtn) return;
  window.__museHandoffCount = museHandoffs.length;
  museHandoffBtn.hidden = museHandoffs.length === 0;
  if (!museHandoffs.length) return;
  const next = nextMuseHandoff();
  if (isForeignHandoff(next)) {
    const n = next.target_account;
    museHandoffBtn.textContent = n
      ? t('📣 {n} の Muse 宛て（押すと {n} を開く）：{title}', { n, title: next.title })
      : t('📣 宛先の画面がありません：{title}', { title: next.title });
    museHandoffBtn.title = (n
      ? t('宛先のアカウント {n} を開くと、そちらの画面にこのボタンが出ます', { n })
      : t('宛先の Muse の名前の番号が、使えるアカウントの番号にありません'))
      + '\n' + next.title + '\n' + t('宛先：{name}', { name: next.token_label });
    return;
  }
  museHandoffBtn.textContent = museHandoffs.length === 1
    ? t('📣 Muse に知らせる：{title}', { title: next.title })
    : t('📣 Muse に知らせる {n}件', { n: museHandoffs.length });
  museHandoffBtn.title = t('Muse に送る一言をチャット入力欄に入れる') + '\n' + next.title
    + (next.token_label ? '\n' + t('宛先：{name}', { name: next.token_label }) : '');
}
if (window.museDisplay.onMuseHandoffState) window.museDisplay.onMuseHandoffState((list) => {
  museHandoffs = Array.isArray(list)
    ? list.filter((h) => h && h.task_id && !museHandoffInserted.has(h.task_id)) : [];
  renderMuseHandoffBtn();
});
if (window.museDisplay.onMuseHandoffNew) window.museDisplay.onMuseHandoffNew((h) => {
  if (h && museHandoffInserted.has(h.task_id)) return; // 入れ終わったものは知らせ直さない
  playApprovalSound();
  enqueueSpeech(t('Muse に知らせる逆引き継ぎがあります：{title}', { title: h && h.title ? String(h.title) : '' }));
});
// ダブルクリック（位置を元に戻す操作）や、入れている最中の連打では入れない。
// 入れると、同じ一言が入力欄に何度も重なって入る（実機で確認、2026-12-18）。
// そのため押してから少し待ち、ダブルクリックだったら取りやめる。
let museHandoffInserting = false;
const MUSE_HANDOFF_INSERT_MS = 15000;
let museHandoffClickTimer = null;
async function insertNextMuseHandoff(autoSend = museHandoffAutoSend(), h = nextMuseHandoff()) {
  if (museHandoffInserting) return false;
  if (!h) return false;
  if (isForeignHandoff(h)) {
    // この画面の Muse に入れると、違う Muse に依頼が届いてしまう
    if (h.target_account) await window.museDisplay.openAccount(h.target_account);
    return false;
  }
  museHandoffInserting = true;
  let ok = false;
  try {
    // 押したらすぐ消す（入力が終わるまで数秒かかることがある）
    museHandoffInserted.add(h.task_id);
    museHandoffs = museHandoffs.filter((x) => x.task_id !== h.task_id);
    renderMuseHandoffBtn();
    reportChatInputLayout().catch(() => {}); // 上の段のボタンをすぐ詰める
    // チャット画面が応答しないと入力が終わらず、次の 📣 も押せなくなるので、待つ時間に限りを付ける
    ok = await withDetectTimeout(insertTextToChat({ text: museHandoffMessage(h), quote: false, spacing: false, autoSend }), MUSE_HANDOFF_INSERT_MS);
  } finally {
    // 入れられなかったら、次に届く一覧（1秒ごと）でまた出す
    if (!ok) museHandoffInserted.delete(h.task_id);
    else markMuseHandoffTried(h.task_id); // 手で入れたものを、起動し直した後に自動で送り直さない
    museHandoffInserting = false;
  }
  return ok;
}
// 自動で知らせる（設定の入力文タブ。既定はオフ）。この画面の Muse 宛てのものだけを、
// 入力欄が空のときに、入れて送信する。それまでは 📣 を出したまま待つ。
// Muse は作業中でも次の依頼を受け付ける（2026-12-26 実際の画面で確認）ので、作業が終わるのは待たない。
// 返答を書いている間は待つが、判定を誤って止まったままにならないよう、待つ時間に限りを付ける。
// 自動で試すのは task_id ごとに1回だけ（起動し直しても繰り返さない）。だめなら 📣 を押してもらう。
const MUSE_HANDOFF_AUTO_TRIED_KEY = 'museDisplayMuseHandoffAutoTried';
const MUSE_HANDOFF_READY_SCRIPT = `(() => {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0;
  };
  // 文字を打てる欄は全部見る（書きかけがどの欄にあっても待つ）
  const fields = [...document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"], [contenteditable=""], [role="textbox"]')].filter(visible);
  const draft = fields.map((el) => (typeof el.value === 'string' ? el.value : (el.innerText || el.textContent || ''))).join('\\n').trim();
  // 推測: 返答中は停止ボタン等が出る（読み上げの判定と同じ見方）。
  // 「タスクを停止」は、ブラウザーなどの作業中ずっと出ているもので、返答中ではない
  const generating = [...document.querySelectorAll('[aria-busy="true"]')].some(visible)
    || [...document.querySelectorAll('button, [role="button"]')].some((el) => {
      const label = [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText].filter(Boolean).join(' ');
      return visible(el) && !/タスクを停止/.test(label)
        && /停止|中断|stop generating|stop response|cancel response/i.test(label);
    });
  // 1行の欄（検索・ログインなど）しか無い画面は、チャットではないとみなす
  const hasChatInput = fields.some((el) => el.tagName !== 'INPUT');
  return { ready: hasChatInput && !draft, generating, draft };
})()`;
// 入れた文を送る。ウィンドウが後ろにあると本物のキー入力（sendInputEvent）の Enter は届かない
// （2026-12-26 テストで確認）ので、画面の中から送信ボタンを押す。無ければ Enter のイベントを渡す。
// 入力欄が、入れた文そのままのときだけ送る（途中までしか入らない・手で書き足されたときは送らない）。
// 推測: 送信ボタンの名前は「送信」「メッセージを送信」「Send」「Send message」
const MUSE_HANDOFF_SUBMIT_SCRIPT = (message, useButton) => `(() => {
  const message = ${JSON.stringify(message)};
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width >= 4 && r.height >= 4 && getComputedStyle(el).visibility !== 'hidden'; };
  const textOf = (el) => (typeof el.value === 'string' ? el.value : (el.innerText || el.textContent || '')).trim();
  const field = [...document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"], [contenteditable=""], [role="textbox"]')]
    .find((el) => visible(el) && textOf(el) === message.trim());
  if (!field) return false;
  const button = ${useButton ? 'true' : 'false'} && [...document.querySelectorAll('button, [role="button"]')].find((el) => visible(el) && !el.disabled
    && el.getAttribute('aria-disabled') !== 'true'
    && /^(メッセージを)?送信$|^send( message)?$/i.test((el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || '').trim()));
  if (button) { button.click(); return true; }
  const init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
  field.dispatchEvent(new KeyboardEvent('keydown', init));
  field.dispatchEvent(new KeyboardEvent('keyup', init));
  return true;
})()`;
function loadMuseHandoffAutoTried() {
  try {
    const parsed = JSON.parse(localStorage.getItem(MUSE_HANDOFF_AUTO_TRIED_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch { return []; }
}
function markMuseHandoffTried(id) {
  const tried = loadMuseHandoffAutoTried();
  if (!tried.includes(id)) localStorage.setItem(MUSE_HANDOFF_AUTO_TRIED_KEY, JSON.stringify([...tried, id].slice(-200)));
}
function readMuseHandoffReady() {
  return withDetectTimeout(chatWebview.executeJavaScript(MUSE_HANDOFF_READY_SCRIPT, true), 3000);
}
let museHandoffAutoBusy = false;
let museHandoffReadyScans = 0;
const MUSE_HANDOFF_GENERATING_MS = 30000; // 返答中と見えていても、これだけ待ったら送る
let museHandoffGeneratingSince = 0;
async function autoTellMuse() {
  if (museHandoffAutoBusy || museHandoffInserting) return;
  if (voiceFinalInsertPending > 0) { museHandoffReadyScans = 0; return; } // 音声入力の文を入れている最中
  // 試し終わって受け取り待ちのものが先頭に残っていても、後ろの依頼は送る
  const tried = loadMuseHandoffAutoTried();
  const h = museHandoffs.find((x) => !isForeignHandoff(x) && !tried.includes(x.task_id));
  if (localStorage.getItem('museDisplayMuseHandoffAuto') !== '1' || !h
    || !isRestorableChatUrl(chatWebview.getURL())) { // ログイン画面などには入れない
    museHandoffReadyScans = 0;
    museHandoffGeneratingSince = 0;
    return;
  }
  museHandoffAutoBusy = true;
  try {
    const state = await readMuseHandoffReady();
    // 返答の合間や打ち始めと重ならないよう、続けて2回空いているときだけ送る
    const ready = Boolean(state && state.ready);
    if (!ready || !state.generating) museHandoffGeneratingSince = 0;
    else if (!museHandoffGeneratingSince) museHandoffGeneratingSince = Date.now();
    const generating = museHandoffGeneratingSince > 0
      && Date.now() - museHandoffGeneratingSince < MUSE_HANDOFF_GENERATING_MS;
    museHandoffReadyScans = ready && !generating ? museHandoffReadyScans + 1 : 0;
    // 調べているあいだに押された・受け取られたときは、次の回で見直す
    if (museHandoffReadyScans < 2 || !museHandoffs.some((x) => x.task_id === h.task_id)) return;
    museHandoffReadyScans = 0;
    museHandoffGeneratingSince = 0;
    markMuseHandoffTried(h.task_id);
    if (!await insertNextMuseHandoff(false, h)) return;
    const message = museHandoffMessage(h);
    const left = async () => {
      await new Promise((r) => setTimeout(r, 1500));
      const after = await readMuseHandoffReady();
      const draft = String((after && after.draft) || '');
      return draft !== '' && message.startsWith(draft.slice(0, 20));
    };
    const submit = (useButton) => withDetectTimeout(chatWebview.executeJavaScript(
      MUSE_HANDOFF_SUBMIT_SCRIPT(message, useButton), true), 3000);
    await submit(true);
    let remains = await left();
    if (remains && await submit(false)) remains = await left();
    if (remains) {
      window.museDisplay.notifyStatus({
        title: t('Muse に知らせる'),
        body: t('自動で送信できませんでした。入力欄の文を確かめて送信してください: ') + h.title,
      }).catch(() => {});
    }
  } catch {
    museHandoffReadyScans = 0; // 読み込み中など。次の回でやり直す
  } finally {
    museHandoffAutoBusy = false;
  }
}
// チャット画面の準備ができる前は getURL() が失敗するので、次の回に任せる
setInterval(() => { autoTellMuse().catch(() => {}); }, 2000);
if (museHandoffBtn) {
  museHandoffBtn.addEventListener('click', (e) => {
    clearTimeout(museHandoffClickTimer);
    if (e.detail > 1) return;
    museHandoffClickTimer = setTimeout(() => { insertNextMuseHandoff().catch(() => {}); }, 350);
  });
  museHandoffBtn.addEventListener('dblclick', () => { clearTimeout(museHandoffClickTimer); });
}

// ---- Muse から逆引き継ぎの結果が戻ったことを知らせる ----
// MuseLink の recent_muse_results に新しく現れた結果を、音・読み上げで1回だけ知らせる
// （知らせたかどうかはメインプロセスが覚える）。
// ピルは、一覧にある結果のうちクリアしていないものを出す。押すと、結果を読ませる一言
// （Claude など、依頼を出した側の AI に貼るもの）をコピーする。✕ で全部クリアする。
// クリアした task_id は localStorage に覚え、再起動しても未クリアの結果は残す。
const MUSE_RESULTS_CLEARED_KEY = 'museDisplayMuseResultsCleared';
let museResultsShown = []; // クリアしていない結果（新しいものが後ろ）
const museResultsCopied = new Set(); // 確認文をコピーした task_id
let museResultFlash = ''; // コピー直後だけ出す文（空なら通常の表示）
let museResultFlashTimer = null;
const museResultBtn = document.getElementById('btn-muse-result-overlay');
const museResultClearBtn = document.getElementById('btn-muse-result-clear-overlay');
// 保存が無い・壊れているときは null（初回として扱う）
function loadMuseResultsCleared() {
  try {
    const parsed = JSON.parse(localStorage.getItem(MUSE_RESULTS_CLEARED_KEY) || 'null');
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : null;
  } catch { return null; }
}
let museResultsCleared = loadMuseResultsCleared();
function saveMuseResultsCleared() {
  try { localStorage.setItem(MUSE_RESULTS_CLEARED_KEY, JSON.stringify([...museResultsCleared])); } catch { /* 続行 */ }
}
// 次に押したときの対象：まだコピーしていない中で一番新しいもの。全部済みなら一番新しいもの
function currentMuseResult() {
  const rest = museResultsShown.filter((r) => !museResultsCopied.has(r.task_id));
  const list = rest.length ? rest : museResultsShown;
  return list[list.length - 1] || null;
}
// title は相手側が書いた文なので、AI に渡す文には入れない（task_id だけで特定できる）
function museResultMessage(r) {
  return t('Muse から返答が届いています。muselink_get_task で {task_id} を確認して、返答の内容を日本語で教えて。返答が「メモに書いた」などファイルを指しているときは、そのファイルの該当部分も読んで。',
    { task_id: r.task_id });
}
// ✕ は 📬 の右隣にくっつける（📬 を掴んで動かしたときも付いていく）
function placeMuseResultClearBtn() {
  if (!museResultBtn || !museResultClearBtn) return;
  museResultClearBtn.hidden = museResultBtn.hidden;
  if (museResultBtn.hidden) return;
  museResultClearBtn.style.left = Math.round((parseFloat(museResultBtn.style.left) || 0) + museResultBtn.offsetWidth + 4) + 'px';
  museResultClearBtn.style.top = museResultBtn.style.top;
}
function renderMuseResultBtn() {
  if (!museResultBtn) return;
  const r = currentMuseResult();
  window.__museResultShown = Boolean(r);
  museResultBtn.hidden = !r;
  if (r) {
    const failed = r.outcome === 'failed';
    const copied = museResultsCopied.has(r.task_id);
    museResultBtn.classList.toggle('failed', failed);
    museResultBtn.classList.toggle('copied', copied);
    let label = failed
      ? t('📬 Muse が失敗を返しました：{title}', { title: r.title })
      : t('📬 Muse から結果：{title}', { title: r.title });
    if (copied) label = t('✅ コピー済み：{title}', { title: r.title });
    if (museResultsShown.length > 1) label += t('（ほか{n}件）', { n: museResultsShown.length - 1 });
    museResultBtn.textContent = museResultFlash || label;
    museResultBtn.title = r.title + '\n' + r.summary + (r.summary_truncated ? '…' : '') + '\n\n'
      + t('クリックで、Claude に渡す確認文をコピー');
  }
  placeMuseResultClearBtn();
}
function flashMuseResult(text) {
  clearTimeout(museResultFlashTimer);
  museResultFlash = text;
  renderMuseResultBtn();
  museResultFlashTimer = setTimeout(() => { museResultFlash = ''; renderMuseResultBtn(); }, 1800);
}
async function copyMuseResultMessage() {
  const r = currentMuseResult();
  if (!r) return;
  let ok = false;
  try { ok = await window.museDisplay.copyDiagText(museResultMessage(r)); } catch { ok = false; }
  if (ok) museResultsCopied.add(r.task_id);
  flashMuseResult(ok ? t('✅ 確認文をコピーしました') : t('⚠️ コピーできませんでした'));
}
function clearMuseResults() {
  if (!museResultsCleared) museResultsCleared = new Set();
  for (const r of museResultsShown) museResultsCleared.add(r.task_id);
  saveMuseResultsCleared();
  museResultsShown = [];
  museResultsCopied.clear();
  clearTimeout(museResultFlashTimer);
  museResultFlash = '';
  renderMuseResultBtn();
  reportChatInputLayout().catch(() => {}); // 上の段のボタンをすぐ詰める
}
if (window.museDisplay.onMuseResultNew) window.museDisplay.onMuseResultNew((r) => {
  if (!r || !r.task_id) return;
  museResultsShown = museResultsShown.filter((x) => x.task_id !== r.task_id).concat([r]);
  renderMuseResultBtn();
  playApprovalSound();
  enqueueSpeech(r.outcome === 'failed'
    ? t('Muse が失敗を返しました：{title}', { title: r.title })
    : t('Muse から結果が戻りました：{title}', { title: r.title }));
});
if (window.museDisplay.onMuseResultState) window.museDisplay.onMuseResultState((list) => {
  const results = (Array.isArray(list) ? list : []).filter((r) => r && r.task_id);
  const ids = new Set(results.map((r) => r.task_id));
  if (!museResultsCleared) {
    // 初回：もう知らせ終わっている過去の結果は出さない（いま届いたものだけ残す）
    const shown = new Set(museResultsShown.map((r) => r.task_id));
    museResultsCleared = new Set([...ids].filter((id) => !shown.has(id)));
    saveMuseResultsCleared();
  } else if (results.length) {
    // 24時間を過ぎて一覧から消えたものは忘れる（一時的に空に見えたときは消さない）
    const kept = [...museResultsCleared].filter((id) => ids.has(id));
    if (kept.length !== museResultsCleared.size) { museResultsCleared = new Set(kept); saveMuseResultsCleared(); }
  }
  const next = results.filter((r) => !museResultsCleared.has(r.task_id));
  const key = (items) => items.map((r) => r.task_id).join(' ');
  if (key(next) === key(museResultsShown)) return;
  museResultsShown = next;
  for (const id of [...museResultsCopied]) if (!ids.has(id)) museResultsCopied.delete(id);
  renderMuseResultBtn();
});
// ダブルクリック（位置を元に戻す操作）ではコピーしないよう、少し待ってからコピーする
let museResultClickTimer = null;
if (museResultBtn) {
  museResultBtn.addEventListener('click', (e) => {
    clearTimeout(museResultClickTimer);
    if (e.detail > 1) return;
    museResultClickTimer = setTimeout(() => { copyMuseResultMessage().catch(() => {}); }, 350);
  });
  museResultBtn.addEventListener('dblclick', () => { clearTimeout(museResultClickTimer); });
}
if (museResultClearBtn) museResultClearBtn.addEventListener('click', clearMuseResults);

// ---- 「再開」ボタン：押すと「再開」をチャットに入れて送信する ----
const resumeOverlayBtn = document.getElementById('btn-resume-overlay');
let resumeInserting = false;
let resumeClickTimer = null;
async function sendResumeMessage() {
  if (resumeInserting) return;
  resumeInserting = true;
  try {
    await insertTextToChat({ text: t('再開'), quote: false, spacing: false, autoSend: true });
  } finally {
    resumeInserting = false;
  }
}
if (resumeOverlayBtn) {
  resumeOverlayBtn.addEventListener('click', (e) => {
    clearTimeout(resumeClickTimer);
    if (e.detail > 1) return;
    resumeClickTimer = setTimeout(() => { sendResumeMessage().catch(() => {}); }, 350);
  });
  resumeOverlayBtn.addEventListener('dblclick', () => { clearTimeout(resumeClickTimer); });
}

// ---- 許可のあと自動で再開：ピルで許可できたら「再開」を送る ----
// 連続で許可しても1通だけにする。チャット入力欄に書きかけの文が
// あるときは、先に退避して「再開」を送ってから書きかけを戻す
// （ユーザー指示 2026-12-22。2026-12-21の「書きかけがあるときは
// 送らない」を置き換える）。
let autoResumeLastAt = 0;
const CHAT_CLEAR_SCRIPT = `(() => {
  const el = document.activeElement;
  if (!el) return false;
  el.focus();
  try { document.execCommand('selectAll', false, null); } catch { return false; }
  try { document.execCommand('delete', false, null); } catch { return false; }
  return true;
})()`;
if (window.museDisplay.onApprovalAllowed) {
  window.museDisplay.onApprovalAllowed(async () => {
    const now = Date.now();
    if (now - autoResumeLastAt < 15000) return;
    let draft = '';
    try {
      const focused = await chatWebview.executeJavaScript(CHAT_FOCUS_SCRIPT, true);
      if (!focused || !focused.ok) return;
      draft = String(focused.text || '');
    } catch { return; }
    autoResumeLastAt = now;
    if (draft.trim()) {
      try { await chatWebview.executeJavaScript(CHAT_CLEAR_SCRIPT, true); } catch { /* 続行 */ }
    }
    await sendResumeMessage();
    if (draft.trim()) {
      // 送信が落ち着いてから、退避した書きかけを入力欄へ戻す
      setTimeout(() => {
        insertTextToChat({ text: draft, quote: false, spacing: false, autoSend: false }).catch(() => {});
      }, 600);
    }
  });
}

// ---- 「アプリ再起動」ボタン：最後に作業したアプリの再起動をチャットに送る ----
const appRestartLastBtn = document.getElementById('btn-app-restart-last-overlay');
let appRestartLastInserting = false;
let appRestartLastClickTimer = null;
async function sendAppRestartLastMessage() {
  if (appRestartLastInserting) return;
  appRestartLastInserting = true;
  try {
    await insertTextToChat({ text: t('最後に作業したアプリを閉じてソースから起動して'), quote: false, spacing: false, autoSend: true });
  } finally {
    appRestartLastInserting = false;
  }
}
if (appRestartLastBtn) {
  appRestartLastBtn.addEventListener('click', (e) => {
    clearTimeout(appRestartLastClickTimer);
    if (e.detail > 1) return;
    appRestartLastClickTimer = setTimeout(() => { sendAppRestartLastMessage().catch(() => {}); }, 350);
  });
  appRestartLastBtn.addEventListener('dblclick', () => { clearTimeout(appRestartLastClickTimer); });
}

// ---- 「バグ探してバグ直して」ボタン：探して直す指示をチャットに送る ----
const bugfixBtn = document.getElementById('btn-bugfix-overlay');
let bugfixInserting = false;
let bugfixClickTimer = null;
async function sendBugfixMessage() {
  if (bugfixInserting) return;
  bugfixInserting = true;
  try {
    await insertTextToChat({ text: t('バグ探してバグ直して'), quote: false, spacing: false, autoSend: true });
  } finally {
    bugfixInserting = false;
  }
}
if (bugfixBtn) {
  bugfixBtn.addEventListener('click', (e) => {
    clearTimeout(bugfixClickTimer);
    if (e.detail > 1) return;
    bugfixClickTimer = setTimeout(() => { sendBugfixMessage().catch(() => {}); }, 350);
  });
  bugfixBtn.addEventListener('dblclick', () => { clearTimeout(bugfixClickTimer); });
}
