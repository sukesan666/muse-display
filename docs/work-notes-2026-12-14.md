# 作業メモ（2026-12-14）

MuseDisplay の構成把握、連携先 MuseLink の調査、不要コードの整理、バグ確認と修正の記録です。

## 1. MuseDisplay の構成

MuseLink 専用の Electron 製常駐アプリ（Windows 向け、v0.3.32）。中心は muse.ai のチャット画面で、裏で MuseLink の承認コンソールを監視し、承認待ちを通知して承認フロートで許可／拒否できる。

| ファイル | 役割 |
| --- | --- |
| `main.js` | メインプロセス。ウィンドウ管理、通知、IPC、TTSの中継、MuseLink設定の読み取り、右クリックメニュー |
| `preload.js` | `window.museDisplay` として画面側にAPIを公開 |
| `tts.js` | 音声合成（11種のエンジン） |
| `renderer/index.html`, `renderer.js`, `style.css` | メイン画面（チャットWebView、承認検知用の非表示WebView、ボタン列、📁一覧） |
| `renderer/approval-float.*` | 承認フロート（ピル型） |
| `renderer/settings.*` | 設定ウィンドウ（表示／音声／入力文） |
| `renderer/notification-sounds.js` | 同梱の通知音の一覧 |

主な機能：承認の監視と通知、承認フロート、チャット内の選択肢の検知、返信の読み上げ、📁 MuseLink許可フォルダー一覧、右クリックの入力文、通知音の選択と追加、`status.json` による作業状態の通知。詳細は README を参照。

## 2. 連携先 MuseLink

- Aenvo/MuseLink（v0.6.4、MIT）。Tauri 2（React 19 + Rust）製のデスクトップアプリ。実行ファイル名は `muse-connector.exe`
- Muse に、許可したフォルダーのファイル操作とサンドボックス内のコマンド実行を許す。接続は Tailscale Funnel／Serve、Cloudflare トンネル
- MuseDisplay との接点

| MuseDisplay | MuseLink 側 |
| --- | --- |
| 承認用WebViewのURL（`approval-url.txt`） | `/approval` のリモート承認コンソール（既定オフ、オフ時は404） |
| ペアリング | 3分有効のワンタイムコード → `mas_` セッションCookie |
| agentトークンを使わない | `/approval/*` は `Authorization` 付きリクエストを拒否。`mas_` では `/agent/v1` を呼べない |
| 承認待ちの検知（DOM監視） | `/approval/api/poll` のロングポーリングで `#pending-list` を描画。状態更新のたびにカードを作り直す |
| 📁一覧 | `~/.muse-bridge/file-access.json`（`AccessPolicy`）と `desktop-state.json` の `exec_enabled` を読むだけ |

承認カードのボタンは DOM 上で「拒否」→「このフォルダを 4 時間許可」（セッション許可が使える要求のみ）→「今回のみ許可」の順。高リスクのコマンドではカード内に PIN 欄（送信ボタンなし、許可ボタンを押したときに一緒に送られる）。

## 3. 決定事項

- **ピルの「許可」が押すボタンは変更しない**（ユーザー判断）。現状は最初に一致した許可ボタンを押すため、セッション許可が使える要求では「このフォルダを 4 時間許可」になる

## 4. 実施した変更

### 不要コードの整理

- 使われていなかった `renderer/folder-float.{html,js,css}` を削除
- folder-float 専用だった IPC（`folders:open-menu` / `open-float` / `close-float` / `list` / `register` / `unregister` / `open-explorer` / `muselink-policy` / `insert-to-chat`）と関数、`preload.js` の対応API、`onFolderDropdownToggle` を削除
- README を現状の機能・構成に合わせて書き直し

### バグ修正

| # | 内容 | 修正 |
| --- | --- | --- |
| 1 | 起動時に承認コンソールを読み込めないと、承認検知が止まったままになる | 読み込み失敗時に15秒後に読み直す（`renderer.js`） |
| 2 | 「招待」を隠す処理が右上のアイコンボタンを2秒ごとに1つずつ消していく | アイコン推定で隠すのは1つだけ。ラベルで招待を隠せたらアイコン推定はしない |
| 3 | ピルのPINの「OK」でPINが送信されない | 承認カード内のPIN欄には入力だけする。入力済みならピルのPIN欄を閉じ「PIN入力済み・許可／拒否を選んでね」と表示（`approval-float.js`） |
| 4 | 「MuseLinkを開く」が `MuseLink.exe` を探していて見つからない | `muse-connector.exe` と全ユーザー向けスタートメニューを候補に追加（`main.js`） |
| 5 | 通知オブジェクトが回収され、クリックが効かなくなることがある | 通知への参照を最大30件保持。クリック・失敗・上限超過で手放す |
| 6 | 新しいチャットの最初の返信が読み上げられない可能性 | 返信のない画面からURLが変わり、本文が伸び続けていれば生成中の返信として読む |

※ 当初報告した「同名の通知音を追加し直すと古い音が残る」は、削除時に選択が既定音へ戻ってメイン画面も切り替わるため、起きないことを確認した。

## 5. 未確認・残課題

- 修正は構文チェックと、差し込みスクリプトの解析チェックまで。アプリを起動しての動作確認はしていない
  - 1 の確認：MuseLink を止めて MuseDisplay を起動 → MuseLink を起動 → 承認を出す
  - 6 の確認：新しいチャットで最初のメッセージを送り、返信が読み上げられるか
- 6 は muse.ai の挙動を確認していない推測ベースの修正。新しいチャット画面にあいさつ文などの本文がある場合は働かない
- ピルの件数が実際より多く出る（「許可を取り消す」や2種類の許可ボタンも数える）。許可ボタンの判定と同じ箇所のため未修正
- どこからも呼ばれていない API が残っている：`toggleApprovalFloatExpand`、`openApprovalInBrowser`
- すべて未コミット
