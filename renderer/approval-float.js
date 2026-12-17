'use strict';
// 表示言語（renderer/i18n.js）。日本語の文言をそのまま渡すと、英語のときは訳を返す
const t = (ja, vars) => window.i18n.t(ja, vars);
// 承認ピルウィンドウ（チャット入力欄上、「メッセージ○件」と同じピル形式）。
// ピルの中でそのまま許可／拒否のクリックとPIN入力ができる。
// 実際の操作は承認コンソール（/approval）埋め込みのボタン／入力欄に対して
// 行うので、agent token は使わない（承認コンソールは Authorization を
// 拒否する設計で、ペアリング済みセッションのクッキーだけを使う）。
// ⤢で承認コンソール全体（詳細）も開ける。承認待ちが無くなったら自動で
// 閉じる。複数残っている間は閉じず、ピルの件数が減っていく。
// 手動で開いた場合は、ボタン操作なしに勝手に閉じない。

const approvalWebview = document.getElementById('approval');
const approvalFallback = document.getElementById('approval-fallback');
const expandBtn = document.getElementById('btn-expand');
const pillLabel = document.getElementById('pill-label');
const pillSummary = document.getElementById('pill-summary');
const pillPin = document.getElementById('pill-pin');
const pillPinSubmit = document.getElementById('pill-pin-submit');
const pillAllow = document.getElementById('pill-allow');
const pillDeny = document.getElementById('pill-deny');

// collapsed = ピル表示（既定）。詳細表示との切替はメインプロセス側の
// ウィンドウサイズと合わせる。
function setCollapsed(collapsed) {
  document.body.classList.toggle('collapsed', Boolean(collapsed));
  expandBtn.setAttribute('aria-pressed', String(!collapsed));
  expandBtn.textContent = collapsed ? '⤢' : '▾';
}
expandBtn.addEventListener('click', async () => {
  const nextCollapsed = !document.body.classList.contains('collapsed');
  setCollapsed(nextCollapsed);
  if (window.museDisplay.setApprovalFloatCollapsed) {
    try { await window.museDisplay.setApprovalFloatCollapsed(nextCollapsed); } catch { /* 無視 */ }
  }
});

let autoOpened = true; // 承認検知で自動表示されたか（手動表示では自動クローズしない）
if (window.museDisplay.onApprovalFloatMode) {
  window.museDisplay.onApprovalFloatMode((mode) => {
    // 展開／ピル切替の通知（autoなし）で手動表示が自動表示扱いにならないようにする
    if (mode && mode.auto !== undefined) autoOpened = mode.auto !== false;
    // 表示のたびにピル表示へ戻す（操作中＝表示中だった場合はそのまま）
    if (mode && mode.collapsed !== undefined) setCollapsed(mode.collapsed);
    // 隠れていた状態からの再表示では最新の承認状態を読み直す
    if (mode && mode.reload) {
      try { approvalWebview.reload(); } catch { /* 準備前は無視 */ }
    }
  });
}

document.getElementById('btn-close').addEventListener('click', () => {
  if (window.museDisplay.closeApprovalFloat) {
    window.museDisplay.closeApprovalFloat().catch(() => {});
  } else {
    window.close();
  }
});
document.getElementById('btn-reload').addEventListener('click', () => approvalWebview.reload());
document.getElementById('btn-focus-main').addEventListener('click', () => {
  if (window.museDisplay.focusMain) window.museDisplay.focusMain().catch(() => {});
});

// 承認コンソール側の共通部品（検知と操作で同じ判定を使う）
const APPROVAL_COMMON_SCRIPT = `
  // offsetParent は position:fixed 等で null になるため使わない
  const __shown = (el) => {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };
  const __visible = (el) => __shown(el) && !el.disabled;
  // 探す範囲はコマンド承認のカードが並ぶ #pending-list の中だけ（MuseLinkの事実）。
  // 同じ画面には連携タスクのカード（#task-pending-list、v0.7.0〜。
  // 「拒否」「受け入れる」「送信を承認」とPIN欄）や、期限付き許可の
  // 「許可を取り消す」もあり、画面全体を探すとそれらを押してしまう。
  // #pending-list が無い画面（MuseLink以外）だけ画面全体を探す。
  const __root = () => document.querySelector('#pending-list') || document;
  const __buttons = () => [...__root().querySelectorAll('button')].filter(__visible);
  const __allowBtns = () => __buttons().filter(
    (b) => /(許可|承認|allow|approve)/i.test(b.textContent || '') &&
      !/(しない|拒否|deny|reject)/i.test(b.textContent || ''));
  const __denyBtns = () => __buttons().filter(
    (b) => /(拒否|許可しない|承認しない|deny|reject)/i.test(b.textContent || ''));
  const __pinInput = () => [...__root().querySelectorAll('input')].find(
    (i) => __visible(i) &&
      (i.type === 'password' || i.autocomplete === 'one-time-code' ||
       i.inputMode === 'numeric' || /pin|passcode|パスコード/i.test(
         (i.name || '') + ' ' + (i.id || '') + ' ' + (i.placeholder || '') +
         ' ' + (i.getAttribute('aria-label') || ''))));
`;

// 承認待ち検知：許可／拒否ボタン、またはパスコード入力欄が見えたら承認待ち。
// 件数（許可ボタンの数）と、先頭の承認内容の要約もピル表示用に取る。
const APPROVAL_DETECT_SCRIPT = `(() => {
  if (!window.__museDisplayApprovalClickHook) {
    window.__museDisplayApprovalClickHook = true;
    document.addEventListener('click', (event) => {
      const btn = event.target && event.target.closest ? event.target.closest('button') : null;
      // 連携タスクのカード等のクリックは数えない（#pending-list の中だけ）
      const inScope = !document.querySelector('#pending-list') || (btn && btn.closest('#pending-list'));
      if (btn && inScope && /(許可|承認|拒否|allow|approve|deny|reject)/i.test(btn.textContent || '')) {
        window.__museDisplayApprovalClickedAt = Date.now();
      }
    }, true);
  }
  ${APPROVAL_COMMON_SCRIPT}
  const allowBtns = __allowBtns();
  const denyBtns = __denyBtns();
  const pin = __pinInput();
  let summary = '';
  if (allowBtns.length) {
    // 先頭の許可ボタンから親をたどり、承認内容らしいまとまりの文字を取る
    let node = allowBtns[0];
    for (let depth = 0; depth < 6 && node; depth += 1) {
      node = node.parentElement;
      // #pending-list の外（連携タスクのカード等）まではさかのぼらない
      if (!node || (__root() !== document && !__root().contains(node))) break;
      const text = (node.innerText || '').replace(/\\s+/g, ' ').trim();
      if (text.length >= 12 && text.length <= 400) { summary = text; break; }
      if (text.length > 400) break;
    }
    summary = summary
      .replace(/(許可|承認|拒否|allow|approve|deny|reject)/gi, ' ')
      .replace(/\\s+/g, ' ')
      .trim()
      .slice(0, 120);
  }
  const pendingList = document.querySelector('#pending-list');
  // 空状態メッセージ（「承認待ちはありません」等）をカードと数えると
  // 承認が無くても pending のままになり、ピルが閉じなくなる。
  // 許可／拒否ボタンかPIN欄を持つ子だけをカードとする。
  const pendingCards = pendingList
    ? [...pendingList.children].filter((el) => {
        const text = (el.innerText || '').trim();
        if (!text) return false;
        if (/(承認待ち|リクエスト|pending|request)[^。]*?(ありません|なし|none|no )|no (pending|requests)/i.test(text) &&
            !el.querySelector('button, [role="button"], input')) return false;
        return Boolean(el.querySelector('button, [role="button"], input'));
      })
    : [];
  return {
    pending: Boolean((allowBtns.length && denyBtns.length) || pin || pendingCards.length),
    cards: pendingCards.length,
    // 許可ボタンは1件につき複数（4時間許可／今回のみ許可）あるため、
    // 件数はカード数を使う。カードが取れないときだけボタン数で代用する。
    count: pendingCards.length || (allowBtns.length ? 1 : 0),
    allowCount: allowBtns.length,
    denyCount: denyBtns.length,
    // PIN欄が空のときだけPIN入力を求める。MuseLinkの承認カードのPIN欄には
    // 送信ボタンが無く、許可を押したときに一緒に送られるため、入力済みなら
    // ピルのPIN欄を閉じて許可／拒否を押せる状態にする。
    pinNeeded: Boolean(pin && !pin.value),
    pinFilled: Boolean(pin && pin.value),
    summary,
    clickedAt: window.__museDisplayApprovalClickedAt || 0,
  };
})()`;

// ピルの許可／拒否：承認コンソールの先頭の対応ボタンを押す。
// 複数ある場合は1件ずつ処理され、残りはピルに件数で残る。
function approvalActionScript(action) {
  return `(() => {
    ${APPROVAL_COMMON_SCRIPT}
    const btn = ${action === 'allow' ? '__allowBtns()[0]' : '__denyBtns()[0]'};
    if (!btn) return false;
    btn.click();
    return true;
  })()`;
}

// ピルのPIN入力：承認コンソールのPIN欄へ入れて送信する。
// MuseLinkの承認カード内のPIN欄なら、入力してそのまま許可まで行う。
function approvalPinScript(pin) {
  return `(() => {
    ${APPROVAL_COMMON_SCRIPT}
    const input = __pinInput();
    if (!input) return false;
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input), 'value');
    if (setter && setter.set) setter.set.call(input, ${JSON.stringify(pin)});
    else input.value = ${JSON.stringify(pin)};
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    // 承認カード内のPIN欄（MuseLink）は送信ボタンが無く、許可を押したときに
    // 一緒に送られる。OK＝PIN入力＋許可として、そのカードの許可ボタンを押す。
    // 押すボタンはピルの「許可」と同じ決め方（一致した最初の許可ボタン）で、
    // 判定を変えない（ユーザー判断）。
    const card = input.closest('article, form, section');
    const cardAllow = card ? __allowBtns().find((b) => card.contains(b)) : null;
    if (cardAllow) {
      cardAllow.click();
      return true;
    }
    const submit = __buttons().find(
      (b) => !/(許可|承認|拒否|allow|approve|deny|reject)/i.test(b.textContent || '') &&
        (b.type === 'submit' ||
          /(確認|送信|ログイン|解除|ok|verify|submit|unlock)/i.test(b.textContent || '')));
    if (submit) { submit.click(); return true; }
    if (input.form && input.form.requestSubmit) { input.form.requestSubmit(); return true; }
    for (const type of ['keydown', 'keypress', 'keyup']) {
      input.dispatchEvent(new KeyboardEvent(type, {
        key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true,
      }));
    }
    return true;
  })()`;
}

let approvalSeenPending = false; // このピルで承認待ちを見たか
let approvalPendingNow = false;
let approvalClickedAt = 0;
let approvalCloseTimer = null;
let pillBusyUntil = 0; // 連打防止（操作直後は少し無効化）
let pillActionRunning = false; // 操作の二重実行防止
let pinWasNeeded = false;

function updatePill(state) {
  const count = Number(state && state.count) || 0;
  const pinNeeded = Boolean(state && state.pinNeeded);
  const pinFilled = Boolean(state && state.pinFilled);
  const busy = pillActionRunning || Date.now() < pillBusyUntil;
  pillLabel.textContent = pinNeeded && !count
    ? t('PIN入力')
    : pinFilled && count
      ? t('PIN入力済み・許可／拒否を選んでね')
      : count > 1 ? t('承認待ち {n}件', { n: count }) : t('承認待ち');
  const summary = (state && state.summary) || '';
  pillSummary.textContent = summary;
  pillSummary.title = summary;
  // PIN欄は必要なときだけピルの中に出す
  if (!pinNeeded) pillPin.value = '';
  pillPin.hidden = !pinNeeded;
  pillPinSubmit.hidden = !pinNeeded;
  pillPinSubmit.disabled = busy;
  if (pinNeeded && !pinWasNeeded) {
    // PIN待ちになったらすぐ打てるようフォーカスする
    setTimeout(() => { try { pillPin.focus(); } catch { /* 無視 */ } }, 50);
  }
  pinWasNeeded = pinNeeded;
  // 許可／拒否は対応ボタンがあるときだけ有効（件数表示とは分ける）
  pillAllow.disabled = busy || !(state && state.allowCount);
  pillDeny.disabled = busy || !(state && state.denyCount);
}

async function runPillAction(script) {
  if (pillActionRunning) return false;
  pillActionRunning = true;
  pillBusyUntil = Date.now() + 1500;
  pillAllow.disabled = true;
  pillDeny.disabled = true;
  pillPinSubmit.disabled = true;
  let ok = false;
  try {
    // 返ってこないとボタンが無効のままになるため時間切れにする。
    // 実行自体はゲスト側で続く可能性があるので、連打防止の時間は残す。
    ok = await withDetectTimeout(approvalWebview.executeJavaScript(script, true), 3000);
  } catch {
    ok = false; // ページ遷移中など
  } finally {
    pillActionRunning = false;
  }
  if (ok) approvalClickedAt = Date.now();
  // すぐ状態を取り直して件数・ボタンを合わせる。連打防止（1.5秒）が
  // 明けた時点でも取り直し、ボタンが無効のまま残る時間を短くする。
  setTimeout(detectApprovalInFloat, 400);
  setTimeout(detectApprovalInFloat, 1600);
  return ok;
}
pillAllow.addEventListener('click', () => runPillAction(approvalActionScript('allow')));
pillDeny.addEventListener('click', () => runPillAction(approvalActionScript('deny')));
async function submitPillPin() {
  const pin = pillPin.value.trim();
  if (!pin) { pillPin.focus(); return; }
  // 失敗したら入力を消さず、そのまま再試行できるようにする
  const ok = await runPillAction(approvalPinScript(pin));
  if (ok) pillPin.value = '';
  else pillPin.focus();
}
pillPinSubmit.addEventListener('click', submitPillPin);
pillPin.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    submitPillPin();
  }
});

// executeJavaScript が返ってこないと検知が止まったままになるため、
// 時間切れで次回に回す。
function withDetectTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('detect timeout')), ms);
  });
  Promise.resolve(promise).catch(() => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let detectInFloatBusy = false;
async function detectApprovalInFloat() {
  if (detectInFloatBusy) return;
  detectInFloatBusy = true;
  try { await detectApprovalInFloatInner(); } finally { detectInFloatBusy = false; }
}
async function detectApprovalInFloatInner() {
  let result = null;
  try {
    result = await withDetectTimeout(approvalWebview.executeJavaScript(APPROVAL_DETECT_SCRIPT, true), 3000);
  } catch {
    return; // ページ遷移中などは次回に回す
  }
  if (!result) return;
  updatePill(result);
  const pending = Boolean(result.pending);
  const wasPending = approvalPendingNow;
  approvalPendingNow = pending;
  if (Number(result.clickedAt) > approvalClickedAt) {
    approvalClickedAt = Number(result.clickedAt);
  }
  if (pending) {
    approvalSeenPending = true;
    if (approvalCloseTimer) {
      clearTimeout(approvalCloseTimer);
      approvalCloseTimer = null;
    }
    return;
  }
  // 承認待ちが無くなった瞬間だけ自動クローズを判定する
  if (!wasPending) {
    // 自動表示されたのに最初から承認が無い（表示前に解決済み）場合は残さない
    if (autoOpened && !document.hidden && !approvalCloseTimer) {
      approvalCloseTimer = setTimeout(() => {
        approvalCloseTimer = null;
        if (!approvalSeenPending && autoOpened && !document.hidden) {
          if (window.museDisplay.approvalDone) window.museDisplay.approvalDone().catch(() => {});
          else if (window.museDisplay.closeApprovalFloat) window.museDisplay.closeApprovalFloat().catch(() => {});
        }
      }, 3000);
    }
    approvalSeenPending = false;
    return;
  }
  const clickedRecently =
    approvalClickedAt && Date.now() - approvalClickedAt <= 60 * 1000;
  // 自動表示された場合、または承認ボタンを押した場合は閉じる。
  // 手動表示で何も押していない場合は閉じない。
  const shouldClose = approvalSeenPending && (autoOpened || clickedRecently);
  approvalSeenPending = false;
  if (!shouldClose || approvalCloseTimer) return;
  // 別の場所（ブラウザ等）で処理されて無くなった場合も、少し待って閉じる
  approvalCloseTimer = setTimeout(
    async () => {
      approvalCloseTimer = null;
      // タイマー待ちの間に新しい承認が来ていたら閉じない。
      // 次の定期監視を待たず、その場で再確認する。
      let latest = null;
      try {
        latest = await withDetectTimeout(approvalWebview.executeJavaScript(APPROVAL_DETECT_SCRIPT, true), 3000);
      } catch {
        // 確認できないときは閉じない。ただし approvalPendingNow は
        // 既に false なので次回監視では再判定されず開いたままになる。
        // 少し待って再確認する。
        approvalCloseTimer = setTimeout(() => {
          approvalCloseTimer = null;
          approvalPendingNow = true;
          approvalSeenPending = true;
          detectApprovalInFloat();
        }, 3000);
        return;
      }
      if (!latest || latest.pending) {
        if (latest && latest.pending) {
          approvalPendingNow = true;
          approvalSeenPending = true;
          updatePill(latest);
        }
        return;
      }
      try {
        if (window.museDisplay.approvalDone) await window.museDisplay.approvalDone();
        else if (window.museDisplay.closeApprovalFloat) await window.museDisplay.closeApprovalFloat();
      } catch {
        approvalPendingNow = true;
        approvalSeenPending = true;
        approvalCloseTimer = setTimeout(() => {
          approvalCloseTimer = null;
          detectApprovalInFloat();
        }, 3000);
      }
    },
    clickedRecently ? 600 : 3000
  );
}

function expandForFallback() {
  // 読み込めない理由が見えるよう、ウィンドウサイズごと詳細表示にする
  setCollapsed(false);
  if (window.museDisplay.setApprovalFloatCollapsed) {
    window.museDisplay.setApprovalFloatCollapsed(false).catch(() => {});
  }
}
async function initApprovalFloat() {
  try {
    approvalWebview.src = await window.museDisplay.approvalUrl();
  } catch {
    approvalFallback.hidden = false;
    expandForFallback();
  }
  approvalWebview.addEventListener('did-fail-load', (e) => {
    if (e.errorCode !== -3 && e.isMainFrame) {
      approvalFallback.hidden = false;
      expandForFallback();
    }
  });
  approvalWebview.addEventListener('did-finish-load', () => {
    approvalFallback.hidden = true;
  });
  document.getElementById('btn-approval-reload').addEventListener('click', () =>
    approvalWebview.reload()
  );
  setInterval(detectApprovalInFloat, 1000);
}
initApprovalFloat();

// 固定の文言（approval-float.html）を表示言語に合わせる。ピルの見出しは
// 1秒ごとの検知（updatePill）で描き直されるので、ここでは固定部分だけ
window.i18n.applyDom(document.body);
if (window.museDisplay.onSettingsChanged) {
  window.museDisplay.onSettingsChanged(() => window.i18n.applyDom(document.body));
}
