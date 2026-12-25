'use strict';
// 音声入力ワーカー：sherpa-onnx + Silero VAD。エンジンは引数で選ぶ
// （reazon = ReazonSpeech 日本語専用／kanaria-v1.0 = Kanaria v1.0 日本語専用／
//   whisper-turbo = Whisper large-v3-turbo／
//   haas-ja-v1.5 = Haas-ja-v1.5 日本語専用・nemo_transducer・featureDim 128／
//   gemini-transcribe = 区切りだけ行い、音声を {type:'segment',wav} で返す。
//   認識はメインプロセス（voice-input.js）が Gemini API で行う／
//   muse-ai = 区切りだけ行い、話し終わりを {type:'utterance'} で知らせる。
//   認識は muse.ai 自身のマイク（メイン画面が操作する）が行う）。
// メインプロセス（voice-input.js）から子プロセスとして起動される。
//   引数  : engine modelDir vadModel lang（lang は ja / en。Whisper の認識言語）
//   stdin : 16kHz mono Float32 PCM（バイナリ、入れっぱなしで流れ続ける）
//   fd 3  : 制御コマンド（1行1つ）pause / resume / flush
//   stdout: 1行1JSON {type:'ready'} / {type:'hypothesis',text} /
//           {type:'final',text} / {type:'segment',wav,seconds} /
//           {type:'utterance',seconds} /
//           {type:'error',error,message}
// reazon / kanaria-v1.0 / whisper-turbo / haas-ja-v1.5 の認識は完全にローカル（オフライン）。モデルは userData 配下。
const fs = require('fs');
const path = require('path');

const engine = ['kanaria-v1.0', 'whisper-turbo', 'haas-ja-v1.5', 'gemini-transcribe', 'muse-ai'].includes(process.argv[2])
  ? process.argv[2] : 'reazon';
const cloud = engine === 'gemini-transcribe' || engine === 'muse-ai';
const modelDir = process.argv[3];
const vadModel = process.argv[4];
// 認識する言語（ja / en）。Whisper にだけ効く（ReazonSpeech は日本語専用）
const lang = process.argv[5] === 'en' ? 'en' : 'ja';

function send(obj) {
  try { process.stdout.write(JSON.stringify(obj) + '\n'); } catch { /* 終了間際 */ }
}

let sherpa;
try {
  sherpa = require('sherpa-onnx-node');
} catch (err) {
  send({ type: 'error', error: 'load', message: String(err && err.message || err) });
  process.exit(5);
}

let recognizer;
let vad;
try {
  const modelConfig = engine === 'whisper-turbo'
    ? {
      whisper: {
        encoder: path.join(modelDir, 'turbo-encoder.int8.onnx'),
        decoder: path.join(modelDir, 'turbo-decoder.int8.onnx'),
        language: lang,
        task: 'transcribe',
        tailPaddings: -1,
      },
      tokens: path.join(modelDir, 'turbo-tokens.txt'),
      numThreads: 4,
      provider: 'cpu',
      modelType: 'whisper',
    }
    : engine === 'haas-ja-v1.5'
      ? {
        transducer: {
          encoder: path.join(modelDir, 'encoder.int8.onnx'),
          decoder: path.join(modelDir, 'decoder.onnx'),
          joiner: path.join(modelDir, 'joiner.onnx'),
        },
        tokens: path.join(modelDir, 'tokens.txt'),
        numThreads: 4,
        provider: 'cpu',
        modelType: 'nemo_transducer',
      }
      : engine === 'kanaria-v1.0'
        ? {
          transducer: {
            encoder: path.join(modelDir, 'encoder.q8.onnx'),
            decoder: path.join(modelDir, 'decoder.onnx'),
            joiner: path.join(modelDir, 'joiner.onnx'),
          },
          tokens: path.join(modelDir, 'tokens.txt'),
          numThreads: 4,
          provider: 'cpu',
          modelType: 'transducer',
        }
        : {
        transducer: {
          encoder: path.join(modelDir, 'encoder-epoch-99-avg-1.int8.onnx'),
          decoder: path.join(modelDir, 'decoder-epoch-99-avg-1.onnx'),
          joiner: fs.existsSync(path.join(modelDir, 'joiner-epoch-99-avg-1.int8.onnx'))
            ? path.join(modelDir, 'joiner-epoch-99-avg-1.int8.onnx')
            : path.join(modelDir, 'joiner-epoch-99-avg-1.onnx'),
        },
        tokens: path.join(modelDir, 'tokens.txt'),
        numThreads: 2,
        provider: 'cpu',
        modelType: 'transducer',
      };
  if (!cloud) recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: engine === 'haas-ja-v1.5' ? 128 : 80 },
    modelConfig,
    decodingMethod: 'greedy_search',
    maxActivePaths: 4,
  });
  vad = new sherpa.Vad({
    sileroVad: {
      model: vadModel,
      // 0.5秒の無音で切ると、息継ぎや「えーと」の間で1〜2文字ずつに
      // 細切れになり、前後のつながりが無いため認識精度が大きく落ちた
      // （2026-12-15、診断ログで確定文が1〜8文字だったのを確認）。
      // 声の判定は標準値（0.5）にし、文の終わりとみなす無音を延ばす。
      // ReazonSpeech は間を含む長い区間を渡すと前半を落とす（同日、2文の
      // 合成音声で確認）ため、Whisper より短めにする。
      threshold: 0.5,
      minSpeechDuration: 0.35,
      minSilenceDuration: engine === 'reazon' || engine === 'kanaria-v1.0' ? 0.7 : 1.0,
      windowSize: 512,
      maxSpeechDuration: 30,
    },
    tenVad: { model: '', threshold: 0.5, minSpeechDuration: 0.25, minSilenceDuration: 0.5, windowSize: 256 },
    sampleRate: 16000,
    debug: false,
    numThreads: 1,
    provider: 'cpu',
  }, 60);
} catch (err) {
  send({ type: 'error', error: 'init', message: String(err && err.message || err) });
  process.exit(3);
}

const WINDOW = 512;
// 区切った区間の前後に足す余白（話し始め・語尾の弱い音が削られるのを防ぐ）。
// VADへ渡した音を直近 HISTORY_LEN だけ覚えておき、区間の開始位置
// （segment.start：VADをリセットしてから渡したサンプル数で数えた位置）から切り出す。
const PAD_BEFORE = Math.round(0.3 * 16000);
const PAD_AFTER = Math.round(0.3 * 16000);
const HISTORY_LEN = 16000 * 40; // maxSpeechDuration（30秒）＋余白より長く
const history = new Float32Array(HISTORY_LEN);
let fedTotal = 0; // VADをリセットしてから渡したサンプル数
function rememberWindow(win) {
  for (let i = 0; i < win.length; i += 1) history[(fedTotal + i) % HISTORY_LEN] = win[i];
  fedTotal += win.length;
}
function resetHistory() {
  fedTotal = 0;
}
function withPadding(segment) {
  const start = Number(segment.start);
  if (!Number.isFinite(start) || start < 0) return segment.samples;
  const end = start + segment.samples.length;
  const from = Math.max(0, start - PAD_BEFORE, fedTotal - HISTORY_LEN);
  const to = Math.min(fedTotal, end + PAD_AFTER);
  if (from >= start && to <= end) return segment.samples;
  const out = new Float32Array(to - from);
  for (let i = 0; i < out.length; i += 1) out[i] = history[(from + i) % HISTORY_LEN];
  return out;
}
let pending = new Float32Array(0);
let paused = false;
let wasDetected = false;
let lastFinalText = '';
let lastFinalAt = 0;

// 16kHz mono Float32 → 16bit PCM の WAV（base64）。クラウド認識へ渡す用
function toWavBase64(samples) {
  const dataLen = samples.length * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataLen, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(16000, 24); buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf.toString('base64');
}

function decodeSegment(samples) {
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  recognizer.decode(stream);
  const result = recognizer.getResult(stream);
  return String(result && result.text || '').trim();
}

function drainSegments() {
  while (!vad.isEmpty()) {
    let segment;
    try {
      // Electron（ELECTRON_RUN_AS_NODE）では外部バッファが禁止されており、
      // 既定の vad.front() は "External buffers are not allowed" で落ちる。
      // false を渡してコピーで受け取る（2026-12-15 実機で確認）。
      segment = vad.front(false);
    } catch (err) {
      send({ type: 'error', error: 'decode', message: String(err && err.message || err) });
      try { vad.pop(); } catch { /* 無視 */ }
      continue;
    }
    vad.pop();
    if (paused) continue;
    try {
      const seconds = segment.samples.length / 16000;
      // 音量が極端に小さい区間は、雑音・スピーカーの残響を拾っただけの
      // 可能性が高い。Whisper はそういう区間から返事っぽい定型文を
      // 幻聴するので、デコード前に捨てる（通常の発話のRMSは0.01以上）。
      let sumSq = 0;
      for (let i = 0; i < segment.samples.length; i += 1) {
        sumSq += segment.samples[i] * segment.samples[i];
      }
      const rms = Math.sqrt(sumSq / Math.max(1, segment.samples.length));
      if (rms < 0.004) {
        send({ type: 'dropped', reason: 'low-energy', seconds: Math.round(seconds * 10) / 10, rms: Math.round(rms * 10000) / 10000 });
        continue;
      }
      // 音量・長さの判定は区間そのもので行い、認識には余白付きの音を渡す
      if (engine === 'muse-ai') {
        send({ type: 'utterance', seconds: Math.round(seconds * 10) / 10 });
        continue;
      }
      if (cloud) {
        send({ type: 'segment', wav: toWavBase64(withPadding(segment)), seconds: Math.round(seconds * 10) / 10 });
        continue;
      }
      const text = decodeSegment(withPadding(segment));
      if (!text) continue;
      // Whisper は短い／小さい雑音区間で返事っぽい定型文を幻聴する
      const stockPhrase = /^(ご視聴ありがとうございました|ご清聴ありがとうございました|ご覧いただきありがとうございました|ありがとうございました|お疲れ様でした|よろしくお願い(いた)?します|はい[、,]?承知(いた)?しました|承知(いた)?しました|かしこまりました|チャンネル登録.*|次回もお楽しみに|それではまた.*|またお会いしましょう)[。！!]?$/.test(text);
      // 英語でも同じ種類の定型文を幻聴する（"Thank you for watching." など）
      const stockPhraseEn = /^(thank you( (so|very) much)?( for watching| for listening)?|thanks for watching|please subscribe.*|see you (next time|in the next video)|bye[- ]?bye|you)[.!]?$/i.test(text);
      const hallucination = engine === 'whisper-turbo' && (lang === 'en' ? stockPhraseEn : stockPhrase)
        && (seconds < 3.5 || rms < 0.02);
      // 区間の長さに対して文字数が多すぎる文は、音声に無い文を
      // 生成している（通常の日本語発話は1秒に5〜8文字程度）
      // 英語はアルファベットで数えるので1秒に12〜18文字程度になる。上限を広げる
      const denseLimit = lang === 'en' ? 30 : 14;
      const tooDense = text.length >= 8 && text.length / Math.max(seconds, 0.1) > denseLimit;
      // 同じ文が短時間に繰り返し出るのは残響・幻聴の繰り返し
      const now = Date.now();
      const duplicate = text === lastFinalText && now - lastFinalAt < 3000;
      if (hallucination || tooDense || duplicate) {
        send({
          type: 'dropped',
          reason: hallucination ? 'stock-phrase' : tooDense ? 'too-dense' : 'duplicate',
          len: text.length,
          seconds: Math.round(seconds * 10) / 10,
          rms: Math.round(rms * 10000) / 10000,
        });
        continue;
      }
      lastFinalText = text;
      lastFinalAt = now;
      send({ type: 'final', text });
    } catch (err) {
      send({ type: 'error', error: 'decode', message: String(err && err.message || err) });
    }
  }
}

function feed(samples) {
  if (paused) return;
  const merged = new Float32Array(pending.length + samples.length);
  merged.set(pending);
  merged.set(samples, pending.length);
  let offset = 0;
  while (merged.length - offset >= WINDOW) {
    const win = merged.subarray(offset, offset + WINDOW);
    rememberWindow(win);
    vad.acceptWaveform(win);
    offset += WINDOW;
    const detected = vad.isDetected();
    if (detected && !wasDetected) send({ type: 'hypothesis', text: '…' });
    wasDetected = detected;
    drainSegments();
  }
  pending = merged.slice(offset);
}

let leftover = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  const buf = Buffer.concat([leftover, chunk]);
  const usable = buf.length - (buf.length % 4);
  leftover = buf.subarray(usable);
  if (!usable) return;
  // Buffer の裏側がずれている場合があるのでコピーして Float32 化する
  const copy = Buffer.from(buf.subarray(0, usable));
  feed(new Float32Array(copy.buffer, copy.byteOffset, usable / 4));
});
process.stdin.on('end', () => process.exit(0));

// 制御コマンド（fd 3）
try {
  const control = fs.createReadStream(null, { fd: 3 });
  let controlBuf = '';
  control.setEncoding('utf8');
  control.on('data', (chunk) => {
    controlBuf += chunk;
    let nl;
    while ((nl = controlBuf.indexOf('\n')) >= 0) {
      const line = controlBuf.slice(0, nl).trim();
      controlBuf = controlBuf.slice(nl + 1);
      if (line === 'pause') {
        paused = true;
        pending = new Float32Array(0);
        wasDetected = false;
        try { vad.reset(); } catch { /* 無視 */ }
        resetHistory();
      } else if (line === 'resume') {
        paused = false;
        pending = new Float32Array(0);
        wasDetected = false;
        try { vad.reset(); } catch { /* 無視 */ }
        resetHistory();
      } else if (line === 'flush') {
        try { vad.flush(); } catch { /* 無視 */ }
        drainSegments();
      }
    }
  });
  control.on('error', () => {});
} catch { /* fd 3 が無ければ制御なしで動く */ }

send({ type: 'ready', engine, lang });
