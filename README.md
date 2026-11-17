# GhostType

GhostType is a lightweight macOS floating utility that types stored text snippets and AI-generated text into any focused application using simulated keystrokes.

It exists to bypass the clipboard entirely. Instead of pasting (which can trigger clipboard inspectors, paste-blocking form controls, or unwanted styling), GhostType types text character-by-character directly into active input fields at configurable speeds.

## Demo

<video src="https://github.com/sanjaymithra/GhostType/releases/download/v1.2.0/GhostType-Demo.mp4" controls width="100%"></video>

> If the inline player doesn't load in your viewer, [watch or download the demo video](https://github.com/sanjaymithra/GhostType/releases/download/v1.2.0/GhostType-Demo.mp4).

## Features (v1.2.0)

- **Floating Ghost Bubble**: An always-on-top, draggable circular bubble that follows you across all macOS Spaces, monitors, and full-screen apps even when unfocused.
- **Unlimited Dynamic Slots**: Start with 5 slots and add or delete as many as you need from the top bar. Slots `01`–`10` automatically map to `⌘ 1`–`⌘ 0` and re-index automatically when slots are removed; Slot `11+` prompts for a custom hotkey with app-wide conflict detection.
- **Inline Shortcut Editing**: Click the shortcut directly under any slot title to rebind it on the spot, or manage all hotkeys in Settings.
- **Native Unicode Typing Engine**: Injects characters and emojis directly via macOS Core Graphics (`CGEventKeyboardSetUnicodeString`) without clipboard hijacking.
- **Typing Controls**: Character-precise Pause/Resume, Stop (`Esc`), live speed adjustment (0.1 to 20 Words Per Second), and instant speed modifiers.
- **AI Assist Drawer**: Generate text using local Ollama models or custom cloud API endpoints, move responses to any slot via the scrollable slot bar, or inject directly via the dedicated AI Response slot (`⌘ M + ⌘ A`), with clear plain-language error messages.
- **Screenshot & Recording Toggle**: Toggle **Visible in Screenshots & Recordings** in Settings to switch between stealth mode and screen-capture visibility.
- **Background Persistence**: Optional macOS `launchd` LaunchAgent that keeps GhostType alive through external "Quit All Apps" signals with clean single-instance enforcement.

## How It Works

1. Click the floating Ghost bubble to toggle the snippet editor.
2. Select a slot or click **`+`** in the header to add more slots, and write or paste your template text.
3. Switch to any target app (browser, code editor, terminal, form).
4. Trigger the slot's global shortcut (`⌘ 1`–`⌘ 0` by default). GhostType simulates real keystrokes into the focused field.
5. Press your Pause shortcut to pause/resume mid-stream, or press `Esc` to cancel immediately.

## AI Assist

The AI Assist drawer lets you generate text prompts into a dedicated AI Response slot (`⌘ M + ⌘ A`) or move outputs into any of your text slots:

- **Local Mode (Ollama)**: Connects to local Ollama (`http://localhost:11434`). GhostType discovers installed models automatically and manages the local Ollama background server process with an idle auto-termination timer.
- **API Mode (Generic REST)**: Connects to OpenAI, Anthropic, OpenRouter, or any custom REST endpoint. Supports custom request JSON templates (using `{{prompt}}` and `{{model}}` interpolations) and JSON response path resolution (e.g. `choices.0.message.content`).
- **Secure Key Storage**: API keys are encrypted at rest using macOS Keychain via Electron's `safeStorage`.

## Installation

Download `GhostType-1.2.0-arm64.dmg` from the [GitHub Releases](https://github.com/sanjaymithra/GhostType/releases/latest) page, open the DMG, and drag `GhostType.app` to `/Applications`.

> **Note on macOS Gatekeeper**: Because this is an independently built app, right-click `GhostType.app` and choose **Open** on first launch, or approve it under **System Settings → Privacy & Security**.

## Development

```bash
# Clone the repository
git clone git@github.com:sanjaymithra/GhostType.git
cd GhostType

# Install dependencies
npm install

# Compile the native Swift keystroke injector
swiftc -O type_unicode.swift -o type_unicode

# Run in development mode
npm start

# Package macOS DMG
npm run dist
```

## Tech Stack

- **Runtime**: Electron 45, Node.js
- **Frontend**: Vanilla JavaScript, CSS3 (Glassmorphic dark/light themes), HTML5
- **Keystroke Injection**: Native Swift binary (`type_unicode.swift`) utilizing macOS `CoreGraphics` & `CGEvent`
- **Local AI**: Ollama REST API (`/api/tags`, `/api/generate`)
- **OS Persistence**: macOS `launchd` user LaunchAgent (`~/Library/LaunchAgents/com.ghosttype.app.plist`)
- **Packaging**: `electron-builder` targeting macOS DMG

## Notes / macOS Permissions

GhostType requires **Accessibility Permissions** to inject keystrokes into other applications:

1. On first launch, GhostType will prompt for Accessibility access.
2. Open **System Settings → Privacy & Security → Accessibility**.
3. Enable **GhostType** (or **Electron** if running from source).

## What's New in v1.2.0

- Fixed floating bubble & panel persistence across all macOS Spaces, monitors, and full-screen apps while unfocused.
- Fixed floating ghost bubble circular framing and shadow clipping.
- Added unlimited dynamic slots with automatic `Slot 01`–`Slot 10` re-indexing, `⌘ 1`–`⌘ 0` shortcuts, inline shortcut editing, and custom shortcut modal for Slot `11+`.
- Added Settings toggle for **Visible in Screenshots & Recordings**.
- Added scrollable AI "Move to" slot track, hidden scrollbars across views, and human-friendly AI error messages.
- Upgraded Electron runtime to `45.6.1`.
