'use strict';
// 通知音の同梱候補（メイン画面と設定ウィンドウで共有）。
// assets/sounds/ の合成音は自作。voice-approval が従来の既定。
window.MUSE_NOTIFICATION_SOUNDS = [
  { id: 'voice-approval', label: '「承認お願いします」（音声）', src: '../assets/approval.wav' },
  { id: 'chime-original', label: '従来のチャイム', src: '../assets/approval-original.wav' },
  { id: 'pop', label: 'ポップ', src: '../assets/sounds/pop.wav' },
  { id: 'bell', label: 'ベル（ピンポン）', src: '../assets/sounds/bell.wav' },
  { id: 'marimba', label: 'マリンバ', src: '../assets/sounds/marimba.wav' },
  { id: 'soft', label: 'ソフト', src: '../assets/sounds/soft.wav' },
  { id: 'sparkle', label: 'キラキラ', src: '../assets/sounds/sparkle.wav' },
  { id: 'alert', label: 'ピピッ（アラート）', src: '../assets/sounds/alert.wav' },
];
