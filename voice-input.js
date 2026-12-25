'use strict';
// 音声入力（入れっぱなし）：ローカル認識 sherpa-onnx + Silero VAD。
// エンジンは選択式で、既定は ReazonSpeech k2 v2（日本語専用・int8、軽くて速い）、
// 高精度は Whisper large-v3-turbo（int8、句読点あり、文ごとに数秒かかることがある）。
// この2つは無料・オフラインで、音声はPCの外へ出ない。
// 3つ目の Gemini Transcribe 1 はクラウド（有料・APIキー必須）で、区切った
// 区間の音声を Google の Gemini API へ送って文字にする（下の transcribeWithGemini）。
//
// 以前の方式が使えなかった理由（2026-12-15 確認）：
// - Chromium の音声認識（webkitSpeechRecognition）は Electron では
//   「network」エラーになり使えない（GoogleのサービスはChrome本体向け）。
// - Windows標準の音声認識（System.Speech）は日本語エンジンが無い環境では
//   起動できず、精度も低い。
//
// 構成：
// - マイク取得はメイン画面（renderer）が getUserMedia で行い、16kHz mono
//   Float32 PCM を IPC 経由でここへ送る（acceptAudio）。
// - 認識は子プロセス（voice-worker.js、ELECTRON_RUN_AS_NODE）で行い、
//   VADで文を切って確定文を返す。デコードでメインを止めない。
// - モデルは初回だけダウンロードして userData/voice-models に置く
//   （ReazonSpeech 約160MB／Whisper large-v3-turbo 約1GB）。配布物には
//   含めない。2回目以降はオフラインで動く。
const { spawn } = require('child_process');
const fs = require('fs');
const https = require('https');
const path = require('path');
const { t } = require('./renderer/i18n');

const MODEL_NAME = 'sherpa-onnx-zipformer-ja-reazonspeech-2024-08-01';
// 公式アーカイブ（.tar.bz2）は fp32 も含んで約713MBあるため、必要な
// ファイルだけを Hugging Face の同名モデルリポジトリから個別に取る（約170MB）。
const MODEL_BASE = 'https://huggingface.co/DeL-TaiseiOzaki/sherpa-onnx-zipformer-ja-reazonspeech-2024-08-01/resolve/main';
const VAD_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx';
// [保存名, ダウンロード元ファイル名]
const MODEL_FILES = [
  ['encoder-epoch-99-avg-1.int8.onnx', 'encoder-epoch-99-avg-1.int8.onnx'],
  ['decoder-epoch-99-avg-1.onnx', 'decoder-epoch-99-avg-1.onnx'],
  ['joiner-epoch-99-avg-1.onnx', 'joiner-epoch-99-avg-1.onnx'],
  ['tokens.txt', 'tokens.txt'],
];
// Whisper large-v3-turbo（多言語・int8）。公式の sherpa-onnx 向け変換
// （csukuangfj/sherpa-onnx-whisper-turbo）から必要なファイルだけ取る。
// whisper.cpp サイドカー案も検討したが、既存の sherpa-onnx ワーカー＋VAD を
// そのまま使えるこちらにした（別バイナリの同梱・管理が不要で壊れにくい）。
const ENGINES = {
  reazon: {
    label: 'ReazonSpeech',
    dir: MODEL_NAME,
    base: MODEL_BASE,
    files: MODEL_FILES,
    sizeLabel: '約160MB',
  },
  'whisper-turbo': {
    label: 'Whisper large-v3-turbo',
    dir: 'sherpa-onnx-whisper-turbo',
    base: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-turbo/resolve/main',
    files: [
      ['turbo-encoder.int8.onnx', 'turbo-encoder.int8.onnx'],
      ['turbo-decoder.int8.onnx', 'turbo-decoder.int8.onnx'],
      ['turbo-tokens.txt', 'turbo-tokens.txt'],
    ],
    sizeLabel: '約1GB',
  },
  // Kanaria v1.0（Parakeet Inc. 公開、日本語専用・int8、Apache-2.0）。
  // ReazonSpeech k2 v2 ベースで CPU でも高速（合計約290MB）。
  'kanaria-v1.0': {
    label: 'Kanaria v1.0',
    dir: 'kanaria-v1.0',
    base: 'https://huggingface.co/Parakeet-Inc/kanaria/resolve/v1.0/onnx/v1_0',
    files: [
      ['encoder.q8.onnx', 'encoder.q8.onnx'],
      ['decoder.onnx', 'decoder.onnx'],
      ['joiner.onnx', 'joiner.onnx'],
      ['tokens.txt', 'tokens.txt'],
    ],
    sizeLabel: '約290MB',
  },
  // Haas-ja-v1.5（日本語専用・int8、コミュニティによる sherpa-onnx 変換版）。
  // Apache-2.0。オフライン認識のみ・verbatim モード（句読点あり）。
  'haas-ja-v1.5': {
    label: 'Haas-ja-v1.5',
    dir: 'Haas-ja-v1.5-sherpa-onnx-int8',
    base: 'https://huggingface.co/sakurasui/Haas-ja-v1.5-sherpa-onnx-int8/resolve/main',
    files: [
      ['encoder.int8.onnx', 'encoder.int8.onnx'],
      ['decoder.onnx', 'decoder.onnx'],
      ['joiner.onnx', 'joiner.onnx'],
      ['tokens.txt', 'tokens.txt'],
    ],
    sizeLabel: '約870MB',
  },
  // クラウド（Google の Gemini API、有料・APIキー必須・音声は Google へ送られる）。
  // 区切り（VAD）はローカルで行い、話した区間の音声だけを送る。
  'gemini-transcribe': {
    label: 'Gemini Transcribe 1',
    dir: 'gemini-transcribe', // モデル不要（VADだけ使う）
    base: '',
    files: [],
    sizeLabel: '',
    cloud: true,
  },
  // muse.ai 自身のマイク（Meta の音声認識へ音声が送られる）。ここでは
  // 話し終わりの検知（VAD）だけ行い、マイクボタンの操作はメイン画面が行う。
  'muse-ai': {
    label: 'muse.ai',
    dir: 'muse-ai', // モデル不要（VADだけ使う）
    base: '',
    files: [],
    sizeLabel: '',
    cloud: true,
  },
};

// ---- Gemini Transcribe 1（2026-12 公開）----
// 確認済み（AI Studio の Gemini API ドキュメント）：モデル名 gemini-transcribe-1、
// POST /v1beta/interactions、ヘッダー x-goog-api-key、
// generation_config.transcription_config.language_codes（BCP-47、日本語は ja-JP）、
// mode は "smart"（句読点・整形あり）か verbatim（既定）、
// 応答の本文は steps[0].content[0].text（SDKでは output_text）。
// 未確認（推測）：音声をリクエストに直接入れる書き方。ドキュメントの REST 例は
// Files API の uri 渡しだけなので、まず Interactions に { type:'audio', data, mime_type }
// で送り、形が合わず 400 になったら generateContent の inline_data で送り直す。
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_MODEL = 'gemini-transcribe-1';
let geminiRoute = 'interactions'; // 通った方を覚える

function geminiText(json) {
  if (!json || typeof json !== 'object') return '';
  if (typeof json.output_text === 'string') return json.output_text;
  const parts = [];
  for (const step of json.steps || []) {
    for (const c of step.content || []) if (typeof c.text === 'string') parts.push(c.text);
  }
  for (const cand of json.candidates || []) {
    for (const part of (cand.content && cand.content.parts) || []) {
      if (!part.thought && typeof part.text === 'string') parts.push(part.text);
    }
  }
  return parts.join('');
}

async function geminiPost(url, apiKey, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

// lang は ja / en（BCP-47 の ja-JP / en-US にして渡す）
async function transcribeWithGemini(wavBase64, apiKey, lang = 'ja') {
  const languageCode = lang === 'en' ? 'en-US' : 'ja-JP';
  const viaInteractions = () => geminiPost(`${GEMINI_API}/interactions`, apiKey, {
    model: GEMINI_MODEL,
    input: [{ type: 'audio', data: wavBase64, mime_type: 'audio/wav' }],
    generation_config: { transcription_config: { language_codes: [languageCode], mode: 'smart' } },
  });
  const viaGenerateContent = () => geminiPost(
    `${GEMINI_API}/models/${GEMINI_MODEL}:generateContent`, apiKey, {
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'audio/wav', data: wavBase64 } }] }],
    });
  let r = geminiRoute === 'interactions' ? await viaInteractions() : await viaGenerateContent();
  if (r.status === 400 || r.status === 404) {
    // リクエストの形が合わない可能性。もう一方の書き方で送り直す
    const other = geminiRoute === 'interactions' ? viaGenerateContent : viaInteractions;
    const r2 = await other();
    if (r2.status === 200) geminiRoute = geminiRoute === 'interactions' ? 'generateContent' : 'interactions';
    r = r2.status === 200 ? r2 : r;
  }
  if (r.status !== 200) {
    const msg = r.json && r.json.error && r.json.error.message ? r.json.error.message : '';
    const err = new Error(`HTTP ${r.status}${msg ? ' ' + msg : ''}`);
    err.status = r.status;
    throw err;
  }
  return geminiText(r.json).trim();
}

// ---- Gemini による文字起こしテキスト補正（誤変換修正・句読点付与・フィラー除去） ----
// 音声ではなく短い確定テキストのみを送るため高速・低コスト。
// 失敗時や不自然な長文応答時は呼び出し側で元テキストへフォールバックする。
const GEMINI_CORRECT_MODELS = new Set(['gemini-2.5-flash-lite', 'gemini-2.5-flash']);
const DEFAULT_CORRECT_MODEL = 'gemini-2.5-flash-lite';

async function correctTextWithGemini(rawText, apiKey, { model, hints, lang } = {}) {
  const input = String(rawText || '').trim();
  if (!input) return { ok: true, text: '' };
  if (!apiKey) return { ok: false, error: 'no-key', text: input };
  const targetModel = GEMINI_CORRECT_MODELS.has(model) ? model : DEFAULT_CORRECT_MODEL;
  const cleanHints = String(hints || '').trim().slice(0, 500);
  // 英語用の指示は、英語を選んでいて文にかな・漢字が無いときだけ使う
  // （日本語専用の ReazonSpeech の文に英語の指示を渡すと、英訳されかねない）
  const english = lang === 'en' && !/[\u3040-\u30ff\u3400-\u9fff]/.test(input);
  const instruction = (english ? [
    'You are a proofreader that fixes errors in English speech recognition output.',
    'Follow these rules strictly and output only the corrected text.',
    '- Fix misrecognized words, homophones and technical terms to fit the context.',
    '- Add appropriate punctuation and capitalization.',
    '- Remove filler words such as "um", "uh" and "you know".',
    '- Do not change the speaker\'s meaning. Do not answer questions, explain, add a preface or wrap the text in quotes.',
    cleanHints ? `- Hints for frequently used words and proper nouns (prefer these): ${cleanHints}` : '',
  ] : [
    'あなたは日本語の音声認識結果の誤変換を補正する校正器です。',
    '以下のルールを厳守し、補正後のテキストのみを出力してください。',
    '- 誤変換・同音異義語・英単語や技術用語のカタカナ化を文脈に合わせて自然に修正する。',
    '- 句読点（、。）を適切に補う。',
    '- 「えーと」「あのー」などの不要なフィラーは取り除く。',
    '- 話者の意図や意味を変えない。質問に回答したり、説明・前置き・引用符を付けたりしない。',
    cleanHints ? `- よく使う単語・固有名詞のヒント（優先して使う）：${cleanHints}` : '',
  ]).filter(Boolean).join('\n');

  const postCorrect = async (includeThinkingConfig) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const generationConfig = {
      temperature: 0.1,
      maxOutputTokens: Math.max(256, Math.min(2048, input.length * 4)),
    };
    if (includeThinkingConfig) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    try {
      const res = await fetch(`${GEMINI_API}/models/${targetModel}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: instruction }] },
          contents: [{ role: 'user', parts: [{ text: input }] }],
          generationConfig,
        }),
        signal: controller.signal,
      });
      let json = null;
      try { json = await res.json(); } catch { json = null; }
      return { ok: res.ok, status: res.status, json };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let r = await postCorrect(true);
    // thinkingConfig を受け付けないモデルだった場合だけ外して1回だけ送り直す
    if (!r.ok && r.status === 400 && /thinking/i.test(String(r.json && r.json.error && r.json.error.message || ''))) {
      r = await postCorrect(false);
    }
    if (!r.ok) {
      const msg = r.json && r.json.error && r.json.error.message ? r.json.error.message : '';
      const errCode = r.status === 401 || r.status === 403 || /api key/i.test(msg)
        ? 'bad-key' : r.status === 429 ? 'quota' : 'cloud';
      return { ok: false, error: errCode, message: `HTTP ${r.status}${msg ? ' ' + msg : ''}`, text: input };
    }
    const corrected = geminiText(r.json).trim();
    // 空応答や、会話として返答してしまったような異常に長い出力は安全のため破棄して原文を使う
    if (!corrected || corrected.length > Math.max(80, input.length * 3)) {
      return { ok: false, error: 'invalid-output', text: input };
    }
    return { ok: true, text: corrected };
  } catch (err) {
    return { ok: false, error: 'network', message: String(err && err.message || err).slice(0, 120), text: input };
  }
}
const DEFAULT_ENGINE = 'reazon';

function download(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const request = (target, redirects) => {
      // 例外は reject にする（メインプロセスで投げるとエラーのダイアログで止まる）
      let req;
      try {
        req = https.get(target, { headers: { 'User-Agent': 'MuseDisplay' } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          if (redirects >= 5) { reject(new Error(t('リダイレクトが多すぎます'))); return; }
          // 転送先は相対パスのこともある（Hugging Face 等）。元の URL を基準に直す
          let next;
          try { next = new URL(res.headers.location, target).toString(); } catch (err) { reject(err); return; }
          request(next, redirects + 1);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const total = Number(res.headers['content-length'] || 0);
        let received = 0;
        let lastPct = -1;
        const tmp = dest + '.part';
        const out = fs.createWriteStream(tmp);
        res.on('data', (chunk) => {
          received += chunk.length;
          if (total && onProgress) {
            const pct = Math.floor((received / total) * 100);
            if (pct !== lastPct) { lastPct = pct; onProgress(pct); }
          }
        });
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => {
            try { fs.renameSync(tmp, dest); resolve(); } catch (err) { reject(err); }
          });
        });
        out.on('error', reject);
        res.on('error', reject);
        });
        req.on('error', reject);
      } catch (err) {
        reject(err);
      }
    };
    request(url, 0);
  });
}

// send(event) でメイン画面へ送る。setOn/setPaused/acceptAudio/stop を返す。
// getGeminiKey() は Gemini APIキー（未設定なら空文字）を返す。
function createVoiceInput(send, userDataDir, getGeminiKey = () => '') {
  const modelsRoot = path.join(userDataDir, 'voice-models');
  const vadPath = path.join(modelsRoot, 'silero_vad.onnx');

  let engine = DEFAULT_ENGINE;
  let language = 'ja'; // 認識する言語（ja / en）
  let generation = 0; // エンジン切替で増やし、古い起動処理を無効化する
  let proc = null;
  let wantOn = false;
  let paused = false;
  let preparing = null;
  let restartTimer = null;
  let restartDelay = 1000;

  function engineConfig() { return ENGINES[engine] || ENGINES[DEFAULT_ENGINE]; }
  function modelDir() { return path.join(modelsRoot, engineConfig().dir); }

  // Gemini の結果は届いた順に出す（区間ごとの通信は直列にする）
  let cloudChain = Promise.resolve();
  function transcribeSegment(ev, gen) {
    cloudChain = cloudChain.then(async () => {
      if (gen !== generation || !wantOn) return;
      const apiKey = getGeminiKey();
      if (!apiKey) {
        send({ type: 'error', error: 'no-key', message: t('Gemini APIキーが設定されていません') });
        return;
      }
      try {
        const text = await transcribeWithGemini(String(ev.wav || ''), apiKey, language);
        if (gen !== generation || !wantOn) return;
        if (text) send({ type: 'final', text });
      } catch (err) {
        const status = err && err.status;
        send({
          type: 'error',
          // キーが無効な場合、Gemini API は 400（API key not valid）を返すこともある
          error: status === 401 || status === 403 || /api key/i.test(String(err && err.message))
            ? 'bad-key' : status === 429 ? 'quota' : 'cloud',
          message: String(err && err.message || err).slice(0, 200),
        });
      }
    });
  }

  function modelFileExists(file) {
    if (fs.existsSync(path.join(modelDir(), file))) return true;
    // joiner は int8 版が置いてあればそれでよい（ワーカー側で選ぶ）
    if (file === 'joiner-epoch-99-avg-1.onnx') {
      return fs.existsSync(path.join(modelDir(), 'joiner-epoch-99-avg-1.int8.onnx'));
    }
    return false;
  }

  function modelsReady() {
    return fs.existsSync(vadPath)
      && engineConfig().files.every(([f]) => modelFileExists(f));
  }

  async function ensureModels() {
    if (modelsReady()) return;
    fs.mkdirSync(modelsRoot, { recursive: true });
    if (!fs.existsSync(vadPath)) {
      send({ type: 'status', text: t('音声認識モデルをダウンロードしています（VAD）') });
      await download(VAD_URL, vadPath);
    }
    const cfg = engineConfig();
    fs.mkdirSync(modelDir(), { recursive: true });
    for (const [file, remote] of cfg.files) {
      const dest = path.join(modelDir(), file);
      if (modelFileExists(file)) continue;
      const label = t('{name}モデルをダウンロードしています（{size}、初回だけ）', { name: cfg.label, size: t(cfg.sizeLabel) });
      send({ type: 'status', text: `${label} ${file} 0%` });
      await download(`${cfg.base}/${remote}`, dest, (pct) => {
        send({ type: 'status', text: `${label} ${file} ${pct}%` });
      });
    }
    if (!modelsReady()) throw new Error(t('モデルファイルが揃いませんでした'));
  }

  function workerScriptPath() {
    // パッケージ時は asar の外（app.asar.unpacked）の実ファイルを実行する
    const here = __dirname;
    const unpacked = here.replace(/app\.asar(?=$|[\\/])/, 'app.asar.unpacked');
    const candidate = path.join(unpacked, 'voice-worker.js');
    return fs.existsSync(candidate) ? candidate : path.join(here, 'voice-worker.js');
  }

  function writeControl(line) {
    if (proc && proc.stdio[3] && proc.stdio[3].writable) {
      try { proc.stdio[3].write(line + '\n'); } catch { /* 終了間際なら無視 */ }
    }
  }

  function scheduleRestart() {
    if (!wantOn || restartTimer) return;
    send({ type: 'restarting', delayMs: restartDelay });
    restartTimer = setTimeout(() => {
      restartTimer = null;
      start();
    }, restartDelay);
    restartDelay = Math.min(30000, restartDelay * 2);
  }

  async function start() {
    if (!wantOn || proc || preparing) return;
    const gen = generation;
    const startEngine = engine;
    const startLang = language;
    preparing = (async () => {
      try {
        await ensureModels();
      } catch (err) {
        send({ type: 'error', error: 'model', message: String(err && err.message || err) });
        scheduleRestart();
        return;
      }
      if (!wantOn || proc || gen !== generation) return;
      const startedAt = Date.now();
      let child;
      try {
        child = spawn(process.execPath, [workerScriptPath(), startEngine, modelDir(), vadPath, startLang], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        });
      } catch (err) {
        send({ type: 'error', error: 'spawn', message: String(err && err.message || err) });
        scheduleRestart();
        return;
      }
      proc = child;
      let buf = '';
      let stderrTail = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('{')) continue;
          let ev;
          try { ev = JSON.parse(line); } catch { continue; }
          if (ev.type === 'ready' && paused) writeControl('pause');
          if (ev.type === 'segment') { transcribeSegment(ev, gen); continue; }
          send(ev);
          if (ev.type === 'ready') noticeUnsupportedLanguage();
        }
      });
      child.stdin.on('error', () => {});
      if (child.stdio[3]) child.stdio[3].on('error', () => {});
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => { stderrTail = (stderrTail + chunk).slice(-500); });
      child.on('error', (err) => {
        send({ type: 'error', error: 'spawn', message: String(err && err.message || err) });
      });
      child.on('exit', (code) => {
        if (proc !== child) return;
        proc = null;
        if (!wantOn) return;
        if (Date.now() - startedAt > 30000) restartDelay = 1000;
        send({ type: 'error', error: 'exited', message: `code=${code} ${stderrTail.trim()}`.trim() });
        scheduleRestart();
      });
    })();
    try { await preparing; } finally {
      preparing = null;
      // ダウンロード中にエンジンが切り替わっていたら、新しい方で起動し直す
      if (wantOn && !proc && !restartTimer && gen !== generation) start();
    }
  }

  // 英語を選んでいるのに日本語専用のエンジン（ReazonSpeech / Kanaria v1.0 / Haas-ja-v1.5）を使っているときに知らせる。
  // ready の直後に出す（先に出すと ready の「聞き取り中」で上書きされる）
  function noticeUnsupportedLanguage() {
    if (language === 'en' && (engine === 'reazon' || engine === 'kanaria-v1.0' || engine === 'haas-ja-v1.5')) {
      send({ type: 'notice', text: t('{name} は日本語専用です。英語で話すときは Whisper か Gemini を選んでください', { name: engineConfig().label }) });
    }
  }

  function stopProcess() {
    clearTimeout(restartTimer);
    restartTimer = null;
    const child = proc;
    proc = null;
    if (child) {
      try { child.stdin.end(); } catch { /* 無視 */ }
      setTimeout(() => { try { child.kill(); } catch { /* 無視 */ } }, 1500);
    }
  }

  return {
    // エンジン切替。オンの最中なら止めて新しいエンジンで起動し直す
    // （モデルの初回ダウンロードが要る場合は進捗が status で出る）。
    setEngine(next) {
      if (!ENGINES[next] || next === engine) return;
      engine = next;
      generation += 1;
      restartDelay = 1000;
      stopProcess();
      if (wantOn) start();
    },
    // nextLang（ja / en）が変わったとき、Whisper はワーカーの起動時に言語を
    // 決めるので起動し直す。Gemini は送るたびに言語を渡すので起動し直さない
    setOn(on, nextEngine, nextLang) {
      const langChanged = (nextLang === 'en' || nextLang === 'ja') && nextLang !== language;
      if (langChanged) language = nextLang;
      if (ENGINES[nextEngine] && nextEngine !== engine) {
        engine = nextEngine;
        generation += 1;
        stopProcess();
      } else if (langChanged && engine === 'whisper-turbo') {
        generation += 1;
        stopProcess();
      }
      wantOn = Boolean(on);
      paused = false;
      if (wantOn) {
        restartDelay = 1000;
        if (proc) {
          writeControl('resume');
          send({ type: 'ready' });
          noticeUnsupportedLanguage();
        } else {
          start();
        }
      } else {
        stopProcess();
      }
    },
    setPaused(value) {
      paused = Boolean(value);
      writeControl(paused ? 'pause' : 'resume');
    },
    // renderer から届く 16kHz mono Float32 PCM をワーカーへ流す
    acceptAudio(buffer) {
      if (!wantOn || paused || !proc || !proc.stdin.writable) return;
      try { proc.stdin.write(buffer); } catch { /* 終了間際なら無視 */ }
    },
    stop() {
      wantOn = false;
      stopProcess();
    },
  };
}

module.exports = { createVoiceInput, correctTextWithGemini };
