'use strict';
// 構文チェック：
// 1. 全JSファイルを node --check で確認する
// 2. renderer/*.js の中で WebView に差し込むスクリプト（長いテンプレート文字列）を
//    取り出し、実行時と同じ形に組み立ててから構文を確認する。
//    node --check は外側のファイルしか見ないため、差し込みスクリプト内の
//    構文エラーはこれで見つける。
// 3. main.js でウィンドウを前に出す処理に「// focus-ok: 理由」が付いているか確認する。
//    自動の処理がフォーカスを奪うと、設定画面のプルダウンや文字入力が途切れるため。
// 使い方: npm run check

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const rendererDir = path.join(root, 'renderer');
const jsFiles = [
  'main.js',
  'accounts.js',
  'preload.js',
  'tts.js',
  'voice-input.js',
  'voice-worker.js',
  ...fs.readdirSync(rendererDir).filter((f) => f.endsWith('.js')).map((f) => path.join('renderer', f)),
  path.join('scripts', 'check.js'),
];

let failed = 0;

for (const file of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
  if (r.status !== 0) {
    failed += 1;
    console.error(`NG  ${file}\n${r.stderr}`);
  } else {
    console.log(`OK  ${file}`);
  }
}

// テンプレート文字列を、${...} の入れ子も考慮して取り出す
function extractTemplates(source) {
  const templates = [];
  let i = 0;
  let inString = null; // ' か " の中
  let inLineComment = false;
  let inBlockComment = false;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (inLineComment) { if (c === '\n') inLineComment = false; i += 1; continue; }
    if (inBlockComment) { if (c === '*' && next === '/') { inBlockComment = false; i += 2; } else i += 1; continue; }
    if (inString) {
      if (c === '\\') { i += 2; continue; }
      if (c === inString) inString = null;
      i += 1;
      continue;
    }
    if (c === '/' && next === '/') { inLineComment = true; i += 2; continue; }
    if (c === '/' && next === '*') { inBlockComment = true; i += 2; continue; }
    if (c === '/') {
      // 正規表現リテラル（直前が演算子・括弧など）は中身を読み飛ばす。
      // 中のバッククォートをテンプレート文字列と誤認しないため。
      const prev = source.slice(0, i).replace(/\s+$/, '').slice(-1);
      if (!prev || '(,=:[!&|?{};+-*%<>~^'.includes(prev)) {
        let k = i + 1;
        let inClass = false;
        while (k < source.length && source[k] !== '\n') {
          const d = source[k];
          if (d === '\\') { k += 2; continue; }
          if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) break;
          k += 1;
        }
        i = k + 1;
        continue;
      }
    }
    if (c === '\'' || c === '"') { inString = c; i += 1; continue; }
    if (c === '`') {
      const start = i + 1;
      let j = start;
      const parts = [];
      let textStart = start;
      while (j < source.length) {
        const d = source[j];
        if (d === '\\') { j += 2; continue; }
        if (d === '`') break;
        if (d === '$' && source[j + 1] === '{') {
          parts.push({ text: source.slice(textStart, j) });
          let depth = 1;
          let k = j + 2;
          while (k < source.length && depth > 0) {
            if (source[k] === '{') depth += 1;
            else if (source[k] === '}') depth -= 1;
            k += 1;
          }
          parts.push({ expr: source.slice(j + 2, k - 1).trim() });
          j = k;
          textStart = k;
          continue;
        }
        j += 1;
      }
      parts.push({ text: source.slice(textStart, j) });
      const before = source.slice(Math.max(0, i - 80), i);
      const name = (/const\s+([A-Z_]+)\s*=\s*(?:\([^)]*\)\s*=>\s*)?$/.exec(before) || [])[1] || null;
      // 差し込みスクリプトは「const XXX_SCRIPT = `...`」か「return `...`」の形で書く。
      // それ以外（正規表現の中のバッククォート等）は対象にしない。
      const injected = Boolean(name && name.endsWith('_SCRIPT')) || /return\s*$/.test(before);
      templates.push({ name, parts, injected, line: source.slice(0, i).split('\n').length });
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return templates;
}

for (const file of fs.readdirSync(rendererDir).filter((f) => f.endsWith('.js'))) {
  const source = fs.readFileSync(path.join(rendererDir, file), 'utf8');
  const templates = extractTemplates(source);
  // 他の差し込みスクリプトを ${NAME} で埋め込む場合は、その中身をそのまま入れる
  const named = new Map(templates.filter((t) => t.name).map((t) => [t.name, t]));
  const rawOf = (t, seen = new Set()) => t.parts.map((p) => {
    if (p.text !== undefined) return p.text;
    const ref = named.get(p.expr);
    if (ref && !seen.has(p.expr)) return rawOf(ref, new Set([...seen, p.expr]));
    return 'true'; // 値の差し込み（文字列・真偽値など）は仮の値で置き換える
  }).join('');
  for (const t of templates) {
    if (!t.injected) continue;
    const raw = rawOf(t);
    if (raw.length < 200 || !/document|=>|querySelector/.test(raw)) continue; // 差し込みスクリプト以外
    const label = `${path.join('renderer', file)}:${t.line}${t.name ? ' ' + t.name : ''}`;
    try {
      // 実行時の文字列（エスケープ解釈後）に組み立ててから構文を確認する
      // eslint-disable-next-line no-new-func
      const cooked = new Function('return `' + raw + '`;')();
      // eslint-disable-next-line no-new-func
      new Function(cooked);
      // 表示言語の t()（renderer/i18n.js）は WebView の中には無い。差し込みスクリプトで
      // 使うと実行時に ReferenceError になるので、ここで見つける
      if (/(^|[^\w.$])t\(\s*['"\x60]/.test(cooked) || /window\.i18n/.test(cooked)) {
        throw new Error('差し込みスクリプトの中で t() / window.i18n は使えません（WebView には無い）');
      }
      console.log(`OK  ${label}（差し込みスクリプト）`);
    } catch (err) {
      failed += 1;
      console.error(`NG  ${label}（差し込みスクリプト）: ${err.message}`);
    }
  }
}

// ウィンドウを前に出す呼び出しは、ユーザーの操作から呼ばれるものだけにする
const focusCall = /\.focus\(\)|\b(?:\w*[wW]in|\w*Window|owner|w)\.show\(\)|(?<!function )\bfocusWindow\(\)/;
let focusNg = 0;
fs.readFileSync(path.join(root, 'main.js'), 'utf8').split(/\r?\n/).forEach((line, i) => {
  if (/^\s*\/\//.test(line) || !focusCall.test(line) || /\/\/ focus-ok: \S/.test(line)) return;
  focusNg += 1;
  console.error(`NG  main.js:${i + 1} ウィンドウを前に出す処理です。ユーザーの操作から呼ばれるなら行末に「// focus-ok: 理由」を付け、自動の処理なら showInactive() などフォーカスを奪わない形にしてください\n    ${line.trim()}`);
});
if (focusNg) failed += focusNg;
else console.log('OK  main.js（フォーカスを移す処理）');

if (failed) {
  console.error(`\n${failed} 件の問題があります。`);
  process.exit(1);
}
console.log('\nすべてOKです。');
