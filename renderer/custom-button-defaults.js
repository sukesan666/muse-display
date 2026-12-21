'use strict';
// 初回起動時に登録しておく標準のカスタムボタン。
// 既存の固定ボタン（アイコン列とピル）の機能を、カスタムボタンの「動作」で再現したもの。
// ユーザーが消したり変えたりした後に勝手に戻らないよう、投入は一度だけ
// （museDisplayCustomButtonsSeeded フラグで管理し、中身のあるボタンが既にある場合も投入しない）。
window.MUSE_DEFAULT_CUSTOM_BUTTONS = [
  { id: 'd-voice', label: '音声入力', text: '', icon: '🎤', color: '', locked: false, hidden: false, display: 'icon', action: 'voiceToggle' },
  { id: 'd-approval', label: '承認', text: '', icon: '🛡️', color: '', locked: false, hidden: false, display: 'icon', action: 'approval' },
  { id: 'd-speech-stop', label: '読み上げ停止', text: '', icon: '⏹', color: '', locked: false, hidden: false, display: 'icon', action: 'speechStop' },
  { id: 'd-speech-toggle', label: '読み上げON/OFF', text: '', icon: '📢', color: '', locked: false, hidden: false, display: 'icon', action: 'speechToggle' },
  { id: 'd-speech-skip', label: '読み上げを次へ', text: '', icon: '⏭', color: '', locked: false, hidden: false, display: 'icon', action: 'speechSkip' },
  { id: 'd-speech-replay', label: '読み上げをもう一度', text: '', icon: '🔁', color: '', locked: false, hidden: false, display: 'icon', action: 'speechReplay' },
  { id: 'd-stream', label: '配信中モード', text: '', icon: '📡', color: '', locked: false, hidden: false, display: 'icon', action: 'stream' },
  { id: 'd-folders', label: '許可フォルダー', text: '', icon: '📁', color: '', locked: false, hidden: false, display: 'icon', action: 'folders' },
  { id: 'd-settings', label: '設定', text: '', icon: '⚙️', color: '', locked: false, hidden: false, display: 'icon', action: 'settings' },
  { id: 'd-reload', label: '再読み込み', text: '', icon: '⟳', color: '', locked: false, hidden: false, display: 'icon', action: 'reload' },
  { id: 'd-relaunch', label: 'アプリを再起動', text: '', icon: '🔄', color: '', locked: false, hidden: false, display: 'icon', action: 'relaunch' },
  { id: 'd-pin', label: '最前面に固定', text: '', icon: '📌', color: '', locked: false, hidden: false, display: 'icon', action: 'pin' },
  { id: 'd-sound', label: '効果音ON/OFF', text: '', icon: '🔊', color: '', locked: false, hidden: false, display: 'icon', action: 'soundToggle' },
  { id: 'd-browser', label: 'ブラウザで開く', text: '', icon: '↗', color: '', locked: false, hidden: false, display: 'icon', action: 'browser' },
  { id: 'd-minimize', label: '最小化', text: '', icon: '−', color: '', locked: false, hidden: false, display: 'icon', action: 'minimize' },
  { id: 'd-maximize', label: '最大化／戻す', text: '', icon: '□', color: '', locked: false, hidden: false, display: 'icon', action: 'maximize' },
  { id: 'd-close', label: '閉じる', text: '', icon: '×', color: '', locked: false, hidden: false, display: 'icon', action: 'closeApp' },
  { id: 'd-clear', label: '入力欄をクリア', text: '', icon: '🧹', color: '', locked: false, hidden: false, display: 'icon', action: 'clear' },
  { id: 'd-memorize', label: 'アイコンの今の位置を記憶する', text: '', icon: '💾', color: '', locked: false, hidden: false, display: 'icon', action: 'memorize' },
  { id: 'd-tidy', label: '整頓', text: '', icon: '🧩', color: '', locked: false, hidden: false, display: 'icon', action: 'tidy' },
  { id: 'd-restore', label: 'アイコン整列順序と位置を戻す', text: '', icon: '↩️', color: '', locked: false, hidden: false, display: 'icon', action: 'restoreLayout' },
  { id: 'd-resume', label: '再開', text: '再開', icon: '▶', color: '', locked: false, hidden: false, display: 'icon', action: 'resume' },
  { id: 'd-icon-mode', label: 'アイコンモード', text: '', icon: '🖼️', color: '', locked: false, hidden: false, display: 'icon', action: 'iconMode' },
  { id: 'd-restart-send', label: '最後に作業したアプリを再起動', text: '最後に作業したアプリを閉じてソースから起動して', icon: '🔁', color: '', locked: false, hidden: false, display: 'icon', action: 'send' },
  { id: 'd-bugfix-send', label: 'バグ探してバグ直して', text: 'バグ探してバグ直して', icon: '🐛', color: '', locked: false, hidden: false, display: 'icon', action: 'send' },
];
window.seedDefaultCustomButtons = function () {
  try {
    if (localStorage.getItem('museDisplayCustomButtonsSeeded')) return;
    let existing = [];
    try {
      const parsed = JSON.parse(localStorage.getItem('museDisplayCustomButtons') || '[]');
      if (Array.isArray(parsed)) existing = parsed;
    } catch { /* ignore */ }
    const meaningful = existing.some((b) => b && typeof b === 'object' && ((typeof b.label === 'string' && b.label.trim()) || (typeof b.text === 'string' && b.text.trim()) || (typeof b.icon === 'string' && b.icon.trim())));
    localStorage.setItem('museDisplayCustomButtonsSeeded', '1');
    if (meaningful) return;
    localStorage.setItem('museDisplayCustomButtons', JSON.stringify(window.MUSE_DEFAULT_CUSTOM_BUTTONS));
  } catch { /* ignore */ }
};
