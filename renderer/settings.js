'use strict';
// 表示言語（renderer/i18n.js）。日本語の文言をそのまま渡すと、英語のときは訳を返す
const t = (ja, vars) => window.i18n.t(ja, vars);
// 固定の文言（settings.html）を訳す。言語を変えたら設定ウィンドウは開き直す
window.i18n.applyDom(document.body);
// 設定ウィンドウ（表示タブ／音声タブ）。
// 承認操作はチャットバー上のフロートウィンドウに一本化した。
// 設定値はメイン画面と同じ localStorage キーに保存し、変更は IPC で
// メイン画面へ通知して即時反映させる。逆方向（Ctrl+＋等のズーム変更）も
// IPC で受け取って表示を合わせる。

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
  $('window-title').textContent = t('設定');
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

// ---- 表示タブ：表示言語（auto / ja / en）----
// 変えたら他のウィンドウへ知らせ、設定ウィンドウ自身は開き直して全文言を入れ替える
const uiLanguageSel = $('ui-language');
if (uiLanguageSel) {
  uiLanguageSel.value = window.i18n.setting();
  uiLanguageSel.addEventListener('change', () => {
    localStorage.setItem(window.i18n.LANG_KEY, uiLanguageSel.value);
    notifyChanged();
    location.search = '?tab=display'; // 表示タブのまま開き直す
  });
}

// ---- 表示タブ：承認PIN（ピルへの自動入力） ----
const approvalPinInput = $('approval-pin');
if (approvalPinInput && window.museDisplay.approvalPinSet) {
  const renderApprovalPinState = (has) => {
    approvalPinInput.placeholder = has ? t('承認PIN（設定済み）') : t('承認PIN（未設定）');
  };
  window.museDisplay.approvalPinHas().then(renderApprovalPinState).catch(() => {});
  $('btn-save-approval-pin').addEventListener('click', async () => {
    await window.museDisplay.approvalPinSet(approvalPinInput.value.trim()).catch(() => false);
    approvalPinInput.value = '';
    window.museDisplay.approvalPinHas().then(renderApprovalPinState).catch(() => {});
  });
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
// ---- 表示タブ：アイコンの大きさ ----
const ICON_MIN = 50;
const ICON_MAX = 150;
const ICON_STEP = 10;
const iconScaleInput = $('icon-scale');
const iconScaleResetBtn = $('btn-icon-reset');
function clampIconScale(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.min(ICON_MAX, Math.max(ICON_MIN, Math.round(n / ICON_STEP) * ICON_STEP));
}
function renderIconScale() {
  const percent = clampIconScale(localStorage.getItem('museDisplayIconScalePercent') || 100);
  iconScaleInput.value = String(percent);
  iconScaleResetBtn.textContent = percent + '%';
}
function setIconScale(percent) {
  localStorage.setItem('museDisplayIconScalePercent', String(clampIconScale(percent)));
  renderIconScale();
  notifyChanged();
}
iconScaleInput.addEventListener('input', () => setIconScale(iconScaleInput.value));
$('btn-icon-out').addEventListener('click', () => setIconScale(clampIconScale(iconScaleInput.value) - ICON_STEP));
$('btn-icon-in').addEventListener('click', () => setIconScale(clampIconScale(iconScaleInput.value) + ICON_STEP));
iconScaleResetBtn.addEventListener('click', () => setIconScale(100));

// ---- 表示タブ：PIN自動OKまでの秒数 ----
const pinAutoSubmitSecInput = $('pin-auto-submit-sec');
function clampPinAutoSubmitSec(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 5;
  return Math.min(60, Math.max(0, Math.round(n)));
}
function renderPinAutoSubmitSec() {
  const saved = localStorage.getItem('museDisplayPinAutoSubmitSec');
  pinAutoSubmitSecInput.value = String(saved === null ? 5 : clampPinAutoSubmitSec(saved));
}
function setPinAutoSubmitSec(v) {
  localStorage.setItem('museDisplayPinAutoSubmitSec', String(clampPinAutoSubmitSec(v)));
  renderPinAutoSubmitSec();
  notifyChanged();
}
pinAutoSubmitSecInput.addEventListener('change', () => setPinAutoSubmitSec(pinAutoSubmitSecInput.value));
renderPinAutoSubmitSec();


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
  def.textContent = t('既定（Segoe UI / Yu Gothic UI）');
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

// ---- 入力文タブ：「Muse に知らせる」でそのまま送信する ----
const museHandoffAutoSendInput = $('muse-handoff-auto-send');
function renderMuseHandoffAutoSend() {
  // 既定はオフ（入力欄に入れるだけ）。オンのときだけ '1' を保存する
  museHandoffAutoSendInput.checked = localStorage.getItem('museDisplayMuseHandoffAutoSend') === '1';
}
museHandoffAutoSendInput.addEventListener('change', () => {
  localStorage.setItem('museDisplayMuseHandoffAutoSend', museHandoffAutoSendInput.checked ? '1' : '0');
  notifyChanged();
});
renderMuseHandoffAutoSend();
// 依頼が届いたら自動で知らせる（既定はオフ）
const museHandoffAutoInput = $('muse-handoff-auto');
museHandoffAutoInput.checked = localStorage.getItem('museDisplayMuseHandoffAuto') === '1';
museHandoffAutoInput.addEventListener('change', () => {
  localStorage.setItem('museDisplayMuseHandoffAuto', museHandoffAutoInput.checked ? '1' : '0');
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
      autoLaunchHint.textContent = t('Windows にサインインしたときに自動起動します（開発起動ではなく、ビルドした MuseDisplay.exe での利用を推奨）。');
    }
  }).catch(() => {});
  autoLaunchInput.addEventListener('change', async () => {
    try {
      const r = await window.museDisplay.setAutoLaunch(autoLaunchInput.checked);
      if (r && r.ok) autoLaunchInput.checked = Boolean(r.enabled);
      else if (autoLaunchHint) autoLaunchHint.textContent = t('自動起動の設定に失敗しました：') + ((r && r.error) || '');
    } catch {
      if (autoLaunchHint) autoLaunchHint.textContent = t('自動起動の設定に失敗しました。');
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
    opt.textContent = t(sound.label);
    notificationSoundSel.appendChild(opt);
  }
  for (const item of custom) {
    const opt = document.createElement('option');
    opt.value = 'custom:' + item.name;
    opt.textContent = t('自分の音：') + item.name;
    notificationSoundSel.appendChild(opt);
  }
  if ([...notificationSoundSel.options].some((o) => o.value === selected)) {
    notificationSoundSel.value = selected;
  } else if (!listOk && selected.startsWith('custom:')) {
    // 一覧取得に失敗しただけでは選択を既定へ戻さない
    const opt = document.createElement('option');
    opt.value = selected;
    opt.textContent = t('自分の音：') + selected.slice('custom:'.length);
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
        throw new Error((r && r.error) || t('追加した通知音ファイルを読めませんでした。'));
      }
      src = r.dataUrl;
    }
    if (!src) throw new Error(t('通知音が見つかりません。'));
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
          t('試聴に失敗しました：') + (err instanceof Error ? err.message : String(err));
      });
    }
  } catch (err) {
    notificationSoundStatus.textContent =
      t('試聴に失敗しました：') + (err instanceof Error ? err.message : String(err));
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
      notificationSoundStatus.textContent = r.error || t('音声ファイルを追加できませんでした。');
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
      t('音声ファイルを追加できませんでした：') + (err instanceof Error ? err.message : String(err));
  }
});
removeNotificationSoundBtn.addEventListener('click', async () => {
  const id = notificationSoundSel.value;
  if (!id.startsWith('custom:') || !window.museDisplay.removeCustomSound) return;
  try {
    const r = await window.museDisplay.removeCustomSound(id.slice('custom:'.length));
    if (r && !r.ok) {
      notificationSoundStatus.textContent = r.error || t('削除できませんでした。');
      return;
    }
    localStorage.setItem('museDisplayNotificationSound', 'voice-approval');
    await refreshNotificationSounds();
    notifyChanged();
  } catch (err) {
    notificationSoundStatus.textContent =
      t('削除できませんでした：') + (err instanceof Error ? err.message : String(err));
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
const voiceEnSel = $('speech-voice-en');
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
// 英語の文の話者（エンジンごと）。'same' は日本語と同じ話者、未設定は一覧の既定
let voicesEnByEngine = store('museDisplaySpeechVoicesEn');
function renderEnglishVoices(voices) {
  const engine = speechEngine;
  voiceEnSel.innerHTML = '';
  const same = document.createElement('option');
  same.value = 'same';
  same.textContent = t('同じ話者で読む');
  voiceEnSel.appendChild(same);
  for (const voice of voices) {
    const opt = document.createElement('option');
    opt.value = voice.id;
    opt.textContent = voice.label;
    voiceEnSel.appendChild(opt);
  }
  const saved = voicesEnByEngine[engine];
  const def = engineInfo()[4] || 'same';
  const want = saved || def;
  // 一覧が取れなかったときも、実際に使う話者を表示しておく
  if (![...voiceEnSel.options].some((o) => o.value === want)) {
    const opt = document.createElement('option');
    opt.value = want;
    opt.textContent = want;
    voiceEnSel.appendChild(opt);
  }
  voiceEnSel.value = want;
}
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
  opt.textContent = t(label);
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
  rateValue.textContent = (Number(rateInput.value) / 100).toFixed(2) + t('倍');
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
  loading.textContent = t('話者を読み込み中…');
  voiceSel.appendChild(loading);
  try {
    const result = await window.museDisplay.ttsVoices({ engine, baseUrl: baseUrl() });
    if (engine !== speechEngine || generation !== refreshVoicesGeneration) return;
    if (!result || !result.ok) throw new Error((result && result.error) || t('話者一覧を取得できませんでした'));
    voiceSel.innerHTML = '';
    renderEnglishVoices(result.voices || []);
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
    opt.textContent = opt.value ? t('既定の話者（{name}）', { name: opt.value }) : t('話者未取得');
    voiceSel.appendChild(opt);
    renderEnglishVoices([]);
    setStatus(t('話者一覧を取得できませんでした：') + (err instanceof Error ? err.message : String(err)));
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
voiceEnSel.addEventListener('change', () => {
  voicesEnByEngine[speechEngine] = voiceEnSel.value;
  localStorage.setItem('museDisplaySpeechVoicesEn', JSON.stringify(voicesEnByEngine));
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
  rateValue.textContent = (Number(rateInput.value) / 100).toFixed(2) + t('倍');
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
      setStatus(t('接続先URLの形式が正しくありません（http:// または https:// で始めてください）。保存していません。'));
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
    openaiKeyInput.placeholder = saved ? t('OpenAI TTS用（設定済み）') : t('OpenAI TTS用（未設定）');
    setStatus(saved ? t('OpenAI APIキーを保存しました。') : t('OpenAI APIキーを削除しました。'));
  } catch {
    setStatus(t('OpenAI APIキーの保存に失敗しました。'));
  }
});
if (window.museDisplay.ttsHasOpenaiKey) {
  window.museDisplay.ttsHasOpenaiKey().then((has) => {
    if (has) openaiKeyInput.placeholder = t('OpenAI TTS用（設定済み）');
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
  setStatus(t('試聴の音声を合成中…'));
  try {
    // 英語表示では見本文も英語なので、「英語の文の話者」で読む（メイン画面と同じ決め方）
    const english = window.i18n.lang() === 'en';
    const voiceJa = voicesByEngine[speechEngine] || voiceSel.value || engineInfo()[3];
    const voiceEn = voiceEnSel.value && voiceEnSel.value !== 'same' ? voiceEnSel.value : voiceJa;
    const payload = {
      engine: speechEngine,
      baseUrl: baseUrl(),
      voiceId: english ? voiceEn : voiceJa,
      text: t('こんにちは。ミューズくんです。返信の読み上げテストだよ。'),
    };
    let result = await window.museDisplay.ttsSynthesize(payload);
    if ((!result || !result.ok) && speechEngine !== 'google-tts') {
      setStatus(t('合成に失敗したためGoogle TTSで代替しました：') + ((result && result.error) || t('不明なエラー')));
      result = await window.museDisplay.ttsSynthesize({
        engine: 'google-tts',
        baseUrl: 'https://translate.googleapis.com',
        voiceId: english ? 'en-US' : 'ja',
        text: payload.text,
      });
    }
    if (!result || !result.ok) throw new Error((result && result.error) || t('音声合成に失敗しました'));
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
    if (statusEl.textContent.startsWith(t('試聴'))) setStatus('');
  } catch (err) {
    setStatus(t('試聴に失敗しました：') + (err instanceof Error ? err.message : String(err)));
  }
});

// メイン画面側の変更（Ctrl+＋等のズーム、読み上げオン／オフ）を表示へ反映
if (window.museDisplay.onSettingsChanged) {
  window.museDisplay.onSettingsChanged(() => {
    renderScale();
    renderIconScale();
    renderFont();
    renderHideChatInvite();
    refreshNotificationSounds();
    renderNotificationVolume();
    renderAudio();
  });
}


renderScale();
renderIconScale();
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
    empty.textContent = t('登録なし。「＋ 読み替えを追加」から追加できます。');
    speechDictListEl.appendChild(empty);
    return;
  }
  list.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'dict-row';
    const fromInput = document.createElement('input');
    fromInput.type = 'text';
    fromInput.value = item.from;
    fromInput.placeholder = t('変換前（例: MuseLink）');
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
    toInput.placeholder = t('読み方（例: ミューズリンク）');
    toInput.spellcheck = false;
    toInput.addEventListener('input', () => {
      const cur = loadSpeechDict();
      if (!cur[index]) return;
      cur[index].to = toInput.value;
      saveSpeechDict(cur);
    });
    const delBtn = document.createElement('button');
    delBtn.textContent = '×';
    delBtn.title = t('削除');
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

// ---- 音声タブ：🎤音声入力で話す言語（auto は表示言語に合わせる） ----
const voiceInputLangSel = $('voice-input-language');
if (voiceInputLangSel) {
  const savedVoiceLang = localStorage.getItem('museDisplayVoiceInputLanguage');
  voiceInputLangSel.value = savedVoiceLang === 'ja' || savedVoiceLang === 'en' ? savedVoiceLang : 'auto';
  voiceInputLangSel.addEventListener('change', () => {
    localStorage.setItem('museDisplayVoiceInputLanguage', voiceInputLangSel.value);
    notifyChanged();
  });
}

// ---- 音声タブ：🎤音声入力エンジン（選択式、既定 ReazonSpeech） ----
const voiceInputEngineSel = $('voice-input-engine');
if (voiceInputEngineSel) {
  const savedVoiceEngine = localStorage.getItem('museDisplayVoiceInputEngine');
  voiceInputEngineSel.value = ['kanaria-v1.0', 'whisper-turbo', 'haas-ja-v1.5', 'gemini-transcribe', 'muse-ai'].includes(savedVoiceEngine)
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
      geminiKeyInput.placeholder = saved ? t('Gemini用（設定済み）') : t('Gemini用（未設定）');
      setStatus(saved ? t('Gemini APIキーを保存しました。') : t('Gemini APIキーを削除しました。'));
    } catch {
      setStatus(t('Gemini APIキーの保存に失敗しました。'));
    }
  });
  window.museDisplay.voiceHasGeminiKey().then((has) => {
    if (has) geminiKeyInput.placeholder = t('Gemini用（設定済み）');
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
  const editState = captureEditState(phraseListEl, 'phrase-row');
  const phrases = loadPhrases();
  phraseListEl.innerHTML = '';
  if (!phrases.length) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = t('まだ入力文がありません。「＋ 入力文を追加」から追加してください。');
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
    area.placeholder = t('例：バグ直して');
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
    groupInput.placeholder = t('グループ名（任意・サブメニューにまとめる）');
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
    sendLabel.append(sendChk, document.createTextNode(t('そのまま送信')));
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
    buttons.appendChild(makeBtn('↑', t('上へ'), index === 0, () => {
      const current = loadPhrases();
      [current[index - 1], current[index]] = [current[index], current[index - 1]];
      savePhrases(current);
      renderPhrases();
    }));
    buttons.appendChild(makeBtn('↓', t('下へ'), index === phrases.length - 1, () => {
      const current = loadPhrases();
      [current[index + 1], current[index]] = [current[index], current[index + 1]];
      savePhrases(current);
      renderPhrases();
    }));
    buttons.appendChild(makeBtn('×', t('削除'), false, () => {
      const current = loadPhrases();
      current.splice(index, 1);
      savePhrases(current);
      renderPhrases();
    }));
    row.append(body, buttons);
    phraseListEl.appendChild(row);
  });
  restoreEditState(phraseListEl, 'phrase-row', editState);
}
// 作業D：MuseLink 連携タスク用の定型文をワンクリックで追加する。
// 同じ文が既にあれば追加しない（2回押しても重複しない）。
$('btn-add-muselink-phrase').addEventListener('click', () => {
  const text = t('MuseLink の連携タスク機能（コマンド実行ではなく POST /agent-tasks）で、ローカルの Agent にタスクを投入して。必須項目は title（1行）、goal、root（許可フォルダの root）、acceptance_criteria（文字列の配列）、out_of_scope（文字列の配列）、idempotency_key（毎回新しい一意の文字列）。内容：\n');
  const phrases = loadPhrases();
  if (phrases.some((p) => p.text === text)) return;
  // 右クリックメニューは先頭50件までしか出ないため、満杯のときは
  // 先頭に入れて確実にメニューへ出るようにする
  if (phrases.length >= 50) phrases.unshift({ text, autoSend: false, group: 'MuseLink' });
  else phrases.push({ text, autoSend: false, group: 'MuseLink' });
  savePhrases(phrases);
  renderPhrases();
});
$('btn-add-phrase').addEventListener('click', () => {
  const phrases = loadPhrases();
  phrases.push({ text: '', autoSend: false, group: '' });
  savePhrases(phrases);
  renderPhrases();
  const areas = phraseListEl.querySelectorAll('textarea');
  if (areas.length) areas[areas.length - 1].focus();
});
renderPhrases();

// ---- 表示タブ：ボタンの表示・非表示（個別切り替え） ----
const buttonVisibilityListEl = $('button-visibility-list');
const FIXED_VISIBILITY_BUTTONS = [
  ['voice', '🎤 音声入力'],
  ['approval', '🛡️ 承認'],
  ['stop', '⏹ 読み上げ停止'],
  ['tidy', '🧩 整頓'],
  ['memorize', '💾 位置を覚える'],
  ['resume', '▶ 再開'],
  ['restart', '🔁 アプリ再起動'],
  ['appRestart', '🔄 アプリを再起動'],
  ['bugfix', '🐛 バグ探してバグ直して'],
  ['clear', '🧹 入力を消す'],
];
function loadButtonVisibilitySettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem('museDisplayButtonVisibility') || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}
function renderButtonVisibilityList() {
  if (!buttonVisibilityListEl) return;
  const vis = loadButtonVisibilitySettings();
  buttonVisibilityListEl.innerHTML = '';
  const addRow = (label, checked, onChange) => {
    const wrap = document.createElement('div');
    const row = document.createElement('label');
    row.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked));
    row.append(input, document.createTextNode(' ' + label));
    wrap.appendChild(row);
    buttonVisibilityListEl.appendChild(wrap);
  };
  FIXED_VISIBILITY_BUTTONS.forEach(([key, label]) => {
    addRow(label, vis[key] !== false, (checked) => {
      const cur = loadButtonVisibilitySettings();
      cur[key] = checked;
      localStorage.setItem('museDisplayButtonVisibility', JSON.stringify(cur));
      notifyChanged();
    });
  });
  loadCustomButtonsSettings().forEach((entry, index) => {
    const name = (entry.label && entry.label.trim()) || (entry.text || '').slice(0, 12) || 'カスタムボタン';
    addRow(name + '（カスタム）', entry.hidden !== true, (checked) => {
      const cur = loadCustomButtonsSettings();
      if (!cur[index]) return;
      cur[index].hidden = !checked;
      saveCustomButtonsSettings(cur);
    });
  });
}
renderButtonVisibilityList();

// ---- 入力文タブ：自作の送信ボタン ----
const customButtonListEl = $('custom-button-list');
function loadCustomButtonsSettings() {
  if (typeof window.seedDefaultCustomButtons === 'function') window.seedDefaultCustomButtons();
  try {
    const parsed = JSON.parse(localStorage.getItem('museDisplayCustomButtons') || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((b) => b && typeof b === 'object')
      .map((b) => ({ id: typeof b.id === 'string' ? b.id : '', label: typeof b.label === 'string' ? b.label : '', text: typeof b.text === 'string' ? b.text : '', hidden: b.hidden === true, icon: typeof b.icon === 'string' ? b.icon : '', color: typeof b.color === 'string' ? b.color : '', locked: b.locked === true, display: ['both', 'icon', 'text'].includes(b.display) ? b.display : 'both', action: ['send', 'insert', 'resume', 'enter', 'clear', 'datetime', 'paste', 'speechToggle', 'speechStop', 'speechSkip', 'speechReplay', 'voiceToggle', 'soundToggle', 'settings', 'iconMode', 'pin', 'minimize', 'maximize', 'reload', 'browser', 'relaunch', 'openUrl', 'openPath', 'approval', 'stream', 'folders', 'closeApp', 'memorize', 'tidy', 'restoreLayout', 'recallText'].includes(b.action) ? b.action : 'send' }));
  } catch {
    return [];
  }
}
function saveCustomButtonsSettings(list) {
  localStorage.setItem('museDisplayCustomButtons', JSON.stringify(list));
  notifyChanged();
}
// カスタムボタンの位置をボタンごとに覚えるための固定ID。無いボタンには
// 一度だけ採番して保存する（並び順の番号で覚えると、追加・削除のたびに
// 位置が別のボタンへずれてしまうため）。
function ensureCustomButtonIds() {
  let list;
  try { list = JSON.parse(localStorage.getItem('museDisplayCustomButtons') || '[]'); } catch { return; }
  if (!Array.isArray(list)) return;
  const used = new Set(list.map((b) => (b && typeof b.id === 'string' ? b.id : '')));
  let changed = false;
  list.forEach((b, i) => {
    if (!b || typeof b !== 'object') return;
    if (typeof b.id === 'string' && b.id) return;
    let id = '';
    do { id = 'c' + Date.now().toString(36) + (i * 31 + Math.floor(Math.random() * 997)).toString(36); } while (used.has(id));
    used.add(id);
    b.id = id;
    changed = true;
  });
  if (changed) {
    try { localStorage.setItem('museDisplayCustomButtons', JSON.stringify(list)); } catch { /* 続行 */ }
    notifyChanged();
  }
}
ensureCustomButtonIds();
// 再描画で編集中の欄が消えないよう、フォーカス中の欄（行・欄の位置・値・
// 選択範囲）を覚えておき、描き直した後に同じ欄へ戻す。プルダウンを開いて
// いる最中や文字入力の最中に再描画が走ると、選択・入力が外れて見えるため。
function captureEditState(listEl, rowClass) {
  const ae = document.activeElement;
  if (!ae || !listEl.contains(ae)) return null;
  const row = ae.closest('.' + rowClass);
  if (!row) return null;
  const rows = [...listEl.querySelectorAll('.' + rowClass)];
  const rowIndex = rows.indexOf(row);
  if (rowIndex < 0) return null;
  const fields = [...row.querySelectorAll('input, textarea, select')];
  const fieldIndex = fields.indexOf(ae);
  if (fieldIndex < 0) return null;
  let selStart = null;
  let selEnd = null;
  try { selStart = ae.selectionStart; selEnd = ae.selectionEnd; } catch { /* select等では取れない */ }
  return { rowIndex, fieldIndex, value: ae.value, selStart, selEnd };
}
function restoreEditState(listEl, rowClass, st) {
  if (!st) return;
  const rows = listEl.querySelectorAll('.' + rowClass);
  const row = rows[st.rowIndex];
  if (!row) return;
  const fields = row.querySelectorAll('input, textarea, select');
  const el = fields[st.fieldIndex];
  if (!el) return;
  if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.value !== st.value) el.value = st.value;
  el.focus();
  if (st.selStart !== null && st.selEnd !== null) {
    try { el.setSelectionRange(st.selStart, st.selEnd); } catch { /* 無理な欄はそのまま */ }
  }
}
function renderCustomButtons() {
  const editState = captureEditState(customButtonListEl, 'custom-button-row');
  const list = loadCustomButtonsSettings();
  customButtonListEl.innerHTML = '';
  list.forEach((entry, index) => {
    const row = document.createElement('div');
    row.className = 'custom-button-row';
    const iconBtn = document.createElement('button');
    iconBtn.type = 'button';
    iconBtn.className = 'cb-icon-btn';
    iconBtn.title = t('アイコン');
    if (entry.icon && Array.isArray(window.MUSE_ICON_CODES) && window.MUSE_ICON_CODES.includes(entry.icon)) {
      const im = document.createElement('img');
      im.draggable = false;
      im.src = '../assets/icons/' + entry.icon + '.png';
      im.alt = '';
      iconBtn.appendChild(im);
    } else if (entry.icon) {
      iconBtn.textContent = entry.icon;
    } else {
      iconBtn.textContent = '＋';
    }
    iconBtn.addEventListener('click', () => openIconPicker(index));
    const labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.value = entry.label;
    labelInput.placeholder = t('ボタンの名前');
    labelInput.spellcheck = false;
    labelInput.addEventListener('input', () => {
      const cur = loadCustomButtonsSettings();
      if (!cur[index]) return;
      cur[index].label = labelInput.value;
      saveCustomButtonsSettings(cur);
    });
    const textInput = document.createElement('input');
    textInput.type = 'text';
    textInput.value = entry.text;
    textInput.placeholder = t('送る文');
    textInput.spellcheck = false;
    textInput.addEventListener('input', () => {
      const cur = loadCustomButtonsSettings();
      if (!cur[index]) return;
      cur[index].text = textInput.value;
      saveCustomButtonsSettings(cur);
    });
    const displaySel = document.createElement('select');
    displaySel.className = 'cb-display';
    displaySel.title = t('表示');
    for (const [val, label] of [['both', t('アイコン＋文字')], ['icon', t('アイコンのみ')], ['text', t('文字のみ')]]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      displaySel.appendChild(opt);
    }
    displaySel.value = entry.display;
    displaySel.addEventListener('change', () => {
      const cur = loadCustomButtonsSettings();
      if (!cur[index]) return;
      cur[index].display = displaySel.value;
      saveCustomButtonsSettings(cur);
    });
    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'cb-color';
    colorInput.value = entry.color || '#3b82f6';
    colorInput.title = t('色');
    colorInput.addEventListener('input', () => {
      const cur = loadCustomButtonsSettings();
      if (!cur[index]) return;
      cur[index].color = colorInput.value;
      saveCustomButtonsSettings(cur);
    });
    const clearColorBtn = document.createElement('button');
    clearColorBtn.textContent = '↺';
    clearColorBtn.title = t('色をなしに戻す');
    clearColorBtn.addEventListener('click', () => {
      const cur = loadCustomButtonsSettings();
      if (!cur[index]) return;
      cur[index].color = '';
      saveCustomButtonsSettings(cur);
      renderCustomButtons();
    });
    const delBtn = document.createElement('button');
    delBtn.textContent = '×';
    delBtn.title = t('削除');
    delBtn.disabled = entry.locked;
    delBtn.addEventListener('click', () => {
      const cur = loadCustomButtonsSettings();
      if (cur[index] && cur[index].locked) return;
      cur.splice(index, 1);
      saveCustomButtonsSettings(cur);
      renderCustomButtons();
      renderButtonVisibilityList();
    });
    const lockWrap = document.createElement('label');
    lockWrap.className = 'cb-lock';
    const lockBox = document.createElement('input');
    lockBox.type = 'checkbox';
    lockBox.checked = entry.locked;
    lockBox.addEventListener('change', () => {
      const cur = loadCustomButtonsSettings();
      if (!cur[index]) return;
      cur[index].locked = lockBox.checked;
      saveCustomButtonsSettings(cur);
      delBtn.disabled = lockBox.checked;
    });
    const lockText = document.createElement('span');
    lockText.textContent = t('ロック');
    lockWrap.append(lockBox, lockText);
    const actionSel = document.createElement('select');
    actionSel.className = 'cb-action';
    actionSel.title = t('動作');
    const ACTION_LABELS = {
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
  'recallText': '文字入りボタンを呼び戻す'
    };
    for (const [value, label] of Object.entries(ACTION_LABELS)) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = t(label);
      actionSel.appendChild(opt);
    }
    actionSel.value = entry.action;
    actionSel.addEventListener('change', () => {
      const cur = loadCustomButtonsSettings();
      if (!cur[index]) return;
      cur[index].action = actionSel.value;
      saveCustomButtonsSettings(cur);
    });
    row.append(iconBtn, labelInput, textInput, displaySel, actionSel, colorInput, clearColorBtn, lockWrap, delBtn);
    customButtonListEl.appendChild(row);
  });
  restoreEditState(customButtonListEl, 'custom-button-row', editState);
}
$('btn-add-custom-button').addEventListener('click', () => {
  const cur = loadCustomButtonsSettings();
  cur.push({ label: '', text: '' });
  saveCustomButtonsSettings(cur);
  renderCustomButtons();
  renderButtonVisibilityList();
  const rows = customButtonListEl.querySelectorAll('.custom-button-row');
  const lastRow = rows[rows.length - 1];
  if (lastRow) {
    const rowInputs = lastRow.querySelectorAll('input');
    if (rowInputs[0]) rowInputs[0].focus();
  }
});
renderCustomButtons();

// ---- アイコン選択パネル（カテゴリ別のグリッドからクリックで選ぶ） ----
const iconPickerEl = $('icon-picker');
const iconPickerGridEl = $('icon-picker-grid');
let iconPickerTarget = -1;
// 元の標準ボタンで使っているアイコン（絵文字）。カスタムボタンにも同じ見た目で付けられるよう、パレットの先頭に並べる。
// 各アイコンには元のボタンの動作を紐付けてあり、選ぶと動作も一緒に設定される（対応する動作が無いものはアイコンだけ）。
// 状態で見た目が変わるアイコン（効果音🔊🔇・承認🛡️・接続🟢）は除いてある（2026-12-22 ユーザー指示）。
const STANDARD_ICON_EMOJIS = [
  ['🎤', 'voiceToggle'], ['📢', 'speechToggle'], ['🗣', 'speechToggle'], ['⏹', 'speechStop'],
  ['⏭', 'speechSkip'], ['🔁', 'speechReplay'], ['📡', 'stream'], ['📁', 'folders'],
  ['⚙️', 'settings'], ['📌', 'pin'], ['🤝', ''], ['📣', ''], ['📬', ''],
  ['▶', 'resume'], ['🐛', 'send'], ['🧹', 'clear'], ['💾', 'memorize'], ['🧩', 'tidy'],
  ['🔄', 'relaunch'], ['↗', 'browser'], ['⟳', 'reload'], ['−', 'minimize'], ['□', 'maximize'], ['×', 'closeApp'],
];
function buildIconPicker() {
  iconPickerGridEl.innerHTML = '';
  const addTile = (code) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'icon-tile';
    if (code) {
      const im = document.createElement('img');
      im.draggable = false;
      im.src = '../assets/icons/' + code + '.png';
      im.alt = code;
      im.loading = 'lazy';
      b.appendChild(im);
    } else {
      b.textContent = '✕';
      b.title = t('なし');
    }
    let picked = false;
    const pick = () => {
      if (picked) return;
      picked = true;
      const cur = loadCustomButtonsSettings();
      if (!cur[iconPickerTarget]) return;
      cur[iconPickerTarget].icon = code || '';
      saveCustomButtonsSettings(cur);
      closeIconPicker();
      renderCustomButtons();
    };
    // 押した瞬間に選ぶ。クリック完了まで待つと、その間にグリッドが
    // スクロールしたり画像ドラッグが始まったりして選択が外れることがある
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); pick(); });
    b.addEventListener('click', pick);
    return b;
  };
  const addEmojiTile = (emoji, action) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'icon-tile icon-tile-emoji';
    b.textContent = emoji;

    let picked = false;
    const pick = () => {
      if (picked) return;
      picked = true;
      const cur = loadCustomButtonsSettings();
      if (!cur[iconPickerTarget]) return;
      cur[iconPickerTarget].icon = emoji;
      if (action) cur[iconPickerTarget].action = action;
      saveCustomButtonsSettings(cur);
      closeIconPicker();
      renderCustomButtons();
    };
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); pick(); });
    b.addEventListener('click', pick);
    return b;
  };
  const noneRow = document.createElement('div');
  noneRow.className = 'icon-picker-row';
  noneRow.appendChild(addTile(''));
  iconPickerGridEl.appendChild(noneRow);
  const stdHead = document.createElement('div');
  stdHead.className = 'icon-picker-cat';
  stdHead.textContent = t('標準');
  iconPickerGridEl.appendChild(stdHead);
  const stdRow = document.createElement('div');
  stdRow.className = 'icon-picker-row';
  for (const [emoji, action] of STANDARD_ICON_EMOJIS) stdRow.appendChild(addEmojiTile(emoji, action));
  iconPickerGridEl.appendChild(stdRow);
  const cats = Array.isArray(window.MUSE_ICON_CATEGORIES) ? window.MUSE_ICON_CATEGORIES : [];
  for (const cat of cats) {
    const head = document.createElement('div');
    head.className = 'icon-picker-cat';
    head.textContent = t(cat.name);
    iconPickerGridEl.appendChild(head);
    const rowEl = document.createElement('div');
    rowEl.className = 'icon-picker-row';
    for (const code of cat.codes) rowEl.appendChild(addTile(code));
    iconPickerGridEl.appendChild(rowEl);
  }
}
function openIconPicker(index) {
  iconPickerTarget = index;
  buildIconPicker();
  iconPickerEl.hidden = false;
  iconPickerGridEl.scrollTop = 0;
}
function closeIconPicker() {
  iconPickerEl.hidden = true;
  iconPickerTarget = -1;
}
$('icon-picker-close').addEventListener('click', closeIconPicker);
// アイコン選択パネルは、✕ボタンかアイコンを選んだときだけ閉じる。
// 設定画面の他の場所を触っても自動では閉じない（2026-12-22 ユーザー指示）。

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
    ok: t('🟢 正常'),
    'local-down': t('⚠ MuseLink 未応答'),
    'tunnel-down': t('⚠ トンネル未到達'),
    unknown: t('確認中'),
  };
  const speechOn = localStorage.getItem('museDisplaySpeechEnabled') !== '0';
  const voiceOn = localStorage.getItem('museDisplayVoiceInputAlwaysOn') === '1';
  const voiceEngine = localStorage.getItem('museDisplayVoiceInputEngine') || 'reazon';
  const streamOn = localStorage.getItem('museDisplayStreamMode') === '1';
  const rows = [
    [t('アプリ'), summary ? `v${summary.version}${t('（{text}）', { text: summary.packaged ? t('ビルド版') : t('開発起動') })}` : t('取得失敗')],
    [t('MuseLink 接続'), summary ? `${healthLabels[summary.museLinkHealthState] || summary.museLinkHealthState}${t('（{text}）', { text: `port ${summary.museLinkPort}` })}` : t('不明')],
    [t('承認コンソール'), summary ? (summary.approvalUrlConfigured ? (summary.approvalApiAuthenticated ? t('ペアリング済み') : t('未ペアリング／応答なし')) : t('URL未設定')) : t('不明')],
    [t('承認待ち件数'), summary ? t('{n} 件（失敗: API {api} / 通信 {net}）', { n: summary.approvalApiPendingCount, api: summary.approvalApiFailures, net: summary.approvalApiNetFailures }) : t('不明')],
    [t('許可フォルダー'), summary ? (summary.museLinkPolicyOk ? t('{n} 件', { n: summary.museLinkPolicyCount }) : t('未検出')) : t('不明')],
    [t('返信読み上げ'), `${speechOn ? t('オン') : t('オフ')}${t('（{text}）', { text: speechEngine })}`],
    [t('音声入力'), `${voiceOn ? t('オン') : t('オフ')}${t('（{text}）', { text: voiceEngine })}`],
    [t('配信中モード'), streamOn ? t('オン') : t('オフ')],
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
    t('=== MuseDisplay 診断情報 ==='),
    t('時刻: {time}', { time: new Date().toISOString() }),
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    t('--- approval-diag.log (末尾) ---'),
    ...((summary && summary.approvalDiagTail && summary.approvalDiagTail.length) ? summary.approvalDiagTail : [t('(なし)')]),
    '',
    t('--- speech-diag (末尾20件) ---'),
    ...(speechDiag.length ? speechDiag.map((x) => JSON.stringify(x)) : [t('(なし)')]),
    '',
    t('--- voice-input-diag (末尾20件) ---'),
    ...(voiceDiag.length ? voiceDiag.map((x) => JSON.stringify(x)) : [t('(なし)')]),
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
      if (diagCopyStatusEl) diagCopyStatusEl.textContent = t('診断情報をクリップボードにコピーしました。');
    } catch {
      if (diagCopyStatusEl) diagCopyStatusEl.textContent = t('コピーに失敗しました。');
    }
  });
}
if (panelDiag && !panelDiag.hidden) refreshDiagnostics();
