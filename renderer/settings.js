'use strict';
// 設定ウィンドウ（表示タブ／音声タブ）。
// 承認操作はチャットバー上のフロートウィンドウに一本化した。
// 設定値はメイン画面と同じ localStorage キーに保存し、変更は IPC で
// メイン画面へ通知して即時反映させる。逆方向（Ctrl+＋等のズーム変更）も
// IPC で受け取って表示を合わせる。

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

const $ = (id) => document.getElementById(id);
const tabDisplay = $('tab-display');
const tabAudio = $('tab-audio');
const tabPhrases = $('tab-phrases');
const tabDiag = $('tab-diag');
const panelDisplay = $('panel-display');
const panelAudio = $('panel-audio');
const panelPhrases = $('panel-phrases');
const panelDiag = $('panel-diag');

function switchTab(tab, { skipDiagRefresh = false } = {}) {
  if (!['display', 'audio', 'phrases', 'diag'].includes(tab)) tab = 'display';
  tabDisplay.setAttribute('aria-selected', String(tab === 'display'));
  tabAudio.setAttribute('aria-selected', String(tab === 'audio'));
  tabPhrases.setAttribute('aria-selected', String(tab === 'phrases'));
  if (tabDiag) tabDiag.setAttribute('aria-selected', String(tab === 'diag'));
  panelDisplay.hidden = tab !== 'display';
  panelAudio.hidden = tab !== 'audio';
  panelPhrases.hidden = tab !== 'phrases';
  if (panelDiag) panelDiag.hidden = tab !== 'diag';
  $('window-title').textContent = '設定';
  localStorage.setItem('museDisplaySettingsTab', tab);
  if (!skipDiagRefresh && tab === 'diag' && typeof refreshDiagnostics === 'function') refreshDiagnostics();
}
tabDisplay.addEventListener('click', () => switchTab('display'));
tabAudio.addEventListener('click', () => switchTab('audio'));
tabPhrases.addEventListener('click', () => switchTab('phrases'));
if (tabDiag) tabDiag.addEventListener('click', () => switchTab('diag'));
const initialTab = new URLSearchParams(location.search).get('tab');
switchTab(
  initialTab ||
    (['audio', 'phrases', 'diag'].includes(localStorage.getItem('museDisplaySettingsTab'))
      ? localStorage.getItem('museDisplaySettingsTab')
      : 'display'),
  { skipDiagRefresh: true }
);
// メインプロセスからタブ指定で開かれる
if (window.museDisplay.onShowSettingsTab) {
  window.museDisplay.onShowSettingsTab((tab) => switchTab(tab));
}
$('btn-close').addEventListener('click', () => {
  if (window.museDisplay.closeSettings) window.museDisplay.closeSettings();
  else window.close();
});

function notifyChanged() {
  if (window.museDisplay.notifySettingsChanged) {
    window.museDisplay.notifySettingsChanged().catch(() => {});
  }
}

// ---- 表示タブ：フォント倍率（チャットズーム） ----
const SCALE_MIN = 50;
const SCALE_MAX = 200;
const SCALE_STEP = 10;
const scaleInput = $('font-scale');
const scaleResetBtn = $('btn-scale-reset');
function clampScale(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(n / SCALE_STEP) * SCALE_STEP));
}
function renderScale() {
  const percent = clampScale(localStorage.getItem('museDisplayChatZoomPercent') || 100);
  scaleInput.value = String(percent);
  scaleResetBtn.textContent = percent + '%';
}
function setScale(percent) {
  localStorage.setItem('museDisplayChatZoomPercent', String(clampScale(percent)));
  renderScale();
  notifyChanged();
}
scaleInput.addEventListener('input', () => setScale(scaleInput.value));
$('btn-scale-out').addEventListener('click', () => setScale(clampScale(scaleInput.value) - SCALE_STEP));
$('btn-scale-in').addEventListener('click', () => setScale(clampScale(scaleInput.value) + SCALE_STEP));
scaleResetBtn.addEventListener('click', () => setScale(100));

// ---- 表示タブ：フォント変更 ----
const fontSel = $('font-family');
const fontFilterInput = $('font-filter');
const fontCustomInput = $('font-family-custom');
const fontPreview = $('font-preview');
let osFonts = []; // OSにインストールされているフォント全部（メインプロセスから取得）
function renderFontOptions() {
  const filter = (fontFilterInput.value || '').trim().toLowerCase();
  const selected = localStorage.getItem('museDisplayFontFamily') || '';
  const names = osFonts.filter((name) => !filter || name.toLowerCase().includes(filter));
  fontSel.innerHTML = '';
  const def = document.createElement('option');
  def.value = '';
  def.textContent = '既定（Segoe UI / Yu Gothic UI）';
  fontSel.appendChild(def);
  for (const name of names) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    opt.style.fontFamily = `"${name.replace(/["\\]/g, '')}"`;
    fontSel.appendChild(opt);
  }
  // 選択中のフォントが絞り込みで消えても選択は維持する
  if (selected && ![...fontSel.options].some((o) => o.value === selected)) {
    const opt = document.createElement('option');
    opt.value = selected;
    opt.textContent = selected;
    fontSel.appendChild(opt);
  }
  fontSel.value = selected;
}
async function loadOsFonts() {
  if (!window.museDisplay.listFonts) return;
  try {
    const fonts = await window.museDisplay.listFonts();
    if (Array.isArray(fonts) && fonts.length) {
      osFonts = fonts;
      renderFontOptions();
    }
  } catch {
    // 取得失敗時はHTML側の候補のまま
  }
}
fontFilterInput.addEventListener('input', renderFontOptions);
function currentFont() {
  return (localStorage.getItem('museDisplayFontFamilyCustom') || '').trim() ||
    localStorage.getItem('museDisplayFontFamily') || '';
}
function renderFont() {
  if (osFonts.length) renderFontOptions();
  else fontSel.value = localStorage.getItem('museDisplayFontFamily') || '';
  if (document.activeElement !== fontCustomInput) {
    fontCustomInput.value = localStorage.getItem('museDisplayFontFamilyCustom') || '';
  }
  const font = currentFont();
  const family = font ? `"${font.replace(/["\\]/g, '')}", "Segoe UI", "Yu Gothic UI", sans-serif` : '';
  fontPreview.style.fontFamily = family;
  document.body.style.fontFamily = family;
}
fontSel.addEventListener('change', () => {
  localStorage.setItem('museDisplayFontFamily', fontSel.value);
  renderFont();
  notifyChanged();
});
fontCustomInput.addEventListener('input', () => {
  localStorage.setItem('museDisplayFontFamilyCustom', fontCustomInput.value.trim());
  renderFont();
  notifyChanged();
});

// ---- 表示タブ：右上の「招待」を消す ----
const hideChatInviteInput = $('hide-chat-invite');
function renderHideChatInvite() {
  // 既定はオン（未設定なら消す）。オフにしたときだけ '0' を保存する
  hideChatInviteInput.checked = localStorage.getItem('museDisplayHideChatInvite') !== '0';
}
hideChatInviteInput.addEventListener('change', () => {
  localStorage.setItem('museDisplayHideChatInvite', hideChatInviteInput.checked ? '1' : '0');
  notifyChanged();
});

// ---- 表示タブ：ウィンドウの不透明度・トレイ常駐・Windows自動起動 ----
const windowOpacityInput = $('window-opacity');
const windowOpacityValue = $('window-opacity-value');
const windowOpacityResetBtn = $('btn-opacity-reset');
if (windowOpacityInput && window.museDisplay.getWindowOpacity) {
  const applyOpacityUi = (percent) => {
    const p = Math.min(100, Math.max(30, Math.round(Number(percent) || 100)));
    windowOpacityInput.value = String(p);
    if (windowOpacityValue) windowOpacityValue.textContent = p + '%';
  };
  window.museDisplay.getWindowOpacity().then(applyOpacityUi).catch(() => {});
  windowOpacityInput.addEventListener('input', () => {
    const p = Number(windowOpacityInput.value) || 100;
    applyOpacityUi(p);
    window.museDisplay.setWindowOpacity(p).catch(() => {});
  });
  if (windowOpacityResetBtn) {
    windowOpacityResetBtn.addEventListener('click', () => {
      applyOpacityUi(100);
      window.museDisplay.setWindowOpacity(100).catch(() => {});
    });
  }
}
const minimizeToTrayInput = $('minimize-to-tray');
if (minimizeToTrayInput && window.museDisplay.getMinimizeToTray) {
  window.museDisplay.getMinimizeToTray().then((on) => {
    minimizeToTrayInput.checked = Boolean(on);
  }).catch(() => {});
  minimizeToTrayInput.addEventListener('change', () => {
    window.museDisplay.setMinimizeToTray(minimizeToTrayInput.checked).catch(() => {});
  });
}
const autoLaunchInput = $('auto-launch');
const autoLaunchHint = $('auto-launch-hint');
if (autoLaunchInput && window.museDisplay.getAutoLaunch) {
  window.museDisplay.getAutoLaunch().then((r) => {
    autoLaunchInput.checked = Boolean(r && r.enabled);
    if (r && !r.packaged && autoLaunchHint) {
      autoLaunchHint.textContent = 'Windows にサインインしたときに自動起動します（開発起動ではなく、ビルドした MuseDisplay.exe での利用を推奨）。';
    }
  }).catch(() => {});
  autoLaunchInput.addEventListener('change', async () => {
    try {
      const r = await window.museDisplay.setAutoLaunch(autoLaunchInput.checked);
      if (r && r.ok) autoLaunchInput.checked = Boolean(r.enabled);
      else if (autoLaunchHint) autoLaunchHint.textContent = '自動起動の設定に失敗しました：' + ((r && r.error) || '');
    } catch {
      if (autoLaunchHint) autoLaunchHint.textContent = '自動起動の設定に失敗しました。';
    }
  });
}

// ---- 音声タブ：通知音の種類と音量 ----
const NOTIFICATION_SOUNDS = window.MUSE_NOTIFICATION_SOUNDS || [
  { id: 'voice-approval', label: '「承認お願いします」（音声）', src: '../assets/approval.wav' },
];
const notificationSoundSel = $('notification-sound');
const notificationSoundStatus = $('notification-sound-status');
const removeNotificationSoundBtn = $('btn-remove-notification-sound');
const notificationVolumeInput = $('notification-volume');
const notificationVolumeValue = $('notification-volume-value');
let notificationTestAudio = null;
function clampNotificationVolume(value) {
  if (value === null || value === '') return 90;
  const n = Number(value);
  if (!Number.isFinite(n)) return 90;
  return Math.min(100, Math.max(0, Math.round(n)));
}
function renderNotificationVolume() {
  const saved = localStorage.getItem('museDisplayNotificationVolume');
  const volume = saved === null ? 90 : clampNotificationVolume(saved);
  notificationVolumeInput.value = String(volume);
  notificationVolumeValue.textContent = volume + '%';
}
function renderRemoveNotificationSoundBtn() {
  removeNotificationSoundBtn.hidden = !notificationSoundSel.value.startsWith('custom:');
}
async function refreshNotificationSounds() {
  let custom = [];
  let listOk = false;
  try {
    if (window.museDisplay.listCustomSounds) {
      const r = await window.museDisplay.listCustomSounds();
      if (r && r.ok && Array.isArray(r.items)) { custom = r.items; listOk = true; }
    }
  } catch {
    custom = [];
  }
  const selected = localStorage.getItem('museDisplayNotificationSound') || 'voice-approval';
  notificationSoundSel.innerHTML = '';
  for (const sound of NOTIFICATION_SOUNDS) {
    const opt = document.createElement('option');
    opt.value = sound.id;
    opt.textContent = sound.label;
    notificationSoundSel.appendChild(opt);
  }
  for (const item of custom) {
    const opt = document.createElement('option');
    opt.value = 'custom:' + item.name;
    opt.textContent = '自分の音：' + item.name;
    notificationSoundSel.appendChild(opt);
  }
  if ([...notificationSoundSel.options].some((o) => o.value === selected)) {
    notificationSoundSel.value = selected;
  } else if (!listOk && selected.startsWith('custom:')) {
    // 一覧取得に失敗しただけでは選択を既定へ戻さない
    const opt = document.createElement('option');
    opt.value = selected;
    opt.textContent = '自分の音：' + selected.slice('custom:'.length);
    notificationSoundSel.appendChild(opt);
    notificationSoundSel.value = selected;
  } else {
    notificationSoundSel.value = 'voice-approval';
    if (selected !== 'voice-approval') {
      localStorage.setItem('museDisplayNotificationSound', 'voice-approval');
      notifyChanged();
    }
  }
  renderRemoveNotificationSoundBtn();
}
async function playNotificationPreview() {
  try {
    const id = notificationSoundSel.value;
    const bundled = NOTIFICATION_SOUNDS.find((s) => s.id === id);
    let src = bundled ? bundled.src : null;
    if (!src && id.startsWith('custom:') && window.museDisplay.customSoundData) {
      const r = await window.museDisplay.customSoundData(id.slice('custom:'.length));
      if (notificationSoundSel.value !== id) return; // 途中で選び直された
      if (!r || !r.ok || !r.dataUrl) {
        throw new Error((r && r.error) || '追加した通知音ファイルを読めませんでした。');
      }
      src = r.dataUrl;
    }
    if (!src) throw new Error('通知音が見つかりません。');
    if (!notificationTestAudio) notificationTestAudio = new Audio();
    if (notificationTestAudio.dataset.soundId !== id) {
      notificationTestAudio.src = src;
      notificationTestAudio.dataset.soundId = id;
    }
    notificationTestAudio.currentTime = 0;
    notificationTestAudio.volume = clampNotificationVolume(notificationVolumeInput.value) / 100;
    notificationSoundStatus.textContent = '';
    const p = notificationTestAudio.play();
    if (p && p.catch) {
      p.catch((err) => {
        notificationSoundStatus.textContent =
          '試聴に失敗しました：' + (err instanceof Error ? err.message : String(err));
      });
    }
  } catch (err) {
    notificationSoundStatus.textContent =
      '試聴に失敗しました：' + (err instanceof Error ? err.message : String(err));
  }
}
notificationSoundSel.addEventListener('change', () => {
  localStorage.setItem('museDisplayNotificationSound', notificationSoundSel.value);
  renderRemoveNotificationSoundBtn();
  notifyChanged();
  playNotificationPreview();
});
$('btn-add-notification-sound').addEventListener('click', async () => {
  try {
    if (!window.museDisplay.addCustomSound) return;
    const r = await window.museDisplay.addCustomSound();
    if (!r || r.canceled) return;
    if (!r.ok) {
      notificationSoundStatus.textContent = r.error || '音声ファイルを追加できませんでした。';
      return;
    }
    await refreshNotificationSounds();
    notificationSoundSel.value = 'custom:' + r.name;
    localStorage.setItem('museDisplayNotificationSound', notificationSoundSel.value);
    renderRemoveNotificationSoundBtn();
    notificationSoundStatus.textContent = '';
    notifyChanged();
    playNotificationPreview();
  } catch (err) {
    notificationSoundStatus.textContent =
      '音声ファイルを追加できませんでした：' + (err instanceof Error ? err.message : String(err));
  }
});
removeNotificationSoundBtn.addEventListener('click', async () => {
  const id = notificationSoundSel.value;
  if (!id.startsWith('custom:') || !window.museDisplay.removeCustomSound) return;
  try {
    const r = await window.museDisplay.removeCustomSound(id.slice('custom:'.length));
    if (r && !r.ok) {
      notificationSoundStatus.textContent = r.error || '削除できませんでした。';
      return;
    }
    localStorage.setItem('museDisplayNotificationSound', 'voice-approval');
    await refreshNotificationSounds();
    notifyChanged();
  } catch (err) {
    notificationSoundStatus.textContent =
      '削除できませんでした：' + (err instanceof Error ? err.message : String(err));
  }
});
notificationVolumeInput.addEventListener('input', () => {
  const volume = clampNotificationVolume(notificationVolumeInput.value);
  localStorage.setItem('museDisplayNotificationVolume', String(volume));
  notificationVolumeValue.textContent = volume + '%';
  if (notificationTestAudio) notificationTestAudio.volume = volume / 100;
  notifyChanged();
});
$('btn-test-notification').addEventListener('click', () => {
  playNotificationPreview();
});

// ---- 音声タブ：TTS設定 ----
const enabledInput = $('speech-enabled');
const engineSel = $('speech-engine');
const voiceSel = $('speech-voice');
const volumeInput = $('speech-volume');
const volumeValue = $('speech-volume-value');
const rateInput = $('speech-rate');
const rateValue = $('speech-rate-value');
const baseUrlInput = $('speech-base-url');
const openaiKeyInput = $('speech-openai-key');
const statusEl = $('speech-status');

let speechEngine = localStorage.getItem('museDisplaySpeechEngine') || 'edge-tts';
if (!SPEECH_ENGINES.some(([id]) => id === speechEngine)) speechEngine = 'edge-tts';
function store(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
let voicesByEngine = store('museDisplaySpeechVoices');
let baseUrlsByEngine = store('museDisplaySpeechBaseUrls');
function engineInfo() {
  return SPEECH_ENGINES.find(([id]) => id === speechEngine) || SPEECH_ENGINES[0];
}
function baseUrl() {
  return baseUrlsByEngine[speechEngine] || engineInfo()[2];
}
function setStatus(text) { statusEl.textContent = text || ''; }

for (const [id, label] of SPEECH_ENGINES) {
  const opt = document.createElement('option');
  opt.value = id;
  opt.textContent = label;
  engineSel.appendChild(opt);
}
engineSel.value = speechEngine;

function renderAudio() {
  enabledInput.checked = localStorage.getItem('museDisplaySpeechEnabled') !== '0';
  const volumeRaw = localStorage.getItem('museDisplaySpeechVolume');
  const volume = volumeRaw === null || volumeRaw === '' ? NaN : Number(volumeRaw);
  volumeInput.value = String(Number.isFinite(volume) && volume >= 0 && volume <= 100 ? volume : 80);
  volumeValue.textContent = volumeInput.value + '%';
  const rate = Number(localStorage.getItem('museDisplaySpeechRate'));
  rateInput.value = String(Number.isFinite(rate) && rate >= 50 && rate <= 200 ? rate : 100);
  rateValue.textContent = (Number(rateInput.value) / 100).toFixed(2) + '倍';
  if (document.activeElement !== baseUrlInput) baseUrlInput.value = baseUrl();
}

let refreshVoicesGeneration = 0;
async function refreshVoices() {
  const generation = ++refreshVoicesGeneration;
  const engine = speechEngine;
  if (document.activeElement !== baseUrlInput) baseUrlInput.value = baseUrl();
  voiceSel.innerHTML = '';
  const loading = document.createElement('option');
  loading.value = voicesByEngine[engine] || engineInfo()[3];
  loading.textContent = '話者を読み込み中…';
  voiceSel.appendChild(loading);
  try {
    const result = await window.museDisplay.ttsVoices({ engine, baseUrl: baseUrl() });
    if (engine !== speechEngine || generation !== refreshVoicesGeneration) return;
    if (!result || !result.ok) throw new Error((result && result.error) || '話者一覧を取得できませんでした');
    voiceSel.innerHTML = '';
    for (const voice of result.voices || []) {
      const opt = document.createElement('option');
      opt.value = voice.id;
      opt.textContent = voice.label;
      voiceSel.appendChild(opt);
    }
    const saved = voicesByEngine[engine];
    if (saved && [...voiceSel.options].some((o) => o.value === saved)) {
      voiceSel.value = saved;
    } else if (voiceSel.options.length) {
      const def = engineInfo()[3];
      voiceSel.value = [...voiceSel.options].some((o) => o.value === def) ? def : voiceSel.options[0].value;
      if (!saved) {
        voicesByEngine[engine] = voiceSel.value;
        localStorage.setItem('museDisplaySpeechVoices', JSON.stringify(voicesByEngine));
        notifyChanged();
      }
    }
    setStatus('');
  } catch (err) {
    if (engine !== speechEngine || generation !== refreshVoicesGeneration) return;
    voiceSel.innerHTML = '';
    const opt = document.createElement('option');
    opt.value = voicesByEngine[engine] || engineInfo()[3];
    opt.textContent = opt.value ? `既定の話者（${opt.value}）` : '話者未取得';
    voiceSel.appendChild(opt);
    setStatus('話者一覧を取得できませんでした：' + (err instanceof Error ? err.message : String(err)));
  }
}

enabledInput.addEventListener('change', () => {
  localStorage.setItem('museDisplaySpeechEnabled', enabledInput.checked ? '1' : '0');
  notifyChanged();
});
engineSel.addEventListener('change', () => {
  speechEngine = engineSel.value;
  localStorage.setItem('museDisplaySpeechEngine', speechEngine);
  notifyChanged();
  refreshVoices();
});
voiceSel.addEventListener('change', () => {
  voicesByEngine[speechEngine] = voiceSel.value;
  localStorage.setItem('museDisplaySpeechVoices', JSON.stringify(voicesByEngine));
  notifyChanged();
});
volumeInput.addEventListener('input', () => {
  localStorage.setItem('museDisplaySpeechVolume', String(Number(volumeInput.value) || 0));
  volumeValue.textContent = volumeInput.value + '%';
  if (testAudio) testAudio.volume = Number(volumeInput.value) / 100;
  notifyChanged();
});
rateInput.addEventListener('input', () => {
  localStorage.setItem('museDisplaySpeechRate', String(Number(rateInput.value) || 100));
  rateValue.textContent = (Number(rateInput.value) / 100).toFixed(2) + '倍';
  if (testAudio) testAudio.playbackRate = Number(rateInput.value) / 100;
  notifyChanged();
});
$('btn-rate-reset').addEventListener('click', () => {
  rateInput.value = '100';
  rateInput.dispatchEvent(new Event('input'));
});
baseUrlInput.addEventListener('change', () => {
  const value = baseUrlInput.value.trim();
  if (value) {
    try {
      const parsed = new URL(value);
      if (!/^https?:$/.test(parsed.protocol)) throw new Error('bad protocol');
    } catch {
      setStatus('接続先URLの形式が正しくありません（http:// または https:// で始めてください）。保存していません。');
      baseUrlInput.value = baseUrl();
      return;
    }
  }
  if (value) baseUrlsByEngine[speechEngine] = value;
  else delete baseUrlsByEngine[speechEngine];
  localStorage.setItem('museDisplaySpeechBaseUrls', JSON.stringify(baseUrlsByEngine));
  notifyChanged();
  refreshVoices();
});
$('btn-refresh-voices').addEventListener('click', refreshVoices);
$('btn-save-key').addEventListener('click', async () => {
  const key = openaiKeyInput.value.trim();
  try {
    const saved = await window.museDisplay.ttsSetOpenaiKey(key);
    openaiKeyInput.value = '';
    openaiKeyInput.placeholder = saved ? 'OpenAI TTS用（設定済み）' : 'OpenAI TTS用（未設定）';
    setStatus(saved ? 'OpenAI APIキーを保存しました。' : 'OpenAI APIキーを削除しました。');
  } catch {
    setStatus('OpenAI APIキーの保存に失敗しました。');
  }
});
if (window.museDisplay.ttsHasOpenaiKey) {
  window.museDisplay.ttsHasOpenaiKey().then((has) => {
    if (has) openaiKeyInput.placeholder = 'OpenAI TTS用（設定済み）';
  }).catch(() => {});
}

// ---- 試聴（このウィンドウで再生し、音量・速度をそのまま反映） ----
let testAudio = null;
let testAudioUrl = null;
let testGeneration = 0;
function stopTest() {
  testGeneration += 1;
  if (testAudio) {
    try { testAudio.pause(); } catch { /* 無視 */ }
    testAudio = null;
  }
  if (testAudioUrl) {
    URL.revokeObjectURL(testAudioUrl);
    testAudioUrl = null;
  }
}
$('btn-stop-test').addEventListener('click', stopTest);
$('btn-test').addEventListener('click', async () => {
  stopTest();
  const generation = testGeneration;
  setStatus('試聴の音声を合成中…');
  try {
    const payload = {
      engine: speechEngine,
      baseUrl: baseUrl(),
      voiceId: voicesByEngine[speechEngine] || voiceSel.value || engineInfo()[3],
      text: 'こんにちは。ミューズくんです。返信の読み上げテストだよ。',
    };
    let result = await window.museDisplay.ttsSynthesize(payload);
    if ((!result || !result.ok) && speechEngine !== 'google-tts') {
      setStatus('合成に失敗したためGoogle TTSで代替しました：' + ((result && result.error) || '不明なエラー'));
      result = await window.museDisplay.ttsSynthesize({
        engine: 'google-tts',
        baseUrl: 'https://translate.googleapis.com',
        voiceId: 'ja',
        text: payload.text,
      });
    }
    if (!result || !result.ok) throw new Error((result && result.error) || '音声合成に失敗しました');
    if (generation !== testGeneration) return;
    const bytes = Uint8Array.from(atob(result.audioBase64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: result.mimeType || 'audio/mpeg' }));
    testAudio = new Audio(url);
    testAudioUrl = url;
    testAudio.volume = Number(volumeInput.value) / 100;
    testAudio.playbackRate = Number(rateInput.value) / 100;
    const release = () => {
      if (testAudioUrl === url) testAudioUrl = null;
      URL.revokeObjectURL(url);
    };
    testAudio.onended = release;
    testAudio.onerror = release;
    await testAudio.play();
    if (statusEl.textContent.startsWith('試聴')) setStatus('');
  } catch (err) {
    setStatus('試聴に失敗しました：' + (err instanceof Error ? err.message : String(err)));
  }
});

// メイン画面側の変更（Ctrl+＋等のズーム、読み上げオン／オフ）を表示へ反映
if (window.museDisplay.onSettingsChanged) {
  window.museDisplay.onSettingsChanged(() => {
    renderScale();
    renderFont();
    renderHideChatInvite();
    refreshNotificationSounds();
    renderNotificationVolume();
    renderAudio();
  });
}


renderScale();
renderFont();
renderHideChatInvite();
loadOsFonts();
refreshNotificationSounds();
renderNotificationVolume();
renderAudio();
refreshVoices();

// ---- 音声タブ：読み上げの単語読み替え辞書 ----
const speechDictListEl = $('speech-dict-list');
function loadSpeechDict() {
  try {
    const parsed = JSON.parse(localStorage.getItem('museDisplaySpeechDictionary') || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r.from === 'string' && typeof r.to === 'string')
      .slice(0, 200);
  } catch { return []; }
}
function saveSpeechDict(list) {
  localStorage.setItem('museDisplaySpeechDictionary', JSON.stringify(list.slice(0, 200)));
  notifyChanged();
}
function renderSpeechDict() {
  if (!speechDictListEl) return;
  const list = loadSpeechDict();
  speechDictListEl.innerHTML = '';
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = '登録なし。「＋ 読み替えを追加」から追加できます。';
    speechDictListEl.appendChild(empty);
    return;
  }
  list.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'dict-row';
    const fromInput = document.createElement('input');
    fromInput.type = 'text';
    fromInput.value = item.from;
    fromInput.placeholder = '変換前（例: MuseLink）';
    fromInput.spellcheck = false;
    fromInput.addEventListener('input', () => {
      const cur = loadSpeechDict();
      if (!cur[index]) return;
      cur[index].from = fromInput.value;
      saveSpeechDict(cur);
    });
    const arrow = document.createElement('span');
    arrow.className = 'dict-arrow';
    arrow.textContent = '→';
    const toInput = document.createElement('input');
    toInput.type = 'text';
    toInput.value = item.to;
    toInput.placeholder = '読み方（例: ミューズリンク）';
    toInput.spellcheck = false;
    toInput.addEventListener('input', () => {
      const cur = loadSpeechDict();
      if (!cur[index]) return;
      cur[index].to = toInput.value;
      saveSpeechDict(cur);
    });
    const delBtn = document.createElement('button');
    delBtn.textContent = '×';
    delBtn.title = '削除';
    delBtn.addEventListener('click', () => {
      const cur = loadSpeechDict();
      cur.splice(index, 1);
      saveSpeechDict(cur);
      renderSpeechDict();
    });
    row.append(fromInput, arrow, toInput, delBtn);
    speechDictListEl.appendChild(row);
  });
}
if ($('btn-add-speech-dict')) {
  $('btn-add-speech-dict').addEventListener('click', () => {
    const cur = loadSpeechDict();
    cur.push({ from: '', to: '' });
    saveSpeechDict(cur);
    renderSpeechDict();
    const inputs = speechDictListEl.querySelectorAll('input');
    if (inputs.length >= 2) inputs[inputs.length - 2].focus();
  });
}
renderSpeechDict();

// ---- 音声タブ：🎤音声入力エンジン（選択式、既定 ReazonSpeech） ----
const voiceInputEngineSel = $('voice-input-engine');
if (voiceInputEngineSel) {
  const savedVoiceEngine = localStorage.getItem('museDisplayVoiceInputEngine');
  voiceInputEngineSel.value = ['whisper-turbo', 'gemini-transcribe', 'muse-ai'].includes(savedVoiceEngine)
    ? savedVoiceEngine : 'reazon';
  voiceInputEngineSel.addEventListener('change', () => {
    localStorage.setItem('museDisplayVoiceInputEngine', voiceInputEngineSel.value);
    notifyChanged();
  });
}
const geminiKeyInput = $('voice-gemini-key');
if (geminiKeyInput && window.museDisplay.voiceSetGeminiKey) {
  $('btn-save-gemini-key').addEventListener('click', async () => {
    const key = geminiKeyInput.value.trim();
    try {
      const saved = await window.museDisplay.voiceSetGeminiKey(key);
      geminiKeyInput.value = '';
      geminiKeyInput.placeholder = saved ? 'Gemini用（設定済み）' : 'Gemini用（未設定）';
      setStatus(saved ? 'Gemini APIキーを保存しました。' : 'Gemini APIキーを削除しました。');
    } catch {
      setStatus('Gemini APIキーの保存に失敗しました。');
    }
  });
  window.museDisplay.voiceHasGeminiKey().then((has) => {
    if (has) geminiKeyInput.placeholder = 'Gemini用（設定済み）';
  }).catch(() => {});
}
const voiceCorrectEnabledChk = $('voice-correct-enabled');
if (voiceCorrectEnabledChk) {
  voiceCorrectEnabledChk.checked =
    localStorage.getItem('museDisplayVoiceCorrectEnabled') === '1';
  voiceCorrectEnabledChk.addEventListener('change', () => {
    localStorage.setItem('museDisplayVoiceCorrectEnabled',
      voiceCorrectEnabledChk.checked ? '1' : '0');
    notifyChanged();
  });
}
const voiceCorrectModelSel = $('voice-correct-model');
if (voiceCorrectModelSel) {
  const savedModel = localStorage.getItem('museDisplayVoiceCorrectModel');
  voiceCorrectModelSel.value = savedModel === 'gemini-2.5-flash'
    ? 'gemini-2.5-flash' : 'gemini-2.5-flash-lite';
  voiceCorrectModelSel.addEventListener('change', () => {
    localStorage.setItem('museDisplayVoiceCorrectModel', voiceCorrectModelSel.value);
    notifyChanged();
  });
}
const voiceCorrectHintsInput = $('voice-correct-hints');
if (voiceCorrectHintsInput) {
  voiceCorrectHintsInput.value = localStorage.getItem('museDisplayVoiceCorrectHints') || '';
  voiceCorrectHintsInput.addEventListener('input', () => {
    localStorage.setItem('museDisplayVoiceCorrectHints', voiceCorrectHintsInput.value.trim());
    notifyChanged();
  });
}
const voiceInputAutoSendChk = $('voice-input-auto-send');
if (voiceInputAutoSendChk) {
  voiceInputAutoSendChk.checked =
    localStorage.getItem('museDisplayVoiceInputAutoSend') !== '0';
  voiceInputAutoSendChk.addEventListener('change', () => {
    localStorage.setItem('museDisplayVoiceInputAutoSend',
      voiceInputAutoSendChk.checked ? '1' : '0');
    notifyChanged();
  });
}


// ---- 入力文タブ：右クリックメニュー一番上の入力文 ----
// localStorage に JSON 配列で保存し、変更をメイン画面へ通知する
// （メイン画面がメインプロセスへ渡して右クリックメニューに反映）。
// 従来の string 要素も読み込み時に { text, autoSend, group } へ正規化する。
const phraseListEl = $('phrase-list');
function normalizePhrase(p) {
  if (typeof p === 'string') return { text: p, autoSend: false, group: '' };
  if (p && typeof p === 'object' && typeof p.text === 'string') {
    return {
      text: p.text,
      autoSend: Boolean(p.autoSend),
      group: typeof p.group === 'string' ? p.group : '',
    };
  }
  return null;
}
function loadPhrases() {
  try {
    const parsed = JSON.parse(localStorage.getItem('museDisplayCustomPhrases') || '[]');
    return Array.isArray(parsed) ? parsed.map(normalizePhrase).filter(Boolean) : [];
  } catch {
    return [];
  }
}
function savePhrases(phrases) {
  localStorage.setItem('museDisplayCustomPhrases', JSON.stringify(phrases));
  notifyChanged();
}
function renderPhrases() {
  const phrases = loadPhrases();
  phraseListEl.innerHTML = '';
  if (!phrases.length) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = 'まだ入力文がありません。「＋ 入力文を追加」から追加してください。';
    phraseListEl.appendChild(empty);
    return;
  }
  phrases.forEach((phrase, index) => {
    const row = document.createElement('div');
    row.className = 'phrase-row';
    const body = document.createElement('div');
    body.className = 'phrase-body';
    const area = document.createElement('textarea');
    area.rows = 2;
    area.value = phrase.text;
    area.placeholder = '例：バグ直して';
    area.spellcheck = false;
    area.addEventListener('input', () => {
      const current = loadPhrases();
      if (!current[index]) return;
      current[index].text = area.value;
      savePhrases(current);
    });
    const meta = document.createElement('div');
    meta.className = 'phrase-meta';
    const groupInput = document.createElement('input');
    groupInput.type = 'text';
    groupInput.value = phrase.group || '';
    groupInput.placeholder = 'グループ名（任意・サブメニューにまとめる）';
    groupInput.spellcheck = false;
    groupInput.addEventListener('input', () => {
      const current = loadPhrases();
      if (!current[index]) return;
      current[index].group = groupInput.value;
      savePhrases(current);
    });
    const sendLabel = document.createElement('label');
    sendLabel.className = 'check phrase-autosend';
    const sendChk = document.createElement('input');
    sendChk.type = 'checkbox';
    sendChk.checked = Boolean(phrase.autoSend);
    sendChk.addEventListener('change', () => {
      const current = loadPhrases();
      if (!current[index]) return;
      current[index].autoSend = sendChk.checked;
      savePhrases(current);
    });
    sendLabel.append(sendChk, document.createTextNode('そのまま送信'));
    meta.append(groupInput, sendLabel);
    body.append(area, meta);
    const buttons = document.createElement('div');
    buttons.className = 'phrase-buttons';
    const makeBtn = (label, title, disabled, onClick) => {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.title = title;
      btn.disabled = disabled;
      btn.addEventListener('click', onClick);
      return btn;
    };
    buttons.appendChild(makeBtn('↑', '上へ', index === 0, () => {
      const current = loadPhrases();
      [current[index - 1], current[index]] = [current[index], current[index - 1]];
      savePhrases(current);
      renderPhrases();
    }));
    buttons.appendChild(makeBtn('↓', '下へ', index === phrases.length - 1, () => {
      const current = loadPhrases();
      [current[index + 1], current[index]] = [current[index], current[index + 1]];
      savePhrases(current);
      renderPhrases();
    }));
    buttons.appendChild(makeBtn('×', '削除', false, () => {
      const current = loadPhrases();
      current.splice(index, 1);
      savePhrases(current);
      renderPhrases();
    }));
    row.append(body, buttons);
    phraseListEl.appendChild(row);
  });
}
$('btn-add-phrase').addEventListener('click', () => {
  const phrases = loadPhrases();
  phrases.push({ text: '', autoSend: false, group: '' });
  savePhrases(phrases);
  renderPhrases();
  const areas = phraseListEl.querySelectorAll('textarea');
  if (areas.length) areas[areas.length - 1].focus();
});
renderPhrases();

// ---- 状態・診断タブ：接続状態の確認と診断ログコピー ----
const diagStatusListEl = $('diag-status-list');
const diagLogPreviewEl = $('diag-log-preview');
const diagCopyStatusEl = $('diag-copy-status');
let lastDiagReportText = '';
function readLocalDiag(key, limit = 20) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed.slice(-limit) : [];
  } catch { return []; }
}
async function refreshDiagnostics() {
  if (!diagStatusListEl || !diagLogPreviewEl) return;
  let summary = null;
  try {
    if (window.museDisplay.getDiagSummary) summary = await window.museDisplay.getDiagSummary();
  } catch { summary = null; }
  const healthLabels = {
    ok: '🟢 正常',
    'local-down': '⚠ MuseLink 未応答',
    'tunnel-down': '⚠ トンネル未到達',
    unknown: '確認中',
  };
  const speechOn = localStorage.getItem('museDisplaySpeechEnabled') !== '0';
  const voiceOn = localStorage.getItem('museDisplayVoiceInputAlwaysOn') === '1';
  const voiceEngine = localStorage.getItem('museDisplayVoiceInputEngine') || 'reazon';
  const streamOn = localStorage.getItem('museDisplayStreamMode') === '1';
  const rows = [
    ['アプリ', summary ? `v${summary.version}（${summary.packaged ? 'ビルド版' : '開発起動'}）` : '取得失敗'],
    ['MuseLink 接続', summary ? `${healthLabels[summary.museLinkHealthState] || summary.museLinkHealthState}（port ${summary.museLinkPort}）` : '不明'],
    ['承認コンソール', summary ? (summary.approvalUrlConfigured ? (summary.approvalApiAuthenticated ? 'ペアリング済み' : '未ペアリング／応答なし') : 'URL未設定') : '不明'],
    ['承認待ち件数', summary ? `${summary.approvalApiPendingCount} 件（失敗: API ${summary.approvalApiFailures} / 通信 ${summary.approvalApiNetFailures}）` : '不明'],
    ['許可フォルダー', summary ? (summary.museLinkPolicyOk ? `${summary.museLinkPolicyCount} 件` : '未検出') : '不明'],
    ['返信読み上げ', `${speechOn ? 'オン' : 'オフ'}（${speechEngine}）`],
    ['音声入力', `${voiceOn ? 'オン' : 'オフ'}（${voiceEngine}）`],
    ['配信中モード', streamOn ? 'オン' : 'オフ'],
  ];
  diagStatusListEl.innerHTML = '';
  for (const [k, v] of rows) {
    const labelEl = document.createElement('div');
    labelEl.className = 'diag-key';
    labelEl.textContent = k;
    const valEl = document.createElement('div');
    valEl.className = 'diag-val';
    valEl.textContent = v;
    diagStatusListEl.append(labelEl, valEl);
  }
  const speechDiag = readLocalDiag('museDisplaySpeechDiag', 20);
  const voiceDiag = readLocalDiag('museDisplayVoiceInputDiag', 20);
  const lines = [
    '=== MuseDisplay 診断情報 ===',
    `時刻: ${new Date().toISOString()}`,
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    '--- approval-diag.log (末尾) ---',
    ...((summary && summary.approvalDiagTail && summary.approvalDiagTail.length) ? summary.approvalDiagTail : ['(なし)']),
    '',
    '--- speech-diag (末尾20件) ---',
    ...(speechDiag.length ? speechDiag.map((x) => JSON.stringify(x)) : ['(なし)']),
    '',
    '--- voice-input-diag (末尾20件) ---',
    ...(voiceDiag.length ? voiceDiag.map((x) => JSON.stringify(x)) : ['(なし)']),
  ];
  lastDiagReportText = lines.join('\n');
  diagLogPreviewEl.textContent = lastDiagReportText;
}
if ($('btn-diag-refresh')) {
  $('btn-diag-refresh').addEventListener('click', () => {
    if (diagCopyStatusEl) diagCopyStatusEl.textContent = '';
    refreshDiagnostics();
  });
}
if ($('btn-diag-copy')) {
  $('btn-diag-copy').addEventListener('click', async () => {
    if (!lastDiagReportText) await refreshDiagnostics();
    try {
      if (window.museDisplay.copyDiagText) {
        await window.museDisplay.copyDiagText(lastDiagReportText);
      } else {
        await navigator.clipboard.writeText(lastDiagReportText);
      }
      if (diagCopyStatusEl) diagCopyStatusEl.textContent = '診断情報をクリップボードにコピーしました。';
    } catch {
      if (diagCopyStatusEl) diagCopyStatusEl.textContent = 'コピーに失敗しました。';
    }
  });
}
if (panelDiag && !panelDiag.hidden) refreshDiagnostics();
