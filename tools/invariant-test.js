// Structural invariant & regression suite for Kani Browser.
// Encodes every class of bug we've fixed so it can never recur.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0;
let fail = 0;
const ok = (name) => { pass++; console.log('  PASS', name); };
const bad = (name, detail) => { fail++; console.error('  FAIL', name, '->', detail); };

// 1. Syntax check every core JS file
const jsFiles = [
  'main.js', 'preload.js', 'tab-preload.js', 'sitelook.js', 'shield.js', 'harden.js',
  'mail.js', 'pass.js', 'menu.js', 'claude.js', 'hands.js', 'kani-mcp.js', 'url-rules.js',
  'ui/ui.js', 'ui/home-bento.js', 'ui/hub.js', 'ui/roll.js', 'ui/pairs.js', 'ui/menu-ui.js',
  'agent-pip-preload.js', 'ui/agent-pip.js', 'ui/stage.js',
  'dl-toast.js', 'dl-toast-preload.js', 'ui/dl-toast-ui.js',
  'notif-toast.js', 'notif-toast-preload.js', 'ui/notif-toast-ui.js',
];
for (const f of jsFiles) {
  if (!fs.existsSync(path.join(ROOT, f))) continue;
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' });
    ok(`syntax: ${f}`);
  } catch (e) {
    bad(`syntax: ${f}`, (e.stderr || e.message).toString().trim());
  }
}

// 2. Preload IPC allowlist completeness
const preload = read('preload.js');
const allowInvoke = new Set([...preload.matchAll(/'([a-z0-9:_-]+)'/gi)].map((m) => m[1]));
const uiSources = ['ui/ui.js', 'ui/home-bento.js', 'ui/hub.js'].map(read).join('\n');
const missingIpc = new Set();
for (const m of uiSources.matchAll(/api\.(send|invoke)\(\s*'([a-z0-9:_-]+)'\s*[,)]/gi)) {
  if (!allowInvoke.has(m[2])) missingIpc.add(`${m[1]}('${m[2]}')`);
}
if (!missingIpc.size) ok('preload allowlist covers every api.send / api.invoke in ui/*.js');
else bad('preload allowlist missing channels', [...missingIpc].join(', '));

// 3. No unguarded top-level ipcRenderer.sendSync in tab-preload.js (prevents OOPIF scroll freeze)
const tabPreload = read('tab-preload.js');
const badSync = [];
for (const line of tabPreload.split(/\r?\n/)) {
  if (!line.includes('ipcRenderer.sendSync(')) continue;
  if (line.includes('window.top === window') || line.includes('contextBridge.exposeInMainWorld')) continue;
  badSync.push(line.trim());
}
if (!badSync.length) ok('tab-preload.js: all top-level sendSync calls guarded by window.top === window');
else bad('tab-preload.js: unguarded sendSync in subframes', badSync.join(' | '));

// 4. settings:set keys exist in main.js DEFAULTS (or explicit transient flags)
// The object literal is read by walking its brackets (strings, templates and comments skipped), so a call that
// sits inside a longer expression (onclick: () => api.send('settings:set', {...}) }, ...) ends at its own brace.
const skipString = (src, i) => {
  const q = src[i];
  for (i++; i < src.length && src[i] !== q; i++) {
    if (src[i] === '\\') i++;
    else if (q === '`' && src[i] === '$' && src[i + 1] === '{') i = closeOf(src, i + 1);
  }
  return i;
};
// index of the bracket that closes the one at src[i]
function closeOf(src, i) {
  let depth = 0;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') i = skipString(src, i);
    else if (c === '/' && src[i + 1] === '/') {
      i = src.indexOf('\n', i);
      if (i < 0) break;
    } else if (c === '/' && src[i + 1] === '*') {
      i = src.indexOf('*/', i);
      if (i < 0) break;
      i++;
    } else if (c === '{' || c === '(' || c === '[') depth++;
    else if ((c === '}' || c === ')' || c === ']') && !--depth) return i;
  }
  return src.length;
}
// the keys of an object literal's own level: 'a: 1, b, ...c, [d]: 2' -> a, b
const topKeys = (body) => {
  let flat = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "'" || c === '"' || c === '`') {
      i = skipString(body, i);
      flat += '0';
    } else if (c === '/' && body[i + 1] === '/') {
      i = body.indexOf('\n', i);
      if (i < 0) break;
    } else if (c === '{' || c === '(' || c === '[') {
      i = closeOf(body, i);
      flat += '0';
    } else flat += c;
  }
  return flat.split(',').map((part) => (/^\s*([A-Za-z_$][\w$]*)\s*(?::|$)/.exec(part) || [])[1]).filter(Boolean);
};
const mainSrc = read('main.js');
const defAt = /const DEFAULTS\s*=\s*\{/.exec(mainSrc);
if (!defAt) bad('main.js DEFAULTS', 'const DEFAULTS = { not found');
else {
  const defOpen = defAt.index + defAt[0].length - 1;
  const defKeys = new Set(topKeys(mainSrc.slice(defOpen + 1, closeOf(mainSrc, defOpen))));
  const transient = new Set(['keyCapture']);
  const missingDefs = new Set();
  let calls = 0;
  for (const m of uiSources.matchAll(/api\.send\(\s*'settings:set'\s*,\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    calls++;
    for (const k of topKeys(uiSources.slice(open + 1, closeOf(uiSources, open)))) {
      if (!defKeys.has(k) && !transient.has(k)) missingDefs.add(k);
    }
  }
  if (defKeys.size < 10 || !calls) bad('settings:set check', `read ${defKeys.size} DEFAULTS keys and ${calls} calls: the parser is not seeing the code`);
  else if (!missingDefs.size) ok(`main.js DEFAULTS covers every settings:set key in ui/*.js (${calls} calls, ${defKeys.size} keys)`);
  else bad('main.js DEFAULTS missing keys', [...missingDefs].join(', '));
}

// 5. Element.prototype.replaceChildren safe-null/false guard present in ui/ui.js
if (read('ui/ui.js').includes('Element.prototype.replaceChildren')) {
  ok('ui/ui.js: Element.prototype.replaceChildren guards against null/false DOM text leaks');
} else {
  bad('ui/ui.js: missing replaceChildren null/false guard', 'add guard at top of ui/ui.js');
}

// 6. Every channel preload.js lets the UI use has a handler in main.js setupIpc, and the other way round
// (a channel with no handler is a button that does nothing; a handler with no channel is dead code).
{
  const setOf = (name) => {
    const m = new RegExp('const ' + name + ' = new Set\\(\\[([\\s\\S]*?)\\]\\)').exec(preload);
    return new Set(m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : []);
  };
  const at = mainSrc.indexOf('function setupIpc() {');
  const ipcBody = at < 0 ? '' : mainSrc.slice(at, mainSrc.indexOf('\n}', at)); // to the function's own closing brace (column 0)
  const reg = (fn) => new Set([...ipcBody.matchAll(new RegExp('(?:^|[^.\\w])' + fn + "\\(\\s*'([^']+)'", 'g'))].map((x) => x[1]));
  for (const [name, allowed, handled] of [['SEND', setOf('SEND'), reg('on')], ['INVOKE', setOf('INVOKE'), reg('handle')]]) {
    if (allowed.size < 5 || handled.size < 5) {
      bad('ipc ' + name, `read ${allowed.size} channels and ${handled.size} handlers: the parser is not seeing the code`);
      continue;
    }
    const noHandler = [...allowed].filter((c) => !handled.has(c));
    const noChannel = [...handled].filter((c) => !allowed.has(c));
    if (!noHandler.length) ok(`preload ${name}: all ${allowed.size} channels have a handler in main.js`);
    else bad(`preload ${name} channels with no handler in main.js`, noHandler.join(', '));
    if (!noChannel.length) ok(`main.js setupIpc: no ${name} handler the UI cannot reach`);
    else bad(`main.js handlers missing from preload ${name} (dead)`, noChannel.join(', '));
  }
  // and every channel is one some UI file really uses (retile(kind) sends 'tab:' + kind)
  const allUi = fs.readdirSync(path.join(ROOT, 'ui')).filter((f) => f.endsWith('.js')).map((f) => read('ui/' + f)).join('\n');
  const built = new Set([...allUi.matchAll(/retile\(\s*'([a-z-]+)'/g)].map((x) => 'tab:' + x[1]));
  const unused = [...setOf('SEND'), ...setOf('INVOKE'), ...setOf('ON')].filter((c) => !allUi.includes(`'${c}'`) && !built.has(c));
  if (!unused.length) ok('preload: every allowed channel is used by some ui/*.js');
  else bad('preload channels no UI file uses (dead)', unused.join(', '));
}

// 7. Roll: 100 seeds x 2, 3 and 4 tones, every palette's ink (and accent) reads on its ground at 4.5:1 or more.
{
  const Roll = require(path.join(ROOT, 'ui/roll.js'));
  const realRandom = Math.random;
  const seeded = (a) => () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const low = [];
  let worst = Infinity;
  let n = 0;
  try {
    for (const tones of [2, 3, 4]) {
      for (let seed = 1; seed <= 100; seed++) {
        Math.random = seeded(seed * 7919 + tones);
        const p = Roll.roll(tones);
        n++;
        const has = ['a', 'b', 'c', 'd'].filter((k) => p[k]).length;
        if (has !== tones || ![p.a, p.b, p.c, p.d].every((x) => !x || /^#[0-9a-f]{6}$/.test(x))) low.push(`seed ${seed}/${tones}: wrong shape ${JSON.stringify(p)}`);
        for (const [what, x, y] of [['ink on ground', p.b, p.a], ['accent on ground', p.c, p.a], ['ink on surface', p.b, p.d]]) {
          if (!x || !y) continue;
          const r = Roll.ratio(x, y);
          worst = Math.min(worst, r);
          if (!(r >= 4.5)) low.push(`seed ${seed}/${tones} ${what} ${x} on ${y} = ${r.toFixed(2)}`);
        }
      }
    }
  } finally {
    Math.random = realRandom;
  }
  if (!low.length) ok(`roll.js: ${n} palettes (100 seeds x 2/3/4 tones) all >= 4.5:1, worst ${worst.toFixed(2)}:1`);
  else bad('roll.js contrast under 4.5:1', low.slice(0, 5).join(' | ') + (low.length > 5 ? ` (+${low.length - 5} more)` : ''));
}

// 8. harden.js upgrade(): this PC and this network stay on http, a public http page always goes to https.
{
  const harden = require(path.join(ROOT, 'harden.js'));
  let id = 0;
  const up = (url) => {
    id++;
    return harden.upgrade(url, { id, method: 'GET', webContents: { id, navigationHistory: { getActiveIndex: () => 0 } } });
  };
  const int = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const tails = ['/', '/a/b?x=1#y', '/index.html', ''];
  const stay = ['localhost', '127.0.0.1', '[::1]', 'LOCALHOST', 'app.localhost', 'nas', 'printer.local', 'router.lan', '169.254.1.1', '[fd00::1]', '[fe80::1]'];
  for (let i = 0; i < 100; i++) {
    stay.push(`10.${int(0, 255)}.${int(0, 255)}.${int(0, 255)}`, `192.168.${int(0, 255)}.${int(0, 255)}`, `172.${int(16, 31)}.${int(0, 255)}.${int(0, 255)}`, `127.${int(0, 255)}.${int(0, 255)}.${int(1, 254)}`);
  }
  const wrong = [];
  for (const h of stay) for (const t of tails) if (up('http://' + h + t) !== null) wrong.push('upgraded ' + h + t);
  for (const h of ['localhost', '127.0.0.1', '192.168.1.10']) if (up('http://' + h + ':3000/') !== null) wrong.push('upgraded ' + h + ':3000');
  const words = ['example', 'news', 'shop', 'wiki', 'my-site', 'a1', 'local-news', 'lan-party', 'x10'];
  const tlds = ['com', 'org', 'net', 'co.uk', 'de', 'io', 'dev'];
  let moved = 0;
  for (let i = 0; i < 200; i++) {
    const host = (i % 3 ? '' : 'www.') + words[int(0, words.length - 1)] + i + '.' + tlds[int(0, tlds.length - 1)];
    const t = tails[i % tails.length];
    const got = up('http://' + host + t);
    if (got !== new URL('https://' + host + t).toString()) wrong.push(`${host}${t} -> ${got}`);
    else moved++;
  }
  // what is already https, a form being sent, another port: left as asked
  if (up('https://example.com/') !== null) wrong.push('touched an https address');
  if (harden.upgrade('http://example.com/', { id: ++id, method: 'POST', webContents: { id } }) !== null) wrong.push('upgraded a POST');
  if (up('http://example.com:8080/') !== null) wrong.push('upgraded a port other than 80');
  if (!wrong.length) ok(`harden.js upgrade(): ${stay.length * tails.length + 3} local/LAN addresses left on http, ${moved} public ones moved to https`);
  else bad('harden.js upgrade()', wrong.slice(0, 6).join(' | ') + (wrong.length > 6 ? ` (+${wrong.length - 6} more)` : ''));
}

// 9. createTab gives a new page's view its size before hiding it. Hidden first, the page loads in a window 0 by 0
// and a size given later does not reach it: X's feed and YouTube's player came up blank in tabs made behind (12-05).
{
  const at = mainSrc.indexOf('function createTab(');
  const body = at < 0 ? '' : mainSrc.slice(at, closeOf(mainSrc, mainSrc.indexOf('{', mainSrc.indexOf(') {', at))));
  const size = body.indexOf('view.setBounds(');
  const hide = body.indexOf('view.setVisible(false)');
  if (size >= 0 && hide >= 0 && size < hide) ok('main.js createTab: the view is sized before it is hidden');
  else bad('main.js createTab: view sized before hidden', `setBounds at ${size}, setVisible(false) at ${hide}`);
}

// 10. sitelook.js: parts over the per-frame cap are kept for the next frame, never dropped (they stayed untinted).
{
  const sl = read('sitelook.js');
  if (/sweep\(qd\.length > \d+ \? qd\.slice\(/.test(sl)) bad('sitelook.js later()', 'queue over the cap is sliced away');
  else if (/for \(const n of K\.queue\)\s*\{\s*K\.queue\.delete\(n\);[^}]+qd\.length >= 80\) break;\s*\}\s*if \(K\.queue\.size\) later\(\)/.test(sl)) ok('sitelook.js later(): parts over the per-frame cap wait for the next frame');
  else bad('sitelook.js later()', 'the carry-over of parts over the cap was not found');
}

// 11. UX regressions: Ctrl+, opens Look, Clear wash has a non-zero adaptive floor, and menus lock anchor on submenu resize.
{
  const uiJs = read('ui/ui.js');
  const menuJs = read('menu.js');
  if (/look:\s*\(\)\s*=>\s*openLook\('look'\)/.test(uiJs)) ok("ui/ui.js: Ctrl+, opens Look ('look') by default");
  else bad('ui/ui.js: Ctrl+, shortcut', "expected look: () => openLook('look')");
  if (/washPct\s*=\s*isDark\s*\?/.test(uiJs) && uiJs.includes('--sheet-wash')) ok('ui/ui.js: Clear mode uses adaptive wash floor (prevents 0% grey-mauve washout)');
  else bad('ui/ui.js: Clear wash floor', 'adaptive washPct / --sheet-wash not found');
  if (menuJs.includes('cur.anchor')) ok('menu.js: submenu resize locks menu anchor (no upward jump)');
  else bad('menu.js: menu anchor lock', 'cur.anchor not found in menu:size');
  if (/pipMode:\s*'native'/.test(mainSrc)) ok("main.js: default pipMode is 'native' (not experimental inside-Kani overlay)");
  else bad('main.js: default pipMode', "expected pipMode: 'native' in DEFAULTS");
  if (!/addEventListener\(\s*'wheel'[\s\S]{0,900}passive:\s*false/.test(tabPreload)) ok('tab-preload.js: no unconditional non-passive wheel listener (preserves GPU compositor scrolling)');
  else bad('tab-preload.js: unconditional passive:false wheel listener', 'disables GPU compositor scrolling on every page');
  const sitelookSrc = fs.readFileSync(path.join(ROOT, 'sitelook.js'), 'utf8');
  if (sitelookSrc.includes('if (K.off || K.busy) return;') && sitelookSrc.includes('if (K.unwatch) K.unwatch();')) ok('sitelook.js: undo() unwatches listeners and later() checks K.off (no zombie tint resurrection)');
  else bad('sitelook.js: zombie tint guard', 'missing K.off guard in later() or K.unwatch() in undo()');
  if (mainSrc.includes('l.rev !== lookRev') && mainSrc.includes('clearTimeout(glassTimer);')) ok('main.js: ui:look gated by lookRev and Clear exit cancels pending glass reads');
  else bad('main.js: lookRev / glassTimer guard', 'missing lookRev gate or clearTimeout(glassTimer) on Clear exit');

  // 12. Toast, x.com network/farble, saveAs, and combobox invariants
  const dlToastSrc = read('dl-toast.js');
  if (dlToastSrc.includes('burstIds = new Set()') && dlToastSrc.includes('st.mtimeMs') && dlToastSrc.includes('function close(forWin)')) {
    ok('dl-toast.js: Set-based burst deduplication, mtimeMs thumb cache key, and window-scoped teardown');
  } else {
    bad('dl-toast.js invariants', 'missing burstIds Set, mtimeMs cache key, or window-scoped close(forWin)');
  }
  const notifToastSrc = read('notif-toast.js');
  const notifUiSrc = read('ui/notif-toast-ui.js');
  if (notifToastSrc.includes('btn.keep') && notifToastSrc.includes('display-metrics-changed') && notifUiSrc.includes('dataset.sig')) {
    ok('notif-toast: keep-button (no flicker), display-metrics listener, and in-place DOM reconciliation');
  } else {
    bad('notif-toast invariants', 'missing btn.keep, display-metrics-changed, or in-place reconciliation');
  }
  if (!mainSrc.includes("appendSwitch('enable-quic')") && mainSrc.includes('skipFarble') && /if \(!p \|\| !wc \|\| wc\.isDestroyed\(\)\) return;/.test(mainSrc)) {
    ok('main.js: no forced QUIC, x.com canvas farble bypass, and saveAs destroyed-wc guard');
  } else {
    bad('main.js network/saveAs invariants', 'check enable-quic removal, skipFarble, or saveAs wc.isDestroyed() guard');
  }
  const handsSrc = read('hands.js');
  const openComboBlock = handsSrc.slice(handsSrc.indexOf("if (how === 'openCombo')"), handsSrc.indexOf("if (how === 'pickOption')"));
  if (openComboBlock.includes("aria-expanded') === 'false'") && !openComboBlock.includes('[role="menu"]')) {
    ok('hands.js: openCombo respects aria-expanded="false" and avoids generic navbar [role="menu"] false positives');
  } else {
    bad('hands.js openCombo invariant', 'missing aria-expanded guard or unscoped [role="menu"] check in openCombo');
  }

  // 13. Loading time & AI tab-open freeze invariants
  const bootSyncCount = (tabPreload.match(/ipcRenderer\.sendSync\(/g) || []).filter(() => true).length;
  const topBootSyncs = tabPreload.split(/\r?\n/).filter((l) => l.includes('ipcRenderer.sendSync(') && !l.includes('contextBridge.exposeInMainWorld'));
  if (topBootSyncs.length === 1 && topBootSyncs[0].includes("'page:boot'")) {
    ok('tab-preload.js: consolidated to 1 single page:boot sendSync IPC per navigation (was 4)');
  } else {
    bad('tab-preload.js page:boot consolidation', `expected 1 top-level sendSync('page:boot'), found ${topBootSyncs.length}`);
  }
  if (mainSrc.includes('shotCache') && !mainSrc.includes('fs.readFileSync(shotFile(') && mainSrc.includes('atriumCached') && mainSrc.includes('function pushSoon()')) {
    ok('main.js: async shotCache (no sync disk read on link click), cached hasAtrium(), and coalesced pushSoon()');
  } else {
    bad('main.js loading perf invariants', 'missing shotCache, atriumCached, or pushSoon()');
  }
  if (mainSrc.includes('w.isAiDedicated = true') && mainSrc.includes('w.isAiDedicated && cur') && mainSrc.includes('shown.has(id) && !r && !cover && t.view.getVisible()')) {
    ok('main.js: AI Workspace dedupes concurrent newWindow, only auto-tiles dedicated AI window, and layoutViews preserves visible pane before ui:rects');
  } else {
    bad('main.js AI tab-open freeze invariants', 'missing isAiDedicated guard or layoutViews visibility preservation');
  }
  const claudeSrc = read('claude.js');
  if (claudeSrc.includes("wc.on('dom-ready', domReady)") && claudeSrc.includes('Promise.all([')) {
    ok('claude.js: settle() caps post-dom-ready wait (no 15s SPA stall) and after() runs pageText/controls/status in parallel');
  } else {
    bad('claude.js settle/after invariants', 'missing dom-ready cap in settle() or Promise.all in after()');
  }
}

// Simulate T3 holding focus, followed by reentrant Electron focus events.
{
  const assert = require('node:assert/strict');
  const main = read('main.js');
  const calls = [];
  const make = (name, lastFocus) => ({ lastFocus, win: {
    isDestroyed: () => false, isFocused: () => false, isVisible: () => true,
    isMinimized: () => false, moveTop: () => calls.push(name + ':top'),
    focus: () => calls.push(name + ':focus'),
  } });
  const old = make('old', 1), recent = make('recent', 2), ai = make('ai', 3);
  const task = make('task', 4), priv = make('private', 5), fresh = make('new', 0);
  priv.private = true;
  const wins = new Set([old, recent, ai, task, priv]);
  const ctx = {
    wins, getAiWindow: () => ai, taskGroups: new Map([['task', { w: task }]]),
    ensureMain() {}, newWindow: () => fresh, enter(w) { ctx.win = w.win; },
    createTab(url) { assert.equal(ctx.win, recent.win); calls.push(url); ctx.win = ai.win; },
  };
  try {
    require('node:vm').runInNewContext(main.slice(main.indexOf('function externalTarget()'), main.indexOf("app.on('second-instance'")), ctx);
    ctx.openExternalTab('page');
    assert.deepEqual(calls, ['page', 'recent:top', 'recent:focus']);
    old.win.isFocused = () => true;
    assert.equal(ctx.externalTarget(), old);
    wins.delete(old);
    recent.win.isDestroyed = () => true;
    fresh.init = { restore: true, links: ['first'] };
    fresh.win.isVisible = () => false;
    ctx.openExternalTab('next');
    assert.deepEqual(fresh.init.links, ['first', 'next']);
    assert.equal(fresh.init.restore, true);
    ok('external links use one recent regular window, survive focus changes and queue during restore');
  } catch (e) { bad('external launch', e.message); }
}

// 12-14: YouTube needed a refresh to play. Its ad scripts were run at the top level of the page, several declare the
// same class, so all but the first died. Each must run in a scope of its own, in the frame that asked; and YouTube
// must keep its ad scripts (taking them off brings the ads back).
{
  const sh = read('shield.js');
  const scripted = /const SCRIPTED = (\/.*\/);/.exec(sh);
  if (scripted && eval(scripted[1]).test('youtube.com') && sh.includes("frame.executeJavaScript('{' + code + '\\n}', true)") && !sh.includes('return cosmetic(e, url, msg)')) ok('shield.js: YouTube keeps its ad scripts, each in its own scope and in its own frame');
  else bad('shield.js youtube scripts', 'ad scripts must be scoped per script and per frame, and stay on for youtube.com');
}
// 12-14: Gradient on a two-tone look drifted into colours the look does not have (a yellow on white and black, a
// second and third hue on navy and cream), and put back the colour Strength had taken out.
{
  try {
    const assert = require('node:assert/strict');
    const Roll = require(path.join(ROOT, 'ui/roll.js'));
    const ui = read('ui/ui.js');
    const src = ui.slice(ui.indexOf('function washStops('), ui.indexOf('// The colours last set by applyLook'));
    const washStops = new Function('Roll', src + '; return washStops;')(Roll);
    const dH = (a, b) => Math.abs(((Roll.lch(a).H - Roll.lch(b).H + 540) % 360) - 180);
    const grey = washStops({ a: '#ffffff', b: '#000000', c: '#000000', acc: false, s: 1 }, 1);
    assert.ok(grey.every((c) => Roll.lch(c).C < 0.004), 'white and black drifted into a colour: ' + grey);
    const navy = washStops({ a: '#1b2a4a', b: '#f3e9d2', c: '#f3e9d2', acc: false, s: 1 }, 1);
    assert.ok(navy.every((c) => dH(c, '#1b2a4a') < 12), 'two tones drifted off the ground hue: ' + navy);
    const weak = washStops({ a: '#292b2f', b: '#f3e9d2', c: '#f3e9d2', acc: false, s: 0.12 }, 1);
    assert.ok(weak.every((c) => Roll.lch(c).C < 0.03), 'Gradient put back the colour Strength took out: ' + weak);
    const three = washStops({ a: '#3a1f3d', b: '#f6e7dc', c: '#ffb37a', acc: true, s: 1 }, 1);
    assert.ok(dH(three[0], three[1]) > 30, 'a look with an accent still drifts both ways');
    ok('ui.js: Gradient keeps to the look\'s own colours and follows Strength');
  } catch (e) { bad('gradient stops', e.message); }
}
// 12-14: Chromium's own DNS resolver waited a second on a dead DNS server after every pause.
if (/app\.configureHostResolver\(\{ enableBuiltInResolver: false \}\)/.test(read('main.js'))) ok('main.js: names are resolved by Windows (no 1 s wait on a dead DNS server)');
else bad('dns', 'app.configureHostResolver({ enableBuiltInResolver: false }) is gone');

// 12-23: Google sign-in rejects Electron masquerading as plain Chrome (rrk=46) and keeps rejecting via __Host-GAPS/OTZ.
{
  const main = read('main.js');
  const tp = read('tab-preload.js');
  const hasAuthUa = /const GOOGLE_AUTH_UA = HONEST_UA\.replace\(/.test(main) && /host === GOOGLE_AUTH \? GOOGLE_AUTH_UA/.test(main);
  const hasPurge = /function clearGoogleRejectionCookies\(/.test(main) && /__Host-GAPS/.test(main) && /isGoogleRejected\(u\)[\s\S]{0,60}clearGoogleRejectionCookies/.test(main);
  const hasPlain = /const plain = [^\n]*accounts\\\.google\\\.com/.test(tp) && /!plain && window\.top === window/.test(tp);
  if (hasAuthUa && hasPurge && hasPlain) ok('main.js + tab-preload.js: Google sign-in uses native Electron UA, clean preload, and purges rrk=46 cookies');
  else bad('google sign-in', 'missing GOOGLE_AUTH_UA, clearGoogleRejectionCookies, or plain tab-preload guard');
}

console.log(`\nInvariant suite: ${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);


