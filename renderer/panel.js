// Ghost Type Panel Renderer Process Logic

// Default values for the user-editable slots and the dedicated AI Response slot
const DEFAULT_SLOTS = [
  {
    name: "Slot 01",
    text: "Hello, thank you for contacting me. I will get back to you shortly.",
    shortcut: "⌘ 1"
  },
  {
    name: "Slot 02",
    text: "Please review the proposed design document. Let me know if you have any questions or feedback.",
    shortcut: "⌘ 2"
  },
  {
    name: "Slot 03",
    text: "Sounds good! Let's meet at 2:00 PM tomorrow to discuss the next steps.",
    shortcut: "⌘ 3"
  },
  {
    name: "Slot 04",
    text: "Could you check the logs for this error? It seems to be related to database connections.",
    shortcut: "⌘ 4"
  },
  {
    name: "Slot 05",
    text: "GhostType is a minimalist tool for quick text injection and management.",
    shortcut: "⌘ 5"
  }
];

const DEFAULT_AI_SLOT = {
  name: "AI Response",
  text: "",
  shortcut: "⌘ M + ⌘ A",
  isAI: true
};

// App State
let state = {
  slots: [],
  aiSlot: { ...DEFAULT_AI_SLOT },
  currentSlotIndex: 0,
  isRecording: false,
  recordingSlotIndex: null,
  isTyping: false,
  hasAccessibility: false,
  wps: 0.5 // Default typing speed (0.5 Words Per Second)
};

let activeTypingSlot = null;
let typingStatus = 'READY';

// DOM Elements
const elements = {
  textEditor: document.getElementById('text-editor'),
  editorSlotTitle: null,
  activeShortcutBadge: null,
  activeShortcutText: null,
  charCountText: document.getElementById('char-count-text'),
  settingsBtn: document.getElementById('settings-btn'),
  backBtn: document.getElementById('back-btn'),
  settingsView: document.getElementById('settings-view'),
  statusDot: document.getElementById('status-dot'),
  statusText: document.getElementById('status-text'),
  restoreBtn: document.getElementById('restore-btn'),
  primaryActionBtn: document.getElementById('primary-action-btn'),
  slotBtns: document.querySelectorAll('.slot-card'),
  shortcutRows: document.querySelectorAll('.list-row[data-slot-row]'),
  editBtns: document.querySelectorAll('.edit-shortcut-btn'),
  shortcutDisplaySpans: document.querySelectorAll('.list-row[data-slot-row] .shortcut-keys'),

  // Permission UI elements
  permissionModal: document.getElementById('permission-modal'),
  permissionStatusText: document.getElementById('permission-status-text'),
  permissionModalBadge: document.getElementById('permission-modal-badge'),
  permAppNameLabel: document.getElementById('perm-app-name-label'),
  stalePermissionNotice: document.getElementById('stale-permission-notice'),
  copyInstructionsBtn: document.getElementById('copy-instructions-btn'),
  copyBtnLabel: document.getElementById('copy-btn-label'),
  copyBtnIcon: document.getElementById('copy-btn-icon'),
  fixPermissionBtn: document.getElementById('fix-permission-btn'),
  cancelPermissionBtn: document.getElementById('cancel-permission-btn'),
  openSettingsBtn: document.getElementById('open-settings-btn'),
  checkPermissionBtn: document.getElementById('check-permission-btn'),
  relaunchAppBtn: document.getElementById('relaunch-app-btn'),

  // Typing Speed UI elements
  wpsSlider: document.getElementById('wps-slider'),
  wpsValueText: document.getElementById('wps-value-text')
};

// Initialize App
function init() {

  // Load Theme
  let savedTheme = localStorage.getItem('ghosttype_theme');
  if (!savedTheme) {
    savedTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', savedTheme);
  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  if (themeToggleBtn) {
    const icon = themeToggleBtn.querySelector('span');
    if (icon) icon.textContent = savedTheme === 'dark' ? 'light_mode' : 'dark_mode';
    
    themeToggleBtn.addEventListener('click', () => {
      const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
      const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
      
      document.documentElement.setAttribute('data-theme', nextTheme);
      localStorage.setItem('ghosttype_theme', nextTheme);
      
      const btnIcon = themeToggleBtn.querySelector('span');
      if (btnIcon) btnIcon.textContent = nextTheme === 'dark' ? 'light_mode' : 'dark_mode';
    });
  }

  loadState();
  initAILogic();
  renderSlots();
  setupEventListeners();
  initScreenCaptureSetting();
  checkAccessibilityPermission(); // Run permission check on boot

  // Populate dynamic app name in permission dialog (e.g. GhostType in production vs Electron in dev)
  if (window.ghostTypeAPI && window.ghostTypeAPI.getAppInfo) {
    window.ghostTypeAPI.getAppInfo().then((info) => {
      if (info && elements.permAppNameLabel) {
        elements.permAppNameLabel.textContent = info.isPackaged ? 'GhostType' : 'Electron';
      }
    }).catch(() => {});
  }

  // Auto-refresh permission state whenever window regains OS focus
  window.addEventListener('focus', () => {
    checkAccessibilityPermission();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      checkAccessibilityPermission();
    }
  });

  // Listen for push notifications from main process
  if (window.ghostTypeAPI && window.ghostTypeAPI.onAccessibilityStatusChanged) {
    window.ghostTypeAPI.onAccessibilityStatusChanged((isGranted) => {
      updateAccessibilityStatusUI(isGranted);
    });
  }
  
  // Register initial shortcuts globally in main process
  registerShortcutsWithMainProcess();
  
  switchSlot(state.currentSlotIndex, true);
}

// Word count calculation utility
function calculateWordCount(text) {
  const cleanText = text.trim();
  if (!cleanText) return 0;
  return cleanText.split(/\s+/).length;
}

// Load State from LocalStorage
function loadState() {
  try {
    const savedSlots = localStorage.getItem('ghosttype_slots');
    const savedAiSlot = localStorage.getItem('ghosttype_ai_slot');
    const savedIndex = localStorage.getItem('ghosttype_current_slot');
    const savedWPS = localStorage.getItem('ghosttype_wps');
    
    if (savedSlots) {
      state.slots = JSON.parse(savedSlots);
    } else {
      state.slots = JSON.parse(JSON.stringify(DEFAULT_SLOTS));
    }

    if (savedAiSlot) {
      state.aiSlot = { ...DEFAULT_AI_SLOT, ...JSON.parse(savedAiSlot), isAI: true };
    } else if (state.slots.length >= 6 && state.slots[5] && (state.slots[5].shortcut === '⌘ M + ⌘ A' || state.slots[5].isAI)) {
      // Migrate legacy 6th slot (index 5) into dedicated aiSlot
      const legacyAi = state.slots.splice(5, 1)[0];
      state.aiSlot = {
        ...DEFAULT_AI_SLOT,
        ...legacyAi,
        shortcut: (!legacyAi.shortcut || legacyAi.shortcut.includes('CommandOrControl')) ? '⌘ M + ⌘ A' : legacyAi.shortcut,
        isAI: true
      };
    } else {
      state.aiSlot = { ...DEFAULT_AI_SLOT };
    }

    if (!Array.isArray(state.slots) || state.slots.length === 0) {
      state.slots = JSON.parse(JSON.stringify(DEFAULT_SLOTS));
    }

    state.slots = state.slots.map((slot, idx) => {
      let shortcut = typeof slot.shortcut === 'string' ? slot.shortcut : '';
      // Upgrade legacy ⌘ M + ⌘ 1..0 defaults to clean ⌘ 1..0
      if (idx < 10 && (!shortcut || /^⌘ M \+ ⌘ [0-9]$/.test(shortcut))) {
        shortcut = getDefaultSlotShortcut(idx);
      }
      return {
        name: `Slot ${String(idx + 1).padStart(2, '0')}`,
        text: typeof slot.text === 'string' ? slot.text : '',
        shortcut
      };
    });
    
    if (savedIndex !== null) {
      state.currentSlotIndex = parseInt(savedIndex, 10);
      if (isNaN(state.currentSlotIndex) || state.currentSlotIndex < 0 || state.currentSlotIndex >= state.slots.length) {
        state.currentSlotIndex = 0;
      }
    } else {
      state.currentSlotIndex = 0;
    }

    if (savedWPS !== null) {
      state.wps = parseFloat(savedWPS);
      if (isNaN(state.wps) || state.wps < 0.1 || state.wps > 20) {
        state.wps = 0.5;
      }
    } else {
      state.wps = 0.5;
    }

    // Sync speed slider and text in UI
    updateWPSSetting(state.wps, true);

  } catch (err) {
    console.error("Failed to load local state:", err);
    state.slots = JSON.parse(JSON.stringify(DEFAULT_SLOTS));
    state.currentSlotIndex = 0;
    state.wps = 0.5;
  }
  
  // Update Settings UI with loaded shortcuts
  updateSettingsShortcutsUI();
}

// Save State to LocalStorage
function saveState() {
  try {
    localStorage.setItem('ghosttype_slots', JSON.stringify(state.slots));
    localStorage.setItem('ghosttype_ai_slot', JSON.stringify(state.aiSlot));
    localStorage.setItem('ghosttype_current_slot', state.currentSlotIndex.toString());
    
    // Update global registers whenever slots are updated
    registerShortcutsWithMainProcess();
  } catch (err) {
    console.error("Failed to save local state:", err);
  }
}

// Save and sync WPS settings
function updateWPSSetting(wps, syncMain = true) {
  state.wps = wps;
  try {
    localStorage.setItem('ghosttype_wps', wps.toString());
  } catch (e) {
    console.error("Failed to save WPS setting:", e);
  }

  const percent = Math.round((wps / 20.0) * 100);
  if (elements.wpsValueText) {
    elements.wpsValueText.textContent = `${wps.toFixed(1)} WPS • ${percent}%`;
  }
  if (elements.wpsSlider) {
    elements.wpsSlider.value = wps;
  }

  if (syncMain && window.ghostTypeAPI && window.ghostTypeAPI.setWps) {
    window.ghostTypeAPI.setWps(wps);
  }
}

// Triggers hotkey register requests to main process
function registerShortcutsWithMainProcess() {
  if (window.ghostTypeAPI && window.ghostTypeAPI.registerGlobalShortcuts) {
    window.ghostTypeAPI.registerGlobalShortcuts([...state.slots, state.aiSlot]);
  }
}

// Helper to look up a slot by numeric index or 'ai'
function getSlotByKey(slotKey) {
  if (slotKey === 'ai') return state.aiSlot;
  const idx = typeof slotKey === 'number' ? slotKey : parseInt(slotKey, 10);
  return (!isNaN(idx) && state.slots[idx]) ? state.slots[idx] : null;
}

function getSlotDisplayLabel(slotKey) {
  if (slotKey === 'ai') return 'AI Response';
  const idx = typeof slotKey === 'number' ? slotKey : parseInt(slotKey, 10);
  const slot = state.slots[idx];
  return (slot && slot.name) ? slot.name : `Slot ${String(idx + 1).padStart(2, '0')}`;
}

// Default positional shortcut for slots 1..10 (⌘ 1 .. ⌘ 0)
function getDefaultSlotShortcut(index) {
  if (index >= 0 && index < 9) return `⌘ ${index + 1}`;
  if (index === 9) return '⌘ 0';
  return '';
}

// Automatically renumber slot names and re-assign positional shortcuts (1..0)
function reindexSlots() {
  state.slots.forEach((slot, idx) => {
    slot.name = `Slot ${String(idx + 1).padStart(2, '0')}`;
    if (idx < 10) {
      slot.shortcut = getDefaultSlotShortcut(idx);
    }
  });
}

// Render all dynamic slot cards on the first page
function renderSlots() {
  const container = document.getElementById('slots-container');
  if (!container) return;

  // Preserve the active editor container before rebuilding cards
  const editorContainer = document.querySelector('.editor-container');
  if (editorContainer && editorContainer.parentElement) {
    editorContainer.parentElement.removeChild(editorContainer);
  }

  container.innerHTML = '';
  const themes = ['sage', 'lavender', 'cream'];

  if (state.currentSlotIndex >= state.slots.length) {
    state.currentSlotIndex = Math.max(0, state.slots.length - 1);
  }

  state.slots.forEach((slot, index) => {
    const card = document.createElement('div');
    const colorClass = themes[index % themes.length];
    card.className = `soft-card ${colorClass} slot-card${index === state.currentSlotIndex ? ' active' : ''}`;
    card.setAttribute('data-slot', index.toString());

    const header = document.createElement('div');
    header.className = 'card-header';

    const iconDiv = document.createElement('div');
    iconDiv.className = 'icon-container';
    iconDiv.innerHTML = '<span class="material-symbols-outlined">description</span>';

    const infoDiv = document.createElement('div');
    infoDiv.style.flex = '1';
    infoDiv.style.minWidth = '0';

    const titleDiv = document.createElement('div');
    titleDiv.className = 'card-title';
    titleDiv.textContent = `Slot ${String(index + 1).padStart(2, '0')}`;

    const subtitleDiv = document.createElement('div');
    subtitleDiv.className = 'card-subtitle shortcut-text';
    subtitleDiv.textContent = slot.shortcut || 'No shortcut';
    subtitleDiv.title = 'Click to edit shortcut';
    subtitleDiv.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.isRecording && state.recordingSlotIndex === index) {
        stopListening(false);
      } else {
        startListening(index);
      }
    });

    infoDiv.appendChild(titleDiv);
    infoDiv.appendChild(subtitleDiv);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'slot-header-actions';

    const badge = document.createElement('span');
    badge.className = 'slot-status-badge ready';
    badge.textContent = 'Ready';
    actionsDiv.appendChild(badge);

    if (state.slots.length > 1) {
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'slot-delete-btn';
      deleteBtn.title = 'Delete slot';
      deleteBtn.setAttribute('aria-label', `Delete ${titleDiv.textContent}`);
      deleteBtn.innerHTML = '<span class="material-symbols-outlined">close</span>';
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteSlot(index);
      });
      actionsDiv.appendChild(deleteBtn);
    }

    header.appendChild(iconDiv);
    header.appendChild(infoDiv);
    header.appendChild(actionsDiv);
    card.appendChild(header);

    if (index === state.currentSlotIndex && editorContainer) {
      card.appendChild(editorContainer);
    }

    card.addEventListener('click', () => {
      switchSlot(index);
    });

    container.appendChild(card);
  });

  if (elements.textEditor && state.slots[state.currentSlotIndex]) {
    elements.textEditor.value = state.slots[state.currentSlotIndex].text || '';
  }

  renderSettingsShortcuts();
  renderAIPopoverSlots();
  updateCharCount();
  updateStatus();
  updateSlotStatusBadges(typingStatus, activeTypingSlot);
}

function finalizeAddSlot(customShortcut) {
  if (state.slots[state.currentSlotIndex] && elements.textEditor) {
    state.slots[state.currentSlotIndex].text = elements.textEditor.value;
  }

  const nextIndex = state.slots.length;
  state.slots.push({
    name: `Slot ${String(nextIndex + 1).padStart(2, '0')}`,
    text: '',
    shortcut: customShortcut || getDefaultSlotShortcut(nextIndex)
  });
  reindexSlots();
  state.currentSlotIndex = state.slots.length - 1;
  saveState();
  renderSlots();

  const newCard = document.querySelector(`.slot-card[data-slot="${state.currentSlotIndex}"]`);
  if (newCard) {
    newCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  if (elements.textEditor) {
    elements.textEditor.focus();
  }
}

let isRecordingCustomSlotShortcut = false;

function openCustomSlotShortcutModal() {
  const modal = document.getElementById('custom-slot-shortcut-modal');
  const titleEl = document.getElementById('custom-slot-modal-title');
  const box = document.getElementById('custom-slot-shortcut-box');
  const warning = document.getElementById('custom-slot-shortcut-warning');
  const cancelBtn = document.getElementById('custom-slot-cancel-btn');
  if (!modal || !box) return;

  const nextNum = state.slots.length + 1;
  if (titleEl) titleEl.textContent = `Assign Shortcut for Slot ${String(nextNum).padStart(2, '0')}`;
  box.textContent = 'Press Hotkey...';
  if (warning) {
    warning.style.display = 'none';
    warning.textContent = '';
  }

  isRecordingCustomSlotShortcut = true;
  modal.style.display = 'flex';

  const handleKeyDown = (e) => {
    if (!isRecordingCustomSlotShortcut) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === 'Escape') {
      closeModal();
      return;
    }

    const modifierKeys = ['Control', 'Alt', 'Shift', 'Meta'];
    if (modifierKeys.includes(e.key)) {
      const temp = [];
      if (e.ctrlKey) temp.push('⌃');
      if (e.altKey) temp.push('⌥');
      if (e.shiftKey) temp.push('⇧');
      if (e.metaKey) temp.push('⌘');
      box.textContent = temp.join(' ') || 'Press Hotkey...';
      return;
    }

    let keySymbol = e.key.toUpperCase();
    if (e.code === 'Space') keySymbol = 'Space';
    else if (e.key === 'ArrowUp') keySymbol = '↑';
    else if (e.key === 'ArrowDown') keySymbol = '↓';
    else if (e.key === 'ArrowLeft') keySymbol = '←';
    else if (e.key === 'ArrowRight') keySymbol = '→';
    else if (e.key === 'Enter') keySymbol = '⏎';
    else if (e.key === 'Backspace') keySymbol = '⌫';
    else if (e.key === 'Tab') keySymbol = '⇥';

    const parts = [];
    if (e.ctrlKey) parts.push('⌃');
    if (e.altKey) parts.push('⌥');
    if (e.shiftKey) parts.push('⇧');
    if (e.metaKey) parts.push('⌘');
    parts.push(keySymbol);

    const newShortcut = parts.join(' ');
    const conflict = checkAppWideShortcutConflict(newShortcut, null);
    if (conflict.hasConflict) {
      box.textContent = newShortcut;
      if (warning) {
        warning.textContent = `This shortcut is already in use by ${conflict.conflictingFeature}. Please use another shortcut.`;
        warning.style.display = 'block';
      }
      return;
    }

    closeModal();
    finalizeAddSlot(newShortcut);
  };

  const closeModal = () => {
    isRecordingCustomSlotShortcut = false;
    modal.style.display = 'none';
    document.removeEventListener('keydown', handleKeyDown, true);
    if (cancelBtn) cancelBtn.removeEventListener('click', closeModal);
  };

  document.addEventListener('keydown', handleKeyDown, true);
  if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
}

// Add a new slot (auto-shortcut for 1..10, custom shortcut prompt for 11+)
function addSlot() {
  if (state.slots.length < 10) {
    finalizeAddSlot();
  } else {
    openCustomSlotShortcutModal();
  }
}

// Delete a slot by index, reindex remaining slots & shortcuts automatically
function deleteSlot(index) {
  if (state.slots.length <= 1) return;
  if (index < 0 || index >= state.slots.length) return;

  if (state.isRecording) {
    stopListening(false);
  }

  if (state.slots[state.currentSlotIndex] && elements.textEditor) {
    state.slots[state.currentSlotIndex].text = elements.textEditor.value;
  }

  state.slots.splice(index, 1);
  reindexSlots();

  if (index < state.currentSlotIndex) {
    state.currentSlotIndex -= 1;
  } else if (state.currentSlotIndex >= state.slots.length) {
    state.currentSlotIndex = state.slots.length - 1;
  }

  saveState();
  renderSlots();
}

// Render dynamic shortcut rows in Settings
function renderSettingsShortcuts() {
  const list = document.getElementById('shortcuts-list');
  if (!list) return;

  list.innerHTML = '';

  const createRow = (slotKey, title, desc, shortcut) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.setAttribute('data-slot-row', String(slotKey));

    const info = document.createElement('div');
    info.className = 'row-info';
    const titleEl = document.createElement('span');
    titleEl.className = 'row-title';
    titleEl.textContent = title;
    const descEl = document.createElement('span');
    descEl.className = 'row-desc';
    descEl.textContent = desc;
    info.appendChild(titleEl);
    info.appendChild(descEl);

    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const keysSpan = document.createElement('span');
    keysSpan.className = 'shortcut-keys';
    keysSpan.textContent = shortcut || 'Not set';
    const editBtn = document.createElement('button');
    editBtn.className = 'secondary-btn edit-shortcut-btn';
    editBtn.setAttribute('data-edit-slot', String(slotKey));
    editBtn.style.marginLeft = '8px';
    editBtn.textContent = 'Edit';

    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.isRecording && state.recordingSlotIndex === slotKey) {
        stopListening(false);
      } else {
        startListening(slotKey);
      }
    });

    row.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      if (state.isRecording && state.recordingSlotIndex === slotKey) {
        stopListening(false);
      } else {
        startListening(slotKey);
      }
    });

    actions.appendChild(keysSpan);
    actions.appendChild(editBtn);
    row.appendChild(info);
    row.appendChild(actions);
    return row;
  };

  state.slots.forEach((slot, index) => {
    const title = slot.name || `Slot ${String(index + 1).padStart(2, '0')}`;
    list.appendChild(createRow(index, title, `Text slot ${index + 1}`, slot.shortcut));
  });

  list.appendChild(createRow('ai', 'AI Response', 'Inject AI output', state.aiSlot.shortcut));
}

// Render dynamic slot buttons in AI Assist popover
function renderAIPopoverSlots() {
  const container = document.getElementById('ai-popover-slots');
  if (!container) return;

  container.innerHTML = '';
  state.slots.forEach((slot, index) => {
    const btn = document.createElement('button');
    btn.className = 'ai-popover-slot-btn';
    btn.setAttribute('data-slot', index.toString());
    btn.title = `Move to ${slot.name || `Slot ${index + 1}`}`;
    btn.textContent = String(index + 1).padStart(2, '0');
    container.appendChild(btn);
  });
}

// Update Settings panel shortcut text displays
function updateSettingsShortcutsUI() {
  const slotRows = document.querySelectorAll('.list-row[data-slot-row]');
  slotRows.forEach((row) => {
    const rawKey = row.getAttribute('data-slot-row');
    const slotKey = rawKey === 'ai' ? 'ai' : parseInt(rawKey, 10);
    const slot = getSlotByKey(slotKey);
    const span = row.querySelector('.shortcut-keys');
    if (span && slot) {
      span.textContent = slot.shortcut || 'Not set';
    }
  });
  
  const cardShortcuts = document.querySelectorAll('.slot-card .shortcut-text');
  cardShortcuts.forEach((el, index) => {
    if (state.slots[index]) {
      el.textContent = state.slots[index].shortcut || 'No shortcut';
    }
  });
}

// Central App-Wide Shortcut Uniqueness Validator
function checkAppWideShortcutConflict(candidateShortcut, featureId) {
  if (!candidateShortcut) return { hasConflict: false, conflictingFeature: null };

  const normCandidate = candidateShortcut.trim();

  // 1. Check all user slots
  for (let i = 0; i < state.slots.length; i++) {
    const slotFeatureId = `slot-${i}`;
    if (featureId === slotFeatureId) continue;
    const slotShortcut = (state.slots[i]?.shortcut || '').trim();
    if (slotShortcut && slotShortcut === normCandidate) {
      return { hasConflict: true, conflictingFeature: getSlotDisplayLabel(i) };
    }
  }

  // 1b. Check AI Response slot
  if (featureId !== 'slot-ai') {
    const aiShortcut = (state.aiSlot?.shortcut || '').trim();
    if (aiShortcut && aiShortcut === normCandidate) {
      return { hasConflict: true, conflictingFeature: 'AI Response' };
    }
  }

  // 2. Check Hide/Show App
  if (featureId !== 'hide') {
    const normHide = (hideShortcut || '').trim();
    if (normHide && normHide === normCandidate) {
      return { hasConflict: true, conflictingFeature: 'Hide/Show App' };
    }
  }

  // 3. Check Pause/Resume Typing
  if (featureId !== 'pause') {
    const normPause = (pauseShortcut || '').trim();
    if (normPause && normPause === normCandidate) {
      return { hasConflict: true, conflictingFeature: 'Pause/Resume Typing' };
    }
  }

  // 4. Check Speed Modifier & Deciles (e.g., "⌥" uses "⌥ 0".."⌥ 9")
  if (featureId !== 'speed') {
    const normSpeedMod = (speedModifier || '').trim();
    if (normSpeedMod) {
      if (normCandidate === normSpeedMod) {
        return { hasConflict: true, conflictingFeature: 'Typing Speed Modifier' };
      }
      for (let digit = 0; digit <= 9; digit++) {
        const decilePatterns = [
          `${normSpeedMod} ${digit}`,
          `${normSpeedMod} + ${digit}`,
          `${normSpeedMod}+${digit}`
        ];
        if (decilePatterns.includes(normCandidate)) {
          return { hasConflict: true, conflictingFeature: `Typing Speed (${normSpeedMod} + ${digit})` };
        }
      }
    }
  } else {
    // When binding Speed Modifier, check if candidate + 0..9 collides with any slot/hide/pause
    for (let digit = 0; digit <= 9; digit++) {
      const d1 = `${normCandidate} ${digit}`;
      const d2 = `${normCandidate} + ${digit}`;
      for (let i = 0; i < state.slots.length; i++) {
        const s = (state.slots[i]?.shortcut || '').trim();
        if (s === d1 || s === d2) {
          return { hasConflict: true, conflictingFeature: `${getSlotDisplayLabel(i)} (${s})` };
        }
      }
      const aiS = (state.aiSlot?.shortcut || '').trim();
      if (aiS === d1 || aiS === d2) {
        return { hasConflict: true, conflictingFeature: `AI Response (${aiS})` };
      }
      if ((hideShortcut || '').trim() === d1 || (hideShortcut || '').trim() === d2) {
        return { hasConflict: true, conflictingFeature: `Hide/Show App (${hideShortcut})` };
      }
      if ((pauseShortcut || '').trim() === d1 || (pauseShortcut || '').trim() === d2) {
        return { hasConflict: true, conflictingFeature: `Pause/Resume Typing (${pauseShortcut})` };
      }
    }
  }

  return { hasConflict: false, conflictingFeature: null };
}

// --- Hide/Show Shortcut ---
// Default matches main.js default: Cmd+Opt+H displayed as ⌘ ⌥ H
let hideShortcut = localStorage.getItem('ghosttype_hide_shortcut') || '⌘ ⌥ H';
let isRecordingHide = false;

function saveHideShortcut(shortcut) {
  hideShortcut = shortcut;
  localStorage.setItem('ghosttype_hide_shortcut', shortcut);

  // Send the Electron accelerator form to main process
  const accel = parseShortcutToAccelerator(shortcut);
  if (window.ghostTypeAPI && window.ghostTypeAPI.registerHideShortcut) {
    window.ghostTypeAPI.registerHideShortcut(accel);
  }

  const display = document.getElementById('hide-shortcut-display');
  if (display) display.textContent = shortcut;
}

function parseShortcutToAccelerator(shortcutStr) {
  if (!shortcutStr) return null;

  if (shortcutStr === '⌘ M + ⌘ 1') return 'CommandOrControl+Alt+1';
  if (shortcutStr === '⌘ M + ⌘ 2') return 'CommandOrControl+Alt+2';
  if (shortcutStr === '⌘ M + ⌘ 3') return 'CommandOrControl+Alt+3';
  if (shortcutStr === '⌘ M + ⌘ 4') return 'CommandOrControl+Alt+4';
  if (shortcutStr === '⌘ M + ⌘ 5') return 'CommandOrControl+Alt+5';
  if (shortcutStr === '⌘ M + ⌘ A') return 'CommandOrControl+Alt+A';

  let parts = shortcutStr.split(' ');
  let accelParts = [];
  parts.forEach(p => {
    p = p.trim();
    if (p === '⌘') accelParts.push('CommandOrControl');
    else if (p === '⌥') accelParts.push('Alt');
    else if (p === '⇧') accelParts.push('Shift');
    else if (p === '⌃') accelParts.push('Control');
    else if (p === '+') { /* separator, skip */ }
    else if (p) {
      if (p === 'Space') accelParts.push('Space');
      else if (p === '⏎' || p === 'Enter') accelParts.push('Enter');
      else if (p === '⌫' || p === 'Backspace') accelParts.push('Backspace');
      else if (p === '⇥' || p === 'Tab') accelParts.push('Tab');
      else if (p === '↑' || p === 'Up') accelParts.push('Up');
      else if (p === '↓' || p === 'Down') accelParts.push('Down');
      else if (p === '←' || p === 'Left') accelParts.push('Left');
      else if (p === '→' || p === 'Right') accelParts.push('Right');
      else accelParts.push(p.toUpperCase());
    }
  });
  return accelParts.join('+');
}

function parseHideShortcutToAccelerator(shortcut) {
  return parseShortcutToAccelerator(shortcut);
}

function startListeningHide() {
  isRecordingHide = true;
  const display = document.getElementById('hide-shortcut-display');
  const btn = document.getElementById('hide-shortcut-edit-btn');
  const row = document.getElementById('hide-shortcut-row');
  if (display) display.textContent = 'Press Hotkey...';
  if (btn) btn.textContent = 'Cancel';
  if (row) row.classList.add('listening');
  document.addEventListener('keydown', handleHideShortcutRecord);
}

function stopListeningHide(save, newShortcut) {
  if (!isRecordingHide) return;
  isRecordingHide = false;
  document.removeEventListener('keydown', handleHideShortcutRecord);

  const btn = document.getElementById('hide-shortcut-edit-btn');
  const row = document.getElementById('hide-shortcut-row');
  if (btn) btn.textContent = 'Edit';
  if (row) row.classList.remove('listening');

  if (save && newShortcut) {
    saveHideShortcut(newShortcut);
  } else {
    const display = document.getElementById('hide-shortcut-display');
    if (display) display.textContent = hideShortcut;
  }
}

function handleHideShortcutRecord(e) {
  e.preventDefault();
  e.stopPropagation();

  if (e.key === 'Escape') {
    stopListeningHide(false);
    return;
  }

  const modifierKeys = ['Control', 'Alt', 'Shift', 'Meta'];
  const hasMeta = e.metaKey;
  const hasAlt = e.altKey;
  const hasShift = e.shiftKey;
  const hasCtrl = e.ctrlKey;

  if (modifierKeys.includes(e.key)) {
    let temp = [];
    if (hasCtrl) temp.push('⌃');
    if (hasAlt) temp.push('⌥');
    if (hasShift) temp.push('⇧');
    if (hasMeta) temp.push('⌘');
    const display = document.getElementById('hide-shortcut-display');
    if (display) display.textContent = temp.join(' ') || 'Press Hotkey...';
    return;
  }

  let keySymbol = e.key.toUpperCase();
  if (e.code === 'Space') keySymbol = 'Space';
  else if (e.key === 'ArrowUp') keySymbol = '↑';
  else if (e.key === 'ArrowDown') keySymbol = '↓';
  else if (e.key === 'ArrowLeft') keySymbol = '←';
  else if (e.key === 'ArrowRight') keySymbol = '→';
  else if (e.key === 'Enter') keySymbol = '⏎';
  else if (e.key === 'Backspace') keySymbol = '⌫';
  else if (e.key === 'Tab') keySymbol = '⇥';

  let parts = [];
  if (hasCtrl) parts.push('⌃');
  if (hasAlt) parts.push('⌥');
  if (hasShift) parts.push('⇧');
  if (hasMeta) parts.push('⌘');

  parts.push(keySymbol);
  const newShortcut = parts.join(' ');

  const conflict = checkAppWideShortcutConflict(newShortcut, 'hide');
  if (conflict.hasConflict) {
    const display = document.getElementById('hide-shortcut-display');
    if (display) {
      display.textContent = 'Conflict!';
      setTimeout(() => {
        if (display) display.textContent = hideShortcut;
      }, 1500);
    }
    stopListeningHide(false);
    alert(`This shortcut is already used by ${conflict.conflictingFeature}.`);
    return;
  }

  stopListeningHide(true, newShortcut);
}

// --- Pause/Resume Shortcut ---
let pauseShortcut = localStorage.getItem('ghosttype_pause_shortcut') || '⌘ ⌥ P';
let isRecordingPause = false;

function savePauseShortcut(shortcut) {
  pauseShortcut = shortcut;
  localStorage.setItem('ghosttype_pause_shortcut', shortcut);

  const accel = parseShortcutToAccelerator(shortcut);
  if (window.ghostTypeAPI && window.ghostTypeAPI.registerPauseShortcut) {
    window.ghostTypeAPI.registerPauseShortcut(accel);
  }

  const display = document.getElementById('pause-shortcut-display');
  if (display) display.textContent = shortcut;
}

function startListeningPause() {
  isRecordingPause = true;
  const display = document.getElementById('pause-shortcut-display');
  const btn = document.getElementById('pause-shortcut-edit-btn');
  const row = document.getElementById('pause-shortcut-row');
  if (display) display.textContent = 'Press Hotkey...';
  if (btn) btn.textContent = 'Cancel';
  if (row) row.classList.add('listening');
  document.addEventListener('keydown', handlePauseShortcutRecord);
}

function stopListeningPause(save, newShortcut) {
  if (!isRecordingPause) return;
  isRecordingPause = false;
  document.removeEventListener('keydown', handlePauseShortcutRecord);

  const btn = document.getElementById('pause-shortcut-edit-btn');
  const row = document.getElementById('pause-shortcut-row');
  if (btn) btn.textContent = 'Edit';
  if (row) row.classList.remove('listening');

  if (save && newShortcut) {
    savePauseShortcut(newShortcut);
  } else {
    const display = document.getElementById('pause-shortcut-display');
    if (display) display.textContent = pauseShortcut;
  }
}

function handlePauseShortcutRecord(e) {
  e.preventDefault();
  e.stopPropagation();

  if (e.key === 'Escape') {
    stopListeningPause(false);
    return;
  }

  const modifierKeys = ['Control', 'Alt', 'Shift', 'Meta'];
  const hasMeta = e.metaKey;
  const hasAlt = e.altKey;
  const hasShift = e.shiftKey;
  const hasCtrl = e.ctrlKey;

  if (modifierKeys.includes(e.key)) {
    let temp = [];
    if (hasCtrl) temp.push('⌃');
    if (hasAlt) temp.push('⌥');
    if (hasShift) temp.push('⇧');
    if (hasMeta) temp.push('⌘');
    const display = document.getElementById('pause-shortcut-display');
    if (display) display.textContent = temp.join(' ') || 'Press Hotkey...';
    return;
  }

  let keySymbol = e.key.toUpperCase();
  if (e.code === 'Space') keySymbol = 'Space';
  else if (e.key === 'ArrowUp') keySymbol = '↑';
  else if (e.key === 'ArrowDown') keySymbol = '↓';
  else if (e.key === 'ArrowLeft') keySymbol = '←';
  else if (e.key === 'ArrowRight') keySymbol = '→';
  else if (e.key === 'Enter') keySymbol = '⏎';
  else if (e.key === 'Backspace') keySymbol = '⌫';
  else if (e.key === 'Tab') keySymbol = '⇥';

  let parts = [];
  if (hasCtrl) parts.push('⌃');
  if (hasAlt) parts.push('⌥');
  if (hasShift) parts.push('⇧');
  if (hasMeta) parts.push('⌘');

  parts.push(keySymbol);
  const newShortcut = parts.join(' ');

  const conflict = checkAppWideShortcutConflict(newShortcut, 'pause');
  if (conflict.hasConflict) {
    const display = document.getElementById('pause-shortcut-display');
    if (display) {
      display.textContent = 'Conflict!';
      setTimeout(() => {
        if (display) display.textContent = pauseShortcut;
      }, 1500);
    }
    stopListeningPause(false);
    alert(`This shortcut is already used by ${conflict.conflictingFeature}.`);
    return;
  }

  stopListeningPause(true, newShortcut);
}

// --- Speed Modifier Shortcut ---
let speedModifier = localStorage.getItem('ghosttype_speed_modifier') || '⌥';
let isRecordingSpeed = false;

function saveSpeedModifier(modifierStr) {
  speedModifier = modifierStr;
  localStorage.setItem('ghosttype_speed_modifier', modifierStr);

  const accel = parseShortcutToAccelerator(modifierStr);
  if (window.ghostTypeAPI && window.ghostTypeAPI.registerSpeedModifier) {
    window.ghostTypeAPI.registerSpeedModifier(accel);
  }

  const display = document.getElementById('speed-modifier-display');
  if (display) display.textContent = `${modifierStr} + [0-9]`;
}

function startListeningSpeed() {
  isRecordingSpeed = true;
  const display = document.getElementById('speed-modifier-display');
  const btn = document.getElementById('speed-modifier-edit-btn');
  const row = document.getElementById('speed-modifier-row');
  if (display) display.textContent = 'Press Modifier Key...';
  if (btn) btn.textContent = 'Cancel';
  if (row) row.classList.add('listening');
  document.addEventListener('keydown', handleSpeedModifierRecord);
}

function stopListeningSpeed(save, newModifier) {
  if (!isRecordingSpeed) return;
  isRecordingSpeed = false;
  document.removeEventListener('keydown', handleSpeedModifierRecord);

  const btn = document.getElementById('speed-modifier-edit-btn');
  const row = document.getElementById('speed-modifier-row');
  if (btn) btn.textContent = 'Edit';
  if (row) row.classList.remove('listening');

  if (save && newModifier) {
    saveSpeedModifier(newModifier);
  } else {
    const display = document.getElementById('speed-modifier-display');
    if (display) display.textContent = `${speedModifier} + [0-9]`;
  }
}

function handleSpeedModifierRecord(e) {
  e.preventDefault();
  e.stopPropagation();

  if (e.key === 'Escape') {
    stopListeningSpeed(false);
    return;
  }

  const hasMeta = e.metaKey;
  const hasAlt = e.altKey;
  const hasShift = e.shiftKey;
  const hasCtrl = e.ctrlKey;

  let parts = [];
  if (hasCtrl) parts.push('⌃');
  if (hasAlt) parts.push('⌥');
  if (hasShift) parts.push('⇧');
  if (hasMeta) parts.push('⌘');

  if (parts.length > 0) {
    const modStr = parts.join(' ');
    const conflict = checkAppWideShortcutConflict(modStr, 'speed');
    if (conflict.hasConflict) {
      const display = document.getElementById('speed-modifier-display');
      if (display) {
        display.textContent = 'Conflict!';
        setTimeout(() => {
          if (display) display.textContent = `${speedModifier} + [0-9]`;
        }, 1500);
      }
      stopListeningSpeed(false);
      alert(`This speed modifier conflicts with ${conflict.conflictingFeature}.`);
      return;
    }
    stopListeningSpeed(true, modStr);
  }
}

// Switch Active Slot
function switchSlot(index, force = false) {
  if (index < 0 || index >= state.slots.length) return;
  if (!force && index === state.currentSlotIndex) return;
  
  if (state.slots[state.currentSlotIndex] && elements.textEditor) {
    state.slots[state.currentSlotIndex].text = elements.textEditor.value;
  }
  
  state.currentSlotIndex = index;
  saveState();
  
  const activeSlot = state.slots[index];
  
  // Move editor container to the active slot card
  const editorContainer = document.querySelector('.editor-container');
  const slotCards = document.querySelectorAll('.slot-card');
  
  slotCards.forEach((btn, i) => {
    if (i === index) {
      btn.classList.add('active');
      if (editorContainer) {
        btn.appendChild(editorContainer);
      }
    } else {
      btn.classList.remove('active');
    }
  });
  
  if (elements.editorSlotTitle) elements.editorSlotTitle.textContent = getSlotDisplayLabel(index).toUpperCase();
  if (elements.textEditor) elements.textEditor.value = activeSlot.text;
  if (elements.activeShortcutText) elements.activeShortcutText.textContent = activeSlot.shortcut || 'No shortcut';
  
  updateCharCount();
  updateStatus();
  updateSlotStatusBadges(typingStatus, activeTypingSlot);
  
  if (elements.textEditor) elements.textEditor.focus();
}

// Update Character Count + Live Word Count
function updateCharCount() {
  if (!elements.charCountText) {
    elements.charCountText = document.getElementById('char-count-text');
  }
  const text = elements.textEditor ? elements.textEditor.value : '';
  const charCount = text.length;
  const wordCount = calculateWordCount(text);

  // Present live word and character count
  if (elements.charCountText) {
    elements.charCountText.textContent = `${wordCount} words  •  ${charCount} chars`;
  }
  
  // Dynamically save active text slot as user types
  if (state.slots[state.currentSlotIndex]) {
    state.slots[state.currentSlotIndex].text = text;
    saveState();
  }
  
  updateStatus();
}

// Dynamic Slot Status Badges (Ready / Typing / Paused / Stopped)
function updateSlotStatusBadges(status, activeIndex) {
  const cards = document.querySelectorAll('.slot-card');
  cards.forEach((card) => {
    const slotIdx = parseInt(card.getAttribute('data-slot'), 10);
    const badge = card.querySelector('.slot-status-badge');
    if (!badge) return;

    if (slotIdx === activeIndex) {
      if (status === 'TYPING') {
        badge.textContent = 'Typing';
        badge.className = 'slot-status-badge typing';
      } else if (status === 'PAUSED') {
        badge.textContent = 'Paused';
        badge.className = 'slot-status-badge paused';
      } else if (status === 'CANCELLED' || status === 'STOPPED') {
        badge.textContent = 'Stopped';
        badge.className = 'slot-status-badge stopped';
        setTimeout(() => {
          if (typingStatus !== 'TYPING' && typingStatus !== 'PAUSED') {
            badge.textContent = 'Ready';
            badge.className = 'slot-status-badge ready';
          }
        }, 3000);
      } else {
        badge.textContent = 'Ready';
        badge.className = 'slot-status-badge ready';
      }
    } else {
      badge.textContent = 'Ready';
      badge.className = 'slot-status-badge ready';
    }
  });
}

// Update Status Bar
function updateStatus() {
  if (state.isTyping) {
    elements.statusDot.className = "status-dot typing";
    elements.statusText.textContent = "Typing...";
    return;
  }
  
  const textLength = elements.textEditor ? elements.textEditor.value.trim().length : 0;
  if (textLength === 0) {
    elements.statusDot.className = "status-dot";
    elements.statusText.textContent = `Slot 0${state.currentSlotIndex + 1} Empty`;
  } else {
    elements.statusDot.className = "status-dot active";
    elements.statusText.textContent = `Slot 0${state.currentSlotIndex + 1} Ready`;
  }
}

// Settings Panel View Toggle
function toggleSettings(show) {
  if (show) {
    updateSettingsShortcutsUI();
    const aiAssistView = document.getElementById('ai-assist-view');
    if (aiAssistView) aiAssistView.classList.remove('active');
    elements.settingsView.classList.add('active');
    if (state.isRecording) stopListening(false);
  } else {
    elements.settingsView.classList.remove('active');
    elements.textEditor.focus();
  }
}

// Start Recording Shortcut
function startListening(slotIndex) {
  if (state.isRecording) {
    stopListening(false);
  }
  
  state.isRecording = true;
  state.recordingSlotIndex = slotIndex;
  
  const row = document.querySelector(`.list-row[data-slot-row="${slotIndex}"]`);
  if (row) {
    row.classList.add('listening');
    const display = row.querySelector('.shortcut-keys');
    const editBtn = row.querySelector('.edit-shortcut-btn');
    if (display) display.textContent = "Press Hotkey...";
    if (editBtn) editBtn.textContent = "Cancel";
  }

  const cardShortcut = document.querySelector(`.slot-card[data-slot="${slotIndex}"] .shortcut-text`);
  if (cardShortcut) {
    cardShortcut.classList.add('recording');
    cardShortcut.textContent = "Press Hotkey...";
  }
  
  // Also highlight and toggle top-right active badge when editing current slot
  if (slotIndex === state.currentSlotIndex) {
    if (elements.activeShortcutBadge) elements.activeShortcutBadge.classList.add('recording');
    if (elements.activeShortcutText) elements.activeShortcutText.textContent = "Listening...";
  }
  
  document.addEventListener('keydown', handleShortcutRecord);
}

// Stop Recording Shortcut
function stopListening(save, newShortcut = "") {
  if (!state.isRecording) return;
  
  const slotKey = state.recordingSlotIndex;
  const targetSlot = getSlotByKey(slotKey);
  document.removeEventListener('keydown', handleShortcutRecord);
  
  state.isRecording = false;
  state.recordingSlotIndex = null;
  
  if (save && newShortcut && targetSlot) {
    targetSlot.shortcut = newShortcut;
    saveState();
    updateSettingsShortcutsUI();
  }
  
  const row = document.querySelector(`.list-row[data-slot-row="${slotKey}"]`);
  if (row) {
    row.classList.remove('listening');
    const display = row.querySelector('.shortcut-keys');
    const editBtn = row.querySelector('.edit-shortcut-btn');
    if (editBtn) editBtn.textContent = "Edit";
    if (display && targetSlot) display.textContent = targetSlot.shortcut || 'Not set';
  }

  const cardShortcut = document.querySelector(`.slot-card[data-slot="${slotKey}"] .shortcut-text`);
  if (cardShortcut) {
    cardShortcut.classList.remove('recording');
    if (targetSlot) cardShortcut.textContent = targetSlot.shortcut || 'No shortcut';
  }
  
  // Reset top-right active badge visual states
  if (elements.activeShortcutBadge) elements.activeShortcutBadge.classList.remove('recording');
  if (slotKey === state.currentSlotIndex) {
    if (elements.activeShortcutText && targetSlot) {
      elements.activeShortcutText.textContent = targetSlot.shortcut || 'No shortcut';
    }
  }
}

// Keydown listener for shortcut recording
function handleShortcutRecord(e) {
  e.preventDefault();
  e.stopPropagation();
  
  const slotIndex = state.recordingSlotIndex;
  const row = document.querySelector(`.list-row[data-slot-row="${slotIndex}"]`);
  const display = row ? row.querySelector('.shortcut-keys') : null;
  
  // Escape cancels recording
  if (e.key === 'Escape') {
    stopListening(false);
    return;
  }
  
  const hasMeta = e.metaKey;   // Cmd ⌘
  const hasAlt = e.altKey;     // Opt ⌥
  const hasShift = e.shiftKey; // Shift ⇧
  const hasCtrl = e.ctrlKey;   // Ctrl ⌃
  
  // Ignore modifiers-only keypresses
  const modifierKeys = ['Control', 'Alt', 'Shift', 'Meta'];
  if (modifierKeys.includes(e.key)) {
    let temp = [];
    if (hasCtrl) temp.push('⌃');
    if (hasAlt) temp.push('⌥');
    if (hasShift) temp.push('⇧');
    if (hasMeta) temp.push('⌘');
    const tempStr = temp.join(' ') || 'Press Hotkey...';
    
    const cardShortcut = document.querySelector(`.slot-card[data-slot="${slotIndex}"] .shortcut-text`);
    if (display) {
      display.textContent = tempStr;
    }
    if (cardShortcut) {
      cardShortcut.textContent = tempStr;
    }
    if (slotIndex === state.currentSlotIndex) {
      if (elements.activeShortcutText) elements.activeShortcutText.textContent = tempStr;
    }
    return;
  }
  
  let keySymbol = e.key.toUpperCase();
  
  if (e.code === 'Space') keySymbol = 'Space';
  else if (e.key === 'ArrowUp') keySymbol = '↑';
  else if (e.key === 'ArrowDown') keySymbol = '↓';
  else if (e.key === 'ArrowLeft') keySymbol = '←';
  else if (e.key === 'ArrowRight') keySymbol = '→';
  else if (e.key === 'Enter') keySymbol = '⏎';
  else if (e.key === 'Backspace') keySymbol = '⌫';
  else if (e.key === 'Tab') keySymbol = '⇥';
  
  let parts = [];
  if (hasCtrl) parts.push('⌃');
  if (hasAlt) parts.push('⌥');
  if (hasShift) parts.push('⇧');
  if (hasMeta) parts.push('⌘');
  
  parts.push(keySymbol);
  const newShortcut = parts.join(' ');

  // APP-WIDE COLLISION DETECTION
  const targetSlot = getSlotByKey(slotIndex);
  const conflict = checkAppWideShortcutConflict(newShortcut, `slot-${slotIndex}`);
  if (conflict.hasConflict) {
    const cardShortcut = document.querySelector(`.slot-card[data-slot="${slotIndex}"] .shortcut-text`);
    if (display) {
      display.textContent = "Conflict!";
      setTimeout(() => {
        if (display && targetSlot) display.textContent = targetSlot.shortcut || 'Not set';
      }, 1500);
    }
    if (cardShortcut) {
      cardShortcut.textContent = "Conflict!";
      setTimeout(() => {
        if (cardShortcut && targetSlot) cardShortcut.textContent = targetSlot.shortcut || 'No shortcut';
      }, 1500);
    }
    if (slotIndex === state.currentSlotIndex) {
      if (elements.activeShortcutText) elements.activeShortcutText.textContent = "Conflict!";
      setTimeout(() => {
        if (elements.activeShortcutText && targetSlot) elements.activeShortcutText.textContent = targetSlot.shortcut || 'No shortcut';
      }, 1500);
    }
    stopListening(false);
    alert(`This shortcut is already in use by ${conflict.conflictingFeature}. Please use another shortcut.`);
    return;
  }
  
  stopListening(true, newShortcut);
}

// macOS Permission Management Methods
let permissionPollInterval = null;
let failedCheckCount = 0;

function startPermissionPolling() {
  stopPermissionPolling();
  permissionPollInterval = setInterval(async () => {
    const isGranted = await checkAccessibilityPermission();
    if (isGranted) {
      stopPermissionPolling();
      setTimeout(() => {
        hidePermissionModal();
      }, 700);
    }
  }, 1000);
}

function stopPermissionPolling() {
  if (permissionPollInterval) {
    clearInterval(permissionPollInterval);
    permissionPollInterval = null;
  }
}

function updateAccessibilityStatusUI(isGranted) {
  state.hasAccessibility = isGranted;
  
  if (isGranted) {
    failedCheckCount = 0;
    if (elements.stalePermissionNotice) {
      elements.stalePermissionNotice.style.display = 'none';
    }
    if (elements.permissionStatusText) {
      elements.permissionStatusText.textContent = "✓ PERMISSION ENABLED";
      elements.permissionStatusText.className = "status-badge granted font-code-label";
    }
    if (elements.permissionModalBadge) {
      elements.permissionModalBadge.textContent = "✓ PERMISSION ENABLED";
      elements.permissionModalBadge.className = "status-badge granted font-code-label";
    }
    if (elements.fixPermissionBtn) {
      elements.fixPermissionBtn.textContent = "View";
    }
  } else {
    if (elements.permissionStatusText) {
      elements.permissionStatusText.textContent = "⚠ PERMISSION MISSING";
      elements.permissionStatusText.className = "status-badge missing font-code-label";
    }
    if (elements.permissionModalBadge) {
      elements.permissionModalBadge.textContent = "⚠ PERMISSION MISSING";
      elements.permissionModalBadge.className = "status-badge missing font-code-label";
    }
    if (elements.fixPermissionBtn) {
      elements.fixPermissionBtn.textContent = "Configure";
    }
    // Show stale permission troubleshooting notice after 2+ failed checks
    if (elements.stalePermissionNotice) {
      if (failedCheckCount >= 2) {
        elements.stalePermissionNotice.style.display = 'block';
      } else {
        elements.stalePermissionNotice.style.display = 'none';
      }
    }
  }
}

async function checkAccessibilityPermission(isManual = false) {
  if (window.ghostTypeAPI && window.ghostTypeAPI.checkAccessibility) {
    const isGranted = await window.ghostTypeAPI.checkAccessibility();
    if (isGranted) {
      failedCheckCount = 0;
    } else if (isManual) {
      failedCheckCount++;
    }
    updateAccessibilityStatusUI(isGranted);
    return isGranted;
  }
  return true;
}

async function showPermissionModal() {
  await checkAccessibilityPermission();
  if (elements.permissionModal) {
    elements.permissionModal.classList.add('active');
  }
  startPermissionPolling();
}

function hidePermissionModal() {
  stopPermissionPolling();
  if (elements.permissionModal) {
    elements.permissionModal.classList.remove('active');
  }
}

// Start Typing Action (with Start/Stop/Resume toggle support)
async function simulateTyping() {
  const isGranted = await checkAccessibilityPermission();
  if (!isGranted) {
    showPermissionModal();
    return;
  }
  
  if (typingStatus === 'PAUSED') {
    if (window.ghostTypeAPI && window.ghostTypeAPI.togglePauseTyping) {
      window.ghostTypeAPI.togglePauseTyping();
      return;
    }
  }

  if (state.isTyping || typingStatus === 'TYPING') {
    if (window.ghostTypeAPI && window.ghostTypeAPI.cancelTyping) {
      window.ghostTypeAPI.cancelTyping();
      return;
    }
  }

  const textVal = elements.textEditor ? elements.textEditor.value : '';
  if (textVal.trim().length === 0) {
    if (elements.textEditor) elements.textEditor.focus();
    return;
  }
  
  if (window.ghostTypeAPI && window.ghostTypeAPI.triggerButtonTyping) {
    window.ghostTypeAPI.triggerButtonTyping(textVal, state.currentSlotIndex);
  }
}

// Screen recording & screenshot visibility toggle
function initScreenCaptureSetting() {
  const toggle = document.getElementById('screen-capture-toggle');
  const isVisibleInCapture = localStorage.getItem('ghosttype_visible_in_capture') === 'true';

  if (toggle) {
    toggle.checked = isVisibleInCapture;
    toggle.addEventListener('change', (e) => {
      const visible = Boolean(e.target.checked);
      localStorage.setItem('ghosttype_visible_in_capture', visible ? 'true' : 'false');
      if (window.ghostTypeAPI && window.ghostTypeAPI.setContentProtection) {
        window.ghostTypeAPI.setContentProtection(!visible);
      }
    });
  }

  if (window.ghostTypeAPI && window.ghostTypeAPI.setContentProtection) {
    window.ghostTypeAPI.setContentProtection(!isVisibleInCapture);
  }
}

// Set up Event Listeners
function setupEventListeners() {
  // Add Slot button
  const addSlotBtn = document.getElementById('add-slot-btn');
  if (addSlotBtn) {
    addSlotBtn.addEventListener('click', addSlot);
  }
  
  // Text Editor typing listener
  if (elements.textEditor) {
    elements.textEditor.addEventListener('input', updateCharCount);
  }

  // Handle Esc key globally in renderer window to stop typing immediately
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !state.isRecording && !isRecordingHide && !isRecordingPause && !isRecordingSpeed) {
      if (state.isTyping || typingStatus === 'TYPING' || typingStatus === 'PAUSED') {
        if (window.ghostTypeAPI && window.ghostTypeAPI.cancelTyping) {
          window.ghostTypeAPI.cancelTyping();
        }
      }
    }
  });

  // Handle Cmd+Enter globally inside the app window to trigger Start Typing
  document.addEventListener('keydown', (e) => {
    if (e.metaKey && e.key === 'Enter') {
      simulateTyping();
    }
  });
  
  // Settings Panel trigger
  elements.settingsBtn.addEventListener('click', () => toggleSettings(true));
  elements.backBtn.addEventListener('click', () => toggleSettings(false));
  
  // Restore Defaults settings action
  elements.restoreBtn.addEventListener('click', () => {
    state.slots = JSON.parse(JSON.stringify(DEFAULT_SLOTS));
    state.aiSlot = { ...DEFAULT_AI_SLOT };
    state.currentSlotIndex = 0;
    saveState();
    renderSlots();

    // Reset WPS to 0.5 as default
    updateWPSSetting(0.5, true);

    // Reset shortcuts
    saveHideShortcut('⌘ ⌥ H');
    savePauseShortcut('⌘ ⌥ P');
    saveSpeedModifier('⌥');
    
    const currentShortcut = state.slots[state.currentSlotIndex].shortcut;
    if (elements.activeShortcutText) elements.activeShortcutText.textContent = currentShortcut;
    
    elements.restoreBtn.textContent = "Restored!";
    setTimeout(() => {
      elements.restoreBtn.textContent = "Restore Defaults";
    }, 1000);
  });

  // Explicit Quit GhostType Action
  const quitAppBtn = document.getElementById('quit-app-btn');
  if (quitAppBtn) {
    quitAppBtn.addEventListener('click', () => {
      if (window.ghostTypeAPI && window.ghostTypeAPI.quitApp) {
        window.ghostTypeAPI.quitApp();
      }
    });
  }

  // Background Persistence / Auto-Relaunch Toggle
  const autolaunchToggle = document.getElementById('autolaunch-toggle');
  if (autolaunchToggle) {
    if (window.ghostTypeAPI && window.ghostTypeAPI.getAutoLaunch) {
      window.ghostTypeAPI.getAutoLaunch().then((enabled) => {
        autolaunchToggle.checked = enabled;
      }).catch(() => {
        autolaunchToggle.checked = true;
      });
    }

    autolaunchToggle.addEventListener('change', async () => {
      const isChecked = autolaunchToggle.checked;
      if (window.ghostTypeAPI && window.ghostTypeAPI.setAutoLaunch) {
        await window.ghostTypeAPI.setAutoLaunch(isChecked);
      }
    });
  }
  
  // Active Shortcut Badge Click -> triggers shortcut edit for current slot
  if (elements.activeShortcutBadge) elements.activeShortcutBadge.addEventListener('click', (e) => {
    e.stopPropagation();
    const slotIndex = state.currentSlotIndex;
    
    if (state.isRecording && state.recordingSlotIndex === slotIndex) {
      stopListening(false);
    } else {
      startListening(slotIndex);
    }
  });

  // Primary Start Typing Button click
  if (elements.primaryActionBtn) {
    elements.primaryActionBtn.addEventListener('click', simulateTyping);
  }

  // Permissions Overlay bindings
  if (elements.cancelPermissionBtn) {
    elements.cancelPermissionBtn.addEventListener('click', hidePermissionModal);
  }

  if (elements.fixPermissionBtn) {
    elements.fixPermissionBtn.addEventListener('click', showPermissionModal);
  }

  if (elements.openSettingsBtn) {
    elements.openSettingsBtn.addEventListener('click', () => {
      if (window.ghostTypeAPI) {
        window.ghostTypeAPI.requestAccessibility();
        window.ghostTypeAPI.openSystemSettings();
      }
    });
  }

  if (elements.checkPermissionBtn) {
    elements.checkPermissionBtn.addEventListener('click', async () => {
      const isGranted = await checkAccessibilityPermission(true);
      if (isGranted) {
        setTimeout(() => {
          hidePermissionModal();
        }, 500);
      }
    });
  }

  if (elements.copyInstructionsBtn) {
    elements.copyInstructionsBtn.addEventListener('click', async () => {
      const appName = (elements.permAppNameLabel && elements.permAppNameLabel.textContent) || 'GhostType';
      const instructions = `macOS Accessibility Permission Reset Instructions for ${appName}:\n1. Open System Settings → Privacy & Security → Accessibility.\n2. Select ${appName} in the list.\n3. Click the minus (−) button to remove it completely from the list (do not just toggle it off).\n4. Reopen/Relaunch ${appName} and grant permission when prompted.`;
      
      try {
        await navigator.clipboard.writeText(instructions);
        if (elements.copyBtnLabel) elements.copyBtnLabel.textContent = "Copied to Clipboard!";
        if (elements.copyBtnIcon) elements.copyBtnIcon.textContent = "check";
        setTimeout(() => {
          if (elements.copyBtnLabel) elements.copyBtnLabel.textContent = "Copy Instructions";
          if (elements.copyBtnIcon) elements.copyBtnIcon.textContent = "content_copy";
        }, 2000);
      } catch (err) {
        console.warn('Failed to copy instructions:', err);
      }
    });
  }

  if (elements.relaunchAppBtn) {
    elements.relaunchAppBtn.addEventListener('click', () => {
      if (window.ghostTypeAPI && window.ghostTypeAPI.relaunchApp) {
        window.ghostTypeAPI.relaunchApp();
      }
    });
  }

  // Handle external creator credit links cleanly through shell.openExternal
  document.querySelectorAll('.creator-link').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const href = link.getAttribute('href');
      if (href) {
        if (window.ghostTypeAPI && window.ghostTypeAPI.openExternal) {
          window.ghostTypeAPI.openExternal(href);
        } else {
          window.open(href, '_blank');
        }
      }
    });
  });

  // Typing Speed WPS Slider dragging listener
  if (elements.wpsSlider) {
    elements.wpsSlider.addEventListener('input', () => {
      const wpsVal = parseFloat(elements.wpsSlider.value);
      updateWPSSetting(wpsVal, true);
    });
  }

  const speedSlider = document.getElementById('speed-slider');
  if (speedSlider) {
    speedSlider.addEventListener('input', (e) => {
      updateWPSSetting(parseFloat(e.target.value), true);
    });
  }

  // Speed Modifier shortcut edit button
  const speedEditBtn = document.getElementById('speed-modifier-edit-btn');
  if (speedEditBtn) {
    speedEditBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isRecordingSpeed) {
        stopListeningSpeed(false);
      } else {
        startListeningSpeed();
      }
    });
  }
  const speedModifierRow = document.getElementById('speed-modifier-row');
  if (speedModifierRow) {
    speedModifierRow.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      if (isRecordingSpeed) {
        stopListeningSpeed(false);
      } else {
        startListeningSpeed();
      }
    });
  }

  // Pause/Resume shortcut edit button
  const pauseEditBtn = document.getElementById('pause-shortcut-edit-btn');
  if (pauseEditBtn) {
    pauseEditBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isRecordingPause) {
        stopListeningPause(false);
      } else {
        startListeningPause();
      }
    });
  }
  const pauseShortcutRow = document.getElementById('pause-shortcut-row');
  if (pauseShortcutRow) {
    pauseShortcutRow.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      if (isRecordingPause) {
        stopListeningPause(false);
      } else {
        startListeningPause();
      }
    });
  }

  // Hide/Show shortcut edit button
  const hideEditBtn = document.getElementById('hide-shortcut-edit-btn');
  if (hideEditBtn) {
    hideEditBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isRecordingHide) {
        stopListeningHide(false);
      } else {
        startListeningHide();
      }
    });
  }
  const hideShortcutRow = document.getElementById('hide-shortcut-row');
  if (hideShortcutRow) {
    hideShortcutRow.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      if (isRecordingHide) {
        stopListeningHide(false);
      } else {
        startListeningHide();
      }
    });
  }

  // Sync displays on load
  const hideDisplay = document.getElementById('hide-shortcut-display');
  if (hideDisplay) hideDisplay.textContent = hideShortcut;

  const pauseDisplay = document.getElementById('pause-shortcut-display');
  if (pauseDisplay) pauseDisplay.textContent = pauseShortcut;

  const speedDisplay = document.getElementById('speed-modifier-display');
  if (speedDisplay) speedDisplay.textContent = `${speedModifier} + [0-9]`;

  // Local storage changes sync across instances if needed
  window.addEventListener('storage', (e) => {
    if (e.key === 'ghosttype_slots') {
      loadState();
      updateSettingsShortcutsUI();
      if (elements.textEditor) elements.textEditor.value = state.slots[state.currentSlotIndex].text;
      updateCharCount();
    }
  });

  // Initial registrations to main process
  if (window.ghostTypeAPI && window.ghostTypeAPI.registerHideShortcut) {
    const initialHideAccel = parseShortcutToAccelerator(hideShortcut);
    window.ghostTypeAPI.registerHideShortcut(initialHideAccel);
  }
  if (window.ghostTypeAPI && window.ghostTypeAPI.registerPauseShortcut) {
    const initialPauseAccel = parseShortcutToAccelerator(pauseShortcut);
    window.ghostTypeAPI.registerPauseShortcut(initialPauseAccel);
  }
  if (window.ghostTypeAPI && window.ghostTypeAPI.registerSpeedModifier) {
    const initialSpeedAccel = parseShortcutToAccelerator(speedModifier);
    window.ghostTypeAPI.registerSpeedModifier(initialSpeedAccel);
  }

  // Speed updated event from global decile shortcuts
  if (window.ghostTypeAPI && window.ghostTypeAPI.onSpeedUpdated) {
    window.ghostTypeAPI.onSpeedUpdated((wps, percent) => {
      updateWPSSetting(wps, false);
    });
  }

  // Global Typing Engine Observers
  if (window.ghostTypeAPI) {
    if (window.ghostTypeAPI.onTypingStatus) {
      window.ghostTypeAPI.onTypingStatus((status, slotIndex, charIndex, totalChars) => {
        typingStatus = status;
        activeTypingSlot = slotIndex;
        state.isTyping = (status === 'TYPING');

        const escHintPill = document.getElementById('esc-hint-pill');

        if (status === 'TYPING') {
          if (escHintPill) escHintPill.style.display = 'flex';
          elements.primaryActionBtn.classList.add('typing-active');
          const btnText = elements.primaryActionBtn.querySelector('.btn-text');
          const btnIcon = elements.primaryActionBtn.querySelector('.btn-icon');
          if (btnText && btnIcon) {
            btnText.textContent = "Stop Typing";
            btnIcon.textContent = "stop";
          }
        } else if (status === 'PAUSED') {
          if (escHintPill) escHintPill.style.display = 'none';
          elements.primaryActionBtn.classList.remove('typing-active');
          const btnText = elements.primaryActionBtn.querySelector('.btn-text');
          const btnIcon = elements.primaryActionBtn.querySelector('.btn-icon');
          if (btnText && btnIcon) {
            btnText.textContent = "Resume Typing";
            btnIcon.textContent = "play_arrow";
          }
        } else {
          if (escHintPill) escHintPill.style.display = 'none';
          elements.primaryActionBtn.classList.remove('typing-active');
          const btnText = elements.primaryActionBtn.querySelector('.btn-text');
          const btnIcon = elements.primaryActionBtn.querySelector('.btn-icon');
          if (btnText && btnIcon) {
            btnText.textContent = "Start Typing";
            btnIcon.textContent = "keyboard_return";
          }
        }
        
        updateStatusTextAndDot(status, slotIndex, charIndex, totalChars);
        updateSlotStatusBadges(status, slotIndex);
      });
    }

    if (window.ghostTypeAPI.onPermissionRequired) {
      window.ghostTypeAPI.onPermissionRequired(() => {
        showPermissionModal();
      });
    }
  }
}

// Format footer status indicator text with automatic visual timeouts
function updateStatusTextAndDot(status, slotIndex, charIndex, totalChars) {
  const slotLabel = `Slot 0${slotIndex + 1}`;
  
  if (status === 'TYPING') {
    elements.statusDot.className = "status-dot typing";
    elements.statusText.textContent = `${slotLabel} Typing`;
  } else if (status === 'PAUSED') {
    elements.statusDot.className = "status-dot paused";
    elements.statusText.textContent = `${slotLabel} Paused (${charIndex || 0}/${totalChars || 0})`;
  } else if (status === 'CANCELLED') {
    elements.statusDot.className = "status-dot";
    elements.statusText.textContent = `${slotLabel} Cancelled`;
    
    setTimeout(() => {
      if (typingStatus === 'CANCELLED' || typingStatus === 'COMPLETED' || typingStatus === 'ERROR') {
        updateStatus();
      }
    }, 2000);
  } else if (status === 'COMPLETED') {
    elements.statusDot.className = "status-dot active";
    elements.statusText.textContent = `${slotLabel} Completed`;
    
    setTimeout(() => {
      if (typingStatus === 'CANCELLED' || typingStatus === 'COMPLETED' || typingStatus === 'ERROR') {
        updateStatus();
      }
    }, 2000);
  } else if (status === 'ERROR') {
    elements.statusDot.className = "status-dot";
    elements.statusText.textContent = `${slotLabel} Error`;
    
    setTimeout(() => {
      if (typingStatus === 'CANCELLED' || typingStatus === 'COMPLETED' || typingStatus === 'ERROR') {
        updateStatus();
      }
    }, 2000);
  } else {
    updateStatus();
  }
}

// Start app on DOM loaded
document.addEventListener('DOMContentLoaded', init);


// --- AI ASSIST LOGIC ---
const PROVIDER_PRESETS = {
  openai: {
    name: 'OpenAI (ChatGPT)',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'o1', 'o3-mini'],
    reqTemplate: '{"model": "{{model}}", "messages": [{"role": "user", "content": "{{prompt}}"}]}',
    resPath: 'choices.0.message.content',
    headers: {}
  },
  anthropic: {
    name: 'Anthropic (Claude)',
    endpoint: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-3-5-sonnet-20241022',
    models: ['claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022', 'claude-3-opus-20240229'],
    reqTemplate: '{"model": "{{model}}", "max_tokens": 1024, "messages": [{"role": "user", "content": "{{prompt}}"}]}',
    resPath: 'content.0.text',
    headers: {
      'anthropic-version': '2023-06-01'
    }
  },
  openrouter: {
    name: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'anthropic/claude-3.5-sonnet',
    models: ['anthropic/claude-3.5-sonnet', 'openai/gpt-4o', 'deepseek/deepseek-r1', 'meta-llama/llama-3.3-70b-instruct'],
    reqTemplate: '{"model": "{{model}}", "messages": [{"role": "user", "content": "{{prompt}}"}]}',
    resPath: 'choices.0.message.content',
    headers: {}
  },
  groq: {
    name: 'Groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'mixtral-8x7b-32768', 'deepseek-r1-distill-llama-70b'],
    reqTemplate: '{"model": "{{model}}", "messages": [{"role": "user", "content": "{{prompt}}"}]}',
    resPath: 'choices.0.message.content',
    headers: {}
  },
  deepseek: {
    name: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/v1/chat/completions',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    reqTemplate: '{"model": "{{model}}", "messages": [{"role": "user", "content": "{{prompt}}"}]}',
    resPath: 'choices.0.message.content',
    headers: {}
  },
  custom: {
    name: 'Generic REST / Custom Provider',
    endpoint: '',
    defaultModel: '',
    models: [],
    reqTemplate: '{"model": "{{model}}", "messages": [{"role": "user", "content": "{{prompt}}"}]}',
    resPath: 'choices.0.message.content',
    headers: {}
  }
};

const aiState = {
  mode: 'local',
  localModel: 'mistral:latest',
  localTimeout: 120,
  apiConfig: {
    provider: 'openai',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    modelName: 'gpt-4o',
    reqTemplate: '{"model": "{{model}}", "messages": [{"role": "user", "content": "{{prompt}}"}]}',
    resPath: 'choices.0.message.content',
    encryptedKey: '',
    customHeaders: {}
  }
};

let aiElements = {};

function initAILogic() {
  aiElements = {
    aiAssistBtn: document.getElementById('ai-assist-btn'),
    aiAssistView: document.getElementById('ai-assist-view'),
    aiBackBtn: document.getElementById('ai-back-btn'),
    aiModeSelect: document.getElementById('ai-mode-select'),
    aiLocalConfig: document.getElementById('ai-local-config'),
    aiLocalModelSelect: document.getElementById('ai-local-model-select'),
    aiLocalModelInput: document.getElementById('ai-local-model-input'),
    aiLocalRefreshBtn: document.getElementById('ai-local-refresh-btn'),
    aiLocalStatusText: document.getElementById('ai-local-status-text'),
    aiLocalTimeoutSelect: document.getElementById('ai-local-timeout-select'),
    aiLocalTimeoutDisplay: document.getElementById('ai-local-timeout-display'),
    aiApiConfig: document.getElementById('ai-api-config'),
    aiProviderSelect: document.getElementById('ai-provider-select'),
    aiApiKeyInput: document.getElementById('ai-api-key-input'),
    aiKeyStatus: document.getElementById('ai-key-status'),
    aiApiModelPresetSelect: document.getElementById('ai-api-model-preset-select'),
    aiApiModelInput: document.getElementById('ai-api-model-input'),
    aiTestConnectionBtn: document.getElementById('ai-test-connection-btn'),
    aiTestStatus: document.getElementById('ai-test-status'),
    aiAdvancedToggleBtn: document.getElementById('ai-advanced-toggle-btn'),
    aiAdvancedToggleIcon: document.getElementById('ai-advanced-toggle-icon'),
    aiAdvancedContainer: document.getElementById('ai-advanced-container'),
    aiApiEndpointInput: document.getElementById('ai-api-endpoint-input'),
    aiApiReqTemplate: document.getElementById('ai-api-req-template'),
    aiApiResPath: document.getElementById('ai-api-res-path'),
    aiHeadersList: document.getElementById('ai-headers-list'),
    aiAddHeaderBtn: document.getElementById('ai-add-header-btn'),
    aiCopyPromptBtn: document.getElementById('ai-copy-prompt-btn'),
    aiCopyBtnLabel: document.getElementById('ai-copy-btn-label'),
    aiHelpPromptText: document.getElementById('ai-help-prompt-text'),
    aiPromptInput: document.getElementById('ai-prompt-input'),
    aiGenerateBtn: document.getElementById('ai-generate-btn'),
    aiOutputText: document.getElementById('ai-output-text'),
    aiStatusText: document.getElementById('ai-status-text'),
    aiActiveConfigText: document.getElementById('ai-active-config-text'),
    popoverSlotBtns: document.querySelectorAll('.ai-popover-slot-btn')
  };

  if (!aiElements.aiAssistBtn) return;

  // Toggle AI Assist Screen
  aiElements.aiAssistBtn.addEventListener('click', () => {
    if (elements.settingsView) elements.settingsView.classList.remove('active');
    aiElements.aiAssistView.classList.add('active');
    fetchLocalOllamaModels();
  });
  aiElements.aiBackBtn.addEventListener('click', () => {
    aiElements.aiAssistView.classList.remove('active');
  });

  // Load saved AI State
  const savedAI = localStorage.getItem('ghosttype_ai_state');
  if (savedAI) {
    try {
      const parsed = JSON.parse(savedAI);
      Object.assign(aiState, parsed);
      if (parsed.apiConfig) {
        Object.assign(aiState.apiConfig, parsed.apiConfig);
      }
    } catch (e) {
      console.error("Failed to parse saved AI state:", e);
    }
  }

  // Populate Initial UI Values
  if (aiElements.aiModeSelect) aiElements.aiModeSelect.value = aiState.mode || 'local';
  if (aiElements.aiProviderSelect) aiElements.aiProviderSelect.value = aiState.apiConfig.provider || 'openai';

  // Sync Local Model inputs and timeout
  syncLocalModelUI(aiState.localModel || 'mistral:latest');
  if (aiElements.aiLocalTimeoutSelect) {
    aiElements.aiLocalTimeoutSelect.value = (aiState.localTimeout || 120).toString();
  }
  if (aiElements.aiLocalTimeoutDisplay) {
    aiElements.aiLocalTimeoutDisplay.textContent = `${aiState.localTimeout || 120}s`;
  }

  // Sync Provider Model inputs & presets
  updateProviderPresetFields(aiState.apiConfig.provider || 'openai', false);

  // Sync Advanced fields
  if (aiElements.aiApiEndpointInput) aiElements.aiApiEndpointInput.value = aiState.apiConfig.endpoint || '';
  if (aiElements.aiApiModelInput) aiElements.aiApiModelInput.value = aiState.apiConfig.modelName || '';
  if (aiElements.aiApiReqTemplate) aiElements.aiApiReqTemplate.value = aiState.apiConfig.reqTemplate || '';
  if (aiElements.aiApiResPath) aiElements.aiApiResPath.value = aiState.apiConfig.resPath || '';

  // API Key masked placeholder if already saved
  if (aiState.apiConfig.encryptedKey) {
    if (aiElements.aiApiKeyInput) aiElements.aiApiKeyInput.placeholder = '•••••••• (Key Saved)';
    if (aiElements.aiKeyStatus) aiElements.aiKeyStatus.style.display = 'inline';
  }

  // Render Custom Headers
  renderCustomHeadersList();

  // Query installed models on start
  fetchLocalOllamaModels();

  // Mode select handler
  aiElements.aiModeSelect.addEventListener('change', (e) => {
    aiState.mode = e.target.value;
    if (aiState.mode === 'local') {
      fetchLocalOllamaModels();
    }
    saveAIState();
    updateAIUI();
  });

  // Local model dropdown change
  if (aiElements.aiLocalModelSelect) {
    aiElements.aiLocalModelSelect.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val && val !== 'custom') {
        if (aiElements.aiLocalModelInput) aiElements.aiLocalModelInput.value = val;
        aiState.localModel = val;
      } else if (val === 'custom') {
        if (aiElements.aiLocalModelInput) aiElements.aiLocalModelInput.focus();
      }
      saveAIState();
      updateAIUI();
    });
  }

  // Local model custom text input change
  if (aiElements.aiLocalModelInput) {
    aiElements.aiLocalModelInput.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      aiState.localModel = val || 'mistral:latest';
      
      // Sync dropdown
      let matched = false;
      Array.from(aiElements.aiLocalModelSelect.options).forEach(opt => {
        if (opt.value === val) {
          aiElements.aiLocalModelSelect.value = val;
          matched = true;
        }
      });
      if (!matched) {
        aiElements.aiLocalModelSelect.value = 'custom';
      }
      saveAIState();
      updateAIUI();
    });
  }

  // Refresh Local Models button
  if (aiElements.aiLocalRefreshBtn) {
    aiElements.aiLocalRefreshBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      fetchLocalOllamaModels();
    });
  }

  // Request Timeout select change
  if (aiElements.aiLocalTimeoutSelect) {
    aiElements.aiLocalTimeoutSelect.addEventListener('change', (e) => {
      const val = parseInt(e.target.value, 10) || 120;
      aiState.localTimeout = val;
      if (aiElements.aiLocalTimeoutDisplay) {
        aiElements.aiLocalTimeoutDisplay.textContent = `${val}s`;
      }
      saveAIState();
    });
  }

  // Provider Preset change handler
  if (aiElements.aiProviderSelect) {
    aiElements.aiProviderSelect.addEventListener('change', (e) => {
      const providerKey = e.target.value;
      aiState.apiConfig.provider = providerKey;
      updateProviderPresetFields(providerKey, true);
      saveAIState();
      updateAIUI();
    });
  }

  // API Key input change handler (secure keychain encryption)
  if (aiElements.aiApiKeyInput) {
    aiElements.aiApiKeyInput.addEventListener('change', async (e) => {
      const val = e.target.value.trim();
      if (val) {
        aiState.apiConfig.encryptedKey = await window.ghostTypeAPI.saveApiKey(val);
        saveAIState();
        e.target.value = '';
        e.target.placeholder = '•••••••• (Key Saved)';
        if (aiElements.aiKeyStatus) aiElements.aiKeyStatus.style.display = 'inline';
      }
    });
  }

  // API Model preset dropdown change
  if (aiElements.aiApiModelPresetSelect) {
    aiElements.aiApiModelPresetSelect.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val !== 'custom') {
        if (aiElements.aiApiModelInput) aiElements.aiApiModelInput.value = val;
        aiState.apiConfig.modelName = val;
      } else {
        if (aiElements.aiApiModelInput) aiElements.aiApiModelInput.focus();
      }
      saveAIState();
      updateAIUI();
    });
  }

  // API Model text input change
  if (aiElements.aiApiModelInput) {
    aiElements.aiApiModelInput.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      aiState.apiConfig.modelName = val;
      
      let matched = false;
      Array.from(aiElements.aiApiModelPresetSelect.options).forEach(opt => {
        if (opt.value === val) {
          aiElements.aiApiModelPresetSelect.value = val;
          matched = true;
        }
      });
      if (!matched) {
        aiElements.aiApiModelPresetSelect.value = 'custom';
      }
      saveAIState();
      updateAIUI();
    });
  }

  // Advanced collapsible toggle button
  if (aiElements.aiAdvancedToggleBtn && aiElements.aiAdvancedContainer) {
    aiElements.aiAdvancedToggleBtn.addEventListener('click', () => {
      const isVisible = aiElements.aiAdvancedContainer.style.display !== 'none';
      aiElements.aiAdvancedContainer.style.display = isVisible ? 'none' : 'block';
      if (aiElements.aiAdvancedToggleIcon) {
        aiElements.aiAdvancedToggleIcon.classList.toggle('expanded', !isVisible);
      }
    });
  }

  // Advanced raw input listeners
  const rawInputs = [aiElements.aiApiEndpointInput, aiElements.aiApiReqTemplate, aiElements.aiApiResPath];
  rawInputs.forEach(input => {
    if (input) {
      input.addEventListener('change', () => {
        aiState.apiConfig.endpoint = aiElements.aiApiEndpointInput.value.trim();
        aiState.apiConfig.reqTemplate = aiElements.aiApiReqTemplate.value.trim();
        aiState.apiConfig.resPath = aiElements.aiApiResPath.value.trim();
        saveAIState();
      });
    }
  });

  // Add Custom Header Button
  if (aiElements.aiAddHeaderBtn) {
    aiElements.aiAddHeaderBtn.addEventListener('click', () => {
      if (!aiState.apiConfig.customHeaders) aiState.apiConfig.customHeaders = {};
      aiState.apiConfig.customHeaders[''] = '';
      renderCustomHeadersList();
    });
  }

  // Copy Setup-Help Prompt Button
  if (aiElements.aiCopyPromptBtn && aiElements.aiHelpPromptText) {
    aiElements.aiCopyPromptBtn.addEventListener('click', async () => {
      const textToCopy = aiElements.aiHelpPromptText.textContent;
      try {
        await navigator.clipboard.writeText(textToCopy);
        if (aiElements.aiCopyBtnLabel) aiElements.aiCopyBtnLabel.textContent = '✓ Copied!';
        setTimeout(() => {
          if (aiElements.aiCopyBtnLabel) aiElements.aiCopyBtnLabel.textContent = 'Copy Prompt';
        }, 2000);
      } catch (err) {
        console.error('Failed to copy prompt:', err);
      }
    });
  }

  // Test Connection Button
  if (aiElements.aiTestConnectionBtn) {
    aiElements.aiTestConnectionBtn.addEventListener('click', testAIConnection);
  }

  // Generate Button
  if (aiElements.aiGenerateBtn) {
    aiElements.aiGenerateBtn.addEventListener('click', generateAI);
  }

  // Popover slot buttons (Inject into any dynamic slot via event delegation)
  const aiPopoverSlots = document.getElementById('ai-popover-slots');
  if (aiPopoverSlots) {
    aiPopoverSlots.addEventListener('click', (e) => {
      const btn = e.target.closest('.ai-popover-slot-btn');
      if (!btn) return;
      const targetSlot = parseInt(btn.getAttribute('data-slot'), 10);
      const text = aiElements.aiOutputText.textContent.trim();
      if (text && !aiElements.aiOutputText.classList.contains('placeholder') && state.slots[targetSlot]) {
        state.slots[targetSlot].text = text;
        saveState();
        if (state.currentSlotIndex === targetSlot) {
          if (elements.textEditor) elements.textEditor.value = state.slots[targetSlot].text;
          updateCharCount();
        }
        alert(`Saved response to ${getSlotDisplayLabel(targetSlot)}`);
      }
    });
  }

  updateAIUI();
}

async function fetchLocalOllamaModels() {
  if (!window.ghostTypeAPI || !window.ghostTypeAPI.listLocalModels) return;
  if (!aiElements.aiLocalModelSelect) return;

  if (aiElements.aiLocalStatusText) aiElements.aiLocalStatusText.style.display = 'none';

  try {
    const result = await window.ghostTypeAPI.listLocalModels();
    aiElements.aiLocalModelSelect.innerHTML = '';

    if (result.success && result.models && result.models.length > 0) {
      result.models.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m;
        opt.textContent = m;
        aiElements.aiLocalModelSelect.appendChild(opt);
      });

      const customOpt = document.createElement('option');
      customOpt.value = 'custom';
      customOpt.textContent = 'Custom Tag / Other...';
      aiElements.aiLocalModelSelect.appendChild(customOpt);

      if (result.models.includes(aiState.localModel)) {
        aiElements.aiLocalModelSelect.value = aiState.localModel;
      } else if (aiState.localModel && aiState.localModel !== 'mistral:latest') {
        aiElements.aiLocalModelSelect.value = 'custom';
      } else {
        aiState.localModel = result.models[0];
        aiElements.aiLocalModelSelect.value = result.models[0];
        if (aiElements.aiLocalModelInput) aiElements.aiLocalModelInput.value = result.models[0];
        saveAIState();
        updateAIUI();
      }
    } else if (result.success && (!result.models || result.models.length === 0)) {
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = '(No models downloaded yet)';
      aiElements.aiLocalModelSelect.appendChild(emptyOpt);

      const customOpt = document.createElement('option');
      customOpt.value = 'custom';
      customOpt.textContent = 'Custom Tag / Other...';
      aiElements.aiLocalModelSelect.appendChild(customOpt);

      if (aiElements.aiLocalStatusText) {
        aiElements.aiLocalStatusText.style.display = 'block';
        aiElements.aiLocalStatusText.textContent = "No models found in Ollama. Run 'ollama pull <model>' in your terminal.";
      }
    } else {
      const errOpt = document.createElement('option');
      errOpt.value = '';
      errOpt.textContent = '(Ollama not reachable)';
      aiElements.aiLocalModelSelect.appendChild(errOpt);

      const customOpt = document.createElement('option');
      customOpt.value = 'custom';
      customOpt.textContent = 'Custom Tag / Other...';
      aiElements.aiLocalModelSelect.appendChild(customOpt);

      if (aiElements.aiLocalStatusText) {
        aiElements.aiLocalStatusText.style.display = 'block';
        aiElements.aiLocalStatusText.textContent = result.error || "Could not connect to Ollama (port 11434). Is Ollama running?";
      }
    }
  } catch (err) {
    console.error("Failed to query Ollama models:", err);
    aiElements.aiLocalModelSelect.innerHTML = '<option value="">(Error querying Ollama)</option><option value="custom">Custom Tag / Other...</option>';
    if (aiElements.aiLocalStatusText) {
      aiElements.aiLocalStatusText.style.display = 'block';
      aiElements.aiLocalStatusText.textContent = err.message;
    }
  }
}

function syncLocalModelUI(model) {
  if (aiElements.aiLocalModelInput) aiElements.aiLocalModelInput.value = model;
  if (aiElements.aiLocalModelSelect) {
    let matched = false;
    Array.from(aiElements.aiLocalModelSelect.options).forEach(opt => {
      if (opt.value === model) {
        aiElements.aiLocalModelSelect.value = model;
        matched = true;
      }
    });
    if (!matched) {
      aiElements.aiLocalModelSelect.value = 'custom';
    }
  }
}

function updateProviderPresetFields(providerKey, resetValues = false) {
  const preset = PROVIDER_PRESETS[providerKey] || PROVIDER_PRESETS.custom;

  // Auto-fill endpoint, reqTemplate, resPath for known presets
  if (resetValues && providerKey !== 'custom') {
    aiState.apiConfig.endpoint = preset.endpoint;
    aiState.apiConfig.reqTemplate = preset.reqTemplate;
    aiState.apiConfig.resPath = preset.resPath;
    aiState.apiConfig.modelName = preset.defaultModel;

    if (aiElements.aiApiEndpointInput) aiElements.aiApiEndpointInput.value = preset.endpoint;
    if (aiElements.aiApiReqTemplate) aiElements.aiApiReqTemplate.value = preset.reqTemplate;
    if (aiElements.aiApiResPath) aiElements.aiApiResPath.value = preset.resPath;
    if (aiElements.aiApiModelInput) aiElements.aiApiModelInput.value = preset.defaultModel;
  }

  // Populate model preset select dropdown
  if (aiElements.aiApiModelPresetSelect) {
    aiElements.aiApiModelPresetSelect.innerHTML = '';
    preset.models.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      aiElements.aiApiModelPresetSelect.appendChild(opt);
    });
    const customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = 'Custom / Other Model...';
    aiElements.aiApiModelPresetSelect.appendChild(customOpt);

    // Sync selected option
    const currentModel = aiState.apiConfig.modelName || preset.defaultModel;
    if (preset.models.includes(currentModel)) {
      aiElements.aiApiModelPresetSelect.value = currentModel;
    } else {
      aiElements.aiApiModelPresetSelect.value = 'custom';
    }
  }

  // Progressive UI: If Generic REST / Custom, automatically expand advanced section
  if (aiElements.aiAdvancedContainer) {
    if (providerKey === 'custom') {
      aiElements.aiAdvancedContainer.style.display = 'block';
      if (aiElements.aiAdvancedToggleIcon) aiElements.aiAdvancedToggleIcon.classList.add('expanded');
    } else if (resetValues) {
      aiElements.aiAdvancedContainer.style.display = 'none';
      if (aiElements.aiAdvancedToggleIcon) aiElements.aiAdvancedToggleIcon.classList.remove('expanded');
    }
  }
}

function renderCustomHeadersList() {
  if (!aiElements.aiHeadersList) return;
  aiElements.aiHeadersList.innerHTML = '';

  const headers = aiState.apiConfig.customHeaders || {};
  const entries = Object.entries(headers);

  if (entries.length === 0) {
    const emptyNotice = document.createElement('span');
    emptyNotice.className = 'row-desc';
    emptyNotice.style.fontSize = '12px';
    emptyNotice.textContent = 'No custom headers configured.';
    aiElements.aiHeadersList.appendChild(emptyNotice);
    return;
  }

  entries.forEach(([key, val], index) => {
    const row = document.createElement('div');
    row.className = 'header-row';

    const keyInput = document.createElement('input');
    keyInput.type = 'text';
    keyInput.className = 'inset-field';
    keyInput.placeholder = 'Header Name';
    keyInput.value = key;

    const valInput = document.createElement('input');
    valInput.type = 'text';
    valInput.className = 'inset-field';
    valInput.placeholder = 'Value (e.g. {{apiKey}})';
    valInput.value = val;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'header-remove-btn';
    removeBtn.textContent = '✕';

    const updateHeadersState = () => {
      const newHeaders = {};
      const rows = aiElements.aiHeadersList.querySelectorAll('.header-row');
      rows.forEach(r => {
        const inputs = r.querySelectorAll('input');
        const k = inputs[0].value.trim();
        const v = inputs[1].value.trim();
        if (k) newHeaders[k] = v;
      });
      aiState.apiConfig.customHeaders = newHeaders;
      saveAIState();
    };

    keyInput.addEventListener('change', updateHeadersState);
    valInput.addEventListener('change', updateHeadersState);

    removeBtn.addEventListener('click', () => {
      row.remove();
      updateHeadersState();
      if (aiElements.aiHeadersList.children.length === 0) {
        renderCustomHeadersList();
      }
    });

    row.appendChild(keyInput);
    row.appendChild(valInput);
    row.appendChild(removeBtn);
    aiElements.aiHeadersList.appendChild(row);
  });
}

function updateAIUI() {
  if (aiState.mode === 'local') {
    if (aiElements.aiLocalConfig) aiElements.aiLocalConfig.style.display = 'block';
    if (aiElements.aiApiConfig) aiElements.aiApiConfig.style.display = 'none';
    if (aiElements.aiActiveConfigText) aiElements.aiActiveConfigText.textContent = `Local (${aiState.localModel || 'mistral:latest'})`;
  } else {
    if (aiElements.aiLocalConfig) aiElements.aiLocalConfig.style.display = 'none';
    if (aiElements.aiApiConfig) aiElements.aiApiConfig.style.display = 'block';
    const providerName = (PROVIDER_PRESETS[aiState.apiConfig.provider] || {}).name || 'API';
    if (aiElements.aiActiveConfigText) aiElements.aiActiveConfigText.textContent = `${providerName} (${aiState.apiConfig.modelName || 'Custom'})`;
  }
}

function saveAIState() {
  localStorage.setItem('ghosttype_ai_state', JSON.stringify(aiState));
}

// Test Connection Helper
async function testAIConnection() {
  if (!aiElements.aiTestStatus || !aiElements.aiTestConnectionBtn) return;
  aiElements.aiTestStatus.className = 'row-desc';
  aiElements.aiTestStatus.textContent = 'Testing connection...';
  aiElements.aiTestConnectionBtn.disabled = true;

  try {
    const testPrompt = 'Respond with "Connection Successful" in 2 words.';
    const result = await window.ghostTypeAPI.generateAI({
      mode: 'api',
      model: aiState.apiConfig.modelName,
      prompt: testPrompt,
      apiConfig: aiState.apiConfig
    });

    if (result && typeof result === 'object' && !result.success) {
      throw new Error(result.error || 'Connection test failed.');
    }

    const responseText = (result && typeof result === 'object') ? result.text : result;
    if (responseText) {
      aiElements.aiTestStatus.className = 'row-desc success';
      aiElements.aiTestStatus.textContent = '✓ Connection successful!';
    } else {
      throw new Error('Received empty response from API.');
    }
  } catch (err) {
    aiElements.aiTestStatus.className = 'row-desc error';
    const cleanErr = String(err.message || err).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
    aiElements.aiTestStatus.textContent = cleanErr;
  } finally {
    aiElements.aiTestConnectionBtn.disabled = false;
  }
}

// Generate AI Main Function
async function generateAI() {
  const prompt = aiElements.aiPromptInput.value.trim();
  if (!prompt) return;

  aiElements.aiStatusText.style.display = 'block';
  aiElements.aiStatusText.textContent = 'Generating...';
  aiElements.aiOutputText.classList.remove('placeholder');
  aiElements.aiOutputText.textContent = '';
  aiElements.aiGenerateBtn.disabled = true;

  try {
    const result = await window.ghostTypeAPI.generateAI({
      mode: aiState.mode,
      model: aiState.localModel || 'mistral:latest',
      timeout: aiState.localTimeout || 120,
      prompt: prompt,
      apiConfig: aiState.apiConfig
    });

    if (result && typeof result === 'object' && !result.success) {
      throw new Error(result.error || 'Could not generate a response. Please try again.');
    }

    const responseText = (result && typeof result === 'object') ? result.text : result;

    aiElements.aiOutputText.classList.remove('placeholder');
    aiElements.aiOutputText.textContent = responseText;
    
    // Auto-save to dedicated AI Response slot
    state.aiSlot.text = responseText;
    saveState();
    
    aiElements.aiStatusText.textContent = 'Success!';
  } catch (err) {
    aiElements.aiOutputText.classList.remove('placeholder');
    const cleanErr = String(err.message || err).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
    aiElements.aiOutputText.textContent = cleanErr;
    aiElements.aiStatusText.textContent = 'Failed';
  } finally {
    aiElements.aiGenerateBtn.disabled = false;
    setTimeout(() => { 
      if (aiElements.aiStatusText) aiElements.aiStatusText.style.display = 'none'; 
    }, 4000);
  }
}
