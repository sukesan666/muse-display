'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// ---- アカウント別の多重起動（accounts.js） ----
const account = ipcRenderer.sendSync('account:info') || { number: 1, leader: true, settings: null };
// 引き継がない設定：アカウントごとの記録（開いていたチャット・送信した文など）と、
// 複数同時に動くと困るもの（マイクの入れっぱなし・配信中モード）
const ACCOUNT_LOCAL_KEYS = /^museDisplay(LastChatUrl|SentTexts|SendCount|MuseResultsCleared|MuseHandoffAutoTried|VoiceInputAlwaysOn|Stream|AccountSeeded|.*Diag)/;
function isSharedKey(key) {
  return key === 'overlayOffsets' || (/^museDisplay/.test(key) && !ACCOUNT_LOCAL_KEYS.test(key));
}
if (/\/index\.html$/.test(location.pathname)) {
  try {
    if (account.number === 1) {
      // 2〜8 の初回に引き継げるよう、今の設定を渡しておく
      const share = () => {
        const out = {};
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (isSharedKey(key)) out[key] = localStorage.getItem(key);
        }
        ipcRenderer.send('account:share-settings', out);
      };
      share();
      setInterval(share, 60 * 1000);
    } else if (account.settings && !localStorage.getItem('museDisplayAccountSeeded')) {
      // 画面側のスクリプトが設定を読む前に入れる。もうある設定は上書きしない
      for (const [key, value] of Object.entries(account.settings)) {
        if (isSharedKey(key) && typeof value === 'string' && localStorage.getItem(key) === null) localStorage.setItem(key, value);
      }
      localStorage.setItem('museDisplayAccountSeeded', '1');
    }
  } catch { /* 引き継げなくても、初期設定で動く */ }
}

contextBridge.exposeInMainWorld('museDisplay', {
  getStatus: () => ipcRenderer.invoke('status:get'),
  accountNumber: account.number,
  accountLeader: account.leader,
  openAccount: (n) => ipcRenderer.invoke('account:open', n),
  onAccountLeader: (cb) => ipcRenderer.on('account:leader', (_event, leader) => cb(leader === true)),
  // 表示言語（ja / en）をメインプロセスへ知らせる（トレイ・通知・ダイアログ用）
  setLanguage: (lang) => ipcRenderer.invoke('app:set-language', lang),
  approvalUrl: () => ipcRenderer.invoke('approval:url'),
  chatUrl: () => ipcRenderer.invoke('chat:url'),
  notifyApproval: (payload) => ipcRenderer.invoke('approval:notify', payload),
  notifyChat: (payload) => ipcRenderer.invoke('chat:notify', payload),
  notifyStatus: (payload) => ipcRenderer.invoke('status:notify', payload),
  listFonts: () => ipcRenderer.invoke('fonts:list'),
  listCustomSounds: () => ipcRenderer.invoke('sounds:list-custom'),
  addCustomSound: () => ipcRenderer.invoke('sounds:add-custom'),
  removeCustomSound: (name) => ipcRenderer.invoke('sounds:remove-custom', name),
  customSoundData: (name) => ipcRenderer.invoke('sounds:custom-data', name),
  ttsVoices: (payload) => ipcRenderer.invoke('tts:voices', payload),
  ttsSynthesize: (payload) => ipcRenderer.invoke('tts:synthesize', payload),
  ttsHasOpenaiKey: () => ipcRenderer.invoke('tts:has-openai-key'),
  ttsSetOpenaiKey: (key) => ipcRenderer.invoke('tts:set-openai-key', key),
  onShowSettingsTab: (cb) => ipcRenderer.on('settings:show-tab', (_event, tab) => cb(tab)),
  approvalDone: () => ipcRenderer.invoke('approval:done'),
  openApprovalFloat: () => ipcRenderer.invoke('approval:open-float'),
  closeApprovalFloat: () => ipcRenderer.invoke('approval:close-float'),
  toggleApprovalFloatExpand: () => ipcRenderer.invoke('approval:toggle-float-expand'),
  setApprovalFloatCollapsed: (collapsed, auto) => ipcRenderer.invoke('approval:set-float-collapsed', collapsed, auto === true),
  onApprovalFloatMode: (cb) => ipcRenderer.on('approval-float:mode', (_event, mode) => cb(mode)),
  notifyApprovalAllowed: () => ipcRenderer.send('approval:allowed'),
  onApprovalAllowed: (cb) => ipcRenderer.on('approval:allowed', () => cb()),
  registeredFolders: () => ipcRenderer.invoke('folders:registered'),
  copyFolderPath: (target) => ipcRenderer.invoke('folders:copy-path', target),
  openFolderInExplorer: (target) => ipcRenderer.invoke('folders:open-explorer', target),
  openMuseLink: () => ipcRenderer.invoke('folders:open-muselink'),
  onChatInsertText: (cb) => ipcRenderer.on('chat:insert-text', (_event, text) => cb(text)),
  setContextMenuPhrases: (phrases) => ipcRenderer.invoke('context-menu:set-phrases', phrases),
  setApprovalPending: (pending, signature) => ipcRenderer.invoke('approval:pending', pending, signature),
  approvalDiag: (event, data) => ipcRenderer.invoke('approval:diag', event, data),
  setChatInputLayout: (layout) => ipcRenderer.invoke('approval:chat-input-layout', layout),
  focusMain: () => ipcRenderer.invoke('window:focus-main'),
  getIconMode: () => ipcRenderer.invoke('window:get-icon-mode'),
  setBubbleState: (state) => ipcRenderer.invoke('bubble:set-state', state),
  onBubbleState: (cb) => ipcRenderer.on('bubble:state', (_event, state) => cb(state)),
  setBubbleCollapsed: (collapsed) => ipcRenderer.invoke('bubble:set-collapsed', collapsed),
  setBubbleIgnoreMouse: (ignore) => ipcRenderer.invoke('bubble:set-ignore-mouse', ignore),
  bubbleAction: (name) => ipcRenderer.invoke('bubble:action', name),
  bubbleMoveBy: (dx, dy) => ipcRenderer.invoke('bubble:move-by', dx, dy),
  windowMoveBy: (dx, dy) => ipcRenderer.invoke('window:move-by', dx, dy),
  bubbleDragEnd: () => ipcRenderer.invoke('bubble:drag-end'),
  onBubbleAction: (cb) => ipcRenderer.on('bubble:action', (_event, name) => cb(name)),
  bubbleReturn: () => ipcRenderer.invoke('bubble:return'),
  onBubbleReturn: (cb) => ipcRenderer.on('bubble:return', () => cb()),
  setIconMode: (enabled) => ipcRenderer.invoke('window:set-icon-mode', enabled),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizedChanged: (cb) => ipcRenderer.on('window:maximized-changed', (_event, maximized) => cb(maximized)),
  close: () => ipcRenderer.invoke('window:close'),
  relaunchApp: () => ipcRenderer.invoke('app:relaunch'),
  toggleAlwaysOnTop: () => ipcRenderer.invoke('window:toggle-always-on-top'),
  isAlwaysOnTop: () => ipcRenderer.invoke('window:always-on-top'),
  getWindowOpacity: () => ipcRenderer.invoke('window:get-opacity'),
  setWindowOpacity: (percent) => ipcRenderer.invoke('window:set-opacity', percent),
  getMinimizeToTray: () => ipcRenderer.invoke('window:get-minimize-to-tray'),
  setMinimizeToTray: (enabled) => ipcRenderer.invoke('window:set-minimize-to-tray', enabled),
  getAutoLaunch: () => ipcRenderer.invoke('window:get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('window:set-auto-launch', enabled),
  openApprovalInBrowser: () => ipcRenderer.invoke('shell:open-approval'),
  onTaskApprovalNew: (cb) => ipcRenderer.on('task-approval:new', (_event, task) => cb(task)),
  onTaskApprovalState: (cb) => ipcRenderer.on('task-approval:state', (_event, tasks) => cb(tasks)),
  onMuseHandoffNew: (cb) => ipcRenderer.on('muse-handoff:new', (_event, handoff) => cb(handoff)),
  onMuseHandoffState: (cb) => ipcRenderer.on('muse-handoff:state', (_event, handoffs) => cb(handoffs)),
  onMuseResultNew: (cb) => ipcRenderer.on('muse-result:new', (_event, result) => cb(result)),
  onMuseResultState: (cb) => ipcRenderer.on('muse-result:state', (_event, results) => cb(results)),
  openChatInBrowser: () => ipcRenderer.invoke('shell:open-chat'),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:open-external', url),
  openPath: (path) => ipcRenderer.invoke('shell:open-path', path),
  openSettings: (tab) => ipcRenderer.invoke('settings:open', tab),
  closeSettings: () => ipcRenderer.invoke('settings:close'),
  notifySettingsChanged: () => ipcRenderer.invoke('settings:changed'),
  onSettingsChanged: (cb) => ipcRenderer.on('settings:changed', () => cb()),
  setVoiceInput: (on, engine, lang) => ipcRenderer.invoke('voice-input:set', on, engine, lang),
  getMuseLinkHealth: () => ipcRenderer.invoke('muselink:get-health'),
  getDiagSummary: () => ipcRenderer.invoke('diag:summary'),
  copyDiagText: (text) => ipcRenderer.invoke('diag:copy-text', text),
  notifyHealth: (key) => ipcRenderer.invoke('health:notify', key),
  onMuseLinkHealth: (cb) => ipcRenderer.on('muselink:health', (_e, v) => cb(v)),
  voiceHasGeminiKey: () => ipcRenderer.invoke('voice-input:has-gemini-key'),
  voiceSetGeminiKey: (key) => ipcRenderer.invoke('voice-input:set-gemini-key', key),
  approvalPinHas: () => ipcRenderer.invoke('approval-pin:has'),
  approvalPinSet: (pin) => ipcRenderer.invoke('approval-pin:set', pin),
  approvalPinGet: () => ipcRenderer.invoke('approval-pin:get'),
  correctVoiceText: (payload) => ipcRenderer.invoke('voice-input:correct-text', payload),
  setVoiceInputPaused: (paused) => ipcRenderer.invoke('voice-input:pause', paused),
  sendVoiceAudio: (chunk) => ipcRenderer.send('voice-input:audio', chunk),
  onVoiceInputEvent: (cb) => ipcRenderer.on('voice-input:event', (_event, ev) => cb(ev)),
  onChatZoomKey: (cb) => ipcRenderer.on('chat:zoom-key', (_event, action) => cb(action)),
  // トレイのメニューとショートカットキーから、ボタン列のボタンを押す
  onWindowButtonPress: (cb) => ipcRenderer.on('window-button:press', (_event, id) => cb(id)),
});
