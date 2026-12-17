'use strict';
// AozoraVoice と同じ11種のTTSエンジンに対応する音声合成モジュール。
// ローカルエンジン（VOICEVOX互換・COEIROINK・Style-Bert-VITS2・Voiceger・Kokoro）は
// 各エンジンのHTTP APIへ、クラウド系（Edge/Google/OpenAI）は各サービスへ接続する。
// Edge TTS は AozoraVoice と同じ msedge-tts パッケージを使う。

const { t } = require('./renderer/i18n');

const ENGINE_DEFAULT_URLS = {
  voicevox: 'http://127.0.0.1:50021',
  'voicevox-nemo': 'http://127.0.0.1:50121',
  aivisspeech: 'http://127.0.0.1:10101',
  sharevox: 'http://127.0.0.1:50025',
  coeiroink: 'http://127.0.0.1:50032',
  'style-bert-vits2': 'http://127.0.0.1:5000',
  voiceger: 'http://127.0.0.1:9880',
  kokoro: 'http://127.0.0.1:8880/v1',
  'edge-tts': 'https://speech.platform.bing.com',
  'google-tts': 'https://translate.googleapis.com',
  'openai-tts': 'https://api.openai.com/v1',
};

const VOICEVOX_COMPATIBLE = new Set(['voicevox', 'voicevox-nemo', 'sharevox', 'aivisspeech']);

const EDGE_FALLBACK_VOICES = [
  ['ja-JP-NanamiNeural', '[日本語] Nanami（Female）'],
  ['ja-JP-KeitaNeural', '[日本語] Keita（Male）'],
  ['en-US-AvaMultilingualNeural', '[英語(米)] Ava Multilingual（Female）'],
  ['en-US-AndrewMultilingualNeural', '[英語(米)] Andrew Multilingual（Male）'],
  ['en-US-EmmaMultilingualNeural', '[英語(米)] Emma Multilingual（Female）'],
  ['en-US-BrianMultilingualNeural', '[英語(米)] Brian Multilingual（Male）'],
  ['zh-CN-XiaoxiaoNeural', '[中国語] Xiaoxiao（Female）'],
  ['ko-KR-SunHiNeural', '[韓国語] SunHi（Female）'],
].map(([id, label]) => ({ id, label }));

const GOOGLE_VOICES = [
  ['ja', '[日本語] Google 標準音声 (ja)'],
  ['en-US', '[英語(米)] Google Standard (en-US)'],
  ['en-GB', '[英語(英)] Google Standard (en-GB)'],
  ['zh-CN', '[中国語] Google 简体中文 (zh-CN)'],
  ['ko', '[韓国語] Google 한국어 (ko)'],
  ['fr', '[フランス語] Google Français (fr)'],
  ['de', '[ドイツ語] Google Deutsch (de)'],
].map(([id, label]) => ({ id, label }));

const OPENAI_VOICES = [
  'alloy', 'ash', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer',
].flatMap((name) => [
  { id: `tts-1::${name}`, label: `${name}（標準 tts-1）` },
  { id: `tts-1-hd::${name}`, label: `${name}（高音質 tts-1-hd）` },
]);

const KOKORO_FALLBACK_VOICES = [
  'jf_alpha', 'af_heart', 'af_bella', 'af_sarah', 'am_michael', 'am_adam',
  'bf_emma', 'bm_george', 'zf_xiaobei', 'ef_dora', 'ff_siwis', 'if_sara', 'pf_dora',
].map((id) => ({ id, label: id }));

const VOICEGER_FALLBACK_VOICES = [
  ['gpt::ja', '[日本語] Voiceger (ja)'],
  ['gpt::en', '[英語] Voiceger (en)'],
  ['gpt::zh', '[中国語] Voiceger (zh)'],
  ['gpt::ko', '[韓国語] Voiceger (ko)'],
  ['gpt::all_ja', '[日英混在] Voiceger (all_ja)'],
].map(([id, label]) => ({ id, label }));

// 話者名の日本語部分（[日本語] の言語名や（標準 tts-1）など）を表示言語に合わせる
function localizeVoices(voices) {
  return voices.map((v) => {
    let label = String(v.label || '');
    label = label.replace(/^\[([^\]]+)\]/, (m, tag) => `[${t(tag)}]`);
    label = label.replace(/Google 標準音声/, t('Google 標準音声'));
    label = label.replace(/（(標準|高音質|ノーマル)/, (m, w) => `（${t(w)}`);
    label = label.replace(/COEIROINK話者/, t('COEIROINK話者'));
    if (t('（') !== '（') label = label.replace(/（/g, ' (').replace(/）/g, ')');
    return { ...v, label };
  });
}

function normalizeBaseUrl(engine, baseUrl) {
  const url = String(baseUrl || ENGINE_DEFAULT_URLS[engine] || '').trim();
  return url.replace(/\/+$/, '');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const body = await res.arrayBuffer();
    const nullBody = [101, 204, 205, 304].includes(res.status);
    return new Response(nullBody ? null : body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseVoicevoxSpeakers(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((sp) =>
    (sp.styles || []).map((st) => ({ id: String(st.id), label: `${sp.name}（${st.name}）` }))
  );
}

async function getVoices(engine, baseUrl) {
  return localizeVoices(await getVoicesRaw(engine, baseUrl));
}

async function getVoicesRaw(engine, baseUrl) {
  const target = normalizeBaseUrl(engine, baseUrl);
  if (engine === 'edge-tts') {
    try {
      const { MsEdgeTTS } = require('msedge-tts');
      const tts = new MsEdgeTTS({ connectionTimeoutMs: 8000 });
      try {
        const raw = await tts.getVoices();
        const ja = raw.filter((v) => v.Locale === 'ja-JP');
        const rest = raw.filter((v) => v.Locale !== 'ja-JP' && /^(en-US|en-GB|zh-CN|ko-KR|fr-FR|de-DE)$/.test(v.Locale));
        const voices = [...ja, ...rest].map((v) => ({
          id: v.ShortName,
          label: `[${v.Locale}] ${v.ShortName.replace(`${v.Locale}-`, '').replace(/Neural$/, '')}（${v.Gender}）`,
        }));
        if (voices.length) return voices;
      } finally {
        tts.close();
      }
    } catch {
      // フォールバック一覧を返す
    }
    return EDGE_FALLBACK_VOICES;
  }
  if (engine === 'google-tts') return GOOGLE_VOICES;
  if (engine === 'openai-tts') return OPENAI_VOICES;
  if (engine === 'kokoro') {
    const v1 = /\/v1$/i.test(target) ? target : `${target}/v1`;
    try {
      const res = await fetchWithTimeout(`${v1}/audio/voices`, {}, 6000);
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.voices) && json.voices.length) {
          return json.voices.map((id) => ({ id, label: id }));
        }
      }
    } catch { /* フォールバック */ }
    return KOKORO_FALLBACK_VOICES;
  }
  if (engine === 'voiceger') {
    try {
      const res = await fetchWithTimeout(`${target}/speakers`, {}, 3000);
      if (res.ok) {
        const parsed = parseVoicevoxSpeakers(await res.json());
        if (parsed.length) return parsed.map((v) => ({ id: `vv::${v.id}`, label: v.label }));
      }
    } catch { /* フォールバック */ }
    return VOICEGER_FALLBACK_VOICES;
  }
  if (VOICEVOX_COMPATIBLE.has(engine)) {
    const res = await fetchWithTimeout(`${target}/speakers`, {}, 6000);
    if (!res.ok) throw new Error(t('話者一覧の取得に失敗しました (HTTP {status})。エンジンが起動しているか確認してください。', { status: res.status }));
    return parseVoicevoxSpeakers(await res.json());
  }
  if (engine === 'coeiroink') {
    const res = await fetchWithTimeout(`${target}/v1/speakers`, {}, 6000);
    if (!res.ok) throw new Error(t('COEIROINK話者一覧の取得に失敗しました (HTTP {status})', { status: res.status }));
    const raw = await res.json();
    return (Array.isArray(raw) ? raw : []).flatMap((sp) => {
      const name = sp.speakerName ?? sp.name ?? 'COEIROINK話者';
      return (sp.styles || []).map((st) => ({
        id: `${sp.speakerUuid}::${st.styleId ?? st.id ?? 0}`,
        label: `${name}（${st.styleName ?? st.name ?? 'ノーマル'}）`,
      }));
    });
  }
  if (engine === 'style-bert-vits2') {
    const res = await fetchWithTimeout(`${target}/models/info`, {}, 6000);
    if (!res.ok) throw new Error(t('Style-Bert-VITS2 モデル一覧の取得に失敗しました (HTTP {status})', { status: res.status }));
    const raw = await res.json();
    const options = [];
    for (const [modelId, info] of Object.entries(raw || {})) {
      const speakers = [];
      if (info.spk2id && Object.keys(info.spk2id).length) {
        for (const [name, id] of Object.entries(info.spk2id)) speakers.push({ name, id: Number(id) });
      } else if (info.id2spk && Object.keys(info.id2spk).length) {
        for (const [id, name] of Object.entries(info.id2spk)) speakers.push({ name, id: Number(id) });
      } else {
        speakers.push({ name: `Model ${modelId}`, id: 0 });
      }
      const styles = info.style2id && Object.keys(info.style2id).length ? Object.keys(info.style2id) : ['Neutral'];
      for (const sp of speakers) {
        for (const style of styles) {
          options.push({ id: `${modelId}::${sp.id}::${style}`, label: `${sp.name}（${style}）[Model ${modelId}]` });
        }
      }
    }
    return options;
  }
  throw new Error(t('未対応のTTSエンジンです: {engine}', { engine }));
}

function splitForGoogle(text, maxLen = 180) {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const chunks = [];
  let rest = cleaned;
  while (rest.length > maxLen) {
    let breakAt = -1;
    for (let i = maxLen - 1; i >= Math.floor(maxLen * 0.45); i--) {
      if ('。、！？.!?,; 　'.includes(rest[i])) { breakAt = i + 1; break; }
    }
    if (breakAt === -1) breakAt = maxLen;
    chunks.push(rest.slice(0, breakAt).trim());
    rest = rest.slice(breakAt).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

async function synthesizeVoicevoxCompatible(target, text, speakerId) {
  const params = new URLSearchParams({ text, speaker: String(speakerId) });
  const queryRes = await fetchWithTimeout(`${target}/audio_query?${params}`, { method: 'POST' }, 25000);
  if (!queryRes.ok) throw new Error(t('audio_query 失敗 (HTTP {status})。エンジンが起動しているか確認してください。', { status: queryRes.status }));
  const audioQuery = await queryRes.json();
  const synthRes = await fetchWithTimeout(
    `${target}/synthesis?speaker=${encodeURIComponent(String(speakerId))}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'audio/wav' }, body: JSON.stringify(audioQuery) },
    60000
  );
  if (!synthRes.ok) throw new Error(t('synthesis 失敗 (HTTP {status})', { status: synthRes.status }));
  return { audioBase64: Buffer.from(await synthRes.arrayBuffer()).toString('base64'), mimeType: 'audio/wav' };
}

// Edge TTS は同時接続で切断されやすいため直列化し、切断時は再試行する（AozoraVoiceと同じ対策）
let edgeQueue = Promise.resolve();
function enqueueEdge(task) {
  const run = edgeQueue.then(task, task);
  edgeQueue = run.then(() => undefined, () => undefined);
  return run;
}

async function synthesizeEdgeOnce(text, voiceId) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 12000, synthesisTimeoutMs: 45000 });
  try {
    await tts.setMetadata(voiceId || 'ja-JP-NanamiNeural', OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const escaped = text
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    const { audioStream } = tts.toStream(escaped);
    const chunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      audioStream.on('end', resolve);
      audioStream.on('error', reject);
    });
    const buf = Buffer.concat(chunks);
    if (!buf.length) throw new Error(t('Edge TTS から空の音声が返されました。'));
    return { audioBase64: buf.toString('base64'), mimeType: 'audio/mpeg' };
  } finally {
    tts.close();
  }
}

async function synthesizeEdge(text, voiceId) {
  return enqueueEdge(async () => {
    let lastError = null;
    for (const delayMs of [0, 600, 1500]) {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      try {
        return await synthesizeEdgeOnce(text, voiceId);
      } catch (err) {
        lastError = err;
        if (!/stream closed|turn\.end|socket|ECONNRESET|ETIMEDOUT|timed? ?out|空の音声|empty audio/i.test(String(err && err.message))) break;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  });
}

async function synthesizeGoogle(text, voiceId) {
  const lang = String(voiceId || 'ja').trim() || 'ja';
  const parts = [];
  for (const chunk of splitForGoogle(text)) {
    const params = new URLSearchParams({ ie: 'UTF-8', client: 'gtx', tl: lang, q: chunk });
    const res = await fetchWithTimeout(`https://translate.googleapis.com/translate_tts?${params}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://translate.google.com/',
      },
    }, 15000);
    if (!res.ok) throw new Error(t('Google TTS 合成エラー (HTTP {status})', { status: res.status }));
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error(t('Google TTS から空の音声が返されました。'));
    parts.push(buf);
  }
  if (!parts.length) throw new Error(t('読み上げるテキストが空です。'));
  return { audioBase64: Buffer.concat(parts).toString('base64'), mimeType: 'audio/mpeg' };
}

async function synthesizeInner({ engine, baseUrl, voiceId, text, openaiApiKey }) {
  const target = normalizeBaseUrl(engine, baseUrl);
  const cleanText = String(text || '').trim();
  if (!cleanText) throw new Error(t('読み上げるテキストが空です。'));
  if (engine === 'edge-tts') return synthesizeEdge(cleanText, voiceId);
  if (engine === 'google-tts') return synthesizeGoogle(cleanText, voiceId);
  if (VOICEVOX_COMPATIBLE.has(engine)) {
    return synthesizeVoicevoxCompatible(target, cleanText, voiceId || '0');
  }
  if (engine === 'voiceger') {
    if (String(voiceId || '').startsWith('vv::')) {
      return synthesizeVoicevoxCompatible(target, cleanText, Number(String(voiceId).slice(4)) || 0);
    }
    const textLang = String(voiceId || '').startsWith('gpt::') ? String(voiceId).slice(5) : 'ja';
    const res = await fetchWithTimeout(`${target}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'audio/wav' },
      body: JSON.stringify({ text: cleanText, text_lang: textLang, media_type: 'wav' }),
    }, 60000);
    if (!res.ok) throw new Error(t('Voiceger /tts 合成失敗 (HTTP {status})', { status: res.status }));
    return { audioBase64: Buffer.from(await res.arrayBuffer()).toString('base64'), mimeType: 'audio/wav' };
  }
  if (engine === 'coeiroink') {
    const sep = String(voiceId || '').lastIndexOf('::');
    if (sep === -1) throw new Error(t('COEIROINKの話者が選択されていません。話者一覧を更新してください。'));
    const res = await fetchWithTimeout(`${target}/v1/synthesis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'audio/wav' },
      body: JSON.stringify({
        speakerUuid: String(voiceId).slice(0, sep),
        styleId: Number(String(voiceId).slice(sep + 2)) || 0,
        text: cleanText,
        speedScale: 1.0, volumeScale: 1.0, pitchScale: 0.0, intonationScale: 1.0,
        prePhonemeLength: 0.1, postPhonemeLength: 0.1, outputSamplingRate: 24000, prosodyDetail: [],
      }),
    }, 60000);
    if (!res.ok) throw new Error(t('COEIROINK 合成失敗 (HTTP {status})', { status: res.status }));
    return { audioBase64: Buffer.from(await res.arrayBuffer()).toString('base64'), mimeType: 'audio/wav' };
  }
  if (engine === 'style-bert-vits2') {
    const parts = String(voiceId || '0::0::Neutral').split('::');
    // かな・漢字を含まない英文は EN で頼む。JP-Extra など英語に対応しないモデルは
    // エラーを返すので、そのときは今までどおり JP で読み直す
    const english = !/[\u3040-\u30ff\u3400-\u9fff]/.test(cleanText) && /[A-Za-z]{2,}/.test(cleanText);
    const sbv2 = (language) => fetchWithTimeout(`${target}/voice?${new URLSearchParams({
      text: cleanText,
      model_id: parts[0] || '0',
      speaker_id: parts[1] || '0',
      style: parts.slice(2).join('::') || 'Neutral',
      style_weight: '5.0',
      length: '1.0',
      language,
      auto_split: 'true',
    })}`, { method: 'POST', headers: { Accept: 'audio/wav' } }, 60000);
    let res = english ? await sbv2('EN') : null;
    if (!res || !res.ok) res = await sbv2('JP');
    if (!res.ok) throw new Error(t('Style-Bert-VITS2 合成失敗 (HTTP {status})', { status: res.status }));
    return { audioBase64: Buffer.from(await res.arrayBuffer()).toString('base64'), mimeType: 'audio/wav' };
  }
  if (engine === 'kokoro') {
    const v1 = /\/v1$/i.test(target) ? target : `${target}/v1`;
    const res = await fetchWithTimeout(`${v1}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'kokoro', input: cleanText, voice: voiceId || 'jf_alpha', response_format: 'wav' }),
    }, 60000);
    if (!res.ok) throw new Error(t('Kokoro TTS 合成失敗 (HTTP {status})', { status: res.status }));
    return { audioBase64: Buffer.from(await res.arrayBuffer()).toString('base64'), mimeType: 'audio/wav' };
  }
  if (engine === 'openai-tts') {
    if (!openaiApiKey) throw new Error(t('OpenAI APIキーが設定されていません。読み上げ設定で登録してください。'));
    const [model, voice] = String(voiceId || 'tts-1::nova').split('::');
    const res = await fetchWithTimeout(`${target}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiApiKey}` },
      body: JSON.stringify({ model: model || 'tts-1', voice: voice || 'nova', input: cleanText, response_format: 'mp3' }),
    }, 60000);
    if (!res.ok) throw new Error(t('OpenAI TTS 合成失敗 (HTTP {status})', { status: res.status }));
    return { audioBase64: Buffer.from(await res.arrayBuffer()).toString('base64'), mimeType: 'audio/mpeg' };
  }
  throw new Error(t('未対応のTTSエンジンです: {engine}', { engine }));
}

async function synthesize(options) {
  const result = await synthesizeInner(options);
  if (!result || !result.audioBase64) throw new Error(t('音声エンジンから空の音声が返されました。'));
  return result;
}

module.exports = { ENGINE_DEFAULT_URLS, getVoices, synthesize };
