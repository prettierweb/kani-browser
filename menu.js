// Kani's own menus. Windows draws its menus in its own grey; these are drawn by Kani in the colours of the
// look you picked. On Linux the menu is a page inside Kani's own window, so it follows the window and sits where
// the pointer is; elsewhere it is a small window of its own, like a menu.
// One menu, made once and reused. It only ever receives labels and sends back which row was picked.
const { BrowserWindow, WebContentsView, ipcMain, screen } = require('electron');
const path = require('path');

let mw = null; // the small window on Windows/macOS
let mv = null; // the in-window menu on Linux
let mvParent = null;
let ready = null;
let sfx = () => {}; // main says how a menu makes a sound
let cur = null; // { picks: Map(key -> fn), onClose, at: {x, y}, center }
let test = false;
let look = { a: '#141615', b: '#e8ece9', c: '#aefb00' };
let hex = null; // the ground and ink as plain hex, when the UI has said: the menu page works out how dense its glass must be
// Clear: the tone of dense panes, '#rrggbb' (main.js glassTone): the glass as it is on screen pulled halfway to the
// ground. The menu's wash is that and not the bare ground, so it is one material with the page's bars and pop-outs.
let tone = null;
let shownAt = 0; // when the last menu was shown: the moment after, the window can take focus back before the menu has it
let wantedFocus = 0;
const lostFocus = () => {
  // A menu opened by a click is shown while that click is still finishing; the window takes the focus back once. Ask
  // for it again a moment later rather than closing the menu the same frame it opened.
  if (Date.now() - shownAt < 450 && wantedFocus < 4) {
    wantedFocus++;
    setTimeout(() => {
      if (!cur) return;
      if (overlay) mv && !mv.webContents.isDestroyed() && mv.webContents.focus();
      else if (mw && !mw.isDestroyed()) (mw.focus(), mw.webContents.focus());
    }, 25);
    return;
  }
  close();
};
const overlay = process.platform === 'linux';
// Clear, on Windows: the menu is a pane of Windows' own blurred glass (acrylic) with the look as a wash over it. Any
// other time it is a solid box drawn by the page in a see-through window. Tried 11-30: Windows rounds the corners of
// an acrylic window and gives it a shadow only when the window is not made see-through (transparent: false with a
// clear background colour); a see-through window with acrylic keeps square corners, glass showing past the box.
let glass = false;

const ROLES = { cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select all' };
const safeColour = (v) => (typeof v === 'string' && v.length < 240 && /^[#a-z0-9 ().,%+*\/\-]+$/i.test(v) ? v : null);

const page = () =>
  overlay
    ? mv && !mv.webContents.isDestroyed()
      ? mv.webContents
      : null
    : mw && !mw.isDestroyed()
      ? mw.webContents
      : null;

// A pin on a row: do it, then let the menu draw itself again, without closing.
ipcMain.on('menu:pin', (e, key) => {
  if (!cur || !page() || e.sender !== page()) return;
  const fn = cur.pins && cur.pins.get(String(key));
  if (fn) fn();
  if (cur && cur.rebuild) cur.rebuild();
});

function setLook(l) {
  const next = { a: safeColour(l && l.a), b: safeColour(l && l.b), c: safeColour(l && l.c) };
  if (next.a && next.b && next.c) look = next;
  const six = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
  const t = (l && l.tones) || {};
  hex = six(t.a) && six(t.b) ? { a: t.a, b: t.b } : null;
}

function setTone(v) {
  tone = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null;
}

// The material is given to the window as it is made: one made for the other kind goes, and the next menu makes its own.
function setGlass(on) {
  on = !!on && process.platform === 'win32' && !overlay;
  if (on === glass) return;
  glass = on;
  if (cur) close();
  if (mw && !mw.isDestroyed()) mw.destroy();
  mw = null;
  ready = null;
}

function make(parent) {
  if (overlay) {
    mvParent = parent;
    mv = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, 'menu-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    mv.setBackgroundColor('#00000000');
    parent.contentView.addChildView(mv);
    mv.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    mv.setVisible(false);
    mv.webContents.on('will-navigate', (e) => e.preventDefault());
    mv.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mv.webContents.on('blur', lostFocus);
    mv.webContents.on('destroyed', () => {
      if (mv && mv.webContents.isDestroyed()) {
        mv = null;
        mvParent = null;
      }
    });
    ready = mv.webContents.loadFile(path.join(__dirname, 'ui', 'menu.html'));
  } else {
    const w = (mw = new BrowserWindow({
      parent,
      show: false,
      frame: false,
      ...(glass ? { transparent: false, backgroundColor: '#00000000', backgroundMaterial: 'acrylic', hasShadow: true } : { transparent: true, hasShadow: false }),
      resizable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      width: 240,
      height: 120,
      webPreferences: { preload: path.join(__dirname, 'menu-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.on('blur', lostFocus);
    w.on('closed', () => {
      if (mw !== w) return;
      mw = null;
      ready = null;
    });
    ready = w.loadFile(path.join(__dirname, 'ui', 'menu.html'));
  }
  ipcMain.removeAllListeners('menu:size');
  ipcMain.removeAllListeners('menu:pick');
  ipcMain.removeAllListeners('menu:hover');
  ipcMain.removeAllListeners('menu:close');
  // The page says how big the menu came out; it is placed at the pointer, kept on the screen, then shown.
  // Once visible, expanding/collapsing an inline submenu locks the top-left anchor so the clicked row never jumps away.
  ipcMain.on('menu:size', (e, w, h) => {
    if (!cur || !page() || e.sender !== page()) return;
    if (overlay) {
      const pb = mvParent.getContentBounds();
      const width = Math.max(120, Math.min(Math.ceil(w), Math.min(420, pb.width - 8)));
      let x, y, height;
      if (cur.anchor) {
        x = Math.max(4, Math.min(cur.anchor.x, pb.width - width - 4));
        y = cur.anchor.y;
        height = Math.max(30, Math.min(Math.ceil(h), Math.max(60, pb.height - y - 4)));
      } else {
        height = Math.max(30, Math.min(Math.ceil(h), pb.height - 8));
        if (cur.center) {
          x = (pb.width - width) / 2;
          y = (pb.height - height) / 2;
        } else {
          x = Math.max(4, Math.min(cur.at.x, pb.width - width - 4));
          y = Math.max(4, Math.min(cur.at.y, pb.height - height - 4));
        }
        cur.anchor = { x, y };
      }
      try {
        mvParent.contentView.removeChildView(mv);
      } catch {}
      mvParent.contentView.addChildView(mv);
      mv.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
      mv.setVisible(!test);
      if (!test) mv.webContents.focus();
      return;
    }
    const parent = mw && !mw.isDestroyed() ? mw.getParentWindow() : null;
    if (!parent) return;
    const pb = parent.getContentBounds();
    const at = { x: Math.round(pb.x + cur.at.x), y: Math.round(pb.y + cur.at.y) };
    const area = screen.getDisplayNearestPoint(at).workArea;
    const width = Math.max(120, Math.min(Math.ceil(w), 420));
    let x, y, height;
    if (cur.anchor && mw.isVisible()) {
      x = Math.max(area.x + 4, Math.min(cur.anchor.x, area.x + area.width - width - 4));
      y = cur.anchor.y;
      height = Math.max(30, Math.min(Math.ceil(h), Math.max(60, area.y + area.height - y - 4)));
    } else {
      height = Math.max(30, Math.min(Math.ceil(h), area.height - 16));
      if (cur.center) {
        x = area.x + Math.round((area.width - width) / 2);
        y = area.y + Math.round((area.height - height) / 2);
      } else {
        x = Math.max(area.x + 4, Math.min(at.x, area.x + area.width - width - 4));
        y = Math.max(area.y + 4, Math.min(at.y, area.y + area.height - height - 4));
      }
      cur.anchor = { x, y };
    }
    // Screenshot runs keep the menu off the screen and never take the focus.
    if (test) {
      const p = test === 'screen' && parent;
      mw.setBounds(p ? { x: pb.x + 48, y: pb.y + 56, width, height } : { x: -7000, y: -7000, width, height });
      if (!mw.isVisible()) mw.showInactive();
      return;
    }
    mw.setBounds({ x, y, width, height });
    if (!mw.isVisible()) mw.show();
  });
  ipcMain.on('menu:pick', (e, key) => {
    if (!cur || !page() || e.sender !== page()) return;
    const fn = cur.picks.get(String(key));
    sfx('menuPick');
    close(true);
    if (fn) fn();
  });
  ipcMain.on('menu:hover', (e, key) => {
    if (!cur || !page() || e.sender !== page()) return;
    const fn = cur.hovers.get(String(key));
    if (fn) fn();
  });
  ipcMain.on('menu:close', (e) => {
    if (!cur || !page() || e.sender !== page()) return;
    close();
  });
}

function close(picked) {
  const was = cur;
  cur = null;
  const parent = overlay ? mvParent : mw && !mw.isDestroyed() ? mw.getParentWindow() : null;
  if (overlay) {
    if (mv && !mv.webContents.isDestroyed()) mv.setVisible(false);
  } else if (mw && !mw.isDestroyed() && mw.isVisible()) mw.hide();
  if (!test && picked && parent && !parent.isDestroyed()) {
    parent.focus();
    parent.webContents.focus();
  }
  if (was && was.onClose) was.onClose(!!picked);
}

// template: the same shape Electron's menus take (label, click, enabled, type: 'separator', role, submenu),
// plus hint (small text on the right), head (a quiet line that cannot be picked) and dot (a colour mark before the label).
// opts: at {x, y} in window points (default: a fixed spot), center (middle of the window/display), target, onClose.
async function popup(parent, template, opts = {}) {
  if (!parent || parent.isDestroyed()) return;
  if (cur) close();
  if (overlay) {
    if (!mv || mvParent !== parent || mv.webContents.isDestroyed()) {
      if (mv && !mv.webContents.isDestroyed()) {
        try {
          mvParent && mvParent.contentView.removeChildView(mv);
          mv.webContents.close();
        } catch {}
      }
      mv = null;
      mvParent = null;
      ready = null;
      make(parent);
    }
  } else if (!mw || mw.isDestroyed()) make(parent);
  else if (mw.getParentWindow() !== parent) mw.setParentWindow(parent);
  sfx('menuOpen');
  const picks = new Map();
  const hovers = new Map(); // key -> what to show while the pointer rests on that row (a preview)
  const pins = new Map(); // key -> the small pin at the end of a row (an extension's place in the strip)
  const conv = (list, trail) =>
    (list || []).filter(Boolean).map((it, i) => {
      const key = trail + i;
      if (it.type === 'separator') return { sep: true };
      if (it.role && ROLES[it.role]) {
        picks.set(key, () => opts.target && !opts.target.isDestroyed() && opts.target[it.role]());
        return { key, label: ROLES[it.role] };
      }
      // a row of colour swatches: each one picks (and, rested on, previews) like a row of its own
      if (Array.isArray(it.swatches))
        return {
          key,
          swatches: it.swatches.map((s, j) => {
            const k = key + ':' + j;
            if (s.click) picks.set(k, s.click);
            if (s.hover) hovers.set(k, s.hover);
            return { key: k, label: String(s.label || '').slice(0, 30), color: /^#[0-9a-f]{3,8}$/i.test(s.color) ? s.color : '#888', on: !!s.on };
          }),
        };
      const row = { key, label: String(it.label || '').slice(0, 90), off: it.enabled === false, hint: it.hint ? String(it.hint).slice(0, 24) : '', head: !!it.head };
      // dot: a small round mark before the label (a workspace's colour); true takes the look's accent
      if (it.dot) row.dot = /^#[0-9a-f]{3,8}$/i.test(it.dot) ? it.dot : true;
      // icon: a picture before the label (an extension's own icon); pin: a small toggle at the end of the row
      if (it.icon) row.icon = String(it.icon);
      if (it.pin) {
        const pk = key + ':pin';
        if (it.pin.click) pins.set(pk, it.pin.click);
        row.pin = { key: pk, on: !!it.pin.on };
      }
      if (Array.isArray(it.submenu)) row.sub = conv(it.submenu, key + '.');
      else if (it.click) picks.set(key, it.click);
      if (it.hover) hovers.set(key, it.hover);
      return row;
    });
  const build = (list) => {
    picks.clear();
    hovers.clear();
    pins.clear();
    // No line first, last, or twice in a row.
    return conv(list, '').filter((r, i, all) => !r.sep || (i > 0 && i < all.length - 1 && !all[i - 1].sep));
  };
  const rows = build(template);
  if (!rows.length) return opts.onClose && opts.onClose(false);
  shownAt = Date.now();
  wantedFocus = 0;
  cur = {
    picks,
    hovers,
    pins,
    onClose: opts.onClose,
    at: opts.at || { x: 24, y: 48 },
    center: !!opts.center,
    // A pin changes what the menu says without closing it (the store's Puzzle button does the same).
    rebuild: opts.refresh
      ? () => {
          if (!cur || cur.refresh !== opts.refresh) return;
          const next = opts.refresh();
          if (!Array.isArray(next) || !page()) return;
          const fresh = build(next);
          if (fresh.length) {
            // Pinning changes the rows without closing; the same grace keeps the menu's focus while it redraws.
            shownAt = Date.now();
            wantedFocus = 0;
            page().send('menu:show', { rows: fresh, look, glass: overlay ? false : glass, hex, tone });
          }
        }
      : null,
    refresh: opts.refresh,
  };
  const mine = cur;
  await ready;
  if (cur !== mine || !page()) return;
  page().send('menu:show', { rows, look, glass: overlay ? false : glass, hex, tone });
}

const shot = async () => {
  if (!page()) return null;
  const shown = overlay ? mv.getVisible() : mw.isVisible();
  return shown ? (await page().capturePage()).toPNG() : null;
};
const open = (key) => page() && page().executeJavaScript(`(() => { const i = flat.findIndex((f) => f.r.label.startsWith(${JSON.stringify(key)})); if (i >= 0) go(i); })()`);
module.exports = { popup, setLook, setGlass, setTone, close, shot, open, isOpen: () => !!cur, setTest: (v) => (test = v), setSfx: (fn) => (sfx = fn) };
