'use strict';
// 初回起動時に登録しておく標準のカスタムボタン。
// 既存の固定ボタン（アイコン列とピル）の機能を、カスタムボタンの「動作」で再現したもの。
// ユーザーが消したり変えたりした後に勝手に戻らないよう、投入は一度だけ
// （museDisplayCustomButtonsSeeded フラグで管理し、中身のあるボタンが既にある場合も投入しない）。
window.MUSE_DEFAULT_CUSTOM_BUTTONS = [
  { label: '音声入力', text: '', icon: '🎤', color: '', locked: false, hidden: false, display: 'icon', action: 'voiceToggle' },
  { label: '承認', text: '', icon: '🛡️', color: '', locked: false, hidden: false, display: 'icon', action: 'approval' },
  { label: '読み上げ停止', text: '', icon: '⏹', color: '', locked: false, hidden: false, display: 'icon', action: 'speechStop' },
  { label: '読み上げON/OFF', text: '', icon: '📢', color: '', locked: false, hidden: false, display: 'icon', action: 'speechToggle' },
  { label: '読み上げを次へ', text: '', icon: '⏭', color: '', locked: false, hidden: false, display: 'icon', action: 'speechSkip' },
  { label: '読み上げをもう一度', text: '', icon: '🔁', color: '', locked: false, hidden: false, display: 'icon', action: 'speechReplay' },
  { label: '配信中モード', text: '', icon: '📡', color: '', locked: false, hidden: false, display: 'icon', action: 'stream' },
  { label: '許可フォルダー', text: '', icon: '📁', color: '', locked: false, hidden: false, display: 'icon', action: 'folders' },
  { label: '設定', text: '', icon: '⚙️', color: '', locked: false, hidden: false, display: 'icon', action: 'settings' },
  { label: '再読み込み', text: '', icon: '⟳', color: '', locked: false, hidden: false, display: 'icon', action: 'reload' },
  { label: 'アプリを再起動', text: '', icon: '🔄', color: '', locked: false, hidden: false, display: 'icon', action: 'relaunch' },
  { label: '最前面に固定', text: '', icon: '📌', color: '', locked: false, hidden: false, display: 'icon', action: 'pin' },
  { label: '効果音ON/OFF', text: '', icon: '🔊', color: '', locked: false, hidden: false, display: 'icon', action: 'soundToggle' },
  { label: 'ブラウザで開く', text: '', icon: '↗', color: '', locked: false, hidden: false, display: 'icon', action: 'browser' },
  { label: '最小化', text: '', icon: '−', color: '', locked: false, hidden: false, display: 'icon', action: 'minimize' },
  { label: '最大化／戻す', text: '', icon: '□', color: '', locked: false, hidden: false, display: 'icon', action: 'maximize' },
  { label: '閉じる', text: '', icon: '×', color: '', locked: false, hidden: false, display: 'icon', action: 'closeApp' },
  { label: '入力欄をクリア', text: '', icon: '🧹', color: '', locked: false, hidden: false, display: 'icon', action: 'clear' },
  { label: 'アイコンの今の位置を記憶する', text: '', icon: '💾', color: '', locked: false, hidden: false, display: 'icon', action: 'memorize' },
  { label: '整頓', text: '', icon: '🧩', color: '', locked: false, hidden: false, display: 'icon', action: 'tidy' },
  { label: 'アイコン整列順序と位置を戻す', text: '', icon: '↩️', color: '', locked: false, hidden: false, display: 'icon', action: 'restoreLayout' },
  { label: '再開', text: '再開', icon: '▶', color: '', locked: false, hidden: false, display: 'icon', action: 'resume' },
  { label: 'アイコンモード', text: '', icon: '🖼️', color: '', locked: false, hidden: false, display: 'icon', action: 'iconMode' },
  { label: '最後に作業したアプリを再起動', text: '最後に作業したアプリを閉じてソースから起動して', icon: '🔁', color: '', locked: false, hidden: false, display: 'icon', action: 'send' },
  { label: 'バグ探してバグ直して', text: 'バグ探してバグ直して', icon: '🐛', color: '', locked: false, hidden: false, display: 'icon', action: 'send' },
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
