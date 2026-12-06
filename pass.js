// Proton Pass. The extension is copied from Vivaldi's install (code only, no vault, no logins)
// into this app's own profile, then loaded like any Chrome extension. You sign in fresh.
const { BrowserWindow, WebContentsView, app, nativeImage, webContents } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ID = 'ghmbeldphafepmbegfdlkpapadhbakde';
let api = null;
let ext = null;
let popup = null;
let info = { state: 'missing', version: '', error: '' };
let ses = null; // the shared session, where extensions live
let activeWc = null; // the tab in front, for an extension whose icon or action is per-tab
let builtinPath = null; // Proton Pass copied from Vivaldi: it has its own toolbar button, so it is not listed twice
const earlyTabs = new Set(); // tabs made before the extension API was ready (the UI can restore before pass.init)
let earlyActive = null;
// An isolated workspace (a container) has a session of its own, and Chromium loads extensions per session: a store
// extension that only lives in the default session can not run in a container's tabs (SponsorBlock said "No YouTube
// video found" there). Each container that gets a tab gets its own extension host here instead.
// session -> { ses, api, info, ready, earlyTabs, earlyActive, loadedAt }
const extra = new Map();
// Containers can be created before pass.init has run (tabs restored at start-up); their bring-up waits for it.
const waiting = new Map(); // session -> { promise, resolve, reject }
// An action popup is drawn inside Kani's window (Linux/Wayland cannot place a top-level window at an icon, and a
// child window can end up on another monitor). One popup is open at a time; `pvInfo` is the action it belongs to.
let pv = null;
let pvWin = null;
let pvInfo = null; // { id, tabId, anchor: { x, y, width, height }, rightGap }
let pvSize = { width: 360, height: 300 };
let pvVisible = false;
let pvShownAt = 0;
let pvWanted = 0;
// True while we are the one telling the extension system about tabs, so it does not echo back.
let telling = false;

const numeric = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const newest = (dir) => {
  try {
    return fs.readdirSync(dir).filter((v) => fs.existsSync(path.join(dir, v, 'manifest.json'))).sort(numeric).pop() || null;
  } catch {
    return null;
  }
};

function localCopy() {
  const home = path.join(app.getPath('userData'), 'extensions', ID);
  const source = process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || '', 'Vivaldi', 'User Data', 'Default', 'Extensions', ID)
    : path.join(os.homedir(), '.config', 'vivaldi', 'Default', 'Extensions', ID);
  const have = newest(home);
  const theirs = newest(source);
  if (theirs && (!have || numeric(theirs, have) > 0)) {
    fs.cpSync(path.join(source, theirs), path.join(home, theirs), { recursive: true });
    fs.rmSync(path.join(home, theirs, '_metadata'), { recursive: true, force: true });
    return path.join(home, theirs);
  }
  return have ? path.join(home, have) : null;
}

/* ---------- the extension bar: what is installed, what it looks like, and the action it asks for ---------- */

const iconCache = new Map();
const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};
const lastOf = (set) => (set && typeof set === 'object' ? Object.values(set).pop() : typeof set === 'string' ? set : null);
const cssColour = (v) => {
  if (typeof v === 'string' && /^[#a-z0-9(),.%\s-]+$/i.test(v) && v.length < 40) return v;
  if (Array.isArray(v) && v.length >= 3) return `rgba(${v.slice(0, 3).map((n) => Math.max(0, Math.min(255, +n || 0))).join(',')},${v.length > 3 ? Math.max(0, Math.min(1, (+v[3] || 0) / 255)) : 1})`;
  return '#5f6368';
};
const iconUrl = (img) => (img && !img.isEmpty() ? 'data:image/png;base64,' + img.resize({ width: 32, height: 32, quality: 'best' }).toPNG().toString('base64') : '');
// One extension: the icon its action set last (setIcon may be per tab), else the one in its manifest.
function iconOf(extension, details) {
  const raw = details && details.imageData ? (typeof details.imageData === 'string' ? details.imageData : JSON.stringify(details.imageData)) : '';
  const key = extension.id + '|' + (raw ? hash(raw) + ':' + raw.length : JSON.stringify((details && details.path) || ''));
  if (iconCache.has(key)) return iconCache.get(key);
  let out = '';
  try {
    if (raw) {
      const img = nativeImage.createFromDataURL(typeof details.imageData === 'string' ? details.imageData : lastOf(details.imageData));
      out = iconUrl(img);
    }
    if (!out) {
      const m = extension.manifest || {};
      const action = m.manifest_version === 3 ? m.action : m.browser_action;
      const rel = (details && details.path ? lastOf(details.path) : null) || lastOf(action && action.default_icon) || lastOf(m.icons);
      if (rel) {
        // An extension's icon path may start with a slash ("/assets/icon.png"); it is still inside the extension.
        const full = path.resolve(path.join(extension.path, rel));
        if (full.startsWith(path.resolve(extension.path))) out = iconUrl(nativeImage.createFromPath(full));
      }
    }
  } catch {}
  if (iconCache.size > 240) iconCache.clear();
  iconCache.set(key, out);
  return out;
}
const loaderOf = (session) => session && (session.extensions || session);
const allExtensionsIn = (session) => {
  try {
    const l = loaderOf(session);
    return (l && l.getAllExtensions()) || [];
  } catch {
    return [];
  }
};
const allExtensions = () => allExtensionsIn(ses);
const visible = (extension) => !(builtinPath && path.resolve(extension.path) === path.resolve(builtinPath));
const optionPage = (extension) => {
  const m = extension.manifest || {};
  const page = m.options_page || (m.options_ui && m.options_ui.page) || '';
  return page ? `chrome-extension://${extension.id}/${page}` : '';
};
// Every session's extensions once, for Settings and the toolbar (SponsorBlock lives in Main and in every container).
function extensionsUnion() {
  const out = new Map();
  for (const session of [ses, ...extra.keys()]) {
    for (const e of allExtensionsIn(session)) if (visible(e) && !out.has(e.id)) out.set(e.id, e);
  }
  return [...out.values()];
}
// The extension host that owns a tab: the shared one for Main, the container's own for an isolated workspace.
function instFor(wc) {
  if (!wc) return pinst;
  let s = null;
  try {
    s = wc.isDestroyed && wc.isDestroyed() ? null : wc.session;
  } catch {}
  if (!s || s === ses) return pinst;
  return extra.get(s) || null;
}

// The bar's state: every action (for the toolbar and its menu) and every extension (for Settings).
function bar(active) {
  const list = extensionsUnion();
  const actions = [];
  const seen = new Set();
  const inFront = active || activeWc;
  // The tab's own session first (its per-tab icon and badge are the right ones there), then the shared session, so
  // an extension that is only in Main (Proton Pass) still has its button while a container is in front.
  for (const inst of [instFor(inFront), pinst]) {
    if (!inst || !inst.api || !inst.api.api) continue;
    let state;
    try {
      state = inst.api.api.browserAction.getState() || { actions: [] };
    } catch {
      continue;
    }
    const own = inFront && !inFront.isDestroyed() && inFront.session === inst.ses ? inFront.id : state.activeTabId;
    for (const a of state.actions || []) {
      if (seen.has(a.id)) continue;
      const extension = allExtensionsIn(inst.ses).find((e) => e.id === a.id && visible(e));
      if (!extension) continue;
      seen.add(a.id);
      const tab = (a.tabs && a.tabs[own]) || {};
      const now = { ...a, ...tab };
      actions.push({
        id: a.id,
        name: extension.manifest.name || a.title || a.id,
        title: now.title || extension.manifest.name || a.id,
        icon: iconOf(extension, now.icon),
        badge: now.text || '',
        color: cssColour(now.color),
      });
    }
  }
  const withAction = new Set(actions.map((a) => a.id));
  return {
    actions,
    all: list.map((e) => ({
      id: e.id,
      name: e.manifest.name || e.id,
      version: e.manifest.version || '',
      description: e.manifest.description || '',
      icon: iconOf(e),
      hasAction: withAction.has(e.id),
      optionsUrl: optionPage(e),
      homepageUrl: e.manifest.homepage_url || '',
    })),
  };
}

function extension(id) {
  const e = allExtensions().find((x) => x.id === id);
  if (!e || !visible(e)) return null;
  return { id: e.id, name: e.manifest.name || e.id, icon: iconOf(e), optionsUrl: optionPage(e), homepageUrl: e.manifest.homepage_url || '' };
}

// An extension popup (an action's own little page) is sized by Electron's preferred-size report, which on this
// Electron/Wayland setup can arrive before the page has laid out: Proton Pass's 600 × 430 page came up 366 × 56.
// Once it has loaded, ask the page how big it really is, give it that size, and let it be resized by hand.
const POPUP_SIZE = { width: 600, height: 430 }; // Proton Pass's own page is 600 × 430; a good browser-size default
const POPUP_MIN = { width: 360, height: 280 };
function fitPopup(popup) {
  const win = popup && popup.browserWindow;
  if (!win || win.isDestroyed()) return;
  // Proton Pass sizes itself to its window (--popup-width: 100%), so a shrink makes it stay small. Its own page asks
  // for 600 × 430; keep at least that. Anything else may be as small as a normal popup but not the library's 25 px.
  const floor = popup && popup.extensionId === ID ? POPUP_SIZE : POPUP_MIN;
  try {
    win.setResizable(true);
    win.setMinimumSize(floor.width, floor.height);
    const setSize = popup.setSize.bind(popup);
    popup.setSize = (rect) => setSize({
      width: Math.max(floor.width, Math.min(800, Math.round((rect && rect.width) || 0))),
      height: Math.max(floor.height, Math.min(600, Math.round((rect && rect.height) || 0))),
    });
    popup.setSize(POPUP_SIZE);
    popup.updatePosition();
  } catch {}
  let last = '';
  const fit = async () => {
    if (!popup || !popup.browserWindow || popup.browserWindow.isDestroyed()) return;
    try {
      const size = await popup.browserWindow.webContents.executeJavaScript(`(() => {
        const d = document.documentElement, b = document.body;
        return { w: Math.max(d ? d.scrollWidth : 0, b ? b.scrollWidth : 0), h: Math.max(d ? d.scrollHeight : 0, b ? b.scrollHeight : 0) };
      })()`);
      let width = Math.round((size && size.w) || 0);
      let height = Math.round((size && size.h) || 0);
      if (width < POPUP_MIN.width || height < POPUP_MIN.height) {
        width = POPUP_SIZE.width;
        height = POPUP_SIZE.height;
      }
      width = Math.max(POPUP_MIN.width, Math.min(800, width));
      height = Math.max(POPUP_MIN.height, Math.min(600, height));
      const key = width + 'x' + height;
      if (key !== last) {
        last = key;
        popup.setSize({ width, height });
        popup.updatePosition();
      }
      if (popup.hidden) popup.show();
    } catch {}
  };
  win.webContents.on('did-finish-load', () => setTimeout(fit, 100));
  win.webContents.on('preferred-size-changed', () => setTimeout(fit, 0));
  setTimeout(fit, 250);
  setTimeout(fit, 900);
  setTimeout(fit, 1800);
}

/* ---------- action popups: drawn inside the window, flush under the icon ---------- */

// On Linux/Wayland a client cannot place a top-level window and Electron's idea of where the window is goes stale
// after the compositor moves it, so electron-chrome-extensions' own popup window can open on another monitor.
// Kani's menus are views inside the window for the same reason; action popups now are too. The rect the UI sends is
// window-relative, which is also what contentView.setBounds wants, so no screen position is involved at all.
const POPUP_MAX = { width: 800, height: 600 };

// The popup URL for this action, or null when the library cannot say (then it makes the call). An empty string is a
// real answer: the action has no popup and wants browserAction.onClicked instead.
function popupUrlFor(id, tabId, inst) {
  const a = (inst && inst.api) || api;
  const ba = a && a.api && a.api.browserAction;
  if (!ba || typeof ba.getPopupUrl !== 'function') return null;
  try {
    let tab = tabId;
    if (!Number.isInteger(tab) || tab <= 0) tab = (ba.getState() || {}).activeTabId;
    return ba.getPopupUrl(id, tab) || '';
  } catch {
    return null;
  }
}

function popupClamp(win, id, width, height) {
  const b = win.getContentBounds();
  const capW = Math.max(25, b.width - 8);
  const capH = Math.max(25, b.height - 8);
  const min = id === ID ? POPUP_SIZE : { width: 25, height: 25 };
  const max = id === ID ? POPUP_SIZE : POPUP_MAX;
  let w = Math.round(+width || 0) || 360;
  let h = Math.round(+height || 0) || 300;
  w = Math.max(25, Math.min(Math.max(w, min.width), max.width, capW));
  h = Math.max(25, Math.min(Math.max(h, min.height), max.height, capH));
  return { width: w, height: h };
}

// Right edge stays under the icon's right edge as the window is resized; the top is the icon's bottom, no gap.
function placePopup() {
  const view = pv;
  if (!view || !pvWin || pvWin.isDestroyed() || !pvInfo) return;
  const b = pvWin.getContentBounds();
  const size = popupClamp(pvWin, pvInfo.id, pvSize.width, pvSize.height);
  const { anchor, rightGap } = pvInfo;
  let x = b.width - rightGap - size.width;
  let y = anchor.y + anchor.height;
  // A bar at the bottom of the window opens the popup upward instead of off the edge.
  if (y + size.height > b.height - 4) y = anchor.y - size.height;
  x = Math.max(4, Math.min(x, b.width - size.width - 4));
  y = Math.max(4, Math.min(y, b.height - size.height - 4));
  try {
    pvWin.contentView.removeChildView(view);
  } catch {}
  // Taking a view out of the window can move focus and close the popup on the same call, so look again.
  if (pv !== view || view.webContents.isDestroyed()) return;
  try {
    pvWin.contentView.addChildView(view);
  } catch {}
  if (pv !== view || view.webContents.isDestroyed()) return;
  view.setBounds({ x: Math.round(x), y: Math.round(y), ...size });
  pvSize = size;
}

function showPopup() {
  if (!pv || pv.webContents.isDestroyed()) return;
  placePopup();
  if (!pv || pv.webContents.isDestroyed()) return;
  if (!pvVisible) {
    pv.setVisible(true);
    pvVisible = true;
    pvShownAt = Date.now();
    pvWanted = 0;
  }
  setTimeout(() => {
    if (pv && !pv.webContents.isDestroyed()) pv.webContents.focus();
  }, 0);
}

function measurePopup() {
  if (!pv || pv.webContents.isDestroyed() || !pvInfo) return;
  pv.webContents.executeJavaScript(`(() => {
    const b = document.body;
    if (!b) return { width: 0, height: 0 };
    const r = b.getBoundingClientRect();
    const s = getComputedStyle(b);
    const mx = (parseFloat(s.marginLeft) || 0) + (parseFloat(s.marginRight) || 0);
    const my = (parseFloat(s.marginTop) || 0) + (parseFloat(s.marginBottom) || 0);
    // Body width/height is the popup's size. scrollWidth/scrollHeight report the viewport Kani gave the hidden view
    // (800 × 600), which a page with max-width: 100% would otherwise keep forever.
    return {
      width: Math.ceil(Math.max(r.width, b.offsetWidth) + mx),
      height: Math.ceil(Math.max(r.height, b.offsetHeight) + my),
    };
  })()`).then((size) => {
    if (!pv || !pvInfo || !size || !(size.width > 0) || !(size.height > 0)) return;
    pvSize = popupClamp(pvWin, pvInfo.id, size.width, size.height);
    showPopup();
  }).catch(() => {});
}

// The popup may close because the click that opened it is still finishing; take the focus back once instead of
// treating that as a click outside. This is the same grace the menus use (menu.js lostFocus).
function popupLostFocus() {
  if (!pv || !pvVisible) return;
  if (Date.now() - pvShownAt < 450 && pvWanted < 4) {
    pvWanted++;
    setTimeout(() => {
      if (pv && !pv.webContents.isDestroyed()) pv.webContents.focus();
    }, 25);
    return;
  }
  // Clicking the popup's own icon to close it moves focus to the UI first, which lands here; the click that
  // follows must not open it again (openExtensionPopup reads this).
  lostAt = { id: pvInfo && pvInfo.id, at: Date.now() };
  closePopup();
}
let lostAt = { id: null, at: 0 };

function closePopup() {
  const view = pv;
  const parent = pvWin;
  unhookWin(parent);
  pv = null;
  pvWin = null;
  pvInfo = null;
  pvVisible = false;
  pvShownAt = 0;
  pvWanted = 0;
  if (!view) return;
  try {
    if (parent && !parent.isDestroyed()) parent.contentView.removeChildView(view);
  } catch {}
  try {
    if (!view.webContents.isDestroyed()) view.webContents.close();
  } catch {}
}

// Whichever Kani window holds the popup: follow its resizes, and when it closes take the view's page with it
// (a WebContentsView's page outlives its window unless it is closed by hand).
function unhookWin(w) {
  if (!w || w.isDestroyed()) return;
  w.off('resize', placePopup);
  w.off('closed', closePopup);
}
function makePopupView(win, popupSes) {
  closePopup();
  pvWin = win;
  win.on('resize', placePopup);
  win.on('closed', closePopup);
  pv = new WebContentsView({
    // The popup must be in the same session as the extension host that owns it, or its chrome-extension:// page
    // can not load (a container's SponsorBlock popup belongs to the container's session).
    webPreferences: { session: popupSes || ses, sandbox: true, contextIsolation: true, nodeIntegration: false, enablePreferredSizeMode: true },
  });
  // An opaque background hides a view's own page on this NVIDIA/Wayland set-up (see DEV-NOTES). Everywhere else a
  // popup gets the white a browser gives it: most popups have no background of their own, and over Clear's glass
  // a clear view would leave the extension's text on whatever is behind the window.
  pv.setBackgroundColor(process.platform === 'linux' ? '#00000000' : '#ffffff');
  win.contentView.addChildView(pv);
  // A page that sizes itself to the viewport (SponsorBlock's `max-width: 100%`) would lock in a tiny width if the
  // view started at 0; give it the browser's popup maximum until it reports its own size.
  pv.setBounds({ x: 0, y: 0, width: POPUP_MAX.width, height: POPUP_MAX.height });
  pv.setVisible(false);
  const view = pv;
  const wc = pv.webContents;
  // Links a popup opens become ordinary tabs, like the Proton Pass panel. No web page may take the popup over.
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && host) host.createTab(url, true);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (pvInfo && url.startsWith(`chrome-extension://${pvInfo.id}/`)) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url) && host) host.createTab(url, true);
  });
  wc.on('before-input-event', (_e, input) => input.type === 'keyDown' && input.key === 'Escape' && closePopup());
  wc.on('blur', popupLostFocus);
  wc.on('preferred-size-changed', (_e, size) => {
    if (!pv || !pvInfo || !size || size.width < 25 || size.height < 25) return;
    pvSize = popupClamp(pvWin, pvInfo.id, size.width, size.height);
    // Before the page has loaded these can be a half-laid-out guess (SponsorBlock briefly says 176 px wide);
    // wait for the measured size below before showing, then follow real resizes.
    if (pvVisible) placePopup();
  });
  // Electron can report a tiny preferred size before layout; measure the page once it has loaded and keep checking
  // briefly (the bug fitPopup above works around for the library's own window).
  wc.on('did-finish-load', () => {
    setTimeout(measurePopup, 0);
    setTimeout(measurePopup, 100);
    setTimeout(measurePopup, 350);
    setTimeout(() => {
      if (pv && !pvVisible) showPopup();
    }, 700);
  });
  wc.on('did-fail-load', (_e, code, desc, url) => {
    if (code === -3) return; // ERR_ABORTED: a later load replaced this one
    if (process.env.KANI_DEBUG) console.log('pass popup failed load:', code, desc, url);
    closePopup();
  });
  wc.on('destroyed', () => {
    if (pv !== view) return;
    unhookWin(win);
    try {
      if (!win.isDestroyed()) win.contentView.removeChildView(view);
    } catch {}
    pv = null;
    pvWin = null;
    pvInfo = null;
    pvVisible = false;
  });
}

// True when the click was an action popup and Kani has shown it; false means "let the library dispatch onClicked".
function openExtensionPopup(id, tabId, rect, win, inst) {
  if (!win || win.isDestroyed()) return false;
  if (pvInfo && pvInfo.id === id) {
    closePopup(); // the same icon again closes it, like a browser
    return true;
  }
  if (lostAt.id === id && Date.now() - lostAt.at < 400) return true; // that click already closed it (popupLostFocus)
  if (pvInfo) closePopup(); // another action's click closes the open popup
  const url = popupUrlFor(id, tabId, inst);
  if (!url) return false;
  if (popup && !popup.isDestroyed()) popup.close(); // the Proton Pass panel and an action popup do not stack
  makePopupView(win, inst && inst.ses);
  const b = win.getContentBounds();
  const r = rect && typeof rect === 'object' ? rect : { x: b.width - 40, y: 0, width: 32, height: 36 };
  const anchor = {
    x: Math.max(0, Math.min(b.width, +r.x || 0)),
    y: Math.max(0, Math.min(b.height, +r.y || 0)),
    width: Math.max(0, +r.width || 0),
    height: Math.max(0, +r.height || 0),
  };
  pvInfo = { id, tabId, anchor, rightGap: Math.max(0, b.width - (anchor.x + anchor.width)), inst };
  pvSize = id === ID ? { ...POPUP_SIZE } : { ...POPUP_MAX, height: 300 };
  try {
    pv.webContents.loadURL(url);
  } catch {
    closePopup();
    return false;
  }
  return true;
}

// An extension may call chrome.action.openPopup() itself, and then the library makes its own off-window popup.
// Move that request into Kani's window instead of letting it land somewhere else.
function adoptPopup(p, inst) {
  try {
    const win = p && p.parent;
    const id = p && p.extensionId;
    if (!win || win.isDestroyed() || !id) return false;
    if (pvInfo && pvInfo.id === id) {
      p.destroy();
      return true;
    }
    const ok = openExtensionPopup(id, undefined, p.anchorRect, win, inst);
    if (ok) p.destroy();
    return ok;
  } catch {
    return false;
  }
}

// A store extension's background service worker is what answers its API proxy and its messages. Electron can start
// it a moment too early (the "Failed to start worker" warning), so try again until it is there; see init below.
async function ensureWorker(id, session) {
  const sw = (session || ses) && (session || ses).serviceWorkers;
  if (!sw || !sw.startWorkerForScope) return false;
  const scope = `chrome-extension://${id}/`;
  for (let i = 0; i < 6; i++) {
    try {
      await sw.startWorkerForScope(scope);
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 150 + i * 150));
    }
  }
  return false;
}

// What a click on a toolbar button means to the extension: its popup, or browserAction.onClicked.
// The tab in front picks the host: an isolated workspace has its own (SponsorBlock runs there), and an extension
// that is only in the shared session (Proton Pass) falls back to it.
async function activate(id, tabId, rect, win) {
  const here = instFor(activeWc);
  const has = (inst) => !!inst && allExtensionsIn(inst.ses).some((x) => x.id === id);
  return activateIn(has(here) ? here : pinst, id, tabId, rect, win);
}

async function activateIn(inst, id, tabId, rect, win) {
  if (!inst || !inst.api || !inst.api.api) return false;
  // Start the worker in the background: a popup must not wait on it. Proton Pass needs it for its API requests, but
  // it can come up while the page loads, and an extension whose worker never starts (SponsorBlock) used to hold the
  // popup for the full retry loop (~2.2 s) before anything appeared.
  const loaded = allExtensionsIn(inst.ses).find((x) => x.id === id);
  if (loaded && loaded.manifest && loaded.manifest.background && loaded.manifest.background.service_worker)
    ensureWorker(id, inst.ses).catch(() => {});
  // `null` compares >= 0, so the library would look up tab null and fail; no tab means "the active one".
  const same = activeWc && !activeWc.isDestroyed() && activeWc.session === inst.ses;
  const target = same && Number.isInteger(tabId) && tabId > 0 ? tabId : undefined;
  const parent = win && !win.isDestroyed() ? win : host && host.getWindow ? host.getWindow() : null;
  if (parent && openExtensionPopup(id, target, rect || {}, parent, inst)) return true;
  try {
    inst.api.api.browserAction.activate(
      { type: 'frame' },
      {
        eventType: 'click',
        extensionId: id,
        tabId: target,
        anchorRect: { x: Math.round(rect && rect.x || 0), y: Math.round(rect && rect.y || 0), width: Math.round(rect && rect.width || 0), height: Math.round(rect && rect.height || 0) },
      },
    );
    return true;
  } catch (err) {
    if (process.env.KANI_DEBUG) console.log('pass activate:', String(err));
    return false;
  }
}

let host = null;
let pinst = null; // the shared session's extension host (Main)

// An extension host for one session: the library's tabs/action/popup APIs plus the event wiring. A container gets
// its own, which is the only way Chromium will inject a store extension's content scripts into that session's tabs.
function makeHost(inst) {
  const { ElectronChromeExtensions } = require('electron-chrome-extensions');
  const session = inst.ses;
  inst.api = new ElectronChromeExtensions({
    session,
    createTab: async (d) => {
      if (process.env.KANI_DEBUG) console.log('pass createTab:', JSON.stringify(d));
      return [host.createTab(d.url, d.active), host.getWindow()];
    },
    // An extension asking for a window gets a tab in ours; it may never close our window.
    createWindow: async (d) => {
      if (process.env.KANI_DEBUG) console.log('pass createWindow:', JSON.stringify(d));
      for (const url of [].concat(d.url || [])) host.createTab(url, true);
      return host.getWindow();
    },
    removeWindow: () => {},
    selectTab: (wc) => telling || host.selectTab(wc),
    removeTab: (wc) => host.removeTab(wc),
  });
  inst.api.on('browser-action-popup-created', (p) => {
    if (!adoptPopup(p, inst)) fitPopup(p);
  });
  // The bar follows extensions coming and going, whoever loads them, and a worker registered just after its
  // extension gets another start. A store extension installed in Main is also loaded into every live container.
  try {
    const l = loaderOf(session);
    if (l && !l.__kaniBarHooked) {
      l.__kaniBarHooked = true;
      l.on('extension-loaded', (_e, extension) => {
        setTimeout(() => {
          if (host && host.changed) host.changed();
          for (const e of allExtensionsIn(session)) if (e.manifest && e.manifest.background && e.manifest.background.service_worker) ensureWorker(e.id, session);
        }, 80);
        if (inst.primary) shareWithContainers(extension, true);
      });
      l.on('extension-unloaded', (_e, extension) => {
        setTimeout(() => {
          if (host && host.changed) host.changed();
        }, 80);
        if (inst.primary) shareWithContainers(extension, false);
      });
    }
  } catch {}
  return inst;
}

// A store extension that came or went in Main: keep the containers in step. Proton Pass stays in the shared
// session (each container would need its own sign-in, which is not asked for).
function shareWithContainers(extension, load) {
  if (!extension || extension.id === ID) return;
  for (const rec of extra.values()) {
    Promise.resolve(rec.ready).then(async () => {
      try {
        const have = allExtensionsIn(rec.ses).some((e) => e.id === extension.id);
        if (load && !have && extension.path) await loaderOf(rec.ses).loadExtension(extension.path, { allowFileAccess: false });
        if (!load && have) await loaderOf(rec.ses).removeExtension(extension.id);
      } catch {}
    });
  }
}

// The content-script patterns of a session's store extensions, so a tab loaded before an extension arrived can be
// reloaded exactly once (Chromium only injects at document_start). Proton Pass is left out on purpose: its content
// script matches everything, and reloading every restored tab to hand it a second start is not wanted.
function contentPatterns(session) {
  const out = [];
  for (const e of allExtensionsIn(session)) {
    if (e.id === ID || (builtinPath && e.path && path.resolve(e.path) === path.resolve(builtinPath))) continue;
    for (const cs of (e.manifest && e.manifest.content_scripts) || []) {
      for (const m of cs.matches || []) out.push(m);
    }
  }
  return out;
}
const escapeRe = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
function matchesPattern(pattern, url) {
  try {
    if (pattern === '<all_urls>') return /^(https?|wss?|file):/i.test(url);
    const m = /^([a-z*]+):\/\/([^/]*)(\/.*)?$/i.exec(pattern);
    if (!m) return false;
    const [, scheme, host, pathPart] = m;
    const u = new URL(url);
    if (scheme !== '*' && scheme !== u.protocol.slice(0, -1)) return false;
    let h;
    if (host === '*') h = '.*';
    else if (host.startsWith('*.')) h = '(?:.*\\.)?' + escapeRe(host.slice(2));
    else h = escapeRe(host);
    if (!new RegExp('^' + h + '$', 'i').test(u.hostname)) return false;
    const p = escapeRe(pathPart || '/*').replace(/\*/g, '.*');
    if (!new RegExp('^' + p + '$').test(u.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}
// A tab that existed before its session's extensions loaded (a restored container tab) gets one reload, because
// its content script should have been there from the first byte. Only pages an extension actually matches.
// Only tabs (a panel such as Claude's or Mail's is in the same session and may hold a half-written message), and
// never a page with something typed in it: a reload would lose it, and a page that guards it would put up the
// blocking "Leave this page?" box.
const DIRTY = `(() => {
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return true;
  for (const el of document.querySelectorAll('textarea, input')) {
    if (el.type === 'hidden' || el.type === 'submit' || el.type === 'button') continue;
    if (el.value !== el.defaultValue || ((el.type === 'checkbox' || el.type === 'radio') && el.checked !== el.defaultChecked)) return true;
  }
  return false;
})()`;
function catchUp(inst) {
  const list = inst.preexisting || [];
  inst.preexisting = new Set(); // once per session; nothing here may hold on to closed tabs
  const patterns = contentPatterns(inst.ses);
  if (!patterns.length) return;
  for (const wc of list) {
    try {
      if (!wc || wc.isDestroyed() || !wc.__kaniExtAdded || wc.__kaniExtReload) continue;
      const url = wc.getURL();
      if (!/^https?:/i.test(url) || !patterns.some((p) => matchesPattern(p, url))) continue;
      wc.__kaniExtReload = true;
      const ask = wc.executeJavaScript(DIRTY, false);
      const late = new Promise((r) => setTimeout(() => r(true), 1500)); // a page that does not answer is left alone
      Promise.race([ask, late])
        .then((dirty) => {
          if (dirty === false && !wc.isDestroyed() && wc.getURL() === url) wc.reload();
        })
        .catch(() => {});
    } catch {}
  }
}
// Extensions and their store files are in place for this session now.
function loaded(session = ses) {
  const inst = session === ses ? pinst : extra.get(session);
  if (!inst) return;
  inst.loadedAt = Date.now();
  if (inst.info) inst.info = { ...inst.info, state: 'ready' };
  catchUp(inst);
  if (host && host.changed) host.changed();
}

// Bring up a container's extension host: API first (a tab can join immediately), then its copy of the store
// extensions. Nothing here runs for a private window: Electron can not load extensions in a non-persistent session.
function bringUp(session) {
  const have = extra.get(session);
  if (have) return have.ready;
  const rec = {
    ses: session,
    api: null,
    info: { state: 'loading', version: '', error: '' },
    ext: null,
    primary: false,
    earlyTabs: new Set(),
    earlyActive: null,
    loadedAt: 0,
    preexisting: new Set(),
  };
  extra.set(session, rec);
  try {
    rec.preexisting = new Set(webContents.getAllWebContents().filter((w) => w.session === session));
  } catch {}
  makeHost(rec);
  rec.ready = (async () => {
    // After the library's preload: `browser` becomes the same completed API as `chrome` (see pass-preload.js).
    for (const type of ['frame', 'service-worker']) {
      try {
        session.registerPreloadScript({ id: 'kani-pass-' + type, type, filePath: path.join(__dirname, 'pass-preload.js') });
      } catch {}
    }
    try {
      // Loading an extension gives the session's pages new loaders; shield.js must not be holding a request.
      if (host.settle) await host.settle();
      if (host.loadStore) await host.loadStore(session);
    } catch (err) {
      rec.info = { state: 'error', version: '', error: String((err && err.message) || err) };
    }
    for (const t of rec.earlyTabs) if (t.wc && !t.wc.isDestroyed()) addTabTo(rec, t.wc, t.win);
    rec.earlyTabs.clear();
    if (rec.earlyActive && !rec.earlyActive.isDestroyed()) selectTabTo(rec, rec.earlyActive);
    rec.earlyActive = null;
    loaded(session);
  })();
  return rec.ready;
}

// main.js calls this when a container session is made; the response resolves when its extensions are loaded.
function ensure(session) {
  if (!session) return Promise.resolve();
  if (process.argv.includes('--nopass')) return Promise.resolve();
  try {
    if (session.isPersistent && !session.isPersistent()) return Promise.resolve();
  } catch {}
  if (session === ses) return Promise.resolve();
  if (extra.has(session)) return extra.get(session).ready;
  if (!host) {
    let w = waiting.get(session);
    if (!w) {
      let resolve, reject;
      const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
      w = { promise, resolve, reject };
      waiting.set(session, w);
    }
    return w.promise;
  }
  return bringUp(session);
}

// A container was removed: its extensions are unloaded (their workers stop) and its host is let go, so a later
// store install is not copied into a session nobody uses any more.
function forget(session) {
  waiting.delete(session);
  const rec = extra.get(session);
  if (!rec) return;
  extra.delete(session);
  if (pvInfo && pvInfo.inst === rec) closePopup();
  Promise.resolve(rec.ready)
    .catch(() => {})
    .then(() => {
      for (const e of allExtensionsIn(session)) {
        try {
          loaderOf(session).removeExtension(e.id);
        } catch {}
      }
      if (host && host.changed) host.changed();
    });
}

async function init(shared, impl) {
  host = impl;
  ses = shared;
  // --nopass: run without the extension, to tell its effects apart from Kani's own.
  if (process.argv.includes('--nopass')) return;
  pinst = {
    ses: shared,
    api: null,
    info,
    ext: null,
    primary: true,
    earlyTabs: new Set(),
    earlyActive: null,
    loadedAt: 0,
    preexisting: new Set(),
  };
  makeHost(pinst);
  api = pinst.api;
  pinst.info = info;
  try {
    pinst.preexisting = new Set(webContents.getAllWebContents().filter((w) => w.session === shared));
  } catch {}
  // The popup's window is hooked when the popup opens (makePopupView). No window 'blur': on Wayland focusing the
  // popup view makes the window report a blur (DEV-NOTES §4); the view's own blur closes it.
  // After the library's preload: make `browser` the same completed API as `chrome` (see pass-preload.js).
  for (const type of ['frame', 'service-worker']) ses.registerPreloadScript({ id: 'kani-pass-' + type, type, filePath: path.join(__dirname, 'pass-preload.js') });
  if (process.env.KANI_DEBUG) ses.serviceWorkers.on('console-message', (_e, m) => console.log('pass worker:', m.level, m.message, m.sourceUrl + ':' + m.lineNumber));
  // Tabs restored before this point were made without the extension system; tell their session's host about them.
  for (const t of earlyTabs) {
    if (!t.wc || t.wc.isDestroyed()) continue;
    let s = null;
    try {
      s = t.wc.session;
    } catch {}
    if (!s) continue;
    // ensure() makes a container's host at once (its extensions follow): the tab is told now, before that
    // session's catch-up reload looks for tabs it knows.
    if (s !== ses) ensure(s).catch(() => {});
    const rec = s === ses ? pinst : extra.get(s);
    if (rec && rec.api) addTabTo(rec, t.wc, t.win);
  }
  earlyTabs.clear();
  if (earlyActive && !earlyActive.isDestroyed()) selectTab(earlyActive);
  earlyActive = null;
  if (host && host.changed) host.changed();
  // Containers whose tabs were restored before this point were waiting for the host to exist.
  for (const [session, waiter] of waiting) bringUp(session).then(waiter.resolve, waiter.reject);
  waiting.clear();
  try {
    const dir = localCopy();
    if (!dir) return;
    builtinPath = dir;
    // An extension joining the session gives every page new loaders, and a request the blocker is still holding
    // back at that moment never arrives (shield.js settle): nothing may be held when this one loads.
    if (impl.settle) await impl.settle();
    const l = loaderOf(ses);
    ext = await l.loadExtension(dir, { allowFileAccess: false });
    pinst.ext = ext;
    info = { state: 'ready', version: ext.version, error: '' };
    pinst.info = info;
  } catch (err) {
    info = { state: 'error', version: '', error: String((err && err.message) || err) };
    pinst.info = info;
  }
}

function addTabTo(rec, wc, win) {
  if (!rec || !rec.api) {
    if (rec) rec.earlyTabs.add({ wc, win });
    return;
  }
  // A tab can be reached by more than one path (a restored tab flushed after init, its session's bring-up, a
  // later add); the library adds a listener per add, so tell it about each tab once.
  if (wc.__kaniExtAdded === rec) return;
  wc.__kaniExtAdded = rec;
  telling = true;
  try {
    rec.api.addTab(wc, win);
  } catch {}
  telling = false;
}
function selectTabTo(rec, wc) {
  if (!rec || !rec.api) {
    if (rec) rec.earlyActive = wc;
    return;
  }
  telling = true;
  try {
    rec.api.selectTab(wc);
  } catch {}
  telling = false;
}

const addTab = (wc, win) => {
  if (!wc) return;
  let s = null;
  try {
    s = wc.session;
  } catch {}
  if (!s) return;
  try {
    if (s.isPersistent && !s.isPersistent()) return; // a private window: extensions can not load there
  } catch {}
  const rec = s === ses ? pinst : extra.get(s);
  if (rec && rec.api) return addTabTo(rec, wc, win);
  if (!host) {
    earlyTabs.add({ wc, win });
    return;
  }
  ensure(s).catch(() => {}); // a container's host exists as soon as this returns; its extensions load after
  const r = s === ses ? pinst : extra.get(s);
  if (r && r.api) addTabTo(r, wc, win);
};
const selectTab = (wc) => {
  if (wc !== activeWc) closePopup(); // a popup belongs to the tab it was opened on
  activeWc = wc;
  if (!wc) return;
  let s = null;
  try {
    s = wc.session;
  } catch {}
  if (!s) return;
  try {
    if (s.isPersistent && !s.isPersistent()) return;
  } catch {}
  const rec = s === ses ? pinst : extra.get(s);
  if (rec && rec.api) return selectTabTo(rec, wc);
  if (!api) {
    earlyActive = wc;
    return;
  }
  ensure(s)
    .then(() => {
      const r = s === ses ? pinst : extra.get(s);
      if (r && !wc.isDestroyed()) selectTabTo(r, wc);
    })
    .catch(() => {});
};

// The Proton Pass panel: a small window under the top strip, gone when you click away.
function openPopup(win, test) {
  if (!ext || !win) return;
  if (popup && !popup.isDestroyed()) return popup.close();
  closePopup(); // the action popup and the Pass panel are two different panels; only one at a time
  const b = win.getContentBounds();
  // Wide enough for the list and the item side by side. Drag any edge to resize it; the size is remembered.
  const sizeFile = path.join(app.getPath('userData'), 'pass-size.json');
  let kept = {};
  try {
    kept = JSON.parse(fs.readFileSync(sizeFile, 'utf8'));
  } catch {}
  const width = Math.max(420, Math.min(+kept.width || 720, b.width - 40));
  const height = Math.max(380, Math.min(+kept.height || 640, b.height - 70));
  popup = new BrowserWindow({
    parent: win,
    x: Math.max(b.x + 10, b.x + b.width - width - 150),
    y: b.y + 50,
    width,
    height,
    minWidth: 420,
    minHeight: 380,
    frame: false,
    resizable: true,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#16141c',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const wc = popup.webContents;
  // Links the panel opens (sign in, help pages) become ordinary tabs. Web addresses only, never a new window.
  wc.setWindowOpenHandler(({ url }) => {
    if (process.env.KANI_DEBUG) console.log('pass popup opens:', url.split('?')[0]);
    if (/^https:\/\//i.test(url) && host) host.createTab(url, true);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => url.startsWith(`chrome-extension://${ID}/`) || e.preventDefault());
  wc.on('before-input-event', (_e, input) => input.type === 'keyDown' && input.key === 'Escape' && popup && popup.close());
  popup.once('ready-to-show', () => popup.show());
  popup.on('resized', () => {
    if (!popup || popup.isDestroyed()) return;
    const [w, h] = popup.getSize();
    fs.writeFile(sizeFile, JSON.stringify({ width: w, height: h }), () => {});
  });
  popup.on('blur', () => !test && popup && !popup.isDestroyed() && !wc.isDevToolsOpened() && popup.close());
  if (test) {
    wc.on('console-message', (e) => console.log('pass popup:', e.level, e.message, e.sourceId || ''));
    wc.on('did-fail-load', (_e, code, desc, url) => console.log('pass popup failed load:', code, desc, url));
    wc.on('render-process-gone', (_e, d) => console.log('pass popup gone:', d.reason));
    wc.on('will-navigate', (_e, url) => console.log('pass popup wants to go to:', url));
    wc.on('destroyed', () => console.log('pass popup closed'));
    popup.on('close', () => console.log('pass popup close asked'));
    try {
      wc.debugger.attach('1.3');
      wc.debugger.on('message', (_e, method, p) => {
        if (method === 'Runtime.consoleAPICalled') console.log('pass popup log:', p.type, p.args.map((a) => a.value !== undefined ? JSON.stringify(a.value) : a.description || a.type).join(' ').slice(0, 400));
        if (method === 'Runtime.exceptionThrown') console.log('pass popup threw:', JSON.stringify(p.exceptionDetails.exception || p.exceptionDetails).slice(0, 600));
      });
      wc.debugger.sendCommand('Runtime.enable');
    } catch (err) {
      console.log('pass debugger failed:', String(err));
    }
    const sw = wc.session.serviceWorkers;
    console.log('pass workers running:', JSON.stringify(sw.getAllRunning()));
    // The popup hides chrome.* from outside scripts, so the extension's APIs are checked from a blank page of its own.
    const probe = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
    probe.loadURL(`chrome-extension://${ID}/manifest.json`).then(async () => {
      const js = `(async () => { const out = { storage: Object.keys(chrome.storage || {}), tabsCreate: typeof (chrome.tabs || {}).create, windowsCreate: typeof (chrome.windows || {}).create };
        try { await chrome.storage.session.set({ kaniProbe: 1 }); out.session = JSON.stringify(await chrome.storage.session.get('kaniProbe')); } catch (err) { out.session = String(err); }
        return JSON.stringify(out); })()`;
      console.log('pass api:', await probe.webContents.executeJavaScript(js).catch((err) => String(err)));
      probe.destroy();
    }).catch((err) => console.log('pass api probe failed:', String(err)));
  }
  popup.on('closed', () => (popup = null));
  popup.loadURL(`chrome-extension://${ID}/popup.html`);
}

module.exports = { init, ensure, forget, loaded, addTab, selectTab, openPopup, bar, activate, extension, status: () => info, id: ID, popupWc: () => (popup && !popup.isDestroyed() ? popup.webContents : null) };
