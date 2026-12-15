// Non-focus-stealing floating download toast that sits over WebContentsView in the top-right corner.
// Never calls cover(true), never dims the page, and never forces the user to click back into the browser.
const { BrowserWindow, WebContentsView, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const IMG_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.avif']);
const overlay = process.platform === 'linux';

let tw = null;
let view = null;
let parentWin = null;
let ready = null;
let visible = false;
let turn = 0;
let test = false;
let hovering = false;
let hideTimer = null;
let cur = null; // { id, path, state, onAct }
let lastSize = { w: 360, h: 108 };
let burstIds = new Set();
let burstResetAt = 0;
let thumbCache = { key: '', data: '' };

function clearHide() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function scheduleHide(ms) {
  clearHide();
  if (hovering || !cur || cur.state === 'going') return;
  hideTimer = setTimeout(() => hide(), ms);
}

function dropView() {
  if (view && !view.webContents.isDestroyed()) {
    try { parentWin && parentWin.contentView.removeChildView(view); } catch {}
    try { view.webContents.close(); } catch {}
  }
  view = null;
  parentWin = null;
  ready = null;
}

function page() {
  if (overlay) return view && !view.webContents.isDestroyed() ? view.webContents : null;
  return tw && !tw.isDestroyed() ? tw.webContents : null;
}

function position() {
  if ((!visible && !test) || !parentWin || parentWin.isDestroyed()) return;
  const pb = parentWin.getContentBounds();
  const w = Math.max(200, Math.ceil(lastSize.w));
  const h = Math.max(60, Math.ceil(lastSize.h));
  const topOffset = 46; // sits cleanly below the top toolbar
  if (overlay) {
    if (!view || view.webContents.isDestroyed()) return;
    const x = Math.max(4, pb.width - w - 4);
    const y = Math.min(topOffset, Math.max(4, pb.height - h - 4));
    try { parentWin.contentView.removeChildView(view); } catch {}
    parentWin.contentView.addChildView(view);
    view.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
    return;
  }
  if (!tw || tw.isDestroyed()) return;
  const display = screen.getDisplayNearestPoint({ x: Math.round(pb.x + pb.width), y: Math.round(pb.y + topOffset) });
  const area = display.workArea;
  const x = Math.max(area.x + 4, Math.min(pb.x + pb.width - w - 2, area.x + area.width - w - 4));
  const y = Math.max(area.y + 4, Math.min(pb.y + topOffset, area.y + area.height - h - 4));
  tw.setBounds(test ? { x: -7000, y: -7000, width: w, height: h } : { x: Math.round(x), y: Math.round(y), width: w, height: h });
}

function attachParent(parent) {
  if (parentWin === parent) return;
  if (parentWin && !parentWin.isDestroyed()) {
    parentWin.removeListener('move', position);
    parentWin.removeListener('resize', position);
  }
  parentWin = parent;
  if (parentWin && !parentWin.isDestroyed()) {
    parentWin.on('move', position);
    parentWin.on('resize', position);
  }
}

function make(parent) {
  attachParent(parent);
  const prefs = {
    preload: path.join(__dirname, 'dl-toast-preload.js'),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  };
  if (overlay) {
    const v = new WebContentsView({ webPreferences: prefs });
    v.setBackgroundColor('#00000000');
    parent.contentView.addChildView(v);
    v.setBounds({ x: 0, y: 0, width: 1, height: 1 });
    v.setVisible(false);
    v.webContents.on('will-navigate', (e) => e.preventDefault());
    v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    v.webContents.on('destroyed', () => { if (view === v) { view = null; ready = null; } });
    view = v;
    ready = v.webContents.loadFile(path.join(__dirname, 'ui', 'dl-toast.html'));
    return;
  }
  tw = new BrowserWindow({
    parent,
    show: false,
    frame: false,
    transparent: true,
    focusable: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    width: lastSize.w,
    height: lastSize.h,
    webPreferences: prefs,
  });
  tw.webContents.on('will-navigate', (e) => e.preventDefault());
  tw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tw.on('closed', () => {
    tw = null;
    ready = null;
    visible = false;
  });
  ready = tw.loadFile(path.join(__dirname, 'ui', 'dl-toast.html'));
}

function makeThumb(filePath) {
  if (!filePath) return '';
  const ext = path.extname(filePath).toLowerCase();
  if (!IMG_EXTS.has(ext)) return '';
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0 || st.size > 25 * 1024 * 1024) return '';
    const key = `${filePath}|${st.mtimeMs}|${st.size}`;
    if (thumbCache.key === key) return thumbCache.data;
    const img = nativeImage.createFromPath(filePath);
    if (img.isEmpty()) return '';
    const sz = img.getSize();
    const resized = sz.width > 96 || sz.height > 96
      ? img.resize(sz.width >= sz.height ? { width: 96, quality: 'good' } : { height: 96, quality: 'good' })
      : img;
    const data = resized.toDataURL();
    thumbCache = { key, data };
    return data;
  } catch {
    return '';
  }
}

ipcMain.on('dl-toast:size', (e, w, h) => {
  if (!page() || e.sender !== page()) return;
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
    lastSize = { w: Math.ceil(w), h: Math.ceil(h) };
    position();
  }
});

ipcMain.on('dl-toast:hover', (e, on) => {
  if (!page() || e.sender !== page()) return;
  hovering = !!on;
  if (hovering) clearHide();
  else if (cur && cur.state !== 'going') scheduleHide(1600);
});

ipcMain.on('dl-toast:act', (e, act) => {
  if (!page() || e.sender !== page() || !cur) return;
  const { id, onAct } = cur;
  if (act === 'close') {
    hide();
    return;
  }
  if (act === 'open' || act === 'show' || act === 'all') hide();
  if (typeof onAct === 'function') onAct(act, id);
});

function prepare(parent) {
  if (!parent || parent.isDestroyed() || test) return;
  if (overlay) {
    if (!view || parentWin !== parent || view.webContents.isDestroyed()) {
      dropView();
      make(parent);
    }
    return;
  }
  if (!tw || tw.isDestroyed()) make(parent);
  else {
    attachParent(parent);
    if (tw.getParentWindow() !== parent) tw.setParentWindow(parent);
  }
}

async function show(parent, d, look, onAct) {
  if (!parent || parent.isDestroyed() || !d) return;
  const now = Date.now();
  if (now >= burstResetAt) burstIds.clear();
  burstIds.add(d.id);
  burstResetAt = now + 8000;
  cur = { id: d.id, path: d.path, state: d.state, onAct };

  if (overlay) {
    if (!view || parentWin !== parent || view.webContents.isDestroyed()) {
      dropView();
      make(parent);
    }
  } else if (!tw || tw.isDestroyed()) {
    make(parent);
  } else {
    attachParent(parent);
    if (tw.getParentWindow() !== parent) tw.setParentWindow(parent);
  }

  const mine = ++turn;
  await ready;
  const wc = page();
  if (mine !== turn || !wc || !cur || cur.id !== d.id) return;

  const ext = path.extname(d.name || '').slice(1).toUpperCase();
  const thumb = d.state === 'done' ? makeThumb(d.path) : '';
  wc.send('dl-toast:update', {
    id: d.id,
    name: d.name,
    ext,
    state: d.state,
    got: d.got || 0,
    total: d.total || 0,
    thumb,
    look,
    burst: burstIds.size,
  });

  visible = !test;
  position();
  if (overlay) {
    if (view && !view.webContents.isDestroyed()) view.setVisible(visible);
  } else if (tw && !tw.isDestroyed()) {
    if (!tw.isVisible()) tw.showInactive();
  }

  if (d.state === 'going') clearHide();
  else scheduleHide(d.state === 'done' ? 4500 : 3000);
}

function hide(forWin) {
  if (forWin && parentWin && parentWin !== forWin) return;
  turn++;
  clearHide();
  hovering = false;
  visible = false;
  burstIds.clear();
  if (overlay) {
    if (view && !view.webContents.isDestroyed()) view.setVisible(false);
    return;
  }
  if (tw && !tw.isDestroyed() && tw.isVisible()) tw.hide();
}

function close(forWin) {
  if (forWin && parentWin && parentWin !== forWin) return;
  turn++;
  clearHide();
  hovering = false;
  visible = false;
  cur = null;
  burstIds.clear();
  if (parentWin && !parentWin.isDestroyed()) {
    parentWin.removeListener('move', position);
    parentWin.removeListener('resize', position);
  }
  parentWin = null;
  if (overlay) {
    dropView();
    return;
  }
  if (tw && !tw.isDestroyed()) tw.destroy();
  tw = null;
  ready = null;
}

const shot = async () => {
  const wc = page();
  if (!wc) return null;
  return (await wc.capturePage()).toPNG();
};

module.exports = { show, hide, close, prepare, shot, setTest: (v) => (test = !!v) };
