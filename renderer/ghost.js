const bubble = document.getElementById('ghost-bubble');
let isMouseDown = false;
let isDragging = false;
let startX = 0;
let startY = 0;
const DRAG_THRESHOLD = 4; // pixels to distinguish click vs drag

bubble.addEventListener('mousedown', (e) => {
  isMouseDown = true;
  isDragging = false;
  startX = e.screenX;
  startY = e.screenY;
  
  // Call main process to initialize drag offsets
  if (window.ghostTypeAPI && window.ghostTypeAPI.startDrag) {
    window.ghostTypeAPI.startDrag();
  }
});

window.addEventListener('mousemove', (e) => {
  if (!isMouseDown) return;
  
  const dx = e.screenX - startX;
  const dy = e.screenY - startY;
  
  // Enter dragging state if mouse moves beyond threshold
  if (!isDragging && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
    isDragging = true;
  }
  
  if (isDragging) {
    // Send message to move the window matching absolute screen cursor positions
    if (window.ghostTypeAPI && window.ghostTypeAPI.dragWindow) {
      window.ghostTypeAPI.dragWindow();
    }
  }
});

window.addEventListener('mouseup', () => {
  if (!isMouseDown) return;
  isMouseDown = false;
  
  if (!isDragging) {
    // Short click triggers panel show/hide toggle
    if (window.ghostTypeAPI && window.ghostTypeAPI.togglePanel) {
      window.ghostTypeAPI.togglePanel();
    }
  }
  isDragging = false;
});

// Right click shows context menu (Open Panel, Hide, Quit)
window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (window.ghostTypeAPI && window.ghostTypeAPI.showGhostContextMenu) {
    window.ghostTypeAPI.showGhostContextMenu();
  }
});
