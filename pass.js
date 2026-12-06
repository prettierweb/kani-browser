// Proton Pass. The extension is copied from Vivaldi's install (code only, no vault, no logins)
// into this app's own profile, then loaded like any Chrome extension. You sign in fresh.
const { BrowserWindow, app, nativeImage } = require('electron');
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
const loader = () => ses && (ses.extensions || ses);
const allExtensions = () => {
  try {
    return (loader() && loader().getAllExtensions()) || [];
  } catch {
    return [];
  }
};
const visible = (extension) => !(builtinPath && path.resolve(extension.path) === path.resolve(builtinPath));
const optionPage = (extension) => {
  const m = extension.manifest || {};
  const page = m.options_page || (m.options_ui && m.options_ui.page) || '';
  return page ? `chrome-extension://${extension.id}/${page}` : '';
};

// The bar's state: every action (for the toolbar and its menu) and every extension (for Settings).
function bar(active) {
  const list = allExtensions().filter(visible);
  const actions = [];
  const inFront = active || activeWc;
  try {
    const state = api && api.api ? api.api.browserAction.getState() : { actions: [] };
    const tabId = inFront && !inFront.isDestroyed() ? inFront.id : state.activeTabId;
    for (const a of state.actions || []) {
      const extension = list.find((e) => e.id === a.id);
      if (!extension) continue;
      const own = (a.tabs && a.tabs[tabId]) || {};
      const now = { ...a, ...own };
      actions.push({
        id: a.id,
        name: extension.manifest.name || a.title || a.id,
        title: now.title || extension.manifest.name || a.id,
        icon: iconOf(extension, now.icon),
        badge: now.text || '',
        color: cssColour(now.color),
      });
    }
  } catch {}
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

// A store extension's background service worker is what answers its API proxy and its messages. Electron can start
// it a moment too early (the "Failed to start worker" warning), so try again until it is there; see init below.
async function ensureWorker(id) {
  const sw = ses && ses.serviceWorkers;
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
async function activate(id, tabId, rect) {
  if (!api || !api.api) return false;
  // The popup's api-proxy requests are answered by the worker; have it up before the popup asks.
  const loaded = allExtensions().find((x) => x.id === id);
  if (loaded && loaded.manifest && loaded.manifest.background && loaded.manifest.background.service_worker) await ensureWorker(id);
  // `null` compares >= 0, so the library would look up tab null and fail; no tab means "the active one".
  const target = Number.isInteger(tabId) && tabId > 0 ? tabId : undefined;
  try {
    api.api.browserAction.activate(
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

async function init(shared, impl) {
  host = impl;
  ses = shared;
  // The bar follows extensions coming and going, whoever loads them (the store, or Proton Pass above).
  try {
    const l = loader();
    if (l && !l.__kaniBarHooked) {
      l.__kaniBarHooked = true;
      // A moment later, so the action list has taken the new extension in before the bar asks for it, and so a
      // service worker that was registered just after the load gets another start.
      for (const ev of ['extension-loaded', 'extension-unloaded'])
        l.on(ev, () =>
          setTimeout(() => {
            if (impl.changed) impl.changed();
            for (const e of allExtensions()) if (e.manifest.background && e.manifest.background.service_worker) ensureWorker(e.id);
          }, 80),
        );
    }
  } catch {}
  // --nopass: run without the extension, to tell its effects apart from Kani's own.
  if (process.argv.includes('--nopass')) return;
  try {
    const { ElectronChromeExtensions } = require('electron-chrome-extensions');
    api = new ElectronChromeExtensions({
      session: shared,
      createTab: async (d) => {
        if (process.env.KANI_DEBUG) console.log('pass createTab:', JSON.stringify(d));
        return [impl.createTab(d.url, d.active), impl.getWindow()];
      },
      // An extension asking for a window gets a tab in ours; it may never close our window.
      createWindow: async (d) => {
        if (process.env.KANI_DEBUG) console.log('pass createWindow:', JSON.stringify(d));
        for (const url of [].concat(d.url || [])) impl.createTab(url, true);
        return impl.getWindow();
      },
      removeWindow: () => {},
      selectTab: (wc) => telling || impl.selectTab(wc),
      removeTab: (wc) => impl.removeTab(wc),
    });
    api.on('browser-action-popup-created', fitPopup);
    // After the library's preload: make `browser` the same completed API as `chrome` (see pass-preload.js).
    for (const type of ['frame', 'service-worker']) ses.registerPreloadScript({ id: 'kani-pass-' + type, type, filePath: path.join(__dirname, 'pass-preload.js') });
    if (process.env.KANI_DEBUG) ses.serviceWorkers.on('console-message', (_e, m) => console.log('pass worker:', m.level, m.message, m.sourceUrl + ':' + m.lineNumber));
    // Tabs restored before this point were made without the extension system; tell it about them now.
    for (const t of earlyTabs) if (t.wc && !t.wc.isDestroyed()) addTab(t.wc, t.win);
    earlyTabs.clear();
    if (earlyActive && !earlyActive.isDestroyed()) selectTab(earlyActive);
    earlyActive = null;
    if (host && host.changed) host.changed();
    const dir = localCopy();
    if (!dir) return;
    builtinPath = dir;
    // An extension joining the session gives every page new loaders, and a request the blocker is still holding
    // back at that moment never arrives (shield.js settle): nothing may be held when this one loads.
    if (impl.settle) await impl.settle();
    const loader = ses.extensions || ses;
    ext = await loader.loadExtension(dir, { allowFileAccess: false });
    info = { state: 'ready', version: ext.version, error: '' };
  } catch (err) {
    info = { state: 'error', version: '', error: String((err && err.message) || err) };
  }
}

const addTab = (wc, win) => {
  if (!api) {
    earlyTabs.add({ wc, win });
    return;
  }
  telling = true;
  try {
    api.addTab(wc, win);
  } catch {}
  telling = false;
};
const selectTab = (wc) => {
  activeWc = wc;
  if (!api) {
    earlyActive = wc;
    return;
  }
  telling = true;
  try {
    api.selectTab(wc);
  } catch {}
  telling = false;
};

// The Proton Pass panel: a small window under the top strip, gone when you click away.
function openPopup(win, test) {
  if (!ext || !win) return;
  if (popup && !popup.isDestroyed()) return popup.close();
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

module.exports = { init, addTab, selectTab, openPopup, bar, activate, extension, status: () => info, id: ID, popupWc: () => (popup && !popup.isDestroyed() ? popup.webContents : null) };
