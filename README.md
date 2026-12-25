# MuseDisplay

A Muse display app built exclusively for MuseLink. It shows the muse.ai chat in a small always-resident window and watches the MuseLink approval console (Remote Approval Console) in the background.

When an approval request arrives, it notifies you with a sound and a Windows toast notification, and you can allow or deny it right there from the approval float that appears above the chat. It can also read Muse's replies aloud.

## Supported platforms

Windows is the primary target. Linux is also supported (`npm run dist:linux` builds AppImage / deb packages; the MuseLink launcher candidates include the Linux install locations, and auto-start uses an XDG `~/.config/autostart` entry). It has not yet been verified on real Linux hardware, so there may be differences in display or notification behavior. A macOS build (unsigned zip) is also produced, but it has not been verified on real hardware either.

## Features

### Display language (Japanese / English)

- All UI text — the main window's buttons and interim status displays, Settings, the approval pill, the mini-mode bubble — plus the tray menu, right-click menu, Windows notifications, and dialogs can be switched between Japanese and English
- Choose it in the "Display language / Language" setting on the Display tab of Settings. The default, "Auto", follows the OS language (English unless the OS is Japanese). Changes apply to all windows immediately
- Even when muse.ai or the MuseLink approval screens are displayed in English, approval buttons (Allow / Approve / Deny / Reject) and chat confirmation buttons (Yes / No / Cancel / Run, etc.) are detected. The approval-button matching (regular expressions) has included English from the start and has not been changed
- For the voice input that uses muse.ai's own microphone, the button names in the English UI could not be verified, so likely English names (such as "Stop recording") are also accepted (best guess). If it does not work, please use muse.ai in Japanese

### Chat

- Shows muse.ai in a WebView. The login session is preserved, and the URL of the chat you had open last is restored on the next launch
- Text size can be changed from 50% to 200% (in 10% steps). `Ctrl` + `+` / `-` / `0` also work, and the setting is saved
- The font can be chosen from the fonts installed on the OS, or entered directly by name
- The "Invite" button at the top right and the "Chat" item at the top can be hidden (default: hidden). The "Chat" icon in the left sidebar and the close button of the right sidebar stay visible

### Approval monitoring and the approval float

- Watches the hidden approval console every second, and treats it as a pending approval when the "Allow / Approve" and "Deny" buttons are shown at the same time. A PIN entry field for an approval is also treated as a pending approval
- When a pending approval is detected, it notifies you with a sound and a Windows toast notification, and opens the approval float in front. Even if the MuseLink window comes to the front afterwards, the pill is brought back to the front every second while an approval is pending (the same approval is not re-shown if you closed it manually). Only one toast is shown, with the shortest text, "A command needs your approval"; no additional summary notifications are sent (toasts are limited to approvals, work completion, and the 🟢/⚠/⏳ watcher). If the same approval remains, it re-notifies every minute (an approval expires after 3 minutes). Re-notifications in quick succession are suppressed so detection jitter does not spam you, but when a different approval follows, it is notified once the suppression lifts. Timer throttling is disabled so detection keeps running in the background or while hidden, and the pending-approval cards (`#pending-list`) themselves are also used for detection. A diagnostic log for troubleshooting is kept in `approval-diag.log` (in the user data folder)
- The **approval float** is a large two-row pill-shaped window (140 px tall, width follows the chat input box, up to 980 px) that appears just above the chat input box
  - Right from the pill, you can review the approval details, allow / deny, and enter the PIN
  - The ⤢ button expands it to show the whole approval console (pill / normal / expanded)
  - A position you drag it to is remembered as an offset from the main window
  - When you allow or deny and no approval remains, it closes automatically and returns you to the chat
- The 🛡️ button opens the approval float manually. It shows a badge while an approval is pending
- The pill shows the **time remaining** for the first approval (e.g. "2:25 left"). Under 30 seconds it turns a warning color (no sound)
- **Saved PIN auto-fill and auto-OK**: if you save the approval PIN in Settings, it is filled into the pill's PIN field automatically (and re-filled whenever the field is empty). Once the PIN has been auto-filled, the OK button is pressed automatically after the number of seconds set in "Seconds before PIN auto-OK" on the Display tab of Settings (default: 5 seconds; 0 disables auto-OK). If you type the PIN yourself, it is not pressed automatically
- **Linked-task review requests** (MuseLink v0.7.0 and later): when a new linked task arrives, it notifies you once with the approval sound, a Windows toast, and read-aloud. "🤝 N linked task(s) awaiting review" stays above the chat input box, and clicking it opens the approval console in your browser. Tasks can also be handled in the approval float (pill): enter the PIN in the password field and choose "Accept / Reject"
- **Telling Muse about a reverse handoff** (with a MuseLink whose approval-console state returns `awaiting_muse_handoffs`): when you approve sending a reverse handoff from the local Agent to Muse, "📣 Tell Muse" appears above the chat input box (each new one is announced once with the approval sound and read-aloud). Clicking it puts a short message — explaining how to read the body and how to return the result — into the chat input box (by default it is only inserted; the Phrases tab of Settings can make it send immediately). The button disappears as soon as the message is in the input box (or when Muse picks the handoff up); if the message could not be inserted, the button comes back. With several handoffs, each click inserts the next one. A handoff Muse still has not picked up is shown again after you restart MuseDisplay. The Phrases tab can also make this automatic (off by default, per account): the message is sent to the open chat without a click, once per handoff and one at a time, when the input box is empty — even while Muse is working on a task (while Muse is writing a reply, it waits up to about 30 seconds); handoffs for another account's Muse are never sent from this window. It does not appear with older MuseLink versions that lack this field
- **Notification when Muse returns a result** (with a MuseLink whose approval-console state returns `recent_muse_results`): when Muse returns the result of a reverse handoff, it notifies you once with the approval sound and read-aloud, and shows "📬 Result from Muse: (title)" above the input box (in red when Muse reported a failure). Hovering over the pill shows a summary of the result. Clicking it copies a short message (with the task_id) to paste into Claude so that it reads the result; with several results, each click moves on to the next one that has not been copied. The ✕ next to the pill clears all results, and results that have not been cleared stay on screen even after a restart (for up to 24 hours). When the main window is not in front, a Windows toast is shown too. Results that have been announced are remembered across restarts, so the same result never notifies twice (results that already exist on first use are not announced)
- **Remaining Muse credits**: the tokens left in the current plan (the same figure as "Usage" in muse.ai's settings) are shown as just a number at the top of muse.ai's left panel, refreshed every 3 minutes. Hovering over it shows the plan and the additional tokens. It is hidden when the window is too narrow for the left panel, or when the figure could not be read for 15 minutes
- **"Resume" button**: "▶ Resume" is always shown above the chat input box. Clicking it puts "再開" (Resume) into the chat and sends it right away
- **App restart button** (🔄): restarts MuseDisplay itself (separate from the chat reload ⟳)
- **Auto-resume after allowing**: when you allow from the approval pill (including via the PIN's OK), "再開" (Resume) is sent to the chat automatically. Only one message is sent for consecutive approvals, and if you have a draft in the chat input box, the draft is set aside, only "Resume" is sent, and the draft is then restored. It is not sent for a linked task's "Accept"
- **"Restart app" button**: "🔁 Restart app" is always shown above the chat input box. Clicking it puts "最後に作業したアプリを閉じてソースから起動して" (Close the app I last worked on and launch it from source) into the chat and sends it right away

### Detection of chat choices and confirmations

- Choice buttons (dotted-outline or vertically stacked button groups) and confirmation buttons (Allow / Deny, Yes / No, etc.) on the muse.ai screen are detected, but to keep notifications limited to "A command needs your approval" only, choices and confirmations produce neither a sound nor a toast

### Reading Muse's replies aloud

- Muse's replies start being read aloud sentence by sentence as they arrive, even while still being generated (default: on). The next sentence is synthesized ahead of time during playback, so you do not wait between sentences. The history shown right after launch is not read aloud
- At startup, if the read-aloud setting is on, it is turned off once and turned back on only after the history baseline is established (up to 20 seconds). If it is saved as off, it is not turned on. To avoid re-reading the previous reply right after a restart, a "generating" indicator alone does not count as a new reply; a reply is confirmed by observing a send, or by the body growing several times
- Supported engines (the same 11 as AozoraVoice): VOICEVOX, VOICEVOX Nemo, AivisSpeech, SHAREVOX, COEIROINK, Style-Bert-VITS2, Voiceger, Kokoro TTS, Edge TTS (default), Google TTS, OpenAI TTS (paid)
- Local engines are reached through each engine's HTTP API. The base URL can be changed in Settings
- The OpenAI API key is stored encrypted with `safeStorage`. In environments where encryption is unavailable, it is not written to a file and is kept only for the current session
- 🗣 toggles read-aloud on/off, and ⏹ stops the speech currently playing. ⏭ skips the sentence being read and moves to the next one, and 🔁 reads the previous reply once more
- Register replacement rules (e.g. `MuseLink` → `ミューズリンク`) in the "Speech dictionary" on the Audio tab of Settings, and they are applied before reading
- English replies: sentences in English that contain no kana or kanji are read with the "Voice for English sentences" set in Settings (defaults: Ava Multilingual for Edge TTS, en-US for Google TTS, gpt::en for Voiceger, af_heart for Kokoro. Japanese-only engines such as VOICEVOX keep the same voice). Style-Bert-VITS2 is asked in English, and if the model does not support it, the sentence is read again in Japanese. The wording used when URLs, paths, and code are omitted is also in English. Long replies are split at sentence ends, then commas, then spaces, in that order, so English sentences are less likely to be cut in the middle

### Voice input (always-on)

- Clicking the 🎤 button turns the microphone on and keeps it on. It does not stop when you finish speaking, and even if recognition ends due to silence or an error, it restarts automatically. It stops only when you click 🎤 again, or when microphone permission is missing
- Each finalized sentence goes into the chat input box, and after 5 seconds of silence it is sent with Enter (this can be turned off on the Audio tab of Settings). Speaking again restarts the countdown, and if you edit the input box by hand, it is not auto-sent. The interim transcript is shown at the top center of the input box (with a microphone level meter while recording), and it can be dragged to move it (the position is saved, and a double-click returns it to the original position)
- The on/off state is saved; if it was on when the app closed, it resumes automatically on the next launch
- While a reply is being read aloud or a notification sound is playing, input is paused before playback so the app does not pick up its own voice, and it resumes automatically 3 seconds after playback ends. Sentences finalized right after resuming, and reply-like stock phrases generated from quiet segments, are treated as echo or hallucination and are not put into the input box. It also keeps working behind icon mode
- Recognition is local (sherpa-onnx + Silero VAD, free and offline), and your voice never leaves the PC. Speech is finalized at sentence breaks (a short silence) and put into the input box
- The engine is selectable on the Audio tab of Settings. The default is ReazonSpeech k2 v2 (Japanese only, light and fast; no punctuation, and numbers may come out as kanji numerals). Other local options are Kanaria v1.0 (Japanese only, fast on CPU, Apache-2.0, from `Parakeet-Inc/kanaria`), Whisper large-v3-turbo (with punctuation; may take a few seconds per sentence), and Haas-ja-v1.5 (Japanese only, with punctuation, verbatim mode; unofficial `sherpa-onnx` INT8 conversion from `sakurasui/Haas-ja-v1.5-sherpa-onnx-int8`). Switching takes effect immediately, even during voice input
- The fourth engine, "muse.ai microphone", automatically operates the chat screen's microphone button ("Voice input for message") (free). Your voice is sent through muse.ai to Meta's speech recognition. The end of speech (a short silence) is detected locally, "Stop recording" is pressed, and as soon as the recognized sentence lands in the input box, recording starts again. While recording, the chat input box is hidden, and auto-send uses the "Send" button shown during recording. It may stop working if the muse.ai screen changes
- The third engine, Gemini Transcribe 1, is cloud recognition (highest accuracy, paid: about $0.19 per hour, with a free tier). Only the audio of the segments you spoke is sent to Google's Gemini API. Register a Gemini API key (issued in Google AI Studio) on the Audio tab of Settings. The key is stored encrypted
- Turning on "Correct transcripts with Gemini" on the Audio tab of Settings makes Gemini (default: `gemini-2.5-flash-lite`; higher accuracy: `gemini-2.5-flash`) fix mis-conversions, add punctuation, and remove fillers from finalized sentences from ReazonSpeech and others before they go into the input box. Frequently used proper nouns and technical terms can be passed as "word hints" (on failure, the original text is entered as-is)
- The spoken language can be chosen with "🎤 Spoken language for voice input" on the Audio tab of Settings (default: follow the display language). English can be recognized with Whisper and Gemini (Gemini correction also uses English instructions). ReazonSpeech, Kanaria v1.0, and Haas-ja-v1.5 are Japanese only, so if English is selected, that is indicated on screen. The muse.ai microphone follows muse.ai's own settings
- Only on first use, the recognition models (ReazonSpeech about 160 MB / Kanaria v1.0 about 290 MB / Whisper large-v3-turbo about 1 GB / Haas-ja-v1.5 about 870 MB) are downloaded and stored in the user data folder (progress is shown on screen). From the second time on, no network connection is needed. If the microphone cannot be opened, the reason is shown on screen

### Voice commands

- During voice input, when a whole utterance is exactly one of the following phrases, it is treated as a command instead of being put into the input box (the same words in the middle of a sentence do nothing)
  - "送信" / "送って" (Send it): sends immediately without waiting 5 seconds (sends even when auto-send is off)
  - "消して" / "クリア" (Clear): empties the input box
  - "取り消し" / "1つ戻す" / "戻して" (Undo): deletes only the last sentence entered by voice input, from the end
  - "止めて" / "ストップ" (Stop): stops read-aloud. With ReazonSpeech / Kanaria v1.0 / Whisper / Haas-ja-v1.5 it keeps listening during read-aloud and accepts this command (other words are discarded as read-aloud echo). With Gemini / muse.ai, input is paused during read-aloud, so use the shortcut key or ⏹ instead
  - "次へ" / "スキップ" / "飛ばして" (Skip): skips the sentence currently being read and moves to the next (also accepted during read-aloud with ReazonSpeech / Kanaria v1.0 / Whisper / Haas-ja-v1.5)
  - "もう一回" / "聞き直す" (Repeat): reads the previous reply once more
  - "承認開いて" / "承認画面" (Open approval): opens the approval float (does not press the allow button)
  - "配信モード" (Stream mode): toggles streaming mode on/off
  - They can also be said in English: "send", "clear", "undo", "stop", "skip", "repeat", "open approval", "stream mode" (phrasings like "Send it." also work)

### Watcher (🟢 / ⚠ / ⏳)

- The top button in the button row shows the MuseLink connection and the progress of Muse's replies
  - 🟢: no problems
  - ⚠: MuseLink on this PC is not responding (checked every 5 seconds, after 3 consecutive failures), or the approval console cannot be reached through the tunnel (for 15 consecutive seconds). Check that the MuseLink connection is not paused
  - ⏳: after sending, or while still generating, the reply has not grown for over 5 minutes. A long-running command can also cause this
- The MuseLink check only tests a TCP connection to `127.0.0.1:18790` (it does not use HTTP, so nothing is left in MuseLink's audit log, and no token is used). The port can be changed with the `MUSE_DISPLAY_MUSELINK_PORT` environment variable
- When the state changes, it is shown above the input box, and a Windows toast is also displayed (when it turns ⚠, when it recovers from ⚠, and when it turns ⏳)

### Streaming mode (📡)

- While streaming, 🎤 and reply read-aloud are stopped together. Pressing it again restores the state from before you entered the mode. Even if you restart while in streaming mode, it opens still stopped
- The approval notification sound is not stopped, so that you do not miss approvals

### Shortcut keys

These work while you are using other apps. Keys already used by another app cannot be registered. "Allow" for approvals is intentionally not assigned, because pressing it by mistake would be dangerous.

| Key | Action |
| --- | --- |
| `Ctrl` + `Alt` + `V` | 🎤 Toggle voice input on/off |
| `Ctrl` + `Alt` + `S` | ⏹ Stop read-aloud |
| `Ctrl` + `Alt` + `N` | ⏭ Skip the current sentence |
| `Ctrl` + `Alt` + `P` | 🔁 Read the previous reply again |
| `Ctrl` + `Alt` + `R` | 🗣 Toggle read-aloud on/off |
| `Ctrl` + `Alt` + `B` | 📡 Toggle streaming mode |

### 📁 Folder list

- The 📁 button shows MuseLink's allowed folders in a dropdown, with their permissions (Search / Read / Write / Exec)
- Clicking an item inserts its path into the chat input box (it is not auto-sent). The 📂 button at the right end opens that folder in Explorer
- "Open MuseLink" at the bottom of the list launches the MuseLink app itself. Adding or changing allowed folders is done on the MuseLink side (see "Notes" below)

### Right-click menu

- The same right-click menu is available in every window
- At the top are the phrases (boilerplate texts) you registered in Settings. Items with a group name are collected into a submenu. Clicking one puts it into the chat input box, and items with "Send as-is" enabled (marked with `⏎`) are sent with Enter right away (when you right-click in the approval float's PIN field, the text goes into the PIN field without auto-sending)
- Google search and copy for selected text, operations for links and images, editing operations (cut / copy / paste, etc.), Back / Forward / Reload, and Open in browser are available

### Notification sounds

- You can choose from 8 bundled sounds: "承認お願いします" ("Please approve", a voice prompt; the default), the classic chime, Pop, Bell, Marimba, Soft, Sparkle, and Beep-beep. "Please approve" is meant to be replaced with your own audio file at `assets/approval.wav`; the bundled file is a chime sound. A replaced voice file is personal, so it is not committed to the public repository
- You can add your own audio files (wav / mp3 / ogg / m4a / aac / flac / webm, up to 10 MB). Added files are copied into the app for storage
- The volume can be adjusted. The 🔊 button toggles the notification sound on/off

### Work status notifications

- While work is in progress (`working`), a blinking indicator with elapsed time, like "⏳ Working 0:00", stays at the top center of the screen. When it completes (`done`), the indicator disappears and the notification sound plays
- The `status.json` written by Muse (the agent) is read every 2 seconds. Only when work completes (`done`), and only when the main window is not in front, does it notify you with a toast (nothing is shown while it is focused or pinned in front of you). The approval notification is only the shortest one, "A command needs your approval". See below for the format

### Multiple accounts (up to 8 at the same time)

- MuseDisplay can run up to eight times at once, each with its own muse.ai login. Launching it again starts the next free number (1 → 2 → … → 8); when all eight are running, account 1 comes to the front. To choose the number, launch with `--account=2`, or use "Accounts" in the tray menu or the right-click menu (an account that is already running comes to the front)
- The account number is shown next to the Muse avatar at the top center of the chat, on the mini-mode bubble, and on the taskbar icon (1 blue / 2 green / 3 orange / 4 purple / 5 pink / 6 cyan / 7 brown / 8 gray). On the taskbar the accounts are separate buttons and are not grouped (Windows). On Linux the window icon, and on macOS the Dock icon, has the number (not verified on real hardware; whether the Linux taskbar groups the windows depends on the desktop environment)
- On macOS, opening the app again only brings the running one to the front, so open accounts 2 to 8 from "Accounts" in the tray menu or the right-click menu
- Each account keeps its own login, last opened chat, window position, and settings. The first time one of accounts 2 to 8 is used, it copies account 1's settings and API keys (still encrypted; the approval PIN is not copied), with the always-on microphone turned off. Voice recognition models and added notification sounds are shared
- There is only one MuseLink per PC, so approvals, MuseLink notifications, `status.json`, and the shortcut keys are handled only by the running account with the smallest number. Pairing with the approval console is also per account
- "📣 Tell Muse" appears in the window of the Muse it is meant for. The window is chosen by the number in the Muse's name in MuseLink ("MUSE2" or "2代目" → account 2; no number → account 1), so log in to that Muse with the same account number. If that account is not running, the button appears in the account that handles approvals instead. Clicking it there opens the recipient's account rather than inserting the message, so it never goes to the wrong Muse; the button then moves to that window

### Window

- A small frameless window. Drag ⠿ to move it, double-click to maximize
- You can also grab an empty area of the chat screen (where there is no text, button, or icon) to move it. On text, text selection works as usual; on buttons and the input box, clicks work as usual
- Position, size, maximized state, always-on-top setting, opacity (30–100%), and the minimize-to-tray setting are saved. If a monitor configuration change leaves the saved position off-screen, the position is reset
- It resides in the system tray: clicking the tray icon brings it to the front, and the right-click menu lets you open the approval float, streaming mode, read-aloud, voice input, Settings, and Quit. On the Display tab of Settings you can enable "Minimize to the system tray with the close (×) button" and "Open automatically when Windows starts"
- The Muse icon button switches to "icon-only mode". It shows the app icon (the Muse character artwork) large, as-is, together with the `status.json` status (Idle / Working / Awaiting approval / Done / Error) and a status description. The window shrinks (down to 160×220), and the "💬 Back to chat" button or a double-click restores the original position and size. The mode is saved and restored on the next launch (it can also be specified with the `--icon-mode` / `--chat-mode` arguments). Even in icon mode the chat stays alive in the background, so approval detection, read-aloud, and notifications keep working. The artwork itself is not altered, and no overlaid keyboard or hands are drawn; instead, the icon image itself has an animation that jiggles it slightly up/down and left/right as if it were typing on a PC. It also floats and its shadow stretches and shrinks, and the motion changes with the state (faster while working, larger swings while awaiting approval, stopped on error; it stops when the OS "reduce animations" setting is on). If `assets/icon-typing.mp4` (bundled) is present, icon mode loops that video without sound. If the file is missing, it falls back to the icon image display
- In mini mode (icon-only mode), the main window is hidden and only a small bubble window remains. It is for using the always-on microphone while doing other work (entering mini mode turns the microphone on, except during streaming mode)
  - The bubble's heading shows the current state in color: 🎤 Listening (blue) / 💬 Hearing you (purple) / ⏱ Sends after ○ seconds of silence (orange, with a shrinking ring) / 📨 Sending (green) / 🗣 Muse is speaking (pink) / 🔔 Awaiting approval (red) / Microphone stopped (gray)
  - It shows the last sentence heard and the sentence Muse is reading aloud (subtitles)
  - Buttons: "Send" (send right away), "Clear" (empty the input box), "Cancel" (only during the countdown; cancels just the auto-send and keeps the text), "💬 Back" (return to the chat screen)
  - Normally it is slightly translucent and the mouse passes through it (you can operate the window underneath). Only when the mouse is over the bubble does it become solid and clickable
  - Drag the heading to move it. Near a screen edge it snaps, and the position is remembered for next time (`bubble-position.json`)
  - After about 20 seconds of nothing happening, it shrinks to a small circle (just the status icon). It expands when you start speaking, when the state changes, or when the mouse is over it
  - It is hidden while a full-screen game, video, or presentation is in front, and during streaming mode (full-screen detection checks Windows' `SHQueryUserNotificationState` every 1.5 seconds; it only runs during mini mode)
  - During mini mode, the approval pill appears just below the bubble (or above it if it does not fit)
- External links open in the default browser. Login popups open in a child window with the same session

## Buttons on screen (above the chat input box)

The buttons line up in a row on the frame of the chat input box. When the input box grows, they stay attached to the top edge of the frame. Each button can be grabbed and moved to any position (positions are saved; a double-click returns that button to its original position, and 🧩 returns all of them).

| Button | Action |
| --- | --- |
| 🟢 / ⚠ / ⏳ | Watcher (MuseLink connection and reply progress). Click for details |
| 🛡️ | Open the approval float (with a badge while an approval is pending) |
| 🗣 | Toggle reply read-aloud on/off |
| ⏹ | Stop read-aloud |
| ⏭ | Skip the sentence currently being read |
| 🔁 | Read the previous reply once more |
| 🎤 | Turn always-on voice input on/off (sends with Enter after 5 seconds of silence; can be disabled in Settings) |
| 📡 | Streaming mode (stop 🎤 and read-aloud together / restore them) |
| 📁 | List of MuseLink's allowed folders |
| Muse icon | Switch to icon-only mode (artwork + status description) |
| ⚙ | Open the Settings window |
| 🔊 | Toggle the notification sound on/off |
| 📌 | Toggle always-on-top on/off |
| ↻ | Reload the chat |
| ↗ | Open the chat in the default browser |
| − / □ / × | Minimize / Maximize-Restore / Close |
| 🧹 | Clear the text in the chat input box |
| 🧩 | Return all moved buttons to their original positions |

## Settings window (⚙)

| Tab | Contents |
| --- | --- |
| Display | Display language (Auto / Japanese / English), chat text size, font, whether to hide "Invite", window opacity, minimize to tray with ×, auto-start when Windows starts |
| Audio | Notification sound selection / adding / removing / preview / volume, read-aloud on/off, TTS engine, voice, volume, speed, base URL, OpenAI API key, speech dictionary, voice for English sentences, 🎤 voice input engine (ReazonSpeech / Whisper / Gemini / muse.ai), spoken language for voice input, Gemini API key, Enter-send after 5 seconds of silence |
| Phrases | Add / edit / delete / group the phrases shown in the right-click menu, and the "Send as-is" setting (up to 50). The "Add the MuseLink linked-task phrase" button adds, in one click, a boilerplate text explaining the linked-task submission format (no duplicates). For "📣 Tell Muse", you can also choose here **[Automatic]** (send without a click when a handoff arrives) and **[Manual]** (when you click 📣, also send instead of only inserting) |
| Status & Diagnostics | A list of the MuseLink connection, approval pairing, and audio settings states, plus viewing recent diagnostic logs and copying them to the clipboard |

## Prerequisites

- Windows (notifications use Windows toasts)
- [MuseLink](https://github.com/Aenvo/MuseLink) running
- The approval console (Remote Approval Console) enabled on the MuseLink side, with an approval PIN set
- If you use a local engine for read-aloud, that engine must be running

> If you use the approval console through a public tunnel, setting an approval PIN is strongly recommended.

## Setup

### 1. Set the approval console URL

The approval console URL contains your personal connection endpoint, so it is not embedded in the code. Specify it in one of these ways:

- Set the URL in the `MUSE_DISPLAY_APPROVAL_URL` environment variable
- Create `approval-url.txt` with the URL on a single line. Place it in one of: `%APPDATA%\MuseDisplay`, the same folder as the exe, `%USERPROFILE%\Documents\GitHub\muse-display`, or the project folder

```text
https://<your MuseLink host>/approval
```

`approval-url.txt` is excluded by `.gitignore`, so it never enters the repository.

### 2. Install dependencies and launch

```powershell
npm install
npm start
```

### 3. Pairing

On first use, pairing is required in the approval float. Open the approval float with 🛡️, expand it with ⤢, and enter the one-time pairing code issued on the MuseLink side (valid for 3 minutes) together with the approval PIN.

The approval session is stored in the `persist:approval` partition, so from the next time on it can be used as-is. The chat login session is stored separately in `persist:chat`.

## Work status file (status.json)

This is the file Muse (the agent) writes its work status to. The app reads it every 2 seconds.

- Search locations: the path given by the `MUSE_DISPLAY_STATUS` environment variable, `%USERPROFILE%\Documents\GitHub\muse-display\status.json`, a `status.json` in the same folder as the exe, and a `status.json` in the project folder. If several exist, the most recently updated one is used
- See `status.example.json` for an example of the format

```json
{
  "state": "working",
  "message": "Fixing AozoraVoice",
  "updatedAt": "2026-12-13T09:15:00+09:00"
}
```

| Field | Contents |
| --- | --- |
| `state` | `idle` / `working` / `waiting_approval` / `done` / `error` |
| `message` | A short message (optional). Used as the notification body |
| `updatedAt` | Update time in ISO 8601 format (optional) |

The actual `status.json` is a runtime state file, so it is excluded by `.gitignore`.

## Environment variables

| Variable | Contents |
| --- | --- |
| `MUSE_DISPLAY_APPROVAL_URL` | The approval console URL |
| `MUSE_DISPLAY_STATUS` | Path to `status.json` |
| `MUSE_DISPLAY_MUSELINK_HOME` | MuseLink's settings folder (default: `~/.muse-bridge`) |
| `MUSE_DISPLAY_MUSELINK_PORT` | The MuseLink port the watcher checks (default: 18790) |
| `MUSE_DISPLAY_MUSELINK_PATH` | Path to the MuseLink app itself (`muse-connector.exe`) launched by "Open MuseLink". Specify it when using the portable edition |

## Development & building

```powershell
npm install
npm start          # Launch for development
npm run check      # Syntax check (including injected scripts)
npm run dist:dir   # Build (release\win-unpacked\MuseDisplay.exe)
```

### File layout

| File | Role |
| --- | --- |
| `main.js` | Main process. Window management, notifications, IPC, TTS relaying, reading MuseLink settings, right-click menu |
| `accounts.js` | Running multiple accounts (1–8): separate user data folders, single instance per number, copying settings on first use, deciding which one handles approvals, and passing messages between running accounts |
| `preload.js` | Exposes the API to the renderer as `window.museDisplay` (with contextIsolation enabled) |
| `tts.js` | Speech synthesis module (11 engines) |
| `voice-input.js` | Voice input (always-on). Preparing recognition models, launching the recognition worker, sending to Gemini Transcribe 1 (cloud) |
| `voice-worker.js` | Child process for voice input. Splits utterances with Silero VAD and recognizes locally with ReazonSpeech / Whisper (for Gemini it returns the split audio; for muse.ai it only returns the end of speech) |
| `renderer/index.html`, `renderer.js`, `style.css` | Main screen (chat WebView, hidden WebView for approval detection, button row, folder list) |
| `renderer/approval-float.*` | Approval float |
| `renderer/bubble.html` | Mini-mode bubble (state, heard sentences, subtitles, Send / Clear / Cancel / Back) |
| `renderer/settings.*` | Settings window |
| `renderer/notification-sounds.js` | List of bundled notification sounds |
| `renderer/i18n.js` | Display language (Japanese / English) switching. A translation dictionary keyed by the Japanese strings with `t()`, and `applyDom()` which translates the fixed text in HTML. The main process also `require`s and uses it |
| `assets/` | Icons (`account-N.*` have the account number) and notification sounds (`approval.wav`, `sounds/*.wav`) |

### Storage locations

Accounts 2 to 8 use `%APPDATA%\MuseDisplay-2` to `%APPDATA%\MuseDisplay-8` in place of `%APPDATA%\MuseDisplay` below (except the models and added sounds, which are shared).

- Settings that accounts 2 to 8 copy on first use: `%APPDATA%\MuseDisplay\shared-settings.json`
- Window position, size, and always-on-top setting: `%APPDATA%\MuseDisplay\window-state.json`
- Encrypted API keys (for OpenAI TTS and Gemini voice input): `%APPDATA%\MuseDisplay\tts-settings.json`
- Mini-mode bubble position: `%APPDATA%\MuseDisplay\bubble-position.json`
- Voice input recognition models (Silero VAD, ReazonSpeech, Whisper): `%APPDATA%\MuseDisplay\voice-models`
- Added notification sounds: `%APPDATA%\MuseDisplay\notification-sounds`
- Renderer-side settings (text size, font, notification sound, read-aloud, phrases, etc.): the app's localStorage
- On the packaged edition's first launch, a shortcut with an AppUserModelId is registered in the Start menu (so the app name and icon display correctly in Windows toast notifications)

## Notes

- **Reading MuseLink's allowed folders**: at launch, and each time the 📁 list is opened, the app reads only the permission policy (`~/.muse-bridge/file-access.json`) and the execution switch (`exec_enabled` in `desktop-state.json`) from the MuseLink settings files on the same PC. It never opens token files, and it never writes to the settings or changes the permission scope. Per-token individual scopes are not read, so what is shown is MuseLink's overall permission scope
- **No agent token is used.** The approval console is designed to reject the agent token (the `Authorization` header) so that an agent cannot approve its own requests. This app behaves as a "paired approval device" and uses only the session obtained through pairing
- Detection of pending approvals and choices, and reply read-aloud, work by watching what is displayed on screen (buttons and body text). If the MuseLink or muse.ai screen layout changes, detection may stop working
- The chat shows the muse.ai web screen as-is. A muse.ai account is required to log in and use it
- Edge TTS, Google TTS, and OpenAI TTS send the text to be read to their respective services

## License

MIT

The bundled button icons in `assets/icons/` are Twemoji graphics (© Twitter, Inc. and other contributors), licensed under CC BY 4.0. See `assets/icons/ATTRIBUTION.txt`.
