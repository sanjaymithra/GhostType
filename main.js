const { app, BrowserWindow, ipcMain, screen, systemPreferences, shell, globalShortcut, Menu } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const llmProvider = require('./llm_provider.js');
const ollamaManager = require('./ollama_manager.js');

const fs = require('fs');
const launchAgent = require('./launch_agent.js');

// Enforce strict single application instance
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  console.log('[GhostType] Another GhostType instance is already running. Exiting secondary process.');
  app.exit(0);
}

app.on('second-instance', () => {
  console.log('[GhostType] Second instance attempted to open — focusing existing GhostType window.');
  if (ghostWindow && !ghostWindow.isDestroyed()) {
    ghostWindow.showInactive();
  }
  if (panelWindow && !panelWindow.isDestroyed() && panelWindow.isVisible()) {
    panelWindow.show();
    panelWindow.focus();
  }
});

let ghostWindow = null;
let panelWindow = null;
let contentProtectionEnabled = true;

function applyFloatingBehavior(win, level) {
  if (!win || win.isDestroyed()) return;
  win.setAlwaysOnTop(true, level);
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  win.setContentProtection(contentProtectionEnabled);
}

function createGhostWindow() {
  if (ghostWindow && !ghostWindow.isDestroyed()) {
    applyFloatingBehavior(ghostWindow, 'screen-saver');
    ghostWindow.showInactive();
    return ghostWindow;
  }

  // 1. Create the persistent floating Ghost Bubble window
  ghostWindow = new BrowserWindow({
    width: 64,
    height: 64,
    focusable: false,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false,
  });

  ghostWindow.loadFile(path.join(__dirname, 'renderer', 'ghost.html'));

  // Configure macOS Space & Full-screen behavior for Ghost window
  applyFloatingBehavior(ghostWindow, 'screen-saver');

  // Re-apply floating behavior whenever shown so macOS doesn't drop all-Spaces/full-screen flags
  ghostWindow.on('show', () => {
    applyFloatingBehavior(ghostWindow, 'screen-saver');
  });

  // Show only the Ghost bubble window when ready (without stealing focus)
  ghostWindow.once('ready-to-show', () => {
    if (!ghostWindow || ghostWindow.isDestroyed()) return;
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth } = primaryDisplay.workAreaSize;
    ghostWindow.setPosition(screenWidth - 100, 150);

    applyFloatingBehavior(ghostWindow, 'screen-saver');
    ghostWindow.showInactive();
  });

  ghostWindow.on('closed', () => {
    ghostWindow = null;
  });

  return ghostWindow;
}

function createPanelWindow() {
  if (panelWindow && !panelWindow.isDestroyed()) {
    return panelWindow;
  }

  // 2. Create the main Ghost Type Panel window
  panelWindow = new BrowserWindow({
    width: 640,
    height: 480,
    minWidth: 500,
    minHeight: 400,
    titleBarStyle: 'hiddenInset',
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false, // Hidden on startup
  });

  panelWindow.loadFile(path.join(__dirname, 'renderer', 'panel.html'));

  // Configure macOS Space & Full-screen behavior for Panel window
  applyFloatingBehavior(panelWindow, 'pop-up-menu');

  panelWindow.on('show', () => {
    applyFloatingBehavior(panelWindow, 'pop-up-menu');
  });

  // Center panel on first load
  panelWindow.center();

  // Route any external link clicks to the user's default browser
  panelWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  panelWindow.on('focus', () => {
    if (process.platform === 'darwin' && panelWindow && !panelWindow.isDestroyed()) {
      const isTrusted = systemPreferences.isTrustedAccessibilityClient(false);
      panelWindow.webContents.send('accessibility-status-changed', isTrusted);
    }
  });

  panelWindow.on('closed', () => {
    panelWindow = null;
  });

  return panelWindow;
}

function createWindows() {
  createGhostWindow();
  createPanelWindow();
}

// Drag State Offsets for Ghost window
let dragOffset = { x: 0, y: 0 };

// IPC for custom JS-based dragging of the Ghost bubble window
ipcMain.on('start-drag', (event) => {
  if (!ghostWindow) return;
  const pos = ghostWindow.getPosition();
  const cursor = screen.getCursorScreenPoint();
  // Store offset of cursor relative to ghost window origin
  dragOffset.x = cursor.x - pos[0];
  dragOffset.y = cursor.y - pos[1];
});

ipcMain.on('drag-window', (event) => {
  if (!ghostWindow) return;
  const cursor = screen.getCursorScreenPoint();
  // Move ghost window matching cursor minus offset
  ghostWindow.setPosition(cursor.x - dragOffset.x, cursor.y - dragOffset.y);
});

// IPC listener for toggling the visibility of the Panel window
ipcMain.on('toggle-panel', (event) => {
  if (!panelWindow || !ghostWindow) return;

  if (panelWindow.isVisible()) {
    panelWindow.hide();
  } else {
    // Determine the current display of the Ghost bubble window
    const ghostBounds = ghostWindow.getBounds();
    const activeDisplay = screen.getDisplayMatching(ghostBounds);
    const panelBounds = panelWindow.getBounds();

    // Position panel on active display if display mismatch
    const panelDisplay = screen.getDisplayMatching(panelBounds);
    if (panelDisplay.id !== activeDisplay.id) {
      const { x: dx, y: dy, width: dw, height: dh } = activeDisplay.workArea;
      const targetX = dx + Math.round((dw - panelBounds.width) / 2);
      const targetY = dy + Math.round((dh - panelBounds.height) / 2);
      panelWindow.setPosition(targetX, targetY);
    }

    panelWindow.show();
    panelWindow.focus();
  }
});

// IPC listener for toggling visibility of the entire app (ghost + panel)
let appHidden = false;
ipcMain.on('toggle-visibility', () => {
  if (!ghostWindow || !panelWindow) return;
  if (appHidden) {
    // Restore: show ghost without stealing focus
    ghostWindow.showInactive();
    appHidden = false;
  } else {
    // Hide everything
    if (panelWindow.isVisible()) panelWindow.hide();
    ghostWindow.hide();
    appHidden = true;
  }
});

// IPC listener to toggle screen-recording / screenshot visibility (Content Protection)
ipcMain.on('set-content-protection', (event, enabled) => {
  contentProtectionEnabled = Boolean(enabled);
  if (ghostWindow && !ghostWindow.isDestroyed()) {
    ghostWindow.setContentProtection(contentProtectionEnabled);
  }
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.setContentProtection(contentProtectionEnabled);
  }
});

// IPC handlers for macOS system Accessibility permission controls
ipcMain.handle('check-accessibility', () => {
  if (process.platform !== 'darwin') return true;
  return systemPreferences.isTrustedAccessibilityClient(false);
});

ipcMain.handle('request-accessibility', () => {
  if (process.platform !== 'darwin') return true;
  return systemPreferences.isTrustedAccessibilityClient(true);
});

ipcMain.on('open-system-settings', () => {
  if (process.platform === 'darwin') {
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
  }
});

ipcMain.on('open-external-url', (event, url) => {
  if (url && (url.startsWith('https://') || url.startsWith('http://'))) {
    shell.openExternal(url);
  }
});

ipcMain.on('relaunch-app', () => {
  app.relaunch();
  app.exit(0);
});

ipcMain.handle('get-app-info', () => {
  return {
    isPackaged: app.isPackaged,
    name: app.name || 'GhostType',
    appPath: app.getAppPath(),
    execPath: process.execPath
  };
});

// Global state for typing engine operations
let typingProcess = null;
let isTypingActive = false;
let isTypingPaused = false;
let savedShortcutsList = []; // Keeps track of registered shortcuts to rebind safely
let currentWPS = 0.5; // Default typing speed (0.5 Words Per Second)
let activeTypingSlotIndex = null; // Track which slot is currently typing
let currentTypingText = '';
let currentTypingCharIndex = 0;
let hideShortcutAccel = 'CommandOrControl+Alt+H'; // default hide/show shortcut
let pauseShortcutAccel = 'CommandOrControl+Alt+P'; // default pause/resume shortcut
let speedModifierAccel = 'Alt'; // default speed modifier (⌥ + 0-9)

function sendToAllWindows(channel, ...args) {
  if (ghostWindow && !ghostWindow.isDestroyed()) {
    ghostWindow.webContents.send(channel, ...args);
  }
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.webContents.send(channel, ...args);
  }
}

// Translate visual key symbols into Electron Accelerators
function parseShortcutToAccelerator(shortcutStr) {
  if (!shortcutStr) return null;

  // Handle default chords mapping (e.g. ⌘ M + ⌘ 1..9, ⌘ M + ⌘ A)
  const defaultChordMatch = shortcutStr.match(/^⌘ M \+ ⌘ ([A-Z0-9])$/);
  if (defaultChordMatch) {
    return `CommandOrControl+Alt+${defaultChordMatch[1]}`;
  }

  // Custom key combinations
  let parts = shortcutStr.split(' ');
  let accelParts = [];
  parts.forEach(p => {
    p = p.trim();
    if (p === '⌘') accelParts.push('CommandOrControl');
    else if (p === '⌥') accelParts.push('Alt');
    else if (p === '⇧') accelParts.push('Shift');
    else if (p === '⌃') accelParts.push('Control');
    else if (p === '+') { /* skip separator */ }
    else if (p) {
      if (p === 'Space') accelParts.push('Space');
      else if (p === '⏎') accelParts.push('Enter');
      else if (p === '⌫') accelParts.push('Backspace');
      else if (p === '⇥') accelParts.push('Tab');
      else if (p === '↑') accelParts.push('Up');
      else if (p === '↓') accelParts.push('Down');
      else if (p === '←') accelParts.push('Left');
      else if (p === '→') accelParts.push('Right');
      else accelParts.push(p.toUpperCase());
    }
  });
  return accelParts.join('+');
}

function isNormalAlphanumeric(char) {
  const code = char.charCodeAt(0);
  return (
    (code >= 97 && code <= 122) || // a-z
    (code >= 65 && code <= 90) ||  // A-Z
    (code >= 48 && code <= 57) ||  // 0-9
    char === ' '                  // space
  );
}

function parseTextIntoBlocks(text) {
  const normalizedText = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = [];
  let currentNormal = [];

  for (const char of normalizedText) {
    if (char === '\n') {
      if (currentNormal.length > 0) {
        blocks.push({ type: 'NORMAL', chars: currentNormal });
        currentNormal = [];
      }
      blocks.push({ type: 'NEWLINE' });
    } else if (isNormalAlphanumeric(char)) {
      currentNormal.push(char);
    } else {
      if (currentNormal.length > 0) {
        blocks.push({ type: 'NORMAL', chars: currentNormal });
        currentNormal = [];
      }
      blocks.push({ type: 'UNICODE', char: char });
    }
  }

  if (currentNormal.length > 0) {
    blocks.push({ type: 'NORMAL', chars: currentNormal });
  }

  return blocks;
}

function runAppleScriptProcess(scriptContent) {
  return new Promise((resolve, reject) => {
    if (!isTypingActive) {
      resolve();
      return;
    }
    
    typingProcess = spawn('osascript', ['-']);
    
    typingProcess.on('error', (err) => {
      reject(err);
    });
    
    typingProcess.on('exit', (code) => {
      typingProcess = null;
      resolve();
    });
    
    typingProcess.stdin.write(scriptContent);
    typingProcess.stdin.end();
  });
}

function runNativeUnicodeProcess(char) {
  let escapedChar = char;
  if (char === '"') {
    escapedChar = '\\"';
  } else if (char === '\\') {
    escapedChar = '\\\\';
  }
  
  const script = `tell application "System Events"
    set frontmostProcess to first process whose frontmost is true
    set focusedElement to value of attribute "AXFocusedUIElement" of frontmostProcess
    if focusedElement is not missing value then
        set value of attribute "AXSelectedText" of focusedElement to "${escapedChar}"
    end if
end tell`;

  return runAppleScriptProcess(script);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setSpeedDecile(decile) {
  // decile: 1..10 (where key 0 is decile 10 = 100%)
  const fraction = decile / 10;
  const newWPS = Math.round((20.0 * fraction) * 10) / 10;
  currentWPS = newWPS;
  sendToAllWindows('speed-updated', newWPS, Math.round(fraction * 100));
}

function getTypeUnicodeBin() {
  if (app.isPackaged) {
    const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked', 'type_unicode');
    if (fs.existsSync(unpacked)) {
      return unpacked;
    }
  }
  const localBin = path.join(__dirname, 'type_unicode');
  if (fs.existsSync(localBin)) {
    return localBin;
  }
  return path.join(process.resourcesPath, 'app.asar.unpacked', 'type_unicode');
}

function safeWriteToProcess(proc, data) {
  if (!proc || !proc.stdin || proc.stdin.destroyed || !proc.stdin.writable || proc.killed) {
    return false;
  }
  try {
    proc.stdin.write(data);
    return true;
  } catch (err) {
    return false;
  }
}

// Starts or resumes typing simulation with exact character-index tracking
async function startTyping(text, slotIndex, startIndex = 0) {
  if (isTypingActive) {
    console.log("Typing is already active. Ignoring trigger.");
    return;
  }

  isTypingActive = true;
  isTypingPaused = false;
  activeTypingSlotIndex = slotIndex;
  currentTypingText = text;
  currentTypingCharIndex = startIndex;

  console.log(`[GhostType] startTyping slot ${slotIndex}, length: ${text.length}, startIndex: ${startIndex}`);
  sendToAllWindows('typing-status', 'TYPING', slotIndex, currentTypingCharIndex, text.length);

  // Register escape key globally for immediate cancellation
  try {
    globalShortcut.register('Escape', () => {
      console.log("[GhostType] Global Escape triggered -> cancelTyping()");
      cancelTyping();
    });
    globalShortcut.register('Esc', () => {
      console.log("[GhostType] Global Esc triggered -> cancelTyping()");
      cancelTyping();
    });
  } catch (err) {
    console.error("Failed to register Escape cancel hook", err);
  }

  // Delay before typing begins: 400ms on first trigger, 200ms on resume
  await sleep(startIndex === 0 ? 400 : 200);

  // Check if cancelled/paused during initial delay
  if (!isTypingActive || isTypingPaused) return;

  const normalizedText = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const chars = Array.from(normalizedText);

  try {
    const binPath = getTypeUnicodeBin();
    console.log(`[GhostType] Spawning type_unicode binary: ${binPath}`);
    typingProcess = spawn(binPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    
    typingProcess.on('error', (err) => {
      console.error("[GhostType] type_unicode process spawn error:", err);
    });
    typingProcess.on('exit', (code, signal) => {
      console.log(`[GhostType] type_unicode exited with code=${code}, signal=${signal}`);
    });
    if (typingProcess.stderr) {
      typingProcess.stderr.on('data', (d) => {
        console.error(`[GhostType] type_unicode stderr: ${d.toString().trim()}`);
      });
    }
    if (typingProcess.stdin) {
      typingProcess.stdin.on('error', (err) => {
        console.error("[GhostType] type_unicode stdin error:", err);
      });
    }

    for (let i = startIndex; i < chars.length; i++) {
      if (!isTypingActive || isTypingPaused || !typingProcess) {
        currentTypingCharIndex = i;
        break;
      }

      currentTypingCharIndex = i;
      const char = chars[i];
      const b64 = Buffer.from(char, 'utf8').toString('base64');
      const command = `B64:${b64}\n`;

      const written = safeWriteToProcess(typingProcess, command);
      if (!written) {
        break;
      }

      currentTypingCharIndex = i + 1;

      // Dynamic speed delay calculated per character — changes take effect immediately
      const delayMs = (1 / (currentWPS * 5)) * 1000;
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  } catch (err) {
    console.error("Error during typing execution:", err);
  } finally {
    if (typingProcess) {
      const proc = typingProcess;
      typingProcess = null;
      try {
        if (proc.stdin && !proc.stdin.destroyed) {
          proc.stdin.write('EXIT\n');
          proc.stdin.destroy();
        }
        proc.kill('SIGTERM');
      } catch (e) {}
    }

    if (isTypingPaused) {
      try {
        globalShortcut.unregister('Escape');
        globalShortcut.unregister('Esc');
      } catch (e) {}
      rebindAllShortcuts();
      sendToAllWindows('typing-status', 'PAUSED', slotIndex, currentTypingCharIndex, chars.length);
    } else {
      const wasTyping = isTypingActive;
      isTypingActive = false;
      isTypingPaused = false;
      const completedSlot = activeTypingSlotIndex;
      activeTypingSlotIndex = null;
      currentTypingText = '';
      currentTypingCharIndex = 0;

      try {
        globalShortcut.unregister('Escape');
        globalShortcut.unregister('Esc');
      } catch (e) {}

      rebindAllShortcuts();

      if (wasTyping) {
        sendToAllWindows('typing-status', 'COMPLETED', completedSlot);
      }
    }
  }
}

function togglePauseTyping() {
  console.log(`[GhostType] togglePauseTyping: isTypingActive=${isTypingActive}, isTypingPaused=${isTypingPaused}`);
  if (isTypingActive) {
    // Pause currently active typing
    isTypingPaused = true;
    isTypingActive = false;
    const pausedSlot = activeTypingSlotIndex;
    const pausedChar = currentTypingCharIndex;
    const totalLength = currentTypingText ? currentTypingText.length : 0;
    
    if (typingProcess) {
      const proc = typingProcess;
      typingProcess = null;
      try {
        if (proc.stdin) {
          proc.stdin.removeAllListeners('error');
          proc.stdin.on('error', () => {});
          proc.stdin.destroy();
        }
        proc.kill('SIGTERM');
      } catch (e) {}
    }
    sendToAllWindows('typing-status', 'PAUSED', pausedSlot, pausedChar, totalLength);
  } else if (isTypingPaused && currentTypingText && activeTypingSlotIndex !== null) {
    // Resume from exact saved character index
    startTyping(currentTypingText, activeTypingSlotIndex, currentTypingCharIndex);
  }
}

function cancelTyping() {
  console.log(`[GhostType] cancelTyping: activeTypingSlotIndex=${activeTypingSlotIndex}`);
  isTypingActive = false;
  isTypingPaused = false;
  if (typingProcess) {
    const proc = typingProcess;
    typingProcess = null;
    try {
      if (proc.stdin) {
        proc.stdin.removeAllListeners('error');
        proc.stdin.on('error', () => {});
        proc.stdin.destroy();
      }
      proc.kill('SIGTERM');
    } catch (e) {}
  }
  const cancelledSlotIndex = activeTypingSlotIndex;
  activeTypingSlotIndex = null;
  currentTypingText = '';
  currentTypingCharIndex = 0;

  try {
    globalShortcut.unregister('Escape');
    globalShortcut.unregister('Esc');
  } catch (e) {}
  
  rebindAllShortcuts();
  sendToAllWindows('typing-status', 'CANCELLED', cancelledSlotIndex);
}

// Logical toggle and concurrency resolver for hotkeys
function handleShortcutPress(index, slot) {
  if (isTypingActive) {
    if (index === activeTypingSlotIndex) {
      // Toggle cancellation if pressing the same active hotkey again
      cancelTyping();
    } else {
      console.log(`Slot 0${activeTypingSlotIndex + 1} is active. Ignoring Slot 0${index + 1} trigger.`);
    }
  } else if (isTypingPaused) {
    if (index === activeTypingSlotIndex) {
      // Resume if pressing the same paused slot hotkey
      startTyping(currentTypingText, activeTypingSlotIndex, currentTypingCharIndex);
    } else {
      // Cancel paused typing and start selected slot fresh
      cancelTyping();
      startTyping(slot.text, index, 0);
    }
  } else {
    // Fresh start
    startTyping(slot.text, index, 0);
  }
}

// Utility to rebind all saved hotkeys
function rebindAllShortcuts() {
  globalShortcut.unregisterAll();
  const registeredAccelerators = new Set();
  
  const safeRegister = (accel, label, callback) => {
    if (!accel) return;
    if (registeredAccelerators.has(accel)) {
      console.warn(`[Shortcut Collision] Skipping registration for '${label}' because '${accel}' is already registered.`);
      return;
    }
    try {
      const success = globalShortcut.register(accel, callback);
      if (success) {
        registeredAccelerators.add(accel);
      } else {
        console.warn(`Failed to register global shortcut: ${accel} (${label})`);
      }
    } catch (e) {
      console.error(`Error registering shortcut ${accel} (${label}):`, e);
    }
  };

  // 1. Slot shortcuts
  savedShortcutsList.forEach((slot, index) => {
    if (!slot.shortcut) return;
    const accel = parseShortcutToAccelerator(slot.shortcut);
    if (!accel) return;

    const slotLabel = slot.name || (slot.isAI ? 'AI Response' : `Slot ${String(index + 1).padStart(2, '0')}`);
    safeRegister(accel, slotLabel, () => {
      const isTrusted = process.platform !== 'darwin' || systemPreferences.isTrustedAccessibilityClient(false);
      if (isTrusted) {
        const currentSlot = (savedShortcutsList && savedShortcutsList[index]) || slot;
        handleShortcutPress(index, currentSlot);
      } else {
        const { Notification } = require('electron');
        new Notification({
          title: 'Ghost Type',
          body: `Accessibility permission required to type ${slotLabel}.`
        }).show();
        sendToAllWindows('permission-required');
      }
    });
  });

  // 2. Hide/show shortcut
  if (hideShortcutAccel) {
    safeRegister(hideShortcutAccel, 'Hide/Show App', () => {
      if (!ghostWindow || !panelWindow) return;
      if (appHidden) {
        ghostWindow.showInactive();
        appHidden = false;
      } else {
        if (panelWindow.isVisible()) panelWindow.hide();
        ghostWindow.hide();
        appHidden = true;
      }
    });
  }

  // 3. Pause/Resume shortcut
  if (pauseShortcutAccel) {
    safeRegister(pauseShortcutAccel, 'Pause/Resume Typing', () => {
      togglePauseTyping();
    });
  }

  // 4. Speed decile shortcuts (0-9 with modifier)
  if (speedModifierAccel) {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
    keys.forEach((k) => {
      const decile = k === '0' ? 10 : parseInt(k, 10);
      const accel = `${speedModifierAccel}+${k}`;
      safeRegister(accel, `Speed Decile ${decile}`, () => {
        setSpeedDecile(decile);
      });
    });
  }
}

// IPC listener to configure hotkeys dynamically from settings
ipcMain.on('register-shortcuts', (event, slots) => {
  savedShortcutsList = slots;
  rebindAllShortcuts();
});

// IPC listener to update the hide/show shortcut
ipcMain.on('register-hide-shortcut', (event, accel) => {
  hideShortcutAccel = accel;
  rebindAllShortcuts();
});

// IPC listener to update the pause/resume shortcut
ipcMain.on('register-pause-shortcut', (event, accel) => {
  pauseShortcutAccel = accel;
  rebindAllShortcuts();
});

// IPC listener to update the speed modifier shortcut
ipcMain.on('register-speed-modifier', (event, accel) => {
  speedModifierAccel = accel;
  rebindAllShortcuts();
});

// IPC listener to toggle pause/resume
ipcMain.on('toggle-pause-typing', () => {
  togglePauseTyping();
});

// IPC listener to cancel/stop typing
ipcMain.on('cancel-typing', () => {
  cancelTyping();
});

// IPC listener to update the speed dynamically in main process
ipcMain.on('set-wps', (event, wps) => {
  currentWPS = parseFloat(wps) || 0.5;
});

// IPC listener to trigger typing simulation from the Start Typing button
ipcMain.on('trigger-button-typing', (event, text, slotIndex) => {
  handleShortcutPress(slotIndex, { text });
});

// App lifecycle handlers
let isQuittingIntentionally = false;

function quitAppIntentionally() {
  console.log('[GhostType] Quitting intentionally.');
  isQuittingIntentionally = true;
  if (process.platform === 'darwin') {
    try {
      launchAgent.unloadOnly();
    } catch (e) {}
  }
  app.quit();
}

function setupApplicationMenu() {
  const template = [
    {
      label: app.name || 'GhostType',
      submenu: [
        { label: 'About GhostType', role: 'about' },
        { type: 'separator' },
        {
          label: 'Toggle Panel',
          accelerator: 'CommandOrControl+O',
          click: () => {
            if (!panelWindow || !ghostWindow) return;
            if (panelWindow.isVisible()) {
              panelWindow.hide();
            } else {
              panelWindow.show();
              panelWindow.focus();
            }
          }
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        {
          label: 'Quit GhostType',
          accelerator: 'Command+Q',
          click: () => {
            quitAppIntentionally();
          }
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' }
      ]
    }
  ];
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// Right-click context menu on the floating Ghost bubble
ipcMain.on('show-ghost-context-menu', () => {
  if (!ghostWindow) return;
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Panel',
      click: () => {
        if (panelWindow) {
          panelWindow.show();
          panelWindow.focus();
        }
      }
    },
    {
      label: 'Hide GhostType',
      click: () => {
        if (panelWindow) panelWindow.hide();
        if (ghostWindow) ghostWindow.hide();
        appHidden = true;
      }
    },
    { type: 'separator' },
    {
      label: 'Quit GhostType',
      click: () => {
        quitAppIntentionally();
      }
    }
  ]);
  contextMenu.popup({ window: ghostWindow });
});

// Explicit user quit from Settings or UI
ipcMain.on('quit-app', () => {
  quitAppIntentionally();
});

// Auto-relaunch / LaunchAgent IPC handlers
ipcMain.handle('get-autolaunch', () => {
  return launchAgent.isEnabled();
});

ipcMain.handle('set-autolaunch', (event, enabled) => {
  if (enabled) {
    return launchAgent.installAndLoad(app);
  } else {
    return launchAgent.unloadAndRemove();
  }
});

app.on('before-quit', (event) => {
  if (!isQuittingIntentionally) {
    console.log('[GhostType] Blocked external/unintended quit request (e.g. AppleScript or Quit All Apps utility).');
    event.preventDefault();
    return;
  }
  globalShortcut.unregisterAll();
});

app.whenReady().then(() => {
  // Run as a macOS accessory app so floating panels follow across all Spaces and Full-Screen apps even when unfocused
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide();
  }

  setupApplicationMenu();
  
  // Ensure LaunchAgent is installed and loaded on startup by default
  if (process.platform === 'darwin') {
    try {
      launchAgent.installAndLoad(app);
    } catch (e) {
      console.warn('[GhostType] Auto-relaunch init error:', e);
    }
  }

  createWindows();

  app.on('activate', function () {
    if (!ghostWindow || ghostWindow.isDestroyed()) {
      createGhostWindow();
    } else {
      ghostWindow.showInactive();
    }
    if (!panelWindow || panelWindow.isDestroyed()) {
      createPanelWindow();
    }
    if (process.platform === 'darwin' && panelWindow && !panelWindow.isDestroyed()) {
      const isTrusted = systemPreferences.isTrustedAccessibilityClient(false);
      panelWindow.webContents.send('accessibility-status-changed', isTrusted);
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});


// --- AI ASSIST INTEGRATION ---
ipcMain.handle('ai-save-key', (event, key) => {
  return llmProvider.encryptKey(key);
});
ipcMain.handle('ai-get-key', (event, encryptedHex) => {
  return llmProvider.decryptKey(encryptedHex);
});
function formatFriendlyAIError(rawMessage, mode, modelName, installedModels = null) {
  const msg = String(rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (mode === 'local') {
    if (Array.isArray(installedModels) && installedModels.length === 0) {
      return 'No Ollama models are installed yet. Please install a model in Ollama (for example: ollama pull llama3.2) and try again.';
    }
    if (lower.includes('not found') || lower.includes('404') || lower.includes('ollama pull')) {
      const target = modelName || 'this model';
      return `The selected model ("${target}") is not installed in Ollama. Please pick an installed model in Settings or install it in Ollama first.`;
    }
    if (lower.includes('econnrefused') || lower.includes('fetch failed') || lower.includes('not running') || lower.includes('connect')) {
      return 'Ollama is not running or could not be reached. Please start Ollama and try again.';
    }
  } else {
    if (lower.includes('401') || lower.includes('403') || lower.includes('unauthorized') || lower.includes('invalid api key') || lower.includes('api key')) {
      return 'Your API key looks missing or invalid. Please check your AI API settings.';
    }
    if (lower.includes('404') || lower.includes('model') && lower.includes('not found')) {
      return `The selected API model ("${modelName || 'unknown'}") was not found. Please check the model name in Settings.`;
    }
    if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
      return 'You have hit the API rate limit or quota. Please wait a moment and try again.';
    }
    if (lower.includes('econnrefused') || lower.includes('fetch failed') || lower.includes('enotfound')) {
      return 'Could not reach the AI server. Please check your internet connection and API endpoint.';
    }
  }

  if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('abort')) {
    return 'The AI took too long to respond. Please try again or switch to a faster model.';
  }

  return msg || 'Something went wrong while generating the AI response. Please try again.';
}

ipcMain.handle('ai-generate', async (event, options) => {
  try {
    if (options.mode === 'local') {
      await ollamaManager.startServer();
      ollamaManager.resetIdleTimer();
      let installedModels = null;
      try {
        installedModels = await llmProvider.listLocalModels();
      } catch (_) {}

      if (Array.isArray(installedModels) && installedModels.length === 0) {
        return {
          success: false,
          error: formatFriendlyAIError('', 'local', options.model, installedModels)
        };
      }

      const timeoutSec = options.timeout || options.localTimeout || 120;
      const res = await llmProvider.generateLocal(options.prompt, options.model, timeoutSec);
      return { success: true, text: res };
    } else {
      let apiKey = "";
      if (options.apiConfig && options.apiConfig.encryptedKey) {
        apiKey = llmProvider.decryptKey(options.apiConfig.encryptedKey);
      }
      const res = await llmProvider.generateAPI(
        options.prompt,
        apiKey,
        options.apiConfig.endpoint,
        options.apiConfig.modelName,
        options.apiConfig.reqTemplate,
        options.apiConfig.resPath,
        options.apiConfig.customHeaders
      );
      return { success: true, text: res };
    }
  } catch (err) {
    let installedModels = null;
    if (options.mode === 'local') {
      try { installedModels = await llmProvider.listLocalModels(); } catch (_) {}
    }
    const modelName = options.mode === 'local' ? options.model : (options.apiConfig && options.apiConfig.modelName);
    return {
      success: false,
      error: formatFriendlyAIError(err && err.message, options.mode, modelName, installedModels)
    };
  }
});

ipcMain.handle('ai-list-local-models', async () => {
  try {
    await ollamaManager.startServer();
    const models = await llmProvider.listLocalModels();
    return { success: true, models };
  } catch (err) {
    return { success: false, error: err.message, models: [] };
  }
});
