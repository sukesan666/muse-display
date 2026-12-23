# MuseDisplay 作業ルール（AIエージェント向け）

このリポジトリで作業するAIは、作業を始める前にこのファイルを最後まで読み、ルールに従ってください。
背景や過去の判断は `docs/` の作業メモ、機能の説明は `README.md` にあります。

## 1. 作業の進め方

### 書く前に考える

- コードを書く前に、次の3つを短く書き出してから着手する
  1. 何が起きているか（事実）と、原因の仮説
  2. 変更する場所と、その変更で影響を受ける場所
  3. 何ができたら完了か
- バグ調査では、原因の候補を **2〜3個** 挙げ、それぞれの確かめ方を書いてから調べる。最初の思いつきだけで進めない
- 仮説が外れたら、同じやり方を少し変えて繰り返さず、前提から見直す

### 小さく進める

- 1回の変更は1つの目的に絞る。複数の問題があるときは、1つ直して確認してから次へ進む
- 方針を変えたら、使わなくなったコード（ファイル・関数・IPC・preloadのAPI・CSS）をその場で消す。古い作りを残したまま新しい作りを足さない
- 同じ定数や処理を何か所にも書かない。重複している箇所（下の「注意が必要な場所」）を変えるときは、全部をそろえる

### 確かめる

- 変更したら必ず `npm run check` を実行する。全JSファイルの構文と、WebViewに差し込むスクリプトの構文、`main.js` のフォーカスを移す処理の印を確認できる
- 画面や動作に関わる変更は、可能なら `npm start` で起動して実際に試す
- 確かめられなかったことは、確かめられなかったと報告する。「たぶん動く」を「動く」と書かない

### 見直す

- 実装し終えたら、**別の人が書いたコードだと思って** 自分の変更をもう一度読み、バグを探す。特に次を確認する
  - 定期実行（setInterval）の処理が、2回目以降に想定外の動きをしないか
  - 失敗したとき（読み込み失敗・通信失敗・要素が見つからない）に、止まったままにならないか
  - 連携先（muse.ai、MuseLinkの承認画面）の実際の画面構成と合っているか

### 記録する

- 変更はこまめにコミットする（1つの目的ごと）。大量の未コミットの変更をためない
- 機能を追加・削除したら `README.md` も合わせて直す
- 報告では、**確認済みのこと** と **推測のこと** を分けて書く

## 2. 決定事項（変更しない）

- **承認ピルの「許可」が押すボタンは変更しない**（ユーザー判断、2026-12-14）
  - 現状は、承認画面で最初に一致した許可ボタンを押す。セッション許可が使える要求では「このフォルダを 4 時間許可」になる
  - 「今回のみ許可」を優先する変更や、許可ボタンの判定（正規表現）の変更を、提案も実施もしない
- **ピルのPIN欄の「OK」は、PIN入力と許可を一度に行う**（ユーザー判断、2026-12-14）
  - MuseLinkの承認カード内のPIN欄にPINを入れ、そのカードの許可ボタン（「許可」と同じ決め方）を押す
- **承認ピルはチャット入力欄のすぐ上に大きく（2段で）出す**（ユーザー依頼、2026-12-14）
- **agentトークンは使わない**。承認コンソールはペアリング済みセッション（Cookie）だけで操作する。エージェントが自分で承認できない設計を崩さない
- **MuseLinkの設定ファイルは読むだけ**。`file-access.json` と `desktop-state.json` 以外は開かない（トークン類のファイルは開かない）。書き込みや許可範囲の変更はしない
- **OpenAI APIキーは平文で保存しない**（`safeStorage` で暗号化。使えない環境では起動中だけ保持）

## 3. 構成

| ファイル | 役割 |
| --- | --- |
| `main.js` | メインプロセス。ウィンドウ管理、通知、IPC、TTSの中継、MuseLink設定の読み取り、右クリックメニュー |
| `accounts.js` | アカウント別の多重起動（1〜3）。番号ごとに userData を分け、番号・二重起動の防止・初回の設定の引き継ぎ・承認を受け持つ1つ（起動中で一番小さい番号）を決める。起動中の番号どうしの伝言（`sendToAccount`。📣 を宛先の Muse の番号へ渡すのに使う）も受け持つ。`main.js` で `getPath('userData')` を使う処理より先に読み込む |
| `preload.js` | `window.museDisplay` として画面側にAPIを公開。IPCを足したら・消したらここも直す |
| `tts.js` | 音声合成（11種のエンジン） |
| `voice-input.js` | 音声入力（入れっぱなし）。モデルの準備、認識ワーカーの起動、Gemini Transcribe 1（クラウド）への送信。Electronでは Chromium の音声認識（webkitSpeechRecognition）が `network` エラーで使えない（2026-12-15 確認） |
| `voice-worker.js` | 音声入力の子プロセス。Silero VAD で区切り、ReazonSpeech / Whisper でローカル認識（Gemini のときは区切った音声を、muse.ai のときは話し終わりを返すだけ） |
| `renderer/renderer.js` | メイン画面。チャット、承認検知、選択肢検知、読み上げ、📁一覧 |
| `renderer/approval-float.js` | 承認フロート（ピル） |
| `renderer/bubble.html` | ミニモードの吹き出し。状態はメイン画面の `pushBubbleState` が0.4秒ごとに送り、`main.js` の「ミニモードの吹き出し」が表示・位置・全画面での非表示を受け持つ |
| `renderer/settings.js` | 設定ウィンドウ |
| `renderer/i18n.js` | 表示言語（日本語／英語）。日本語の文言をキーにした英訳の辞書（`EN`）と `t()`、HTML の固定文言を訳す `applyDom()`。画面側は `window.i18n`、`main.js`・`tts.js`・`voice-input.js` は `require` で使う。言語は画面側の localStorage（`museDisplayLanguage`）にあり、メイン画面が IPC `app:set-language` でメインプロセスへ知らせる |
| `scripts/check.js` | 構文チェック（`npm run check`） |

## 4. 連携先の事実（推測で書かないこと）

### MuseLink（`../MuseLink`、Aenvo/MuseLink）

- 実行ファイル名は `muse-connector.exe`（`MuseLink.exe` ではない）
- 承認コンソールは `/approval`。画面は `muse-connector/src-tauri/src/core/remote_approval_assets/`（`index.html` / `app.js`）
  - 承認待ちのカードは `#pending-list` に並び、状態が更新されるたびに作り直される（v0.6.4 までは入力中の値も消えた。v0.7.0 からは PIN の入力値とフォーカスは残る）
  - カードのボタンは DOM 上で「拒否」→「このフォルダを 4 時間許可」（使える要求のみ）→「今回のみ許可」の順
  - 高リスクのコマンドではカード内に PIN 欄（`type="password"`）が出る。**送信ボタンは無く**、許可ボタンを押したときに一緒に送られる
  - 期限付き許可・セッションの一覧にも「許可を取り消す」ボタンがあり、許可の正規表現に一致する
  - v0.7.0 から、`#pending-list` の上に連携タスクの承認カード（`#task-pending-list`）が出る。ボタンは「拒否」→「受け入れる」（逆引き継ぎでは「送信を承認」）。PIN を設定していると全カードに PIN 欄が出る
  - そのため MuseDisplay の承認検知とピルの操作は、`#pending-list` の中だけを探す（画面全体を探すと、連携タスクや「許可を取り消す」を押してしまう）
  - 状態 API（`/approval/api/state`）では、コマンドの承認待ちが `pending_approvals`、連携タスクの承認待ちが `pending_task_approvals`（v0.7.0〜）。`main.js` の API 監視（`extractPendingFromState`）は `pending_approvals` だけを数える（連携タスクを数えると、ピルが開いては閉じるのを繰り返す）
- 設定ファイルの形式は `muse-connector/src-tauri/src/core/access.rs` の `AccessPolicy` を見る
- 承認画面や設定の仕様が分からないときは、推測せずに MuseLink のソースを読む

### muse.ai（チャット）

- 公開APIは無く、画面の表示内容（DOM）を読んで動いている。画面構成が変わると壊れる
- DOMの構造について推測で書いた処理は、コメントに「推測」と明記する
- 残りトークン（2026-12-23 実際の画面で確認）：設定の「利用状況」は、`/` への POST（Next.js の Server Action `fetchSubscriptionAction`、読み取りだけ）で取る。ID はデプロイごとに変わる。返り値の `subscription.usageRowValueLabel` が「51%使用済み(残り2.4億トークン)」、`topupRowValueLabel` が追加分
- マイク（2026-12-17 実機で確認）：入力欄右の `aria-label="メッセージを音声入力"`。押すと `/api/hatch/voice/voyager-token` でトークンを取り、`wss://shortwave.meta.ai/voyager/v1/asr/duplex` へ音声を流す（Chromium の音声認識ではない）。録音中は textarea が消え、`録音をキャンセル`／`録音を停止`／`送信` が出る。「録音を停止」で文が入力欄に入り（送信しない）、録音中の「送信」は止めてそのまま送信する

## 5. 注意が必要な場所

- **同じ内容が複数か所にある**（変えるときは全部そろえる）
  - TTSエンジンの一覧：`renderer/renderer.js`、`renderer/settings.js`、`tts.js`（`renderer.js` と `settings.js` の一覧の5列目は「英語の文の既定の話者」。両方そろえる）
  - 承認の検知：`renderer/renderer.js` の `DETECT_SCRIPT` と `renderer/approval-float.js` の `APPROVAL_COMMON_SCRIPT` / `APPROVAL_DETECT_SCRIPT`（探す範囲＝`#pending-list` もそろえる）
  - 連携タスクまわり：API 監視は `main.js` の `extractPendingFromState`（コマンド）と `extractTaskPendingFromState`（タスク）で別々に数える。ピル側のタスク検知・操作は `approval-float.js` の `APPROVAL_DETECT_SCRIPT`（`taskPending` 等を返す）と `taskActionScript` / `taskPinScript`、`updatePill()` の `pillMode` 切替。メイン画面の `DETECT_SCRIPT` はタスク領域（`#task-pending-list` / `#task-pending-section`）を除外したままにする
  - 差し込みスクリプト内の正規表現は、テンプレートリテラルの中で二重バックスラッシュ（`\\d` の形）で書く。単一バックスラッシュだと評価時に消えて一致しなくなる（作業Cで実際に踏んだ）
  - 承認コンソールのカウントダウン文（`.countdown-chip`）は全角コロン・全角数字のことがある。数字を読む前に半角へ寄せる
  - 承認セッション（`persist:approval`）にも権限ハンドラと消音が要る（`main.js` の `setupMediaPermissions` / `setupGuestContents`）。コンソール自身の Web 通知と通知音が、MuseDisplay の通知・音として出てしまうため
  - 通知音の一覧：`renderer/notification-sounds.js`（メイン画面と設定で共有）
- **画面に出す文言を足したら**、`t('日本語')` で包み、`renderer/i18n.js` の `EN` に英訳を足す。差し込みは `t('あと{n}秒', { n })` の形にし、日本語と英語で `{…}` をそろえる。HTML の固定文言は `applyDom()` が訳すので、`EN` に足すだけでよい
  - WebView に差し込むスクリプトの中では `t()` は使えない（WebView には無い）。`npm run check` が見つける
  - 比べる・判定に使う文字列（検知の正規表現、状態の比較）は訳さない。承認ボタンの判定（正規表現）は英語対応でも変えない（ユーザー判断、2026-12-18）
- **2秒ごとに繰り返す処理**（`renderer.js` の `init()` の setInterval）は、1回目だけでなく、毎回実行されたときの結果を考える
  - 例：要素を隠す処理が、隠した結果を見て次の要素を隠してしまう（実際にあったバグ）
- **WebViewに差し込むスクリプト**は `const XXX_SCRIPT = \`...\`` か、関数の `return \`...\`` の形で書く。`npm run check` がこの形のものを構文チェックする
- **非表示のWebView**（承認検知用）は、失敗しても画面に出ない。失敗時の再試行を必ず用意する
- **入力欄の上のボタン**（`renderer.js` の `positionVoiceOverlay` で並べるもの）を足すときは、位置の決め方を他のボタンとそろえる
  - 位置は「基準の位置＋掴んで動かした分（`window.__overlayOffsets`）」。表示に使う基準と、ドラッグで保存する分の基準が違うと、離したときに別の場所へ飛ぶ（💾 で実際にあったバグ、2026-12-18）
  - 足したら、1回押す・続けて押す・ドラッグする・ダブルクリックする、を実際に試す
- **押したあと一時的に表示を変える処理**（✅ を出して戻すなど）は、その間にもう一度押されても元に戻るか確かめる。今の表示を覚えて戻すと、✅ のまま戻らなくなる（実際にあったバグ）
- **MuseLink を見る処理・PC に1つしか無いものを使う処理**（承認・通知・`status.json`・ショートカットキー）を足すときは、`accounts.isLeader()`（画面側は `accountLeader`）のときだけ動かす。付けないと、3つ起動したときに3重に出る
- **差し替えたもの**（ボタンの絵・ID・名前など）は、コード・コメント・HTML・CSS・`i18n.js` から古い名前を全部消す。最後に古い名前で検索して、残っていないか確かめる
- **自動の処理からウィンドウを前に出さない**（ユーザー指示、2026-12-22）。定期実行・承認の検知・通信の結果などから `focus()`・`show()`・`focusWindow()` を呼ぶと、設定画面のプルダウンが閉じ、文字入力が途切れる（実際にあったバグ）。表示は `showInactive()` を使う
  - `main.js` で呼んでよいのはユーザーの操作からだけ。行末に `// focus-ok: 理由` を付ける（無いと `npm run check` が失敗する）。チェックを通すためだけに付けない

## 6. 迷ったとき

- 上のルールと依頼が食い違うとき、仕様が分からないとき、影響が大きい変更（承認・セキュリティまわり）は、作業を止めてユーザーに確認する
