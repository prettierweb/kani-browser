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
  'vault.js', 'vault-launcher.js', 'vault-clean-entry.js', 'lock-preload.js',
  'ui/ui.js', 'ui/home-bento.js', 'ui/home-widgets.js', 'ui/hub.js', 'ui/roll.js', 'ui/pairs.js', 'ui/menu-ui.js', 'ui/lock.js',
  'agent-pip-preload.js', 'ui/agent-pip.js', 'ui/stage.js',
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
  else if (/for \(const n of qd\.splice\(\d+\)\) K\.queue\.add\(n\)/.test(sl)) ok('sitelook.js later(): parts over the per-frame cap wait for the next frame');
  else bad('sitelook.js later()', 'the carry-over of parts over the cap was not found');
}

// 11. Home's date line: the language and the shape picked in Edit Home (the studio and Wild share one formatter).
{
  const W = require(path.join(ROOT, 'ui/home-widgets.js'));
  const d = new Date(2026, 11, 6, 9, 30);
  const want = new Map([
    ['en-GB|wd', 'Sunday 6 December'],
    ['hu-HU|wd', 'december 6., vasárnap'],
    ['de-DE|wd', 'Sonntag, 6. Dezember'],
    ['en-GB|dmy', '06/12/2026'],
    ['en-GB|dmyDot', '06.12.2026'],
    ['en-GB|mdy', '12/06/2026'],
    ['en-GB|ymd', '2026.12.06'],
    ['en-GB|iso', '2026-12-06'],
  ]);
  const wrong = [];
  for (const [k, v] of want) {
    const [lang, shape] = k.split('|');
    const got = W.title(d, lang, shape);
    if (got !== v) wrong.push(`${k}: ${got}`);
  }
  // every language the picker offers writes a date; an unknown one falls back instead of throwing
  for (const [lang] of W.LANGS) if (!W.title(d, lang, 'wd')) wrong.push('empty ' + lang);
  if (!W.title(d, 'not-a-language', 'wd')) wrong.push('unknown language is empty');
  if (W.parts(d, 'hu-HU').part !== 'reggel') wrong.push('Wild part of day: ' + W.parts(d, 'hu-HU').part);
  if (!wrong.length) ok(`ui/home-widgets.js: ${W.LANGS.length} languages and ${W.FORMATS.length} date shapes`);
  else bad('ui/home-widgets.js date line', wrong.slice(0, 6).join(' | '));
}

console.log(`\nInvariant suite: ${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);


