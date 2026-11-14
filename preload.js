// Preload script for secure IPC communications
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ghostTypeAPI', {
  platform: process.platform,
  startDrag: () => ipcRenderer.send('start-drag'),
  dragWindow: () => ipcRenderer.send('drag-window'),
  togglePanel: () => ipcRenderer.send('toggle-panel'),
  
  // macOS Accessibility Permissions APIs
  checkAccessibility: () => ipcRenderer.invoke('check-accessibility'),
  requestAccessibility: () => ipcRenderer.invoke('request-accessibility'),
  openSystemSettings: () => ipcRenderer.send('open-system-settings'),
  openExternal: (url) => ipcRenderer.send('open-external-url', url),
  relaunchApp: () => ipcRenderer.send('relaunch-app'),
  getAppInfo: () => ipcRenderer.invoke('get-app-info'),
  onAccessibilityStatusChanged: (callback) => ipcRenderer.on('accessibility-status-changed', (event, isGranted) => callback(isGranted)),

  // Global Keyboard Typing APIs
  registerGlobalShortcuts: (slots) => ipcRenderer.send('register-shortcuts', slots),
  triggerButtonTyping: (text, slotIndex) => ipcRenderer.send('trigger-button-typing', text, slotIndex),
  setWps: (wps) => ipcRenderer.send('set-wps', wps),
  
  // Typing state callback observers
  onTypingStatus: (callback) => ipcRenderer.on('typing-status', (event, status, slotIndex, charIndex, totalChars) => callback(status, slotIndex, charIndex, totalChars)),
  onPermissionRequired: (callback) => ipcRenderer.on('permission-required', (event) => callback()),
  onSpeedUpdated: (callback) => ipcRenderer.on('speed-updated', (event, wps, percent) => callback(wps, percent)),

  // AI Assist APIs
  saveApiKey: (key) => ipcRenderer.invoke('ai-save-key', key),
  getApiKey: (hex) => ipcRenderer.invoke('ai-get-key', hex),
  generateAI: (options) => ipcRenderer.invoke('ai-generate', options),
  listLocalModels: () => ipcRenderer.invoke('ai-list-local-models'),

  // Shortcut registrations
  registerHideShortcut: (accel) => ipcRenderer.send('register-hide-shortcut', accel),
  registerPauseShortcut: (accel) => ipcRenderer.send('register-pause-shortcut', accel),
  registerSpeedModifier: (accel) => ipcRenderer.send('register-speed-modifier', accel),
  togglePauseTyping: () => ipcRenderer.send('toggle-pause-typing'),
  cancelTyping: () => ipcRenderer.send('cancel-typing'),
  showGhostContextMenu: () => ipcRenderer.send('show-ghost-context-menu'),
  quitApp: () => ipcRenderer.send('quit-app'),
  getAutoLaunch: () => ipcRenderer.invoke('get-autolaunch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('set-autolaunch', enabled),
  setContentProtection: (enabled) => ipcRenderer.send('set-content-protection', enabled)
});
