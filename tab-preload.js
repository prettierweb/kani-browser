// Runs in every page before its own scripts. Electron has no prompt() box, so pages that ask for a line of text
// (Daygo's "What is wrong here?") got nothing. This gives them Kani's own: the page waits while it is open,
// as with any browser's prompt. Nothing else crosses.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

// A page Kani will tint is held out of sight until the tint is on it (sitelook.js marks the page data-kin), then fades
// in: before, every load and reload showed the site's own white or black first. If the tint never comes, the page
// shows after 2.5 seconds anyway.
// The tint is put on from here, in the page's first frame, once the site's style sheets are in: it waited for the
// site's scripts and a word from Kani (dom-ready), which kept pages blank twice as long as untinted (Reddit 1.4 s
// against 0.7). Parts the site adds later are sorted before they are drawn. Kani's own word at dom-ready still
// comes, and puts the tint on if this did not.
// First paint (__kani_pre, 12-01): while it is held the page stands on the very ground the tint will give it
// (early.ground: the look's ground, thin in Clear and Planet), not on nothing. Before, a held page was the bare
// glass or world and the look's wash came on with the tint: a blink of another brightness on every page. The rule
// lets go by itself the moment the page is marked data-kin, where the tint's own sheet says the same colour.
// Put in with insertCSS and not as a style element: there is no document to put one into this early, and a site's
// own rules for what may be styled (its CSP) or its rebuilt head can not take this away.
// Google's sign-in page and its auth/BotGuard frames get nothing of Kani's: BotGuard checks for injected globals and
// wrapped built-in functions and refuses the browser with rrk=46.
const plain = /(^|\.)(accounts\.google\.com|accounts\.youtube\.com|gds\.google\.com|recaptcha\.net|gstatic\.com)$/i.test(location.hostname)
  || (location.hostname === 'www.google.com' && location.pathname.startsWith('/recaptcha'));
// Single-roundtrip preload bootstrap: gets early tint, ad-hide CSS, farble key, and Atrium flag in 1 sync IPC
// instead of 4 sequential blocking hops on every page load.
const __kaniBoot = !plain && window.top === window ? ipcRenderer.sendSync('page:boot', location.href) || {} : {};
try {
  // The page's own ground is painted under everything even while the page is invisible (Wikipedia's grey), so it goes too.
  const held = 'html:not([data-kin]):not(#__kani_)';
  const early = __kaniBoot.early;
  let preKey = '';
  let earlyCancelled = false;
  if (early) {
    const ground = /^rgba\([\d.,]+\)$/.test(early.ground || '') ? early.ground : 'transparent';
    preKey = webFrame.insertCSS(`${held}{opacity:0;animation:__kani_show 0s 2.5s forwards}${held}{background:${ground}!important}${held} body{background:transparent!important}html[data-kin]{transition:opacity .1s ease-out}@keyframes __kani_show{to{opacity:1}}`);
    if (early.src && contextBridge.executeInMainWorld) {
      const go = new Function('pal', `return (${early.src})(pal)`);
      // style sheets the page is still waiting for: sorted against them missing, everything came out wrong
      const ready = () => document.body && [...document.querySelectorAll('link[rel~=stylesheet]')].every((l) => l.sheet || l.disabled || !l.isConnected);
      const tries = { n: 0 };
      const frame = () => {
        if (earlyCancelled || (document.documentElement && document.documentElement.hasAttribute('data-kin'))) return;
        if (ready()) return contextBridge.executeInMainWorld({ func: go, args: [early.pal] });
        if (++tries.n < 600) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
  }
  if (window.top === window) {
    ipcRenderer.on('page:untint', () => {
      earlyCancelled = true;
      if (preKey) {
        try { webFrame.removeInsertedCSS(preKey); } catch {}
        preKey = '';
      }
      try { if (document.documentElement) document.documentElement.removeAttribute('data-kin'); } catch {}
    });
  }
} catch {}

// Shields: the commonest ad boxes are closed up before anything is drawn (shield.js HIDE; main.js page:hide gives
// the sheet, or nothing where Shields leaves a page alone). One fixed sheet, no script watching the page.
try {
  const hide = __kaniBoot.hide;
  if (hide && typeof hide === 'string') webFrame.insertCSS(hide, { cssOrigin: 'user' });
} catch {}

// Shields: fingerprint noise. Sites tell browsers apart by what this PC draws and plays: the same hidden picture or
// sound comes out a hair different on every machine, and the same on this one every time. So what a page reads back
// is changed by a hair of Kani's own, made from a number that is new each time Kani starts (key, from main.js:
// this run's and the site's in the tab; 0 where pages are left alone). The same all session, so nothing flickers.
// - A canvas read back (toDataURL, toBlob, getImageData): the lowest bit of one colour in a few solid pixels.
//   Nothing the eye can see, and the canvas itself is never changed, only the copy that is read.
//   Reads under 16 by 16 are left alone: pages read one pixel to pick a colour or to find what is under the pointer.
// - Sound read back (getChannelData, copyFromChannel): 0.0000001 on about one sample in forty. Silence stays silence.
// - Processor count says 4 or 8, memory says 8, and the battery is not there to ask (as in Firefox and Brave).
// Runs in the page's own world before any of its scripts, in every frame that has an address. An empty frame a page
// makes (about:blank) gets no preload from Electron, and its untouched functions were the way round all of this: so
// it is given the same treatment from here, the moment the page reaches for it (contentWindow, contentDocument).
// Not covered: workers, and an empty frame reached as window[0] in the same breath it was made.
function farble(key) {
  const { apply, setPrototypeOf } = Reflect;
  const { imul } = Math;
  const def = Object.defineProperty;
  const desc = Object.getOwnPropertyDescriptor;
  const tag = Object.prototype.toString;
  const call = (fn, self, ...a) => apply(fn, self, a);
  const has = WeakMap.prototype.has;
  const get = WeakMap.prototype.get;
  const set = WeakMap.prototype.set;
  // the same numbers every time from the same start
  const rng = (a) => () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = imul(a ^ (a >>> 15), 1 | a);
    t = (t + imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const says = new WeakMap(); // stand-in -> what the real one prints as
  const done = new WeakMap(); // sound buffer -> its channels that have their noise
  // asked of toString, says "this window is done": twice over, the noise would undo itself
  const mark = '\u2063kani\u2063' + key;

  // Pictures. data: the pixels as read (4 numbers each), w by h. Returns the pixels it changed.
  const noisy = (data, w, h) => {
    const n = w * h;
    const hit = [];
    if (n < 256 || call(tag, data) !== '[object Uint8ClampedArray]' || data.length < n * 4) return hit;
    const next = rng(key ^ imul(w, 0x9e3779b1) ^ imul(h, 0x85ebca6b));
    const want = Math.min(24, 6 + (n >>> 13));
    let left = Math.min(n, 4096); // strict O(1) bound so large interactive/WebGL canvases never stall the main thread
    let tries = 0;
    while (hit.length < want && left > 0 && tries++ < 64) {
      let p = next() % n;
      // on to the next solid pixel: on a see-through one the change would not last
      let far = 0;
      const stepCap = Math.min(n, 256);
      while (data[p * 4 + 3] !== 255 && far < stepCap) (p = p + 1 === n ? 0 : p + 1), far++;
      left -= far + 1;
      if (data[p * 4 + 3] !== 255) continue; // transparent region: try another probe
      if (hit.includes(p)) continue; // twice would put it back
      data[p * 4 + (next() % 3)] ^= 1;
      hit.push(p);
    }
    return hit;
  };
  // A copy of a canvas with the noise in it, or nothing when there is nothing to change.
  const copy = (c, kit) => {
    const w = c.width;
    const h = c.height;
    if (!(w * h >= 256) || w * h > 16777216) return null;
    const k = kit.make(w, h);
    const x = call(kit.ctx, k, '2d', { willReadFrequently: true });
    call(kit.draw, x, c, 0, 0);
    const img = call(kit.read, x, 0, 0, w, h);
    const hit = noisy(img.data, w, h);
    for (const p of hit) call(kit.put, x, img, 0, 0, p % w, (p / w) | 0, 1, 1);
    return hit.length ? k : null;
  };
  // Sound. A buffer's samples are handed out as they are kept, so the noise goes into the buffer, once.
  const push = (key & 1 ? 1 : -1) * 1e-7;
  const hum = (buf, ch, data) => {
    let seen = call(get, done, buf);
    if (!seen) call(set, done, buf, (seen = {}));
    if (seen[ch]) return;
    seen[ch] = 1;
    const n = data.length;
    const next = rng(key ^ imul(n, 0x9e3779b1) ^ imul(ch + 1, 0xc2b2ae35));
    for (let i = next() % 40; i < n; i += 16 + (next() % 48)) {
      const v = data[i];
      if (v) data[i] = v > 0 ? v + push : v - push; // louder or quieter by a hair, never from silence
    }
  };

  // One window (the page's, or an empty frame's inside it) is given the stand-ins.
  const arm = (W) => {
    const print = W.Function.prototype.toString;
    try {
      if (call(print, mark) === mark) return; // done already
    } catch {}
    // A stand-in for one of the browser's own functions has its name and length and prints as it does: bot checks
    // turn away a browser whose canvas functions are not the built-in ones.
    const stand = (real, fn) => {
      setPrototypeOf(fn, W.Function.prototype);
      def(fn, 'name', { value: real.name, configurable: true });
      def(fn, 'length', { value: real.length, configurable: true });
      call(set, says, fn, call(print, real));
      return fn;
    };
    const swap = (proto, name, make, kind = 'value') => {
      const d = proto && desc(proto, name);
      if (!d || typeof d[kind] !== 'function') return;
      def(proto, name, { ...d, [kind]: stand(d[kind], make(d[kind])) });
    };
    const of = (C) => C && C.prototype;
    swap(W.Function.prototype, 'toString', (real) => ({
      toString() {
        if (this === mark) return mark;
        return call(has, says, this) ? call(get, says, this) : call(real, this);
      },
    }).toString);

    const kitOf = (C, X, make) => C && X && { make, ctx: C.prototype.getContext, draw: X.prototype.drawImage, read: X.prototype.getImageData, put: X.prototype.putImageData };
    const doc = W.document;
    const el = W.Document.prototype.createElement;
    const Off = W.OffscreenCanvas;
    const page = kitOf(W.HTMLCanvasElement, W.CanvasRenderingContext2D, (w, h) => {
      const k = call(el, doc, 'canvas');
      k.width = w;
      k.height = h;
      return k;
    });
    const off = kitOf(Off, W.OffscreenCanvasRenderingContext2D, (w, h) => new Off(w, h));
    // a canvas the page may not read (another site's picture on it) fails in the copy too: the real call then says so
    const out = (kit, name) => (real) => ({
      [name](...a) {
        let k = null;
        try {
          k = copy(this, kit);
        } catch {}
        return apply(real, k || this, a);
      },
    })[name];
    const read = (real) => ({
      getImageData(...a) {
        const img = apply(real, this, a);
        try {
          noisy(img.data, img.width, img.height);
        } catch {}
        return img;
      },
    }).getImageData;
    if (page) {
      swap(of(W.HTMLCanvasElement), 'toDataURL', out(page, 'toDataURL'));
      swap(of(W.HTMLCanvasElement), 'toBlob', out(page, 'toBlob'));
      swap(of(W.CanvasRenderingContext2D), 'getImageData', read);
    }
    if (off) {
      swap(of(Off), 'convertToBlob', out(off, 'convertToBlob'));
      swap(of(W.OffscreenCanvasRenderingContext2D), 'getImageData', read);
    }

    const AB = of(W.AudioBuffer);
    const channel = AB && AB.getChannelData;
    swap(AB, 'getChannelData', (real) => ({
      getChannelData(...a) {
        const data = apply(real, this, a);
        try {
          hum(this, a[0] >>> 0, data);
        } catch {}
        return data;
      },
    }).getChannelData);
    swap(AB, 'copyFromChannel', (real) => ({
      copyFromChannel(...a) {
        try {
          hum(this, a[1] >>> 0, call(channel, this, a[1] >>> 0));
        } catch {}
        return apply(real, this, a);
      },
    }).copyFromChannel);

    // The machine. Asked of anything but the real navigator, the real getter complains as it always did.
    const Nav = of(W.Navigator);
    swap(Nav, 'hardwareConcurrency', (real) => desc({
      get hardwareConcurrency() {
        return call(real, this) >= 8 ? 8 : 4;
      },
    }, 'hardwareConcurrency').get, 'get');
    swap(Nav, 'deviceMemory', (real) => desc({
      get deviceMemory() {
        return call(real, this), 8;
      },
    }, 'deviceMemory').get, 'get');
    if (Nav) delete Nav.getBattery;
    delete W.BatteryManager;

    // Frames inside this window: one with no page of its own yet is done as the page reaches for it. Another
    // site's frame can not be reached from here (and has had its own preload).
    const inner = (w) => {
      try {
        if (w && w.Function) arm(w);
      } catch {}
    };
    for (const F of [W.HTMLIFrameElement, W.HTMLFrameElement, W.HTMLObjectElement, W.HTMLEmbedElement]) {
      const P = of(F);
      const win = P && desc(P, 'contentWindow');
      const reach = (name) => (real) => desc({
        get [name]() {
          const v = call(real, this);
          try {
            inner(win && win.get ? call(win.get, this) : v && v.defaultView);
          } catch {}
          return v;
        },
      }, name).get;
      swap(P, 'contentWindow', reach('contentWindow'), 'get');
      swap(P, 'contentDocument', reach('contentDocument'), 'get');
      swap(P, 'getSVGDocument', (real) => ({
        getSVGDocument(...a) {
          const v = apply(real, this, a);
          inner(v && v.defaultView);
          return v;
        },
      }).getSVGDocument);
    }
  };
  arm(window);
}
try {
  const key = __kaniBoot.farble;
  if (key && contextBridge.executeInMainWorld) contextBridge.executeInMainWorld({ func: farble, args: [key] });
} catch {}

if (!plain) contextBridge.exposeInMainWorld('__kaniPrompt', (msg, value) => ipcRenderer.sendSync('page:prompt', String(msg ?? ''), String(value ?? '')));
// The "Back to tab" button Kani puts over a video floating inside its own window (main.js, pipMiniPage).
if (!plain) contextBridge.exposeInMainWorld('__kaniPipBack', () => ipcRenderer.send('tab:pip-back'));
// The pane's drag and resize grips: the pointer's movement in window points.
if (!plain) contextBridge.exposeInMainWorld('__kaniPipBox', (op, dx, dy) => ipcRenderer.send('tab:pip-box', String(op), +dx || 0, +dy || 0));
const swap = `(() => {
  const ask = window.__kaniPrompt;
  window.prompt = function prompt(message, value) { const r = ask(message === undefined ? '' : message, value === undefined ? '' : value); return r === null ? null : String(r); };
})();`;
if (!plain && contextBridge.executeInMainWorld) contextBridge.executeInMainWorld({ func: new Function(swap) });
// Passkeys: a page's silent ask (mediation "conditional", meant for suggestions in a sign-in field) puts up
// Windows' Security box on every visit. Kani answers it as Chrome does when you never pick a passkey: nothing,
// until the page gives up. A passkey asked for by a button still works.
const quiet = `(() => {
  const c = navigator.credentials;
  if (c && c.get) {
    const get = c.get.bind(c);
    c.get = function (o) {
      if (!o || o.mediation !== 'conditional' || !o.publicKey) return get(o);
      return new Promise((_ok, no) => o.signal && o.signal.addEventListener('abort', () => no(new DOMException('The operation was aborted.', 'AbortError'))));
    };
  }
  if (window.PublicKeyCredential && PublicKeyCredential.isConditionalMediationAvailable) PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
})();`;
if (!plain && contextBridge.executeInMainWorld) contextBridge.executeInMainWorld({ func: new Function(quiet) });
// Payment buttons: Electron has PaymentRequest but no payment service behind it, so Google Pay's button said ready
// and then did nothing when clicked. Without it, Google Pay opens its own pay.google.com window (as in Firefox) and
// shops fall back to their card form. Apple Pay only exists in Safari.
const noPay = `for (const k of ['PaymentRequest', 'PaymentResponse', 'PaymentAddress', 'PaymentRequestUpdateEvent', 'PaymentMethodChangeEvent']) delete window[k];`;
if (!plain && contextBridge.executeInMainWorld) contextBridge.executeInMainWorld({ func: new Function(noPay) });
else if (!plain) webFrame.executeJavaScript(swap);

// A page's "choose file" opens Atrium's picker (when Atrium is on this PC) instead of Windows' window. The files
// come back from Kani's main process and are put in the page's file box as if chosen the usual way.
// Many upload buttons take the window getting focus back as "the file window closed with nothing picked" and throw
// their file box away. Atrium's window closes a moment before its files arrive here, so the page doesn't hear that
// focus until the files are in its box.
// The floating video's "Back to tab" button: Kani's main process brings this tab forward (main.js, tab:pip-back).
// Any frame (YouTube embeds float from an iframe). Closing it with X pauses the video in Chromium; Back to tab leaves it
// playing, so a video that stopped right as it came back doesn't pull the tab forward.
window.addEventListener('leavepictureinpicture', (e) => {
  const v = e.target;
  const playing = v && v.paused === false;
  setTimeout(() => { if (!playing || !v.paused) ipcRenderer.send('tab:pip-back'); }, 50);
}, true);
let picking = false;
window.addEventListener('focus', (e) => { if (picking) e.stopImmediatePropagation(); }, true);
if (window.top === window && __kaniBoot.atrium) {
  document.addEventListener('click', (e) => {
    const el = e.composedPath()[0];
    if (!(el instanceof HTMLInputElement) || el.type !== 'file' || el.disabled || el.webkitdirectory) return;
    e.preventDefault();
    picking = true;
    const done = () => setTimeout(() => { picking = false; }, 300);
    ipcRenderer.invoke('page:pickFiles', { multi: el.multiple, accept: el.accept || '' }).finally(done).then((files) => {
      if (!files || !files.length) return el.dispatchEvent(new Event('cancel'));
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(new File([f.data], f.name, { type: f.type, lastModified: f.mtime }));
      el.files = dt.files;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }).catch(() => {});
  }, true);
}

// Links grow into pages: Kani is told where a clicked link sits on screen (its box only, nothing of the page),
// so the next page can grow out of it and Back can shrink into it again.
window.addEventListener('click', (e) => {
  if (window !== window.top) return; // a link in a frame inside the page: its place on screen isn't known here
  if (e.button !== 0 || e.ctrlKey || e.shiftKey || e.metaKey || e.altKey) return;
  const a = e.target instanceof Element && e.target.closest('a[href]');
  if (!a || (a.target && a.target !== '_self') || /^(javascript:|#)/i.test(a.getAttribute('href') || '')) return;
  const r = a.getBoundingClientRect();
  const z = webFrame.getZoomFactor();
  if (r.width < 2 || r.height < 2) return;
  ipcRenderer.send('page:link', { x: r.left * z, y: r.top * z, w: r.width * z, h: r.height * z });
}, true);

// Link previews (Sean 11-29): resting on a link for half a second asks Kani to show its page in a card beside it.
// Only the address and where the link sits are sent; Kani closes the card when the pointer leaves both. In Hold
// mode (Settings > Link previews) it waits for the key chosen there: the card shows only while that key is down.
let peekA = null;
let peekT = 0;
let peekCfg = { on: true, hold: false, key: 'Shift' };
const PEEK_MOD = { Ctrl: 'ctrlKey', Alt: 'altKey', Shift: 'shiftKey', Meta: 'metaKey' };
const peekHeld = (e) => !!(PEEK_MOD[peekCfg.key] && e[PEEK_MOD[peekCfg.key]]);
ipcRenderer.on('page:peekcfg', (_e, c) => {
  if (!c || typeof c !== 'object') return;
  // Leaving Hold mode (or changing its key) takes away a card it was showing.
  if (peekCfg.hold && (!c.hold || c.key !== peekCfg.key)) (clearTimeout(peekT), ipcRenderer.send('page:peekoff'));
  peekCfg = { on: c.on !== false, hold: c.hold === true, key: PEEK_MOD[c.key] ? c.key : 'Shift' };
});
const findLink = (e) => {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
  for (const n of path) {
    if (n instanceof Element) {
      if (n.matches('a[href]')) return n;
      const a = n.closest && n.closest('a[href]');
      if (a) return a;
    }
  }
  return null;
};
// A link worth previewing: http(s), not this same page, and (when resting without a key) one that leaves the
// site. Hold mode is the decision by itself, so any link may be previewed while the key is down.
const peekWant = (a, e) => {
  if (!a || !peekCfg.on || !/^https?:/i.test(a.href) || e.buttons) return false;
  const u = new URL(a.href);
  if (u.origin + u.pathname + u.search === location.origin + location.pathname + location.search) return false; // the same page
  if (peekCfg.hold) return true;
  // Only links that leave the site (Sean 11-29): a site's own links are its menus, buttons and @mentions, and
  // many draw their own hover card (X). Shift held while resting on a link previews it anyway.
  const site = (h) => h.replace(/^www\./, '').split('.').slice(-2).join('.');
  const own = site(u.hostname) === site(location.hostname);
  const chrome = a.closest('nav, header, [role=navigation], [role=tab], [role=menuitem], [role=button]') || !a.textContent.trim();
  return !((own || chrome) && !e.shiftKey);
};
const peekStart = (a) => {
  const r = a.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  const z = webFrame.getZoomFactor();
  ipcRenderer.send('page:peek', { url: a.href, x: r.left * z, y: r.top * z, w: r.width * z, h: r.height * z });
};
const peekLater = (a, wait) => {
  clearTimeout(peekT);
  peekT = setTimeout(() => {
    if (peekA !== a || !a.isConnected) return;
    peekStart(a);
  }, wait);
};
document.addEventListener('mouseover', (e) => {
  if (window !== window.top) return;
  const a = findLink(e);
  if (a === peekA) return;
  clearTimeout(peekT);
  peekA = a || null;
  if (!peekWant(a, e)) return;
  if (peekCfg.hold && !peekHeld(e)) return;
  peekLater(a, 550);
}, true);
// Hold mode: pressing the key over a link starts the same rest; letting it go takes the card away.
document.addEventListener('keydown', (e) => {
  if (!peekCfg.hold || !peekA || !peekA.isConnected || !peekHeld(e)) return;
  // Shift and the like typed into a field are words, not a request to preview the link under the pointer.
  const el = document.activeElement;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || ''))) return;
  peekLater(peekA, 400);
}, true);
document.addEventListener('keyup', (e) => {
  if (!peekCfg.hold) return;
  // The key itself is the surest sign, even if the event still carries its modifier flag.
  const up = { Control: 'Ctrl', Shift: 'Shift', Alt: 'Alt', Meta: 'Meta' }[e.key];
  if (up !== peekCfg.key && peekHeld(e)) return;
  clearTimeout(peekT);
  ipcRenderer.send('page:peekoff');
}, true);
document.addEventListener('mousedown', () => (clearTimeout(peekT), (peekA = null)), true);

// Autofill: Kani's own saved addresses. A field that asks for part of an address (its autocomplete word, else its
// name, id, placeholder or label) offers them when you click into it; picking one fills every such field of the
// form. Sending a form with an address in it offers to save it. Only what you pick crosses into the page.
const KINDS = [
  ['email', /e-?mail/i],
  ['tel', /phone|tel(ephone)?\b|mobile|handy/i],
  ['given', /first.?name|given|vorname|prenom|fname/i],
  ['family', /last.?name|family|surname|nachname|lname/i],
  ['org', /company|organi[sz]ation|firma/i],
  ['line2', /address.?(line)?.?2|apt|suite|unit|apartment|adresszusatz/i],
  ['street', /address.?(line)?.?1|street|addr|strasse|straße|rue/i],
  ['city', /city|town|locality|\bort\b|stadt|ville/i],
  ['state', /state|province|region|county|bundesland/i],
  ['zip', /zip|postal|post.?code|plz/i],
  ['country', /country|\bland\b|pays/i],
  ['name', /full.?name|^name$|your.?name|\bname\b/i],
];
const AUTO = { 'given-name': 'given', 'family-name': 'family', name: 'name', email: 'email', tel: 'tel', 'tel-national': 'tel', organization: 'org', 'street-address': 'street', 'address-line1': 'street', 'address-line2': 'line2', 'address-level2': 'city', 'address-level1': 'state', 'postal-code': 'zip', country: 'country', 'country-name': 'country' };
const fillable = (el) => (el instanceof HTMLInputElement && /^(text|email|tel|search|)$/i.test(el.type) && !el.readOnly) || el instanceof HTMLSelectElement;
function kindOf(el) {
  if (!fillable(el) || el.disabled) return '';
  const ac = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).filter((w) => !/^(section-|shipping|billing|home|work|mobile)/.test(w)).pop() || '';
  if (ac === 'off' || ac === 'new-password' || ac === 'one-time-code' || /^cc-/.test(ac)) return '';
  if (AUTO[ac]) return AUTO[ac];
  if (el.type === 'email') return 'email';
  if (el.type === 'tel') return 'tel';
  if (el.type === 'search') return '';
  // a label wrapped around a list of choices holds the choices' text too; only the label's own words count
  const label = ((el.labels && el.labels[0] && el.labels[0].textContent.replace(el.textContent, '')) || el.getAttribute('aria-label') || '');
  const text = [el.name, el.id, el.placeholder, label].join(' ').slice(0, 200);
  if (/search|query|captcha|coupon|promo|card|cvv|cvc|password|user.?name|login/i.test(text)) return '';
  const hit = KINDS.find(([, re]) => re.test(text));
  return hit ? hit[0] : '';
}
const scopeOf = (el) => el.form || el.closest('form, [role=form], fieldset') || document;
const fieldsIn = (scope) => [...scope.querySelectorAll('input, select')].map((el) => [el, kindOf(el)]).filter(([, k]) => k);
// the page sees a fill as typing: the value is set the way its own framework expects, then input and change
function put(el, v) {
  if (v == null || v === '') return;
  if (el instanceof HTMLSelectElement) {
    const want = String(v).toLowerCase();
    const o = [...el.options].find((o) => o.value.toLowerCase() === want || o.text.trim().toLowerCase() === want) || [...el.options].find((o) => want.length > 2 && o.text.toLowerCase().startsWith(want));
    if (!o) return;
    el.value = o.value;
  } else {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
  }
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
let fillFrom = null;
document.addEventListener('focusin', (e) => {
  const el = e.composedPath()[0];
  const k = window === window.top && el instanceof Element && kindOf(el);
  if (!k || (el.value && el instanceof HTMLInputElement)) return;
  if (fieldsIn(scopeOf(el)).length < 2 && k !== 'email' && k !== 'tel') return;
  fillFrom = el;
  const r = el.getBoundingClientRect();
  const z = webFrame.getZoomFactor();
  ipcRenderer.send('fill:focus', { kind: k, x: r.left * z, y: r.bottom * z, w: r.width * z });
}, true);
ipcRenderer.on('fill:do', (_e, a) => {
  const el = fillFrom;
  if (!el || !el.isConnected || !a) return;
  const full = [a.given, a.family].filter(Boolean).join(' ');
  const value = { ...a, name: full, given: a.given, family: a.family };
  // a form with one name field gets the whole name; with two, each its half
  for (const [f, k] of fieldsIn(scopeOf(el))) if (!f.value || f === el || f instanceof HTMLSelectElement) put(f, value[k]);
});
// Sending a form: what was typed into its address fields, if it is an address, is offered for saving.
function offer(scope) {
  const got = {};
  for (const [f, k] of fieldsIn(scope)) {
    const v = f instanceof HTMLSelectElement ? (f.selectedOptions[0] && f.selectedOptions[0].text.trim()) || '' : f.value.trim();
    if (v && !got[k]) got[k] = v.slice(0, 200);
  }
  if (got.name && !got.given) [got.given, ...got.family] = got.name.split(/\s+/), (got.family = (got.family || []).join(' '));
  delete got.name;
  if (got.street && (got.zip || got.city)) ipcRenderer.send('fill:offer', got);
}
document.addEventListener('submit', (e) => e.target instanceof HTMLFormElement && offer(e.target), true);
document.addEventListener('click', (e) => {
  const b = e.target instanceof Element && e.target.closest('button, input[type=submit]');
  if (!b || (b.type && b.type !== 'submit' && !/continue|next|save|place order|weiter|submit/i.test(b.textContent || ''))) return;
  offer(b.form || scopeOf(b));
}, true);

// Cards: the same, for card fields. Payment pages often put each card field in its own little page from the
// payment company (Stripe and the like), so this runs in those too, and a picked card fills every one of them.
const CARD_AUTO = { 'cc-number': 'num', 'cc-name': 'name', 'cc-exp': 'exp', 'cc-exp-month': 'month', 'cc-exp-year': 'year', 'cc-csc': 'csc' };
const CARD_RE = [
  ['csc', /cvc|cvv|csc|security.?code|card.?code|pr(ü|ue)fnummer/i],
  ['num', /card.?num|cc.?num|cardnumber|credit.?card|kartennummer|num(e|é)ro.?(de.?)?carte/i],
  ['name', /name.?on.?card|card.?holder|cc.?name|karteninhaber|titulaire/i],
  ['month', /exp\w*.?month|cc.?month|exp.?mm\b|\bmonth\b/i],
  ['year', /exp\w*.?year|cc.?year|exp.?yy|\byear\b/i],
  ['exp', /expir|exp.?date|mm.?\/.?yy|valid.?thru|ablauf|g(ü|ue)ltig/i],
];
function cardKindOf(el) {
  if (!fillable(el) || el.disabled) return '';
  const ac = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).pop() || '';
  if (CARD_AUTO[ac]) return CARD_AUTO[ac];
  if (ac === 'off' && !/card|cc|exp/i.test(el.name + el.id)) return '';
  const label = ((el.labels && el.labels[0] && el.labels[0].textContent.replace(el.textContent, '')) || el.getAttribute('aria-label') || '');
  const text = [el.name, el.id, el.placeholder, label].join(' ').slice(0, 200);
  const hit = CARD_RE.find(([, re]) => re.test(text));
  // month and year only count beside a card number, so a date of birth is left alone
  if (hit && (hit[0] === 'month' || hit[0] === 'year') && !document.querySelector('[autocomplete=cc-number], input[name*=card i], input[id*=card i]')) return '';
  return hit ? hit[0] : '';
}
const cardFields = () => [...document.querySelectorAll('input, select')].map((el) => [el, cardKindOf(el)]).filter(([, k]) => k);
document.addEventListener('focusin', (e) => {
  const el = e.composedPath()[0];
  const k = el instanceof Element && cardKindOf(el);
  if (!k || k === 'csc' || (el instanceof HTMLInputElement && el.value)) return;
  const r = el.getBoundingClientRect();
  const z = webFrame.getZoomFactor();
  // inside a payment company's frame, where the field sits on screen isn't known here: the menu opens at the pointer
  ipcRenderer.send('fill:cardfocus', { top: window === window.top, x: r.left * z, y: r.bottom * z });
}, true);
ipcRenderer.on('fill:card', (_e, c) => {
  if (!c) return;
  let csc = null;
  for (const [f, k] of cardFields()) {
    if (k === 'csc') { csc = csc || f; continue; }
    if (!c.month && (k === 'exp' || k === 'month' || k === 'year')) continue;
    if (f instanceof HTMLInputElement && f.value && document.activeElement !== f) continue;
    const ml = f instanceof HTMLInputElement ? f.maxLength : -1;
    const hint = (f.placeholder || '') + ' ' + (f.getAttribute('aria-label') || '');
    let v = '';
    if (k === 'num') v = c.number;
    else if (k === 'name') v = c.name;
    else if (k === 'month') v = f instanceof HTMLSelectElement && ![...f.options].some((o) => o.value === c.month || o.text.trim() === c.month) ? String(+c.month) : c.month;
    else if (k === 'year') v = (f instanceof HTMLSelectElement ? [...f.options].some((o) => o.value === c.year || o.text.trim() === c.year) : ml < 0 || ml >= 4) ? c.year : c.year.slice(-2);
    else if (k === 'exp') v = c.month + (/\s\/\s/.test(hint) ? ' / ' : '/') + (/yyyy|jjjj|aaaa/i.test(hint) || (ml >= 7 && ml !== 524288 && ml < 9 && !/yy/i.test(hint)) ? c.year : c.year.slice(-2));
    if (v) put(f, v);
  }
  // the security code is never kept: the field for it is where you type next
  if (csc && !csc.value) csc.focus();
});
// Paying with a card typed by hand: offered for saving once the form is sent (never its security code).
function cardOffer() {
  const got = {};
  for (const [f, k] of cardFields()) {
    const v = f instanceof HTMLSelectElement ? (f.selectedOptions[0] && (f.selectedOptions[0].value || f.selectedOptions[0].text)) || '' : f.value.trim();
    if (v && !got[k] && k !== 'csc') got[k] = v.slice(0, 40);
  }
  if (got.exp) {
    const m = /(\d{1,2})\s*[/\-.]\s*(\d{2,4})/.exec(got.exp);
    if (m) (got.month = m[1]), (got.year = m[2]);
  }
  if (got.num && got.num.replace(/\D/g, '').length >= 12) ipcRenderer.send('fill:cardoffer', { number: got.num, name: got.name || '', month: got.month || '', year: got.year || '' });
}
document.addEventListener('submit', () => cardOffer(), true);
document.addEventListener('click', (e) => {
  const b = e.target instanceof Element && e.target.closest('button, input[type=submit]');
  if (b && (b.type === 'submit' || /pay|place order|buy|continue|zahlen|kaufen|bestellen/i.test(b.textContent || ''))) cardOffer();
}, true);

// Custom mouse wheel scroll speed (Settings > General > Scroll speed) + Sync Scroll across tiled tabs.
if (window.top === window) {
  let scrollSpeed = 1;
  let syncOn = false;
  let syncingUntil = 0;
  const onWheel = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    const dx = e.deltaX * scale;
    const dy = e.deltaY * scale;
    if (!dx && !dy) return;
    if (syncOn && Date.now() > syncingUntil) {
      ipcRenderer.send('page:scrolled', { dx: dx * scrollSpeed, dy: dy * scrollSpeed });
    }
    if (scrollSpeed === 1) return;
    let el = e.target instanceof Element ? e.target : null;
    while (el && el !== document.documentElement && el !== document.body) {
      if (canScroll(el, dx, dy)) break;
      el = el.parentElement;
    }
    const target = el && el !== document.documentElement && el !== document.body ? el : (document.scrollingElement || document.documentElement);
    if (!target) return;
    e.preventDefault();
    target.scrollBy({ left: dx * scrollSpeed, top: dy * scrollSpeed, behavior: 'auto' });
  };
  let wheelMode = 'off'; // 'off' | 'passive' | 'active'
  const syncWheelListener = () => {
    const want = scrollSpeed !== 1 ? 'active' : syncOn ? 'passive' : 'off';
    if (want === wheelMode) return;
    if (wheelMode !== 'off') window.removeEventListener('wheel', onWheel, { passive: wheelMode === 'passive' });
    wheelMode = want;
    if (wheelMode !== 'off') window.addEventListener('wheel', onWheel, { passive: wheelMode === 'passive' });
  };
  ipcRenderer.on('page:scroll', (_e, speed) => {
    scrollSpeed = Number(speed) || 1;
    syncWheelListener();
  });
  ipcRenderer.on('page:sync-on', (_e, on) => {
    syncOn = !!on;
    syncWheelListener();
  });
  ipcRenderer.on('page:sync-scroll', (_e, { dx = 0, dy = 0 } = {}) => {
    syncingUntil = Date.now() + 80;
    const target = document.scrollingElement || document.documentElement;
    if (target) target.scrollBy({ left: dx, top: dy, behavior: 'auto' });
  });
  // 60 FPS IPC scroll sync for Desktop <-> Phone Twin Preview (replaces 10Hz executeJavaScript polling).
  let twinSyncOn = false;
  let twinQuiet = 0;
  let twinLastY = 0;
  let twinRaf = 0;
  ipcRenderer.on('twin:sync', (_e, on) => {
    twinSyncOn = !!on;
    twinLastY = window.scrollY || 0;
  });
  ipcRenderer.on('twin:scroll', (_e, { y = 0, dy = 0 } = {}) => {
    twinQuiet = performance.now() + 80;
    const target = document.scrollingElement || document.documentElement;
    if (!target) return;
    if (y <= 1) window.scrollTo({ top: 0, behavior: 'instant' });
    else if (dy) target.scrollBy({ top: dy, behavior: 'instant' });
    twinLastY = window.scrollY || 0;
  });
  window.addEventListener('scroll', () => {
    if (!twinSyncOn || performance.now() < twinQuiet) {
      twinLastY = window.scrollY || 0;
      return;
    }
    if (twinRaf) return;
    twinRaf = requestAnimationFrame(() => {
      twinRaf = 0;
      if (!twinSyncOn || performance.now() < twinQuiet) {
        twinLastY = window.scrollY || 0;
        return;
      }
      const y = window.scrollY || 0;
      const dy = y - twinLastY;
      twinLastY = y;
      if (dy || y <= 1) ipcRenderer.send('twin:scroll', { y, dy });
    });
  }, { passive: true, capture: true });
  const canScroll = (el, dx, dy) => {
    const cs = getComputedStyle(el);
    const oy = cs.overflowY;
    const ox = cs.overflowX;
    const vert = dy !== 0 && (oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 1;
    const horiz = dx !== 0 && (ox === 'auto' || ox === 'scroll' || ox === 'overlay') && el.scrollWidth > el.clientWidth + 1;
    if (vert && ((dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) || (dy < 0 && el.scrollTop > 0))) return true;
    if (horiz && ((dx > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) || (dx < 0 && el.scrollLeft > 0))) return true;
    return false;
  };

  // Capture web Notification() calls from signed-in sites into Kani's Notification Center.
  if (!plain) try {
    contextBridge.exposeInMainWorld('__kaniNotify', (title, body) => {
      ipcRenderer.send('page:notify', { title: String(title || '').slice(0, 120), body: String(body || '').slice(0, 260), url: location.href, host: location.hostname });
    });
    webFrame.executeJavaScript(`(() => {
      if (window.__kaniNotifHooked || !window.Notification) return;
      window.__kaniNotifHooked = true;
      const Orig = window.Notification;
      function KaniNotification(title, opts) {
        try { window.__kaniNotify && window.__kaniNotify(title, opts && opts.body); } catch {}
        return new Orig(title, opts);
      }
      KaniNotification.prototype = Orig.prototype;
      Object.defineProperty(KaniNotification, 'permission', { get: () => Orig.permission });
      KaniNotification.requestPermission = Orig.requestPermission.bind(Orig);
      window.Notification = KaniNotification;
    })()`).catch(() => {});
  } catch {}
}
