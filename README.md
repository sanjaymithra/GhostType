# GhostType

GhostType is a lightweight macOS floating utility that types stored text snippets and AI-generated text into any focused application using simulated keystrokes.

It exists to bypass the clipboard entirely. Instead of pasting (which can trigger clipboard inspectors, paste-blocking form controls, or unwanted styling), GhostType types text character-by-character directly into active input fields at configurable speeds.

## Features

- **Floating Ghost Bubble**: An always-on-top, draggable floating icon that stays visible across all macOS Spaces and full-screen apps.
- **5 Configurable Text Slots**: Store and quickly switch between 5 independent text buffers with custom global keyboard shortcuts.
- **Native Unicode Typing Engine**: Injects characters and emojis directly via macOS Core Graphics (`CGEventKeyboardSetUnicodeString`) without clipboard hijacking.
- **Typing Controls**: Character-precise Pause/Resume, Stop (Esc), live speed adjustment (0.1 to 20 Words Per Second), and instant speed modifiers.
- **AI Assist Drawer**: Generate text directly into your slots using either a local offline LLM or custom cloud API endpoints.
- **Background Persistence**: Optional macOS `launchd` LaunchAgent that keeps GhostType alive through external "Quit All Apps" signals with clean single-instance enforcement.

## How It Works

1. Click the floating Ghost bubble (or press `⌘O`) to toggle the snippet editor.
2. Select a slot (1–5) and write or paste your template text.
3. Switch to any target app (browser, code editor, terminal, form).
4. Trigger the slot's global shortcut. GhostType simulates real keystrokes into the focused field.
5. Press your Pause shortcut to pause/resume mid-stream, or press `Esc` to cancel immediately.

## AI Assist

The AI Assist drawer lets you generate text prompts directly into Slot 6:

- **Local Mode (Ollama)**: Connects to local Ollama (`http://localhost:11434`). GhostType discovers installed models automatically and manages the local Ollama background server process with an idle auto-termination timer.
- **API Mode (Generic REST)**: Connects to OpenAI, Anthropic, OpenRouter, or any custom REST endpoint. Supports custom request JSON templates (using `{{prompt}}` and `{{model}}` interpolations) and JSON response path resolution (e.g. `choices.0.message.content`).
- **Secure Key Storage**: API keys are encrypted at rest using macOS Keychain via Electron's `safeStorage`.

## Installation

Download the latest `GhostType-1.0.0-arm64.dmg` from the GitHub Releases page, open the DMG, and drag `GhostType.app` to `/Applications`.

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

- **Runtime**: Electron 31, Node.js
- **Frontend**: Vanilla JavaScript, CSS3 (Glassmorphic dark theme), HTML5
- **Keystroke Injection**: Native Swift binary (`type_unicode.swift`) utilizing macOS `CoreGraphics` & `CGEvent`
- **Local AI**: Ollama REST API (`/api/tags`, `/api/generate`)
- **OS Persistence**: macOS `launchd` user LaunchAgent (`~/Library/LaunchAgents/com.ghosttype.app.plist`)
- **Packaging**: `electron-builder` targeting macOS DMG

## Notes / macOS Permissions

GhostType requires **Accessibility Permissions** to inject keystrokes into other applications:

1. On first launch, GhostType will prompt for Accessibility access.
2. Open **System Settings → Privacy & Security → Accessibility**.
3. Enable **GhostType** (or **Electron** if running from source).

## Project Status

Completed personal macOS utility project.
