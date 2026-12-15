// Always-on-top clickable desktop toast stack (bottom-right of primary display).
// Floats above ALL desktop windows (T3 Code, VS Code, Chrome, etc.) without stealing focus so Kani
// check-ins, AI workspace prompts, and notifications are ALWAYS visible and clickable.
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');

let tw = null;
let ready = null;
let test = false;
let seq = 1;
let lastSize = { w: 388, h: 120 };
let lastLook = { a: '#141615', b: '#e8ece9', c: '#aefb00' };
const items = new Map(); // id -> { id, kicker, title, body, urgent, clickable, buttons, persistent, timer, hovering, onAct }

function page() {
  return tw && !tw.isDestroyed() ? tw.webContents : null;
}

function position() {
  if (!tw || tw.isDestroyed() || !items.size) return;
  const area = screen.getPrimaryDisplay().workArea;
  const w = Math.max(300, Math.ceil(lastSize.w));
  const h = Math.max(80, Math.ceil(lastSize.h));
  const x = area.x + area.width - w - 8;
  const y = area.y + area.height - h - 8;
  tw.setBounds(test ? { x: -7000, y: -7000, width: w, height: h } : { x: Math.round(x), y: Math.round(y), width: w, height: h });
}

let screenBound = false;

function ensureScreenListener() {
  if (screenBound) return;
  screenBound = true;
  try { screen.on('display-metrics-changed', position); } catch {}
}

function make() {
  ensureScreenListener();
  tw = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    focusable: false,
    alwaysOnTop: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    width: lastSize.w,
    height: lastSize.h,
    webPreferences: {
      preload: path.join(__dirname, 'notif-toast-preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try { tw.setAlwaysOnTop(true, 'screen-saver'); } catch {}
  try { tw.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
  tw.webContents.on('will-navigate', (e) => e.preventDefault());
  tw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tw.on('closed', () => {
    tw = null;
    ready = null;
  });
  ready = tw.loadFile(path.join(__dirname, 'ui', 'notif-toast.html'));
}

async function sync() {
  if (!items.size) {
    if (tw && !tw.isDestroyed() && tw.isVisible()) tw.hide();
    return;
  }
  if (!tw || tw.isDestroyed()) make();
  await ready;
  const wc = page();
  if (!wc) return;
  const list = [...items.values()].slice(-3).map(({ id, kicker, title, body, urgent, clickable, buttons }) => ({
    id, kicker, title, body, urgent, clickable, buttons,
  }));
  wc.send('notif-toast:render', { look: lastLook, items: list });
  position();
  if (!test && tw && !tw.isDestroyed()) {
    try { tw.setAlwaysOnTop(true, 'screen-saver'); } catch {}
    if (!tw.isVisible()) tw.showInactive();
  }
}

function clearTimer(it) {
  if (it && it.timer) {
    clearTimeout(it.timer);
    it.timer = null;
  }
}

function scheduleAutoHide(it, ms) {
  clearTimer(it);
  if (!it || it.persistent || it.hovering) return;
  it.timer = setTimeout(() => dismiss(it.id), ms);
}

function show(opts = {}) {
  const id = opts.id || `nt-${seq++}`;
  if (opts.look) lastLook = opts.look;
  const prev = items.get(id);
  if (prev) clearTimer(prev);
  const it = {
    id,
    kicker: String(opts.kicker || 'Kani'),
    title: String(opts.title || ''),
    body: String(opts.body || ''),
    urgent: !!opts.urgent,
    clickable: opts.clickable !== false,
    buttons: Array.isArray(opts.buttons) ? opts.buttons : [],
    persistent: !!opts.persistent,
    ttl: Number(opts.ttl) || 6500,
    hovering: false,
    timer: null,
    onAct: typeof opts.onAct === 'function' ? opts.onAct : null,
  };
  items.set(id, it);
  // Keep at most 3 visible, never evicting a persistent prompt for a regular notification
  if (items.size > 3) {
    const drop = [...items.values()].find((x) => !x.persistent) || [...items.values()][0];
    if (drop && drop.id !== id) {
      clearTimer(drop);
      items.delete(drop.id);
    }
  }
  scheduleAutoHide(it, it.ttl);
  sync();
  return id;
}

function dismiss(id) {
  const it = items.get(id);
  if (!it) return;
  clearTimer(it);
  items.delete(id);
  sync();
}

function close() {
  for (const it of items.values()) clearTimer(it);
  items.clear();
  if (screenBound) {
    screenBound = false;
    try { screen.removeListener('display-metrics-changed', position); } catch {}
  }
  if (tw && !tw.isDestroyed()) tw.destroy();
  tw = null;
  ready = null;
}

ipcMain.on('notif-toast:size', (e, d) => {
  if (!page() || e.sender !== page() || !d) return;
  if (Number.isFinite(d.w) && Number.isFinite(d.h) && d.w > 0 && d.h > 0) {
    lastSize = { w: Math.ceil(d.w), h: Math.ceil(d.h) };
    position();
  }
});

ipcMain.on('notif-toast:hover', (e, d) => {
  if (!page() || e.sender !== page() || !d) return;
  const it = items.get(d.id);
  if (!it) return;
  it.hovering = !!d.on;
  if (it.hovering) clearTimer(it);
  else if (!it.persistent) scheduleAutoHide(it, 2200);
});

ipcMain.on('notif-toast:act', (e, d) => {
  if (!page() || e.sender !== page() || !d) return;
  const it = items.get(d.id);
  if (!it) return;
  const btn = Array.isArray(it.buttons) ? it.buttons.find((b) => b.id === d.action) : null;
  const cb = it.onAct;
  if (!btn || !btn.keep) dismiss(it.id);
  if (cb) cb(d.action);
});

module.exports = { show, dismiss, close, setTest: (v) => (test = !!v) };
