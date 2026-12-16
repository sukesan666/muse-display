'use strict';
// アイコンウィンドウ（メインウィンドウ右外の別ウィンドウ）。
// ボタンの処理と状態の実体はメイン画面（renderer.js）側にあり、
// ここではクリックを転送し、送られてきた状態を表示に反映するだけ。
const BUTTON_IDS = [
  'btn-buttons-fold', 'btn-health', 'btn-approval',
  'btn-speech-toggle', 'btn-speech-stop', 'btn-speech-skip', 'btn-speech-replay',
  'btn-voice-input', 'btn-stream', 'btn-folders', 'btn-icon-mode', 'btn-settings',
  'btn-sound', 'btn-pin', 'btn-reload', 'btn-browser',
  'btn-min', 'btn-max', 'btn-close',
];
const windowButtonsEl = document.getElementById('window-buttons');
const approvalBadge = document.getElementById('approval-badge');

for (const id of BUTTON_IDS) {
  const el = document.getElementById(id);
  if (!el) continue;
  el.addEventListener('click', () => {
    if (window.museDisplay.sendIconWindowAction) {
      window.museDisplay.sendIconWindowAction(id).catch(() => {});
    }
  });
}

function applyState(state) {
  if (!state || typeof state !== 'object') return;
  windowButtonsEl.classList.toggle('folded', state.folded === true);
  if (approvalBadge) approvalBadge.hidden = state.badgeHidden !== false;
  const buttons = state.buttons || {};
  for (const id of BUTTON_IDS) {
    const el = document.getElementById(id);
    const b = buttons[id];
    if (!el || !b) continue;
    // 承認（バッジ付き）とアイコンモード（画像付き）は文字を上書きしない
    if (id !== 'btn-approval' && id !== 'btn-icon-mode' && typeof b.text === 'string') {
      el.textContent = b.text;
    }
    if (typeof b.title === 'string' && b.title) el.title = b.title;
    el.classList.toggle('active', b.active === true);
    el.classList.toggle('listening', b.listening === true);
    el.classList.toggle('alert', b.alert === true);
    if (b.ariaPressed === null || b.ariaPressed === undefined) el.removeAttribute('aria-pressed');
    else el.setAttribute('aria-pressed', b.ariaPressed);
    if (b.ariaExpanded === null || b.ariaExpanded === undefined) el.removeAttribute('aria-expanded');
    else el.setAttribute('aria-expanded', b.ariaExpanded);
  }
}
if (window.museDisplay.onIconWindowState) {
  window.museDisplay.onIconWindowState(applyState);
}
// 起動直後はメイン画面の初回同期が済んでいることがあるので、保存済み状態をもらう
if (window.museDisplay.requestIconWindowState) {
  window.museDisplay.requestIconWindowState().then(applyState).catch(() => {});
}

// ドラッグハンドル：メインウィンドウごと動かす（アイコンウィンドウは追従する）
const dragHandle = document.getElementById('drag-handle');
let dragging = null;
dragHandle.addEventListener('pointerdown', (event) => {
  dragging = { x: event.screenX, y: event.screenY };
  try { dragHandle.setPointerCapture(event.pointerId); } catch { /* 続行 */ }
});
dragHandle.addEventListener('pointermove', (event) => {
  if (!dragging) return;
  const dx = event.screenX - dragging.x;
  const dy = event.screenY - dragging.y;
  if (!dx && !dy) return;
  dragging = { x: event.screenX, y: event.screenY };
  if (window.museDisplay.dragMainWindow) window.museDisplay.dragMainWindow(dx, dy);
});
const endDrag = () => { dragging = null; };
dragHandle.addEventListener('pointerup', endDrag);
dragHandle.addEventListener('pointercancel', endDrag);
dragHandle.addEventListener('dblclick', () => {
  if (window.museDisplay.sendIconWindowAction) {
    window.museDisplay.sendIconWindowAction('drag-handle-dblclick').catch(() => {});
  }
});
