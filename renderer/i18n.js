'use strict';
// 表示言語（日本語／英語）の切り替え。
// - 日本語の文言をそのままキーにし、英語のときだけ下の EN で置き換える
//   （コードは日本語のまま読める。EN に無い文言は日本語のまま出る）。
// - 言語の設定は localStorage の museDisplayLanguage（auto / ja / en）。
//   auto（既定）は OS の言語に合わせる（日本語以外なら英語）。
// - メインプロセス（main.js）は require して使い、言語は画面側から
//   window.museDisplay.setLanguage で受け取る（localStorage を読めないため）。
// - 画面側は <script src="i18n.js"> で読み込み、window.i18n として使う。
(function (root) {
  const LANG_KEY = 'museDisplayLanguage';

  // 日本語 → 英語。{name} は t() の vars で差し込む
  const EN = {
    // ---- ウィンドウ名・トレイ・通知（main.js） ----
    'MuseDisplay 設定': 'MuseDisplay Settings',
    'MuseDisplay 承認': 'MuseDisplay Approval',
    'MuseDisplay 吹き出し': 'MuseDisplay Bubble',
    'MuseLinkの設定（file-access.json）が見つかりませんでした。': 'MuseLink settings (file-access.json) were not found.',
    'MuseLinkの実行ファイルが見つかりませんでした。': 'The MuseLink executable was not found.',
    'コマンド承認が必要です': 'A command needs your approval',
    '受け入れる': 'Accept',
    '残り {time}': '{time} left',
    'MuseLink 連携タスクの文を追加': 'Add the MuseLink linked-task phrase',
    'MuseLink の連携タスク機能（コマンド実行ではなく POST /agent-tasks）で、ローカルの Agent にタスクを投入して。必須項目は title（1行）、goal、root（許可フォルダの root）、acceptance_criteria（文字列の配列）、out_of_scope（文字列の配列）、idempotency_key（毎回新しい一意の文字列）。内容：\n': 'Use the MuseLink linked-task feature (POST /agent-tasks, not command execution) to submit a task to the local Agent. Required fields: title (one line), goal, root (an allowed folder root), acceptance_criteria (array of strings), out_of_scope (array of strings), idempotency_key (a fresh unique string every time). Details:\n',
    '連携タスク確認待ち': 'Linked task awaiting review',
    '連携タスクの確認待ち：{title}': 'Linked task awaiting review: {title}',
    '逆引き継ぎの確認待ち：{title}': 'Reverse handoff awaiting review: {title}',
    '🤝 連携タスク確認待ち {n}件': '🤝 {n} linked task(s) awaiting review',
    '📣 Muse に知らせる': '📣 Tell Muse',
    'Muse に知らせる': 'Tell Muse',
    '自動で送信できませんでした。入力欄の文を確かめて送信してください: ': 'Could not send automatically. Check the message in the input box and send it: ',
    '【自動】依頼が届いたら、📣 を押さなくても Muse に送信する': '[Automatic] When a handoff arrives, send it to Muse without clicking 📣',
    '【自動】は、入力欄が空のときに、開いているチャットへ1件ずつ送ります。Muse が作業中でも送ります（返答を書いている間は、最長30秒ほど待ちます）。書きかけの文があるときは、📣 を出したまま待ちます。【手動】のチェックが無くても送信します。どちらもアカウントごとの設定です。': '[Automatic] sends handoffs to the open chat one by one when the input box is empty, even while Muse is working (while Muse is writing a reply, it waits up to about 30 seconds). If you have a draft, 📣 stays visible and waits. It sends even if [Manual] is off. Both settings are per account.',
    'Muse から結果が戻りました：{title}': 'Muse sent back a result: {title}',
    'Muse が失敗を返しました：{title}': 'Muse reported a failure: {title}',
    '📬 Muse から結果：{title}': '📬 Result from Muse: {title}',
    '📬 Muse が失敗を返しました：{title}': '📬 Muse reported a failure: {title}',
    '（ほか{n}件）': ' (+{n} more)',
    'クリックで、Claude に渡す確認文をコピー': 'Click to copy a message that asks Claude to read this result',
    'Muse の返答の表示をクリア': 'Clear Muse results',
    '✅ コピー済み：{title}': '✅ Copied: {title}',
    '✅ 確認文をコピーしました': '✅ Message copied',
    '⚠️ コピーできませんでした': '⚠️ Could not copy',
    'Muse から返答が届いています。muselink_get_task で {task_id} を確認して、返答の内容を日本語で教えて。返答が「メモに書いた」などファイルを指しているときは、そのファイルの該当部分も読んで。': 'Muse has replied. Check {task_id} with muselink_get_task and tell me what the reply says. If the reply points to a file (such as "written in the notes"), read the relevant part of that file too.',
    '📬 Muse から結果': '📬 Result from Muse',
    '📣 Muse に知らせる：{title}': '📣 Tell Muse: {title}',
    '📣 Muse に知らせる {n}件': '📣 Tell Muse ({n})',
    '📣 {n} の Muse 宛て（押すと {n} を開く）：{title}': '📣 For Muse {n} (click to open {n}): {title}',
    '📣 宛先の画面がありません：{title}': '📣 No window for this Muse: {title}',
    '宛先のアカウント {n} を開くと、そちらの画面にこのボタンが出ます': 'Open account {n}, and this button appears in its window',
    '宛先の Muse の名前の番号が、使えるアカウントの番号にありません': 'The number in this Muse\'s name is not an available account number',
    'Muse に送る一言をチャット入力欄に入れる': 'Put the message for Muse into the chat input',
    'Muse に知らせる逆引き継ぎがあります：{title}': 'A reverse handoff is ready to tell Muse about: {title}',
    'MuseLink に逆引き継ぎ「{title}」（task_id: {task_id}）が届いています。GET /agent/v1/agent-tasks/{task_id} で本文を読んで対応し、終わったら POST /agent/v1/agent-tasks/{task_id}/muse-result で結果を返してください。': 'A reverse handoff "{title}" (task_id: {task_id}) has arrived in MuseLink. Read it with GET /agent/v1/agent-tasks/{task_id}, do the work, and return the result with POST /agent/v1/agent-tasks/{task_id}/muse-result.',
    '【手動】📣 を押したとき、入力欄に入れるだけでなく送信までする': '[Manual] When you click 📣, also send the message instead of only inserting it',
    'MuseLink の逆引き継ぎが送信承認済みで Muse の受け取り待ちのとき、入力欄の上に「📣 Muse に知らせる」が出ます。押すと Muse に送る一言が入力欄に入ります（既定では送信しません）。': 'When a MuseLink reverse handoff has been approved and is waiting for Muse to pick it up, "📣 Tell Muse" appears above the input box. Clicking it puts a message for Muse into the input box (it is not sent by default).',
    '連携タスクの確認待ち（クリックで承認コンソールを開く）': 'Linked task awaiting review (click to open the approval console)',
    'Muse 完了': 'Muse finished',
    '作業が終わったよ。': 'The work is done.',
    'Muse チャットで確認待ち': 'Muse is waiting for you in the chat',
    'チャットに選択肢や確認が出てるよ。答えてね。': 'The chat is showing choices or a question. Please answer.',
    'MuseDisplay を表示': 'Show MuseDisplay',
    '承認フロートを開く（🛡️）': 'Open approval float (🛡️)',
    '配信中モードの切替（📡）': 'Toggle streaming mode (📡)',
    '返信の読み上げ オン／オフ（🗣）': 'Read replies aloud on/off (🗣)',
    '音声入力 オン／オフ（🎤）': 'Voice input on/off (🎤)',
    '設定を開く（⚙）': 'Open settings (⚙)',
    'アカウント': 'Accounts',
    'アカウント {n}（この画面）': 'Account {n} (this window)',
    'アカウント {n} を開く': 'Open account {n}',
    '宛先：{name}': 'To: {name}',
    '終了': 'Quit',
    'MuseLink専用 Muse表示アプリ': 'Muse display app for MuseLink',
    'MuseLink が応答していません': 'MuseLink is not responding',
    'MuseLink を開いて、接続が止まって（一時停止して）いないか確かめてね。': 'Open MuseLink and check that the connection is not stopped (paused).',
    'MuseLink に外からつながりません': 'MuseLink cannot be reached from outside',
    'この PC の MuseLink は動いているけど、トンネル経由で届かないよ。Tailscale と MuseLink の接続を確かめてね。': 'MuseLink is running on this PC, but it cannot be reached through the tunnel. Check Tailscale and the MuseLink connection.',
    'MuseLink の接続が戻りました': 'MuseLink is connected again',
    'Muse からまた操作できるよ。': 'Muse can operate this PC again.',
    'Muse の返信が5分以上進んでいません': 'Muse\'s reply has not moved for over 5 minutes',
    'muse.ai 側で止まっているかも（長いコマンドの実行中のこともあるよ）。止めて送り直してね。': 'It may be stuck on the muse.ai side (or a long command may still be running). Stop it and send again.',
    // 右クリックメニュー
    '入力文を設定…': 'Set up phrases…',
    'ブラウザでGoogle検索「{text}」': 'Search Google for “{text}” in browser',
    'コピー': 'Copy',
    'リンクをブラウザで開く': 'Open link in browser',
    'リンクアドレスをコピー': 'Copy link address',
    '画像をコピー': 'Copy image',
    '画像を保存': 'Save image',
    '画像をブラウザで開く': 'Open image in browser',
    '画像アドレスをコピー': 'Copy image address',
    'メディアをブラウザで開く': 'Open media in browser',
    'メディアアドレスをコピー': 'Copy media address',
    '元に戻す': 'Undo',
    'やり直し': 'Redo',
    '切り取り': 'Cut',
    '貼り付け': 'Paste',
    '削除': 'Delete',
    'すべて選択': 'Select all',
    '戻る': 'Back',
    '進む': 'Forward',
    '再読み込み': 'Reload',
    'このページをブラウザで開く': 'Open this page in browser',
    // 通知音ファイル
    '通知音に使う音声ファイルを選ぶ': 'Choose an audio file for the notification sound',
    '音声ファイル': 'Audio files',
    '対応していない形式です（wav / mp3 / ogg / m4a / aac / flac / webm）。': 'Unsupported format (wav / mp3 / ogg / m4a / aac / flac / webm).',
    'ファイルを読めませんでした。': 'Could not read the file.',
    'ファイルではありません。': 'Not a file.',
    '10MBまでのファイルにしてください。': 'Please use a file of 10 MB or less.',
    '削除対象が不正です。': 'Invalid item to delete.',
    '通知音が不正です。': 'Invalid notification sound.',
    '追加した通知音ファイルが大きすぎます（10MBまで）。': 'The added sound file is too large (10 MB max).',
    '追加した通知音ファイルが見つかりません。': 'The added sound file was not found.',
    'パスが空です。': 'The path is empty.',
    '許可フォルダー一覧に含まれないパスです。': 'This path is not in the allowed folder list.',

    // ---- 読み上げ（tts.js） ----
    '日本語': 'Japanese',
    '英語(米)': 'English (US)',
    '英語(英)': 'English (UK)',
    '英語': 'English',
    '中国語': 'Chinese',
    '韓国語': 'Korean',
    'フランス語': 'French',
    'ドイツ語': 'German',
    '日英混在': 'Japanese/English mix',
    'Google 標準音声': 'Google Standard',
    '標準': 'standard',
    '高音質': 'high quality',
    'ノーマル': 'Normal',
    'COEIROINK話者': 'COEIROINK speaker',
    '（': ' (',
    '話者一覧の取得に失敗しました (HTTP {status})。エンジンが起動しているか確認してください。': 'Failed to get the speaker list (HTTP {status}). Check that the engine is running.',
    'COEIROINK話者一覧の取得に失敗しました (HTTP {status})': 'Failed to get the COEIROINK speaker list (HTTP {status})',
    'Style-Bert-VITS2 モデル一覧の取得に失敗しました (HTTP {status})': 'Failed to get the Style-Bert-VITS2 model list (HTTP {status})',
    '未対応のTTSエンジンです: {engine}': 'Unsupported TTS engine: {engine}',
    'audio_query 失敗 (HTTP {status})。エンジンが起動しているか確認してください。': 'audio_query failed (HTTP {status}). Check that the engine is running.',
    'synthesis 失敗 (HTTP {status})': 'synthesis failed (HTTP {status})',
    'Edge TTS から空の音声が返されました。': 'Edge TTS returned empty audio.',
    'Google TTS 合成エラー (HTTP {status})': 'Google TTS synthesis error (HTTP {status})',
    'Google TTS から空の音声が返されました。': 'Google TTS returned empty audio.',
    '読み上げるテキストが空です。': 'There is no text to read.',
    'Voiceger /tts 合成失敗 (HTTP {status})': 'Voiceger /tts synthesis failed (HTTP {status})',
    'COEIROINKの話者が選択されていません。話者一覧を更新してください。': 'No COEIROINK speaker is selected. Refresh the speaker list.',
    'COEIROINK 合成失敗 (HTTP {status})': 'COEIROINK synthesis failed (HTTP {status})',
    'Style-Bert-VITS2 合成失敗 (HTTP {status})': 'Style-Bert-VITS2 synthesis failed (HTTP {status})',
    'Kokoro TTS 合成失敗 (HTTP {status})': 'Kokoro TTS synthesis failed (HTTP {status})',
    'OpenAI APIキーが設定されていません。読み上げ設定で登録してください。': 'No OpenAI API key is set. Add one in the speech settings.',
    'OpenAI TTS 合成失敗 (HTTP {status})': 'OpenAI TTS synthesis failed (HTTP {status})',
    '音声エンジンから空の音声が返されました。': 'The speech engine returned empty audio.',
    'Microsoft Edge TTS（無料）': 'Microsoft Edge TTS (free)',
    'Google TTS（無料）': 'Google TTS (free)',
    'OpenAI TTS（有料）': 'OpenAI TTS (paid)',

    // ---- 音声入力（voice-input.js） ----
    'リダイレクトが多すぎます': 'Too many redirects',
    'Gemini APIキーが設定されていません': 'No Gemini API key is set',
    '音声認識モデルをダウンロードしています（VAD）': 'Downloading the speech recognition model (VAD)',
    '{name}モデルをダウンロードしています（{size}、初回だけ）': 'Downloading the {name} model ({size}, first time only)',
    '約160MB': 'about 160 MB',
    '約290MB': 'about 290 MB',
    '約870MB': 'about 870 MB',
    '約1GB': 'about 1 GB',
    'モデルファイルが揃いませんでした': 'Some model files are missing',
    '{name} は日本語専用です。英語で話すときは Whisper か Gemini を選んでください': '{name} only understands Japanese. To speak English, choose Whisper or Gemini',

    // ---- メイン画面（renderer.js） ----
    '待機中': 'Idle',
    '作業中': 'Working',
    '承認待ち': 'Waiting for approval',
    '完了': 'Done',
    'エラー': 'Error',
    '「承認お願いします」（音声）': '“Approval, please” (voice)',
    '従来のチャイム': 'Classic chime',
    'ポップ': 'Pop',
    'ベル（ピンポン）': 'Bell (ding-dong)',
    'マリンバ': 'Marimba',
    'ソフト': 'Soft',
    'キラキラ': 'Sparkle',
    'ピピッ（アラート）': 'Beep (alert)',
    '通知音：オフ（クリックでオン）': 'Notification sound: off (click to turn on)',
    '通知音：オン（{sound}／音量{volume}%、クリックでオフ。種類・音量は設定の音声タブ）': 'Notification sound: on ({sound} / volume {volume}%; click to turn off. Change the sound and volume in Settings > Audio)',
    '検': 'Search',
    '読': 'Read',
    '書': 'Write',
    '実': 'Run',
    '・': ' · ',
    '権限なし': 'No permissions',
    'MuseLinkを開く': 'Open MuseLink',
    '登録フォルダー（クリックでパスをチャットへ）': 'Registered folders (click to put the path in the chat)',
    '登録フォルダーがありません。追加はMuseLink側で行ってください。': 'No registered folders. Add folders in MuseLink.',
    '\nクリックでチャット入力欄へ入れる': '\nClick to put it in the chat input',
    '（見つかりません）': ' (not found)',
    'エクスプローラーで開く\n': 'Open in Explorer\n',
    '読み込み中…': 'Loading…',
    'Muse 入力文': 'Muse phrase',
    'チャット入力欄へ入れられなかったため、コピーしました。貼り付けてください: ': 'Could not put it in the chat input, so it was copied. Please paste it: ',
    '返信の読み上げ：オン（クリックでオフ）': 'Read replies aloud: on (click to turn off)',
    '返信の読み上げ：オフ（クリックでオン）': 'Read replies aloud: off (click to turn on)',
    '🎤 あと{n}秒無音で送信します（喋ると数え直し）': '🎤 Sending after {n} more seconds of silence (speaking restarts the count)',
    '🎤 入力欄が変わったので自動送信しませんでした': '🎤 The input changed, so it was not sent automatically',
    '🎤 自動送信できませんでした。Enterを押してください': '🎤 Could not send automatically. Please press Enter',
    '🎤 送信しました（聞き取り中）': '🎤 Sent (listening)',
    '🎤 読み上げを止めました': '🎤 Stopped reading aloud',
    '🎤 次の文へ飛ばしました': '🎤 Skipped to the next sentence',
    '🎤 読み上げ中ではありません': '🎤 Nothing is being read aloud',
    '🎤 承認フロートを開きました': '🎤 Opened the approval float',
    '🎤 戻せる直前の入力がありません': '🎤 There is no recent input to undo',
    '🎤 入力欄が変わっているため戻せませんでした': '🎤 The input has changed, so it could not be undone',
    '🎤 直前の1文を取り消しました': '🎤 Removed the last sentence',
    '🎤 取り消せませんでした': '🎤 Could not undo',
    '🎤 入力欄を消しました': '🎤 Cleared the input',
    '🎤 入力欄を消せませんでした': '🎤 Could not clear the input',
    '🎤 入力欄が空なので送りませんでした': '🎤 The input is empty, so nothing was sent',
    '🎤 Gemini で文字起こしを補正中…': '🎤 Correcting the transcript with Gemini…',
    '🎤 Gemini APIキーを確認してください（原文のまま入力しました）': '🎤 Check your Gemini API key (the original text was entered)',
    '🎤 聞き取り中（入れっぱなし）': '🎤 Listening (always on)',
    '🎤 入力欄へ入れられませんでした（コピー済み）: ': '🎤 Could not put it in the input (copied): ',
    '音声入力：入れっぱなし中（クリックで止める）': 'Voice input: always on (click to stop)',
    '音声入力を入れっぱなしにする': 'Keep voice input on',
    '音声入力：入れっぱなし中（{engine}）{status}（クリックで止める）': 'Voice input: always on ({engine}){status} (click to stop)',
    '（{text}）': ' ({text})',
    '音声入力を入れっぱなしにする（{engine}、喋り終わっても止まらず、確定した文がチャット入力欄に入り、5秒無音で送信します。エンジンと自動送信は設定の音声タブで変更）': 'Keep voice input on ({engine}; it keeps listening after you finish, puts each recognized sentence in the chat input, and sends after 5 seconds of silence. Change the engine and auto-send in Settings > Audio)',
    'ドラッグで移動、ダブルクリックで元の位置に戻る': 'Drag to move, double-click to reset the position',
    'マイクを開けません。マイクの接続とWindowsのマイク設定を確認してください': 'Cannot open the microphone. Check the microphone connection and Windows microphone settings',
    '起動中': 'starting',
    '🎤 音声入力を起動しています': '🎤 Starting voice input',
    '🎤 muse.ai のマイクボタンが見つかりません（チャット画面を開いてください）': '🎤 The muse.ai microphone button was not found (open the chat screen)',
    '聞き取り中': 'listening',
    '🎤 自動送信できませんでした。送信ボタンを押してください': '🎤 Could not send automatically. Please press the send button',
    '読み上げ中は一時停止': 'paused while reading aloud',
    'モデル準備中': 'preparing model',
    '🎤 入力欄へ入れられませんでした: ': '🎤 Could not put it in the input: ',
    'Gemini APIキーが未設定です。設定の音声タブで登録してください': 'No Gemini API key is set. Add one in Settings > Audio',
    'Gemini APIキーが無効か、権限がありません': 'The Gemini API key is invalid or lacks permission',
    'Gemini の利用上限に達しました。しばらく待つか、プランを確認してください': 'The Gemini usage limit was reached. Wait a while or check your plan',
    'Gemini での文字起こしに失敗しました': 'Gemini transcription failed',
    'モデルのダウンロードに失敗しました。ネット接続を確認してください': 'The model download failed. Check your internet connection',
    '再開待ち（{error}）': 'waiting to restart ({error})',
    '自動で入れ直します': 'restarting automatically',
    '🎤 音声入力を入れ直しています': '🎤 Restarting voice input',
    '🎤 音声入力エンジンを{name}に切り替えています': '🎤 Switching the voice input engine to {name}',
    '読み上げ中（「止めて」で止まる）': 'reading aloud (say “stop” to stop)',
    '🎤 読み上げ中です（「止めて」と言うと止まります）': '🎤 Reading aloud (say “stop” to stop)',
    '🎤 読み上げ中は一時停止しています': '🎤 Paused while reading aloud',
    '配信中モード：オン（🎤と読み上げを止めています。クリックか Ctrl+Alt+B で元に戻す）': 'Streaming mode: on (🎤 and reading aloud are stopped. Click or press Ctrl+Alt+B to restore)',
    '配信中モード：🎤と読み上げをまとめて止める（Ctrl+Alt+B）': 'Streaming mode: stop 🎤 and reading aloud together (Ctrl+Alt+B)',
    '📡 配信中モード：🎤と読み上げを止めました': '📡 Streaming mode: stopped 🎤 and reading aloud',
    '📡 配信中モードを終えて、元に戻しました': '📡 Left streaming mode and restored the previous state',
    '🔁 読み上げる直前の返信がありません': '🔁 There is no recent reply to read',
    '🔁 直前の返信をもう一回読みます': '🔁 Reading the last reply again',
    '読み上げに失敗したためGoogle TTSで代替しました：': 'Reading aloud failed, so Google TTS was used instead: ',
    '不明なエラー': 'unknown error',
    '音声合成に失敗しました': 'Speech synthesis failed',
    '読み上げに失敗しました：': 'Reading aloud failed: ',
    'MuseLink が応答していません。MuseLink を開いて、接続が止まって（一時停止して）いないか確かめてください': 'MuseLink is not responding. Open MuseLink and check that the connection is not stopped (paused)',
    'この PC の MuseLink は動いていますが、外（トンネル）からつながりません。Tailscale と MuseLink の接続を確かめてください': 'MuseLink is running on this PC, but cannot be reached from outside (through the tunnel). Check Tailscale and the MuseLink connection',
    'Muse の返信が5分以上進んでいません。MuseLink は応答しているので、muse.ai 側で止まっているかもしれません（長いコマンドの実行中のこともあります）。止めて送り直してください': 'Muse\'s reply has not moved for over 5 minutes. MuseLink is responding, so it may be stuck on the muse.ai side (or a long command may still be running). Stop it and send again',
    'MuseLink は応答しています。Muse の返信も止まっていません（クリックで詳細）': 'MuseLink is responding, and Muse\'s replies are not stuck (click for details)',
    'MuseLink の接続を確かめています': 'Checking the MuseLink connection',
    '🟢 元に戻りました': '🟢 Back to normal',
    '常に最前面：オン（クリックで解除）': 'Always on top: on (click to turn off)',
    '常に最前面：オフ（クリックでオン）': 'Always on top: off (click to turn on)',
    '元のサイズに戻す': 'Restore size',
    '最大化': 'Maximize',
    '🎤 聞き取り中': '🎤 Listening',
    '🔔 承認待ち（下のピルで許可／拒否）': '🔔 Waiting for approval (allow/deny in the pill below)',
    '📡 配信中モード（マイク停止中）': '📡 Streaming mode (microphone stopped)',
    '🎤 マイクは止まっています': '🎤 The microphone is off',
    '🗣 Muse が話しています': '🗣 Muse is speaking',
    '📨 送信しています': '📨 Sending',
    '⏱ あと{n}秒黙ると送信': '⏱ Sending after {n}s of silence',
    '💬 聞き取っています…': '💬 Recognizing…',
    '🎤 自動送信をやめました（入力欄の文はそのまま）': '🎤 Auto-send canceled (the input text is kept)',

    // ---- メイン画面（index.html） ----
    'MuseLink の接続と Muse の返信を見張っています（クリックで詳細）': 'Watching the MuseLink connection and Muse\'s replies (click for details)',
    '承認フロートを開く': 'Open approval float',
    'Museの返信の読み上げ オン／オフ': 'Read Muse\'s replies aloud on/off',
    '読み上げを止める': 'Stop reading aloud',
    '今の文をスキップ（Ctrl+Alt+N）': 'Skip the current sentence (Ctrl+Alt+N)',
    '直前の返信をもう一回読む（Ctrl+Alt+P）': 'Read the last reply again (Ctrl+Alt+P)',
    '登録フォルダー（クリックで一覧、項目クリックでパスをチャットへ）': 'Registered folders (click for the list; click an item to put its path in the chat)',
    'アイコンだけのモード（ミューズ君の絵＋状況説明）': 'Icon-only mode (Muse picture + status)',
    '通知音のオン／オフ': 'Notification sound on/off',
    '常に最前面': 'Always on top',
    'チャットを再読み込み': 'Reload chat',
    'チャットをブラウザで開く': 'Open chat in browser',
    '最小化': 'Minimize',
    '閉じる': 'Close',
    '登録フォルダー': 'Registered folders',
    'アイコンを整頓（順序と位置を元に戻す）': 'Tidy icons (reset order and position)',
    '今の位置を記憶する': 'Remember the current positions',
    '返信の読み上げオン／オフ': 'Read replies aloud on/off',
    'アイコンだけのモードに切り替える': 'Switch to icon-only mode',
    '許可フォルダーのパスを入力欄に入れる': 'Put an allowed folder path in the input',
    '最前面に固定': 'Keep on top',
    '読み上げを次へ': 'Skip to next sentence',
    '読み上げをもう一度': 'Read again',
    '通知音': 'Notification sound',
    'ブラウザで開く': 'Open in browser',
    '稼働表示': 'Status indicator',
    'チャット入力欄の文字を消す': 'Clear the chat input',
    'パソコンを打つミューズ君': 'Muse typing on a computer',
    'ミューズ君': 'Muse',
    'チャット表示に戻る': 'Back to chat view',
    'チャット（muse.ai）を読み込めませんでした。': 'Could not load the chat (muse.ai).',
    '↻で再読み込みするか、↗でブラウザで開いてください。': 'Reload with ↻, or open it in a browser with ↗.',
    '💬 チャットに戻る': '💬 Back to chat',

    // ---- 設定（settings.html / settings.js） ----
    '設定': 'Settings',
    '表示': 'Display',
    '音声': 'Audio',
    '入力文': 'Phrases',
    '状態・診断': 'Status & diagnostics',
    '画面・トレイメニュー・通知の言語です。': 'Language for the screens, tray menu and notifications.',
    'フォントの倍率（チャット）': 'Font scale (chat)',
    'アイコンの大きさ': 'Icon size',
    '▶ 再開': '▶ Resume',
    '再開': 'Resume',
    '「再開」をチャットに入れて送信する': 'Insert "Resume" into the chat and send it',
    '🔁 アプリ再起動': '🔁 Restart app',
    '🔄 アプリを再起動': '🔄 Restart the app',
    '最後に作業したアプリを閉じてソースから起動して': 'Close the last app I worked on and launch it from source',
    '「最後に作業したアプリを閉じてソースから起動して」をチャットに入れて送信する': 'Insert "Close the last app I worked on and launch it from source" into the chat and send it',
    '🐛 バグ探してバグ直して': '🐛 Find bugs and fix them',
    '「バグ探してバグ直して」をチャットに入れて送信する': 'Insert "Find bugs and fix them" into the chat and send it',
    'カスタムボタン': 'Custom buttons',
    '名前と文を設定すると、チャット入力欄の上にボタンが並びます。押すと文をチャットに入れて送信します。': 'Set a name and a message, and a button appears above the chat input. Clicking it inserts the message into the chat and sends it.',
    '＋ ボタンを追加': '+ Add a button',
    'ボタンの名前': 'Button name',
    'アイコン': 'Icon',
    'アイコンを選ぶ': 'Choose an icon',
    '表示': 'Display',
    '動作': 'Action',
    'テキストを送信': 'Send text',
    'テキストを入力だけ': 'Insert text only',
    '「再開」を送信': 'Send "Resume"',
    'Enterで送信': 'Send with Enter',
    '入力欄をクリア': 'Clear input',
    '日時を入力': 'Insert date & time',
    'クリップボードを貼り付け': 'Paste from clipboard',
    '読み上げON/OFF': 'Toggle read-aloud',
    '読み上げを次へ': 'Skip read-aloud',
    '読み上げをもう一度': 'Replay read-aloud',
    '音声入力ON/OFF': 'Toggle voice input',
    '効果音ON/OFF': 'Toggle sounds',
    '設定を開く': 'Open settings',
    'アイコンモードにする': 'Enter icon mode',
    '最前面の固定ON/OFF': 'Toggle always on top',
    '最小化': 'Minimize',
    '最大化／戻す': 'Maximize / restore',
    'チャットを再読み込み': 'Reload chat',
    'チャットをブラウザで開く': 'Open chat in browser',
    'アプリを再起動': 'Restart app',
    'URLを開く': 'Open URL',
    'ファイル・アプリを開く': 'Open file / app',
    '承認を表示': 'Show approval',
    '配信中モードON/OFF': 'Stream mode on/off',
    '許可フォルダーを開く': 'Open allowed folders',
    'アプリを閉じる': 'Close app',
    'アイコンの今の位置を記憶する': 'Memorize current icon positions',
    'アイコン整列順序と位置を戻す': 'Restore icon order and positions',
    'ボタンを整頓': 'Tidy buttons',
    '文字入りボタンを呼び戻す': 'Recall text buttons',
    'アイコン＋文字': 'Icon + text',
    'アイコンのみ': 'Icon only',
    '文字のみ': 'Text only',
    'なし': 'None',
    'ファンシー': 'Fancy',
    '顔': 'Faces',
    'ハートと記号': 'Hearts & symbols',
    '動物': 'Animals',
    '食べ物': 'Food & drink',
    '自然と天気': 'Nature & weather',
    'もの': 'Objects',
    '色': 'Color',
    '色をなしに戻す': 'Reset color to default',
    'ロック': 'Lock',
    '名前と文を設定すると、チャット入力欄の上にボタンが並びます。押すと文をチャットに入れて送信します。アイコンと色も付けられます。「ロック」にチェックを入れると、そのボタンは削除できなくなります。': 'Set a name and a message, and a button appears above the chat input box. Clicking it inserts the message into the chat and sends it. You can also add an icon and a color. Check "Lock" to make that button undeletable.',
    '送る文': 'Message to send',
    '承認PIN（ピルに自動入力）': 'Approval PIN (auto-filled in the pill)',
    '承認PIN（未設定）': 'Approval PIN (not set)',
    '承認PIN（設定済み）': 'Approval PIN (saved)',
    'PINを保存': 'Save PIN',
    '保存しておくと、承認ピルにPIN欄が出たとき自動で入ります。あとはOKを押すだけです。空で保存すると消去します。': 'When saved, the PIN is filled in automatically when the approval pill asks for it — just press OK. Save with an empty field to erase it.',
    '小さく': 'Smaller',
    '大きく': 'Larger',
    'チャット入力欄の上に並ぶアイコンボタンの大きさです。': 'Size of the icon buttons above the chat input box.',
    '小さく（Ctrl+-）': 'Smaller (Ctrl+-)',
    '大きく（Ctrl++）': 'Larger (Ctrl++)',
    '100%に戻す（Ctrl+0）': 'Reset to 100% (Ctrl+0)',
    'Ctrl+＋ / Ctrl+− / Ctrl+0 でも変更できます。': 'You can also use Ctrl+＋ / Ctrl+− / Ctrl+0.',
    'フォント（OSにインストール済みの全部から選択）': 'Font (choose from all fonts installed on the OS)',
    'フォント名で絞り込み': 'Filter by font name',
    '既定（Segoe UI / Yu Gothic UI）': 'Default (Segoe UI / Yu Gothic UI)',
    'メイリオ': 'Meiryo',
    'ＭＳ Ｐゴシック': 'MS PGothic',
    '游明朝': 'Yu Mincho',
    'フォント名を直接入力（空なら上の選択）': 'Type a font name (empty uses the selection above)',
    '例: UD デジタル 教科書体 N-R': 'e.g. UD Digi Kyokasho N-R',
    'あいうえお漢字カタカナ ABC abc 123 ミューズくん': 'The quick brown fox ABC abc 123 あいう漢字',
    'アプリ画面とチャットに適用します。一覧はOSにインストールされているフォント全部です。': 'Applied to the app screens and the chat. The list shows every font installed on the OS.',
    '右上の「招待」を消す': 'Hide “Invite” at the top right',
    'チャット画面の右上にある招待アイコンを隠します。左サイドパネルの「チャット」アイコンは表示します。': 'Hides the invite icon at the top right of the chat. The “Chat” icon in the left side panel stays visible.',
    'ウィンドウの不透明度': 'Window opacity',
    '100%に戻す': 'Reset to 100%',
    '常に最前面（📌）で他の作業の上に重ねて使うとき、少し透けさせられます。': 'Make the window slightly see-through when it stays on top (📌) of other work.',
    '閉じるボタン（×）でシステムトレイに格納する': 'Minimize to the system tray with the close button (×)',
    'オンにすると、×を押しても終了せずタスクトレイで承認監視・見張りを続けます（終了はトレイアイコン右クリックから）。': 'When on, × does not quit; MuseDisplay keeps watching for approvals from the tray (quit from the tray icon\'s right-click menu).',
    'Windows 起動時に自動で開く': 'Open automatically when Windows starts',
    'Windows にサインインしたときに MuseDisplay を自動起動します。': 'Starts MuseDisplay when you sign in to Windows.',
    'Windows にサインインしたときに自動起動します（開発起動ではなく、ビルドした MuseDisplay.exe での利用を推奨）。': 'Starts when you sign in to Windows (recommended with the built MuseDisplay.exe, not a development run).',
    '自動起動の設定に失敗しました：': 'Failed to set auto-start: ',
    '自動起動の設定に失敗しました。': 'Failed to set auto-start.',
    '▶ 試聴': '▶ Preview',
    '＋ 自分の音声ファイルを追加': '＋ Add your own audio file',
    '追加した音を削除': 'Remove added sound',
    '承認リクエストや選択肢の確認待ちで鳴る音です。選ぶと試聴します。自分のファイル（wav / mp3 / ogg / m4a 等、10MBまで）はアプリ内にコピーして保存します。': 'Played for approval requests and when choices are waiting. Selecting one plays it. Your own files (wav / mp3 / ogg / m4a etc., up to 10 MB) are copied into the app.',
    '通知音の音量': 'Notification volume',
    '通知音の音量です。メイン画面の 🔊 でオン／オフもできます。': 'Volume of the notification sound. You can also turn it on/off with 🔊 on the main screen.',
    '自分の音：': 'My sound: ',
    '追加した通知音ファイルを読めませんでした。': 'Could not read the added sound file.',
    '通知音が見つかりません。': 'Notification sound not found.',
    '試聴': 'Preview',
    '試聴に失敗しました：': 'Preview failed: ',
    '試聴の音声を合成中…': 'Preview: synthesizing…',
    '音声ファイルを追加できませんでした。': 'Could not add the audio file.',
    '音声ファイルを追加できませんでした：': 'Could not add the audio file: ',
    '削除できませんでした。': 'Could not remove it.',
    '削除できませんでした：': 'Could not remove it: ',
    'Museの返信を読み上げる': 'Read Muse\'s replies aloud',
    'TTSの種類（AozoraVoiceと同じ11種）': 'TTS engine (the same 11 as AozoraVoice)',
    '話者': 'Voice',
    '話者を更新': 'Refresh voices',
    '話者を読み込み中…': 'Loading voices…',
    '話者一覧を取得できませんでした': 'Could not get the voice list',
    '話者一覧を取得できませんでした：': 'Could not get the voice list: ',
    '既定の話者（{name}）': 'Default voice ({name})',
    '話者未取得': 'No voices loaded',
    '英語の文の話者': 'Voice for English sentences',
    '同じ話者で読む': 'Use the same voice',
    'かな・漢字を含まない英語の文だけ、この話者で読みます。VOICEVOX など日本語専用のエンジンは「同じ話者で読む」にしておくのがおすすめです。': 'Only English sentences (with no kana or kanji) are read with this voice. For Japanese-only engines such as VOICEVOX, “Use the same voice” is recommended.',
    '音量': 'Volume',
    '読み上げ速度': 'Speech rate',
    '倍': 'x',
    '1.00倍': '1.00x',
    '⏹ 止める': '⏹ Stop',
    '接続先URL': 'Server URL',
    '接続先URLの形式が正しくありません（http:// または https:// で始めてください）。保存していません。': 'Invalid server URL (it must start with http:// or https://). Not saved.',
    'OpenAI APIキー': 'OpenAI API key',
    'OpenAI TTS用（設定済み）': 'For OpenAI TTS (set)',
    'OpenAI TTS用（未設定）': 'For OpenAI TTS (not set)',
    'キーを保存': 'Save key',
    'OpenAI APIキーを保存しました。': 'Saved the OpenAI API key.',
    'OpenAI APIキーを削除しました。': 'Removed the OpenAI API key.',
    'OpenAI APIキーの保存に失敗しました。': 'Failed to save the OpenAI API key.',
    'こんにちは。ミューズくんです。返信の読み上げテストだよ。': 'Hello, this is Muse. This is a test of reading replies aloud.',
    '合成に失敗したためGoogle TTSで代替しました：': 'Synthesis failed, so Google TTS was used instead: ',
    '読み上げの単語読み替え辞書': 'Pronunciation dictionary',
    'よく出る英語や略語を読みやすい言葉へ置き換えます（例：MuseLink → ミューズリンク）。': 'Replaces common words or abbreviations with easier-to-read ones (e.g. MuseLink → Muse Link).',
    '＋ 読み替えを追加': '＋ Add replacement',
    '登録なし。「＋ 読み替えを追加」から追加できます。': 'None yet. Add one with “＋ Add replacement”.',
    '変換前（例: MuseLink）': 'From (e.g. MuseLink)',
    '読み方（例: ミューズリンク）': 'Read as (e.g. Muse Link)',
    '🎤 音声入力エンジン（入れっぱなし）': '🎤 Voice input engine (always on)',
    'ReazonSpeech（既定・軽くて速い、句読点なし）': 'ReazonSpeech (default, light and fast, Japanese only, no punctuation)',
    'Kanaria v1.0（日本語・CPU高速・ローカル）': 'Kanaria v1.0 (Japanese, fast on CPU, local)',
    'Whisper large-v3-turbo（高精度・句読点あり）': 'Whisper large-v3-turbo (accurate, with punctuation)',
    'Haas-ja-v1.5（日本語高精度・句読点あり・ローカル）': 'Haas-ja-v1.5 (accurate Japanese, with punctuation, local)',
    'Gemini Transcribe 1（クラウド・最高精度・有料）': 'Gemini Transcribe 1 (cloud, most accurate, paid)',
    'muse.ai のマイク（クラウド・無料）': 'muse.ai microphone (cloud, free)',
    'ReazonSpeech・Kanaria v1.0・Whisper・Haas-ja-v1.5 はローカル認識で音声はPCの外へ出ません。Kanaria v1.0（約290MB・日本語専用）、Whisper（約1GB）、Haas-ja-v1.5（約870MB・非公式 sherpa-onnx 変換版、日本語専用・逐語モード）は初回だけモデルをダウンロードします。Gemini は話した区間の音声を Google へ送って文字にします（ネット接続とAPIキーが必要、有料：1時間あたり約0.19ドル、無料枠あり）。muse.ai は、チャット画面のマイクボタンを自動で押して使います（音声は Meta の音声認識へ送られます。録音中はチャットの入力欄が隠れます）。切り替えは音声入力中でも即時反映されます。': 'ReazonSpeech, Kanaria v1.0, Whisper, and Haas-ja-v1.5 recognize speech locally; audio never leaves your PC. Kanaria v1.0 (about 290 MB, Japanese only), Whisper (about 1 GB), and Haas-ja-v1.5 (about 870 MB; unofficial sherpa-onnx conversion, Japanese only, verbatim mode) download their models the first time. Gemini sends the spoken parts to Google for transcription (needs internet and an API key; paid: about $0.19 per hour, with a free tier). muse.ai presses the chat\'s microphone button automatically (audio goes to Meta\'s speech recognition; the chat input is hidden while recording). Switching takes effect immediately, even during voice input.',
    '🎤 音声入力で話す言語': '🎤 Language you speak',
    '表示言語に合わせる': 'Same as display language',
    'Whisper と Gemini は英語も認識できます。ReazonSpeech・Kanaria v1.0・Haas-ja-v1.5 は日本語専用です。muse.ai のマイクは muse.ai 側の設定に従います。': 'Whisper and Gemini also recognize English. ReazonSpeech, Kanaria v1.0, and Haas-ja-v1.5 are Japanese only. The muse.ai microphone follows muse.ai\'s own settings.',
    'Gemini APIキー（Gemini 音声認識・文字起こし補正で共用）': 'Gemini API key (shared by Gemini recognition and transcript correction)',
    'Gemini用（設定済み）': 'For Gemini (set)',
    'Gemini用（未設定）': 'For Gemini (not set)',
    'Google AI Studio で発行したキー。暗号化して保存します（空で保存すると削除）。': 'A key issued in Google AI Studio. It is stored encrypted (saving an empty value removes it).',
    'Gemini APIキーを保存しました。': 'Saved the Gemini API key.',
    'Gemini APIキーを削除しました。': 'Removed the Gemini API key.',
    'Gemini APIキーの保存に失敗しました。': 'Failed to save the Gemini API key.',
    'Gemini で文字起こしを補正する（誤変換修正・句読点付与）': 'Correct transcripts with Gemini (fix misrecognitions, add punctuation)',
    'ReazonSpeech などの確定文をチャット入力欄へ入れる前に Gemini で自然な日本語へ整えます（上の Gemini APIキーを使用。失敗時は原文のまま入力します）。': 'Before a recognized sentence goes into the chat input, Gemini cleans it up into natural text (uses the Gemini API key above; on failure the original text is entered).',
    '補正に使う Gemini モデル': 'Gemini model for correction',
    'gemini-2.5-flash-lite（既定・最速・低コスト）': 'gemini-2.5-flash-lite (default, fastest, low cost)',
    'gemini-2.5-flash（高精度）': 'gemini-2.5-flash (more accurate)',
    '補正用のよく使う単語ヒント（任意）': 'Word hints for correction (optional)',
    '例: MuseDisplay, MuseLink, Electron, GitHub': 'e.g. MuseDisplay, MuseLink, Electron, GitHub',
    '固有名詞や技術用語をカンマ区切りで書くと、誤変換を優先的に正しく直します。': 'List proper nouns and technical terms separated by commas, and misrecognitions of them are fixed first.',
    '喋り終わって5秒無音でEnter送信する': 'Press Enter after 5 seconds of silence',
    '音声入力で入った文だけが対象です。途中で喋ると数え直し、入力欄を手で直した場合は自動送信しません。': 'Only text entered by voice input is sent. Speaking restarts the count, and nothing is sent if you edit the input by hand.',
    '右クリックメニューの入力文': 'Right-click menu phrases',
    '右クリックメニューの一番上に並びます。グループ名を付けるとサブメニューにまとまります。「そのまま送信」をオンにすると挿入後にEnter送信します（PIN欄等では自動送信しません）。': 'Shown at the top of the right-click menu. Phrases with a group name are grouped into a submenu. With “Send immediately” on, Enter is pressed after inserting (never in PIN fields and the like).',
    '＋ 入力文を追加': '＋ Add phrase',
    'まだ入力文がありません。「＋ 入力文を追加」から追加してください。': 'No phrases yet. Add one with “＋ Add phrase”.',
    '例：バグ直して': 'e.g. Fix the bug',
    'グループ名（任意・サブメニューにまとめる）': 'Group name (optional, groups into a submenu)',
    'そのまま送信': 'Send immediately',
    '上へ': 'Move up',
    '下へ': 'Move down',
    '現在の状態': 'Current status',
    '↻ 状態を更新': '↻ Refresh status',
    '📋 診断情報をコピー': '📋 Copy diagnostics',
    '直近の診断ログ（本文・URL・APIキーは含みません）': 'Recent diagnostic log (no message text, URLs or API keys)',
    '🟢 正常': '🟢 OK',
    '⚠ MuseLink 未応答': '⚠ MuseLink not responding',
    '⚠ トンネル未到達': '⚠ Tunnel unreachable',
    '確認中': 'Checking',
    'アプリ': 'App',
    'ビルド版': 'build',
    '開発起動': 'development run',
    '取得失敗': 'Failed to get',
    'MuseLink 接続': 'MuseLink connection',
    '不明': 'Unknown',
    '承認コンソール': 'Approval console',
    'ペアリング済み': 'Paired',
    '未ペアリング／応答なし': 'Not paired / no response',
    'URL未設定': 'URL not set',
    '承認待ち件数': 'Pending approvals',
    '{n} 件（失敗: API {api} / 通信 {net}）': '{n} (failures: API {api} / network {net})',
    '許可フォルダー': 'Allowed folders',
    '{n} 件': '{n}',
    '未検出': 'Not found',
    '返信読み上げ': 'Read replies aloud',
    'オン': 'On',
    'オフ': 'Off',
    '音声入力': 'Voice input',
    '配信中モード': 'Streaming mode',
    '=== MuseDisplay 診断情報 ===': '=== MuseDisplay diagnostics ===',
    '時刻: {time}': 'Time: {time}',
    '--- approval-diag.log (末尾) ---': '--- approval-diag.log (tail) ---',
    '(なし)': '(none)',
    '--- speech-diag (末尾20件) ---': '--- speech-diag (last 20) ---',
    '--- voice-input-diag (末尾20件) ---': '--- voice-input-diag (last 20) ---',
    '診断情報をクリップボードにコピーしました。': 'Copied the diagnostics to the clipboard.',
    'コピーに失敗しました。': 'Copy failed.',

    // ---- 承認ピル（approval-float.html / approval-float.js） ----
    'PIN入力': 'Enter PIN',
    'PIN入力済み・許可／拒否を選んでね': 'PIN entered: choose Allow or Deny',
    '承認待ち {n}件': '{n} approvals waiting',
    'メインウィンドウに戻る': 'Back to the main window',
    '詳細（承認コンソール）を開く／ピルに戻す': 'Open details (approval console) / back to pill',
    '承認コンソールを再読み込み': 'Reload the approval console',
    '閉じる（承認はそのまま残ります）': 'Close (the approval stays pending)',
    '承認PIN': 'Approval PIN',
    'PINを入れて許可する': 'Enter the PIN and allow',
    '許可する': 'Allow',
    '拒否する': 'Deny',
    '許可': 'Allow',
    '拒否': 'Deny',
    '承認コンソールを読み込めませんでした。': 'Could not load the approval console.',
    'MuseLinkで承認コンソールが有効か確認して、再読み込みしてください。': 'Check that the approval console is enabled in MuseLink, then reload.',

    // ---- ミニモードの吹き出し（bubble.html） ----
    'ドラッグで移動': 'Drag to move',
    '話しかけてね': 'Talk to me',
    '入力欄の文をすぐ送信': 'Send the input now',
    '入力欄を空にする': 'Clear the input',
    '自動送信だけやめる（入力欄の文は残す）': 'Cancel auto-send only (keep the input text)',
    'チャット画面に戻る': 'Back to the chat',
    'MuseDisplay（マウスを乗せると広がる）': 'MuseDisplay (hover to expand)',
    '送信': 'Send',
    '消す': 'Clear',
    'やめる': 'Cancel',
    '💬 戻る': '💬 Back',
  };

  let current = null; // 'ja' | 'en'（null なら毎回決める）

  function osLang() {
    try {
      const nav = typeof navigator !== 'undefined' ? navigator : null;
      const l = nav ? String((nav.languages && nav.languages[0]) || nav.language || '') : '';
      return /^ja\b/i.test(l) ? 'ja' : 'en';
    } catch { return 'ja'; }
  }

  // 設定値（auto / ja / en）
  function setting() {
    try {
      const v = typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_KEY) : null;
      return v === 'ja' || v === 'en' ? v : 'auto';
    } catch { return 'auto'; }
  }

  function lang() {
    if (current) return current;
    const s = setting();
    return s === 'auto' ? osLang() : s;
  }

  // メインプロセス用：言語を直接決める
  function setLang(value) {
    current = value === 'en' ? 'en' : value === 'ja' ? 'ja' : null;
  }

  function fill(text, vars) {
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
  }

  function t(ja, vars) {
    const text = lang() === 'en' && Object.prototype.hasOwnProperty.call(EN, ja) ? EN[ja] : ja;
    return fill(text, vars);
  }

  // HTML の固定文言を訳す。元の日本語は覚えておき、日本語に戻すときに使う
  const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
  const originalText = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  let originalTitle = null;
  // 英語 → 日本語（英語で表示中の文言を日本語へ戻すとき用）
  let reverse = null;
  function jaKeyOf(text) {
    if (!reverse) {
      reverse = Object.create(null);
      for (const [ja, en] of Object.entries(EN)) if (!(en in reverse)) reverse[en] = ja;
    }
    return reverse[text] || text;
  }
  function translateText(original) {
    const trimmed = original.trim();
    if (!trimmed) return original;
    const out = t(jaKeyOf(trimmed));
    // 置き換え文の $ を特殊記号として解釈させないよう、関数で返す
    return out === trimmed ? original : original.replace(trimmed, () => out);
  }
  function applyDom(rootEl) {
    if (!originalText || typeof document === 'undefined') return;
    const base = rootEl || document.body;
    if (!base) return;
    const walker = document.createTreeWalker(base, 4 /* NodeFilter.SHOW_TEXT */);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const parent = node.parentElement;
      if (parent && (parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE')) continue;
      if (parent && parent.closest('[data-no-i18n]')) continue;
      let orig = originalText.get(node);
      if (orig === undefined) {
        orig = node.nodeValue;
        originalText.set(node, orig);
      } else if (node.nodeValue !== node.__i18nLast) {
        // 画面側が文言を書き換えていたら、それを新しい原文とする
        orig = node.nodeValue;
        originalText.set(node, orig);
      }
      const next = translateText(orig);
      node.__i18nLast = next;
      if (node.nodeValue !== next) node.nodeValue = next;
    }
    const els = base.querySelectorAll ? base.querySelectorAll('*') : [];
    for (const el of [base, ...els]) {
      if (!el.getAttribute || el.closest('[data-no-i18n]')) continue;
      for (const a of ATTRS) {
        if (!el.hasAttribute(a)) continue;
        const key = `data-i18n-orig-${a}`;
        const cur = el.getAttribute(a);
        if (!el.hasAttribute(key) || el.getAttribute(`data-i18n-last-${a}`) !== cur) el.setAttribute(key, cur);
        const next = translateText(el.getAttribute(key));
        el.setAttribute(`data-i18n-last-${a}`, next);
        if (cur !== next) el.setAttribute(a, next);
      }
    }
    if (base === document.body && document.documentElement) {
      document.documentElement.lang = lang();
      if (originalTitle === null) originalTitle = document.title;
      document.title = t(originalTitle);
    }
  }

  const api = { t, lang, setting, setLang, applyDom, osLang, LANG_KEY, EN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.i18n = api;
}(typeof window !== 'undefined' ? window : globalThis));
