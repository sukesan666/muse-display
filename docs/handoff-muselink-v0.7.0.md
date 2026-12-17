# 引き継ぎ：MuseLink v0.7.0 に合わせた機能追加（設計と作業指示）

作成：2026-12-18（Claude）。実装担当：Gemini。

## 0. 作業を始める前に

- `AGENTS.md` を最後まで読み、そのルールに従うこと。特に守ること：
  - 返答・報告は日本語
  - 1つの目的ごとにコミットする
  - 変更のたびに `npm run check` を実行する
  - 画面に出す文言は `t()` で包み、`renderer/i18n.js` の `EN` に英訳を足す
  - 機能を足したら README.md を直す
- **変えてはいけないもの**（ユーザー判断。AGENTS.md「決定事項」）
  - 承認ピルの「許可」が押すボタンと、許可ボタンの判定（正規表現）
  - agent トークン・mcp トークンは使わない
  - MuseLink のトークン類のファイルは開かない
  - MuseLink の設定には書き込まない
- **連携タスクを MuseDisplay から許可・拒否する機能は作らない。** 知らせて承認コンソールを開くところまでとする。
- MuseLink の仕様はソース（`../MuseLink`、v0.7.0）を読んで確かめる。推測で書いた箇所はコメントに「推測」と書く。

## 1. 前提（確認済みの事実）

### 1-1. MuseLink v0.7.0 の承認コンソール（`/approval`）

`muse-connector/src-tauri/src/core/remote_approval_assets/` に `index.html` と `app.js` がある。

**画面の構成**
- コマンドの承認カードは `#pending-list` に並ぶ。
- その**上**に、連携タスクの承認カード `#task-pending-list` がある（外側の枠は `#task-pending-section`。0件のときは `hidden` クラスが付く）。
- 連携タスクのカードのボタンは「拒否」→「受け入れる」。逆引き継ぎ（`direction === "agent_to_muse"`）のときは「拒否」→「送信を承認」。
- PIN を設定していると、どの連携タスクのカードにも PIN 欄が出る。
- 期限の表示は、どちらのカードも `.countdown-chip` の中の `span[data-expires-at]` にある。文は「残り 02:25」の形で、毎秒更新される。

**状態 API（`GET /approval/api/state`）**
ペアリング済みのクッキーで読める。返り値のうち使う項目：
- `pending_approvals`（コマンド）：各要素に `id`、`expires_at_ms`（ホストの時刻）がある
- `pending_task_approvals`（連携タスク）：各要素に `task_id`、`title`、`goal`、`direction`、`token_label`、`expires_in_sec` などがある（`core/agent_tasks/model.rs` の `TaskApprovalView`）
- `server_now_ms`
- `has_pin`

**期限**
- コマンドの承認は約3分。
- 連携タスクの承認は10分（`DEFAULT_APPROVAL_TTL_SECS = 600`）。

### 1-2. MuseDisplay の今の作り

- コミット `0dd4002` で、ピルの検知と操作は `#pending-list` の中だけを探すようになった。連携タスクは無視される。
- 承認待ちを見ている経路は2つある。
  1. **DOM 検知**：`renderer/renderer.js` の `DETECT_SCRIPT` と、`renderer/approval-float.js` の `APPROVAL_DETECT_SCRIPT`。非表示の WebView の中の承認コンソールを2秒ごとに読む。
  2. **API 監視**：`main.js` の `pollApprovalApi()`。`/approval/api/state` を `persist:approval` セッションで読む。件数は `extractPendingFromState()` が数える。
- 通知
  - 音は `renderer.js` の `playApprovalSound()`
  - Windows 通知は `main.js` の `showApprovalNotification()`（IPC は `approval:notify`）
- 承認コンソールをブラウザーで開くのは `window.museDisplay.openApprovalInBrowser()`（IPC は `shell:open-approval`）
- 入力文（定型文）は localStorage の `museDisplayCustomPhrases` に保存される。要素は `{ text, autoSend, group }`。編集画面は `renderer/settings.js` の入力文タブ、使う側は右クリックメニュー。

## 2. 作業一覧（この順に進める。1つずつコミットする）

### 作業 A：API 監視が連携タスクをコマンドの承認と数える不具合を直す（**完了済み**）

> Claude が 2026-12-18 に直してコミットした。`extractPendingFromState()` は `data.pending_approvals` だけを数え、それが無い形のときの予備の探索でも `task` を含むキーを除く。状態の形を模したデータで確認済み。**実機で、連携タスクだけが承認待ちのときにピルが出ないことは未確認**（作業 B の実機確認のときに合わせて確かめること）。
>
> 作業 B では、連携タスクの一覧を `data.pending_task_approvals` から別に取り出す処理を足すこと（`extractPendingFromState()` の戻り値は変えていない）。以下は経緯として残す。

**事実（コードから読み取ったもの。症状は実機では未観察）**
`extractPendingFromState()` は、キー名が `/pending|request|approval/i` に一致する配列のうち、一番長いものの件数を数えている。v0.7.0 の `pending_task_approvals` もこの条件に一致する。

**起きるはずのこと**
1. 連携タスクだけが承認待ちになる。
2. `pollApprovalApi()` が「承認待ちあり」と判断し、ピルを自動で開いて Windows 通知を出す。
3. ピルを開いても `#pending-list` が空なので、ピル側は「承認待ちなし」と判断して3秒で閉じる（`approval:done`）。
4. 10秒の抑止が明けると `ensureApprovalRaiseTimer()` がまたピルを開き、3. に戻る。
5. これが、連携タスクが期限切れになるまで（最長10分）続く。

**直し方**
- `extractPendingFromState()` が数える対象を `data.pending_approvals` に固定する。配列でないときは 0 件とする。
- `id` は `pending_approvals` の要素の `id` を使う。
- 形が変わったときのための再帰探索は残してよい。ただし `pending_task_approvals` は必ず除外する。
- 連携タスクの件数と一覧は別の戻り値（または別の関数）で返す。作業 B で使う。
- AGENTS.md の「連携先の事実」に、状態 API の `pending_task_approvals` のことを書き足す。

**完了の条件**
- 連携タスクだけが承認待ちのとき、ピルが開かず、コマンド承認の Windows 通知も出ない。
- コマンドの承認待ちがあるときは、これまでどおりピルが開く。

**注意**
承認まわりの変更なので、AGENTS.md の「迷ったとき」に従い、着手前にユーザーの了解を得ること。

### 作業 B：連携タスクの確認待ちを知らせる

**作るもの**
- API 監視（作業 A で分けた連携タスクの一覧）で、**新しい `task_id`** が現れたら、次の3つを1回ずつ行う。
  1. 通知音（既存の `playApprovalSound()` と同じ音・同じ消音設定）
  2. Windows 通知。文：`t('連携タスクの確認待ち：{title}', { title })`。逆引き継ぎのときは `t('逆引き継ぎの確認待ち：{title}', { title })`。クリックで承認コンソールをブラウザーで開く。
  3. 読み上げ。既存の読み上げの仕組みを使い、読み上げがオフなら読まない。文は通知と同じ。
- 確認待ちが1件以上ある間は、メイン画面に小さな表示を出す。
  - 例：「🤝 連携タスク確認待ち 1件」
  - コマンド承認のバッジ（`approvalBadge`）とは別にし、見た目でも区別できるようにする。
  - クリックで `openApprovalInBrowser()` を呼ぶ。
- **許可・拒否のボタンは作らない。** ピル（コマンド承認）には一切出さない。

**決まり**
- 同じ `task_id` では一度しか知らせない。知らせた `task_id` を `Set` で覚えておき、一覧から消えたものは `Set` からも消す。
- API 監視は定期的に動く。2回目以降に同じタスクで鳴り続けないこと、一覧が一時的に空になっても通知し直さないことを確かめる（2回連続で無いときだけ消す、など既存の作りに合わせる）。
- API 監視が失敗している間（未ペアリング・通信失敗）は、何も出さない・何も消さない。
- 通知の文、メイン画面の表示文、ツールチップはすべて `t()` で包み、英訳を足す。

**完了の条件**
- 連携タスクが1件来たら、音・通知・読み上げが1回ずつ出る。
- タスクが残っている間、メイン画面の表示が出続け、通知は鳴り直さない。
- 承認・拒否・期限切れのどれでも、タスクが無くなったら表示が消える。
- コマンド承認のピルの動き（件数・要約・ボタン）は変わらない。

### 作業 C：ピルに承認の残り時間を出す

**作るもの**
- ピルに、先頭のコマンド承認の残り時間を出す（例：「残り 2:25」）。
- 残りが30秒を切ったら、表示を警告色にする。
- 30秒を切った瞬間に1回だけ通知音を鳴らすかどうかは、ユーザーに確認してから入れる。

**作り方（おすすめ）**
- `APPROVAL_DETECT_SCRIPT` の戻り値に `remainingText` を足す。中身は `#pending-list` の先頭カードの `.countdown-chip` の文。
  - 文は承認コンソールが毎秒更新しているので、ピル側で時刻の計算はしない。
  - ホストと PC の時計のずれも気にしなくてよい。
- 30秒判定のために、`span[data-expires-at]` の値も返してよい。ただしホストの時刻なので、PC の時刻と直接比べないこと。比べるなら、文（「残り 00:29」など）から秒数を読み取る。
- `renderer/approval-float.js` の `updatePill()` で表示する。
- 新しい文言（「残り」など）は `t()` で包む。承認コンソールの言語は日本語とは限らないので、コンソールの文をそのまま出すか、数字だけを抜き出して `t('残り {time}', { time })` で出すかを決めて、統一する。
- WebView に差し込むスクリプトの中では `t()` を使えない（`npm run check` が見つける）。

**完了の条件**
- 承認待ちの間、ピルの残り時間が1秒ごとに（または2秒ごとの監視に合わせて）減っていく。
- 30秒を切ると警告色になる。
- 承認待ちが無くなると表示が消える。

### 作業 D：連携タスクの依頼に使う入力文を足しやすくする

**背景（確認済み）**
Muse は連携タスクを送る形式を知らず、最初はコマンドの実行（`claude -p ...`）で代用したり、MuseLink に弾かれたりした。送る形式を伝えたら投入できた。

**作るもの**
- 設定ウィンドウの入力文タブに、「MuseLink 連携タスクの文を追加」ボタンを足す。
  - 押すと、次の文を `group: 'MuseLink'`、`autoSend: false` で `museDisplayCustomPhrases` に追加する。
  - 同じ文が既にあれば追加しない。
- 追加する文：

```
MuseLink の連携タスク機能（コマンド実行ではなく POST /agent-tasks）で、ローカルの Agent にタスクを投入して。必須項目は title（1行）、goal、root（許可フォルダの root）、acceptance_criteria（文字列の配列）、out_of_scope（文字列の配列）、idempotency_key（毎回新しい一意の文字列）。内容：
```

- ボタンの文言は `t()` で包む。追加する文そのものは、英語表示のときは英訳にするかどうかを決める（おすすめ：表示言語に合わせる）。

**完了の条件**
- ボタンを押すと、右クリックメニューの入力文に「MuseLink」グループで出る。
- 2回押しても重複しない。

### 作業 E：README.md と AGENTS.md の更新

- README.md：連携タスクの通知、ピルの残り時間、入力文の追加ボタンを書き足す。
- AGENTS.md：作業 A〜D で分かった事実と、新しく重複して持つことになった箇所を「注意が必要な場所」に足す。

## 3. 確かめ方

1. 毎回 `npm run check` を実行する。
2. 実機での確認は `npm start` で行う。
   - いつもの `release\win-unpacked\MuseDisplay.exe` が起動していると、二重起動を防ぐ仕組みで `npm start` 側がすぐ終了する。止めてよいかをユーザーに確認してから止める。
3. 承認待ちを出すには、muse.ai の Muse に頼む。
   - コマンドの承認待ち：「PIN が必要な高リスクのダミーコマンドを出して（Write-Output だけの無害なもので）」
   - 連携タスク：作業 D の文に内容を続けて頼む。MuseLink の「タスク確認方式」が「手動確認」（既定）なら、承認待ちになる。
4. ピルの「許可」と PIN 入力は、ユーザーにやってもらう。AI が PIN を入れてはいけない。
5. 試し終わった連携タスクは、承認コンソールで「拒否」してもらうか、期限切れ（10分）を待つ。
6. 報告では「確認済み」と「未確認」を分けて書く。

## 4. 残っている未確認の事項（今回の作業の前から）

- ピルの PIN 欄の「OK」で、PIN の入力から許可まで実際に通るか（MuseLink v0.7.0 で）。
- `assets/approval.wav` に未コミットの変更がある。今回の作業とは無関係で、内容は未確認。コミットも元に戻すこともしないこと。
