// The door Claude uses to see Kani's tabs (PLANS.md, "Claude in Kani"). Local only: it listens on 127.0.0.1, and
// every ask must carry the key written to claude-door.json in the profile, which only Sean's own user can read.
// What it can do: list the tabs, take a picture of one, read one's address and text, ring things on the page
// for Sean to press, open a page, switch tabs and scroll, and (hands.js) list what can be pressed, click, type and go
// back, with a cursor he can watch. All inside Kani's own pages, never Windows input.
// Private windows, the Mail tab and mail messages are never shown to it.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const H = require('./hands');

let hooks = null;
let server = null;

const TEXT_MAX = 60000;

const ACT_TEXT = 8000; // after an action, enough of the page to see what happened; read gives the rest

// Waits until the tab has stopped loading (or 1.8s after dom-ready, or 12s max), so heavy SPAs with slow trailing
// analytics/websockets never stall agents for 15s after the page is already rendered and interactive.
function settle(wc) {
  return new Promise((ok) => {
    let timer;
    let domTimer;
    const end = () => {
      clearTimeout(cap);
      clearTimeout(timer);
      clearTimeout(domTimer);
      wc.removeListener('did-start-loading', started);
      wc.removeListener('did-stop-loading', stopped);
      wc.removeListener('dom-ready', domReady);
      wc.removeListener('destroyed', end);
      ok();
    };
    // A click can start navigation after this call, or redirect during the render delay.
    const started = () => { clearTimeout(timer); clearTimeout(domTimer); };
    const domReady = () => {
      clearTimeout(domTimer);
      domTimer = setTimeout(end, 1800);
    };
    const stopped = () => {
      clearTimeout(timer);
      timer = setTimeout(end, 350);
    };
    const cap = setTimeout(end, 12000);
    wc.on('did-start-loading', started);
    wc.on('did-stop-loading', stopped);
    wc.on('dom-ready', domReady);
    wc.once('destroyed', end);
    if (wc.isDestroyed()) return end();
    if (!wc.isLoading()) timer = setTimeout(end, 500);
  });
}

// Runs inside the page (Kani's own world): the page's words.
// main: the page's main part when it has one; full: all of it; screen: only what is on screen now (after a scroll).
// Open shadow roots (12-01): parts of a page drawn inside one (Reddit's posts and comments, X's chat) are in no
// innerText and no walk of the document, so Claude was told such a page said next to nothing. A page that has any
// is read as it is drawn instead: into each open root, and through its slots to what the page hands in. Closed
// roots stay shut (their makers shut them, and Kani's own marks on a page live in closed ones).
function words(mode) {
  const kids = (n) => {
    if (n.shadowRoot) return n.shadowRoot.childNodes;
    if (n.tagName === 'SLOT') {
      const given = n.assignedNodes({ flatten: true });
      if (given.length) return given;
    }
    return n.childNodes;
  };
  const SKIP = /^(script|style|noscript|template|svg|head|iframe|canvas|video|audio|object)$/i;
  const deep = (root, screen) => {
    const out = [];
    const br = () => out.length && out[out.length - 1] !== '\n' && out.push('\n');
    const walk = (n, el, seen) => {
      if (n.nodeType === 3) {
        const v = n.nodeValue.replace(/\s+/g, ' ');
        const box = n.parentElement || el; // words straight inside a root sit in its host
        if (!seen || !v.trim() || !box) return;
        if (screen) {
          const r = box.getBoundingClientRect();
          if (r.bottom < 0 || r.top > innerHeight || r.width < 1) return;
        }
        out.push(v);
        return;
      }
      if (n.nodeType !== 1 || SKIP.test(n.tagName)) return;
      if (n.tagName === 'BR') return br();
      const st = getComputedStyle(n);
      if (st.display === 'none') return;
      const block = !/^(inline|contents|ruby)/.test(st.display);
      const apart = /^inline-/.test(st.display); // a button beside a button: their words do not run together
      if (block) br();
      else if (apart) out.push(' ');
      const shows = st.visibility !== 'hidden' && st.visibility !== 'collapse';
      for (const k of kids(n)) walk(k, n, shows);
      if (block) br();
      else if (apart) out.push(' ');
    };
    walk(root, root.parentElement, true);
    return out.join('').replace(/ *\n */g, '\n').replace(/ {2,}/g, ' ').trim();
  };
  let rooted = false;
  if (document.body) for (const e of document.body.querySelectorAll('*')) if (e.shadowRoot && e.shadowRoot.childNodes.length) { rooted = true; break; }
  if (mode === 'screen') {
    if (!document.body) return { text: '', part: 'screen' };
    if (rooted) return { text: deep(document.body, true), part: 'screen' };
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let last = null;
    for (let n; (n = walk.nextNode()); ) {
      const v = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!v || !n.parentElement) continue;
      const r = n.parentElement.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.width < 1) continue;
      const st = getComputedStyle(n.parentElement);
      if (st.visibility === 'hidden' || st.display === 'none') continue;
      if (n.parentElement !== last && out.length) out.push('\n');
      out.push(v + ' ');
      last = n.parentElement;
    }
    return { text: out.join('').replace(/ \n/g, '\n'), part: 'screen' };
  }
  // innerText as ever, unless the roots hold a good deal more than it shows
  const said = (el) => {
    const flat = el.innerText || '';
    if (!rooted) return flat;
    const all = deep(el, false);
    return all.length > flat.length + 200 ? all : flat;
  };
  const m = mode === 'full' ? null : document.querySelector('main, [role=main], article');
  const t = m ? said(m) : '';
  return t.length > 400 ? { text: t, part: 'main' } : { text: document.body ? said(document.body) : '', part: 'all' };
}

// The page's text, run apart from the page's own scripts so the page cannot change what Claude is told.
async function pageText(wc, mode) {
  const code = `(${words.toString()})(${JSON.stringify(mode)})`;
  return (await wc.executeJavaScriptInIsolatedWorld(1999, [{ code }]).catch(() => null)) || { text: '', part: 'all' };
}

// Runs one of hands.js's functions in the page's Kani world with these arguments.
const inPage = (wc, fn, ...args) =>
  wc
    .executeJavaScriptInIsolatedWorld(1999, [{ code: `(${H[fn].toString()})(${args.map((a) => JSON.stringify(a === undefined ? null : a)).join(',')})` }])
    .catch((e) => ({ error: String((e && e.message) || e) }));

// After an action: where the tab is now and what it says. hands: also what can be pressed on screen now, and
// whether the page wants Sean to sign in (then a bar on the page tells him Claude is waiting for him).
async function after(id, extra, mode, hands) {
  let t = hooks.tab(id);
  if (!t) return gone(id);
  await settle(t.wc);
  t = hooks.tab(id); // it may have landed somewhere off limits while it loaded
  if (!t) return gone(id);
  const [r, c, st] = await Promise.all([
    pageText(t.wc, mode || 'main'),
    hands ? inPage(t.wc, 'controls') : Promise.resolve(null),
    hands ? inPage(t.wc, 'status', false) : Promise.resolve(null),
  ]);
  const s = String((r && r.text) || '');
  const max = hands ? 3000 : ACT_TEXT;
  const out = { ...extra, id: t.id, title: t.wc.getTitle() || t.title, url: t.wc.getURL() || t.url, text: s.slice(0, max), cut: s.length > max, part: r && r.part, mine: t.claude };
  if (hands) {
    if (c && c.items) {
      out.controls = { ...c, items: c.items.filter((x) => !x.where), all: c.items.length };
      out._all = c.items; // for lean(): never leaves the door
      out._text = s;
    }
    if (st && st.signIn) {
      out.signIn = true;
      inPage(t.wc, 'bar', 'is waiting: **sign in here yourself**, then tell Claude to carry on.', [['ok', 'OK']], hooks.look());
    }
  }
  return out;
}

// Only what changed (12-18, the idea is Ardia's change reports): after a click, a typed field, a choice, a key, a
// hover, a wait, a filled form, an upload or a scroll, an agent used to get the whole screen again, words and every
// numbered thing, most of it what it had just read. The door now remembers, for each agent and tab, which numbers and
// which lines of words it has been shown, and answers those actions with what is new, what changed (and what it was)
// and what is gone. Numbers it is not told about keep their meaning. The whole screen is still the answer when the
// door can not be sure: a first look, another document, a page with more than 300 things, a page that redrew most of
// itself, or full: true on the ask. open, switch, back and controls always answer whole, and add to what the agent
// has been shown.
const LEAN = ['click', 'type', 'select', 'press_key', 'hover', 'wait_for', 'fill_form', 'upload', 'scroll', 'drag'];
const LEAN_TEXT = 1500;
const SCROLL_TEXT = 3000;
const views = new Map(); // "who:tab" -> { doc, url, sig: Map(n -> { s, name, was }), said: Set(lines) }
const sigOf = (x) => [x.kind, x.name, x.value, x.checked, x.open, x.required, x.disabled, (x.options || []).join('|')].join('\u0001');
const wasOf = (x) => ({ name: x.name, value: x.value, checked: x.checked, open: x.open, disabled: x.disabled });
const linesOf = (s) => String(s || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
function lean(ask, r) {
  if (!r || typeof r !== 'object') return r;
  const all = r._all || (ask.do === 'controls' && r.controls && r.controls.items);
  const text = r._text;
  delete r._all;
  delete r._text;
  if (r.error || !all || !r.controls) return r;
  const who = Number(ask.pid) > 0 ? String(Number(ask.pid)) : String(ask.client || 'agent').slice(0, 40);
  const key = who + ':' + r.id;
  const doc = r.controls.doc || '';
  let v = views.get(key);
  const sure = v && doc && v.doc === doc && !r.controls.more;
  const here = new Map(all.map((x) => [x.n, x]));
  const now = linesOf(text);
  if (sure && LEAN.includes(ask.do) && ask.full !== true) {
    const isScroll = ask.do === 'scroll';
    const textCap = isScroll ? SCROLL_TEXT : LEAN_TEXT;
    const added = r.controls.items.filter((x) => !v.sig.has(x.n));
    const changed = all.filter((x) => v.sig.has(x.n) && v.sig.get(x.n).s !== sigOf(x)).map((x) => ({ ...x, was: v.sig.get(x.n).was }));
    const removed = [...v.sig].filter(([n]) => !here.has(n)).map(([n, o]) => ({ n, name: o.was.name }));
    const fresh = now.filter((l) => !v.said.has(l));
    const moved = added.length + changed.length + removed.length;
    // a page that redrew most of itself reads better whole than as a list of changes; scrolling naturally reveals
    // a new slice of controls so only fall back when a huge wall of new controls or text lands at once
    const tooMuch = isScroll
      ? added.length > 80 || changed.length + removed.length > 20 || fresh.join('\n').length > textCap * 2
      : (moved > 12 && moved > v.sig.size * 0.4) || fresh.join('\n').length > textCap * 2;
    if (!tooMuch) {
      for (const x of [...added, ...changed]) v.sig.set(x.n, { s: sigOf(x), was: wasOf(x) });
      for (const x of removed) v.sig.delete(x.n);
      const t = fresh.join('\n');
      const shownText = t.slice(0, textCap);
      if (v.said.size > 4000) v.said.clear();
      for (const l of linesOf(shownText)) v.said.add(l);
      const from = v.url !== r.url ? v.url : '';
      v.url = r.url;
      views.delete(key);
      views.set(key, v);
      if (views.size > 120) views.delete(views.keys().next().value);
      r.changes = { added, changed, removed, same: v.sig.size - added.length - changed.length, from };
      r.text = shownText;
      r.cut = t.length > textCap;
      delete r.controls;
      return r;
    }
  }
  // whole answer: what it lists is now what this agent has been shown (kept across answers on the same document)
  if (!sure) v = { doc, url: r.url, sig: new Map(), said: new Set() };
  for (const [n] of v.sig) if (!here.has(n)) v.sig.delete(n);
  for (const x of r.controls.items) v.sig.set(x.n, { s: sigOf(x), was: wasOf(x) });
  if (v.said.size > 4000) v.said.clear();
  for (const l of linesOf(String(r.text || ''))) v.said.add(l);
  v.url = r.url;
  views.delete(key);
  views.set(key, v);
  if (views.size > 120) views.delete(views.keys().next().value);
  return r;
}

// A tab Claude may not see: on a site Sean keeps off limits (money, passwords, his records), or private or Mail.
function gone(id) {
  const off = hooks.offTab(id);
  return off ? { error: `Tab ${id || ''} is on ${off}, which Sean keeps off limits to Claude. Ask him to do this part himself (he can allow the site in the Claude panel).`, off } : { error: 'No such tab, or it is one Claude may not see (private, Mail).' };
}

// The check-in (Sean, 11-26): after 40 steps or 10 minutes of work since he last wrote to Claude or said yes on a
// page, Claude's next step waits for his Keep going. Five quiet minutes start a new count.
const CHECK_STEPS = 40;
const CHECK_MS = 10 * 60000;
let work = { n: 0, since: 0, last: 0 };
function checked() {
  work = { n: 0, since: 0, last: 0 };
}

// One task's own controls (Tasks and Hub in the AI Dashboard, 11-30). A task Kani gives has a group key, its tabs carry
// it, and every ask that names one of those tabs (or opens with the key) is that task's. Paused: its next browser step
// waits here until Resume (the model sits in its tool call, so nothing is spent); after HOLD_MS it is told to stop where
// it is and wait for him. Stopped: every step is turned away. A word from Sean while it works (steer) rides back with
// its next step's answer, so it reads it mid-flight instead of after the whole turn.
const HOLD_MS = 170000; // under kani-mcp's 200 s
const STOPPED = 'Sean stopped this task from Kani. Stop now: use no more tools, and tell him in a line or two where you got to.';
const PAUSED_LONG = 'Sean paused this task in Kani and has not resumed it yet. Stop here and tell him in a line where you got to. He will tell you when to carry on.';
const agents = new Map(); // group key -> { key, paused, stopped, expired, notes: [{ id, text }], held: Set }
let noteN = 0;
function agentOf(key, make) {
  key = String(key || '').toLowerCase().slice(0, 24);
  if (!/^[a-z0-9-]{2,24}$/.test(key)) return null;
  let a = agents.get(key);
  if (!a && make) agents.set(key, (a = { key, paused: false, stopped: false, expired: false, notes: [], held: new Set() }));
  return a || null;
}
// the task an ask belongs to: the group it opens with, or the group of the tab it names
function groupOf(ask) {
  if (ask.do === 'open') return ask.group ? String(ask.group).toLowerCase().slice(0, 24) : '';
  const t = hooks.tab(ask.tab);
  return (t && t.task) || '';
}
// '' when Sean resumed it, or the words that tell the model why its step did not happen
function hold(a) {
  return new Promise((ok) => {
    const h = { ok };
    h.t = setTimeout(() => {
      a.held.delete(h);
      a.expired = true;
      if (hooks && hooks.changed) hooks.changed();
      ok(PAUSED_LONG);
    }, HOLD_MS);
    a.held.add(h);
    if (hooks && hooks.changed) hooks.changed();
  });
}
const letGo = (a, why) => {
  for (const h of a.held) clearTimeout(h.t), h.ok(why);
  a.held.clear();
};
function pause(key) {
  const a = agentOf(key, true);
  if (!a || a.stopped) return false;
  a.paused = true;
  return true;
}
// expired: it waited so long that it was told to stop and wait, so it needs a line in its chat to go on
function resume(key) {
  const a = agentOf(key);
  if (!a) return { expired: false };
  const expired = a.expired;
  a.paused = a.expired = false;
  letGo(a, '');
  return { expired };
}
function stop(key) {
  const a = agentOf(key, true);
  if (!a) return false;
  Object.assign(a, { stopped: true, paused: false, expired: false });
  a.notes.length = 0;
  letGo(a, STOPPED);
  return true;
}
// Sean wrote to a stopped task again: it may work again
function go(key) {
  const a = agentOf(key);
  if (a) Object.assign(a, { stopped: false, paused: false, expired: false }), letGo(a, '');
}
function steer(key, text) {
  const a = agentOf(key, true);
  if (!a) return 0;
  a.notes.push({ id: ++noteN, text: String(text || '').slice(0, 4000) });
  return noteN;
}
// a word that has not been read yet, taken back out (to send it into the chat instead); null when it was read
function unsent(key, id) {
  const a = agentOf(key);
  const i = a ? a.notes.findIndex((n) => n.id === id) : -1;
  return i < 0 ? null : a.notes.splice(i, 1)[0];
}
const agentState = (key) => {
  const a = agentOf(key);
  return a ? { paused: a.paused, stopped: a.stopped, expired: a.expired, held: a.held.size } : {};
};
// what Sean wrote while it worked goes back with this answer
function told(a, r) {
  if (!a || a.stopped || !a.notes.length) return r;
  const notes = a.notes.splice(0);
  checked();
  if (hooks.told) hooks.told(a.key, notes.map((n) => n.id));
  return { ...r, sean: notes.map((n) => n.text) };
}

// What Claude is doing in a tab right now, for the live view (main.js agentPip): { tabId, state, label, x, y, rect,
// vw, vh, ts }. state: looking | clicking | typing | thinking, and idle when it has been quiet a while. x, y and rect
// ({ x, y, w, h }) are in the page's own pixels, vw and vh the page's size in them, so a viewer can lay them over a
// picture of the tab at any size. A beat after an ask is answered the tab goes to thinking, until the next ask.
const NOW = {
  look: ['looking', 'Looking at the page'], read: ['looking', 'Reading the page'], controls: ['looking', 'Reading what can be pressed'], images: ['looking', 'Listing the pictures'],
  scroll: ['looking', 'Scrolling'], back: ['looking', 'Going back'], switch: ['looking', 'Switching to this tab'], point: ['looking', 'Finding what to point at'],
  click: ['clicking', 'Finding what to press'], type: ['typing', 'Finding the field'], save_image: ['looking', 'Saving a picture'],
};
const THINK_MS = 600;
const IDLE_MS = 30000;
const resting = new Map(); // tab id -> the timer that turns it to thinking, then idle
function act(tabId, state, label, at) {
  tabId = Number(tabId) || 0;
  clearTimeout(resting.get(tabId));
  resting.delete(tabId);
  if (!hooks || !hooks.act) return;
  const num = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
  const r = at && at.rect;
  hooks.act({
    tabId, state, label: String(label || '').slice(0, 140), x: at ? num(at.x) : null, y: at ? num(at.y) : null,
    rect: r && r.w > 0 && r.h > 0 ? { x: num(r.x), y: num(r.y), w: num(r.w), h: num(r.h) } : null,
    vw: at ? num(at.vw) : null, vh: at ? num(at.vh) : null, ts: Date.now(),
  });
}
function rest(tabId) {
  tabId = Number(tabId) || 0;
  if (!tabId) return;
  clearTimeout(resting.get(tabId));
  resting.set(tabId, setTimeout(() => {
    act(tabId, 'thinking', 'Thinking');
    resting.set(tabId, setTimeout(() => act(tabId, 'idle', 'Idle'), IDLE_MS));
  }, THINK_MS));
}

// What Claude typed into each tab, for the Allow bar when a page sends without a form of its own.
const typed = new Map();

// Where the cursor last was in each tab, so on a new page it starts from there, not the middle.
const cursors = new Map();

// Every ask but the tab list shows in the Claude panel's "Your browser" strip: while it runs, then what came of it.
const VERB = { look: 'Looked at', read: 'Read', point: 'Pointed on', open: 'Opened', switch: 'Switched to', scroll: 'Scrolled', controls: 'Read the buttons on', click: 'Clicked', type: 'Typed', back: 'Went back on', images: 'Listed the pictures on', save_image: 'Saved a picture from', close: 'Closed' };
VERB.hover = 'Hovered over';
VERB.downloads = 'Checked downloads for';
Object.assign(VERB, { wait_for: 'Waited for', press_key: 'Pressed a key on', fill_form: 'Filled fields on', select: 'Selected on', upload: 'Attached to', review: 'Reviewed', console: 'Checked errors on', navigate: 'Navigated', reload: 'Reloaded', forward: 'Went forward on', drag: 'Dragged on' });
const HANDS = ['open', 'switch', 'scroll', 'hover', 'click', 'type', 'back', 'forward', 'navigate', 'reload', 'drag', 'save_image', 'close', 'press_key', 'fill_form', 'select', 'upload'];
// Who is at the door, for Hub's "Connect any AI (MCP)" card. An AI app's kani-mcp.js says hello when the app
// connects, and with every ask names the app and its own process: the app counts as connected while that process
// lives. (A copy of the script from before 12-01 says neither: then last, the time of the last ask, is all there is.)
const callers = new Map(); // process id -> the AI app's name
let lastAsk = 0;
function door() {
  for (const pid of [...callers.keys()]) {
    try {
      process.kill(pid, 0); // asks only whether it is there
    } catch (e) {
      if (!e || e.code !== 'EPERM') callers.delete(pid);
    }
  }
  return { open: !!(server && server.listening), clients: [...new Set(callers.values())], last: lastAsk };
}
const AGENT_COLORS = ['#d8f24a', '#38bdf8', '#ff6a3d', '#c084fc', '#facc15', '#34d399'];
const agentColors = new Map();
function friendlyAgentName(client, custom) {
  const c = String(custom || '').trim().replace(/[<>]/g, '').slice(0, 20);
  if (c) return c;
  const raw = String(client || '').trim();
  if (!raw || /^(mcp|node|kani)$/i.test(raw)) return 'Agent';
  if (/antigravity|gemini/i.test(raw)) return 'Neon';
  if (/claude/i.test(raw)) return 'Claude';
  if (/codex|openai/i.test(raw)) return 'Codex';
  if (/cursor/i.test(raw)) return 'Cursor';
  if (/windsurf/i.test(raw)) return 'Windsurf';
  if (/^t3/i.test(raw)) return 'T3';
  return raw.replace(/[-_]?client$/i, '').slice(0, 18) || 'Agent';
}
function agentIdentity(pid, client, custom) {
  const key = pid > 0 ? String(pid) : String(client || 'agent');
  let info = agentColors.get(key);
  if (!info) {
    const idx = agentColors.size;
    const color = AGENT_COLORS[idx % AGENT_COLORS.length];
    const base = friendlyAgentName(client, custom);
    const same = [...agentColors.values()].filter((x) => x.base === base).length;
    const label = same ? `${base} ${same + 1}` : base;
    info = { color, idx: idx + 1, base, label };
    agentColors.set(key, info);
  } else if (custom) {
    const next = friendlyAgentName(client, custom);
    if (next && next !== info.label) info.label = next;
  }
  return info;
}
const agentLastTab = new Map();
const pendingSteps = new Set();
function cancelPending() {
  for (const step of pendingSteps) step.abort();
}
function checkStep(ask) {
  if (ask.signal?.aborted === true) throw new Error('Stopped by user');
}
async function answer(ask) {
  const pid = Number(ask && ask.pid);
  const ag = agentIdentity(pid, ask && ask.client, ask && ask.agent);
  // Scope each agent to its own last-used tab when `tab` is omitted so 2+ agents never fight over active focus.
  if (ask && !ask.tab && ask.do !== 'open' && ask.do !== 'tabs' && pid > 0 && agentLastTab.has(pid)) {
    const owned = agentLastTab.get(pid);
    if (hooks.tab(owned)) ask = { ...ask, tab: owned };
  }
  if (ask && ask.tab && pid > 0) agentLastTab.set(pid, Number(ask.tab));
  if (Number.isInteger(pid) && pid > 0 && (callers.has(pid) || callers.size < 50)) callers.set(pid, String(ask.client || '').slice(0, 40));
  if (ask.do === 'hello') return { ok: true };
  lastAsk = Date.now();
  if (!VERB[ask.do]) return lean(ask, await answer_(ask));
  const key = groupOf(ask);
  const a = agentOf(key);
  if (a && a.stopped) return { error: STOPPED };
  if (a && a.paused) {
    const why = await hold(a);
    if (why) return { error: why };
  }
  if (HANDS.includes(ask.do) && !hooks.handsOn()) return { error: 'Sean has turned off Claude using his browser (Claude panel, Your browser). Ask him, or read and point instead.' };
  if (ask.do === 'open' || ask.do === 'navigate') {
    const off = hooks.offUrl(ask.url);
    if (off) {
      hooks.did({ n: ++asks, verb: 'Kept away from', live: false, title: off, off, error: 'off limits' });
      return { error: `${off} is off limits to Claude (money, passwords or records). Ask Sean to do this part himself; he can allow the site in the Claude panel.`, off };
    }
  }
  if (!hooks.tab(ask.do === 'open' ? null : ask.tab) && ask.do !== 'open' && ask.do !== 'tabs') {
    const r = gone(ask.tab);
    if (r.off) hooks.did({ n: ++asks, verb: 'Kept away from', live: false, title: r.off, off: r.off, error: 'off limits' });
    return r;
  }
  const autoApprove = !!(hooks.autoApprove && hooks.autoApprove());
  if (HANDS.includes(ask.do) && !autoApprove) {
    const now = Date.now();
    if (now - work.last > 5 * 60000) work = { n: 0, since: now, last: now };
    work.n++;
    work.last = now;
    if (work.n > CHECK_STEPS || now - work.since > CHECK_MS) {
      const t = hooks.tab(ask.do === 'open' ? null : ask.tab);
      const mins = Math.max(1, Math.round((now - work.since) / 60000));
      const msg = `${ag.label} has done ${work.n - 1} things in ${mins} min since you last checked. **Keep going?**`;
      const r = await ask_(t, msg, null, ['Keep going', 'Stop']);
      if (r !== 'yes') {
        if (r === 'no' && !(a && a.stopped)) hooks.halt(); // this task's own Stop answers the bar no too: only it stops
        return { error: r === 'no' ? 'Sean stopped you at the check-in. Stop and tell him where you got to.' : 'Check-in: Sean has not said to keep going. Stop and tell him where you got to; carry on when he says.' };
      }
      checked();
      work = { n: 1, since: Date.now(), last: Date.now() };
    }
  }
  const t0 = hooks.tab(ask.do === 'open' ? null : ask.tab);
  const n = ++asks;
  const activity = { n, verb: VERB[ask.do], group: key, color: ag.color, agentLabel: ag.label, pid };
  const opening = ask.do === 'open';
  const target = opening ? null : t0 && t0.id;
  const title = opening ? String(ask.url || '') : t0 ? t0.title : '';
  hooks.did({ ...activity, live: true, id: target, title });
  if (t0 && NOW[ask.do]) act(t0.id, NOW[ask.do][0], ask.do === 'scroll' && ask.direction ? 'Scrolling ' + (/^(top|bottom)$/.test(ask.direction) ? 'to the ' : '') + String(ask.direction).slice(0, 8) : NOW[ask.do][1]);
  let r;
  const step = new AbortController();
  pendingSteps.add(step);
  try {
    const stopped = new Promise(resolve => step.signal.addEventListener('abort', () => resolve({ error: 'Stopped by user' }), { once: true }));
    const running = answer_({ ...ask, signal: step.signal }, id => {
      if (!step.signal.aborted) hooks.did({ ...activity, live: true, id, title });
    });
    r = await Promise.race([running, stopped]);
    if (step.signal.aborted) return r;
  } catch (err) {
    hooks.did({ ...activity, live: false, id: target, title, error: 'Action interrupted' });
    throw err;
  } finally {
    pendingSteps.delete(step);
  }
  if (!r.closed) rest(r.id || (t0 && ask.do !== 'open' && t0.id));
  const how = r.error ? '' : ask.do === 'scroll' ? (r.scrolled >= 100 ? 'to the bottom' : r.scrolled <= 0 ? 'to the top' : r.scrolled + '% down') : r.did || '';
  hooks.did({ ...activity, live: false, id: r.id || target, title: r.title || title, url: r.url || '', how, error: r.error || '', dir: r.dir || '' });
  return told(a, lean(ask, r));
}
let asks = 0;

async function answer_(ask, opened) {
  checkStep(ask);
  if (ask.do === 'tabs') return { tabs: hooks.tabs() };
  if (ask.do === 'open') {
    const inNew = ask.newTab !== false && ask.new_tab !== false;
    const id = await hooks.open(ask.url, inNew, ask.group ? String(ask.group) : '', ask.client || '', Number(ask.pid) || 0);
    checkStep(ask);
    if (!id) return { error: 'Could not open that (cancelled or only web pages and files).' };
    opened?.(id);
    if (Number(ask.pid) > 0) agentLastTab.set(Number(ask.pid), id);
    hooks.seen(id);
    act(id, 'looking', 'Opening ' + String(ask.url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/^file:.*\//, '').slice(0, 80));
    return after(id, {}, 'main', inNew);
  }
  if (ask.do === 'switch') {
    if (!hooks.switchTo(ask.tab)) return gone(ask.tab);
    hooks.seen(Number(ask.tab));
    return after(Number(ask.tab));
  }
  if (ask.do === 'close') {
    const t = ask.tab ? hooks.tab(ask.tab) : null;
    if (!t) return gone(ask.tab);
    if (!t.claude) return { error: `Tab ${t.id} is one of Sean's own tabs. Claude closes only tabs it opened.` };
    const title = t.title;
    return hooks.close(t.id) ? { id: t.id, title, did: '"' + String(title).slice(0, 40) + '"', closed: true } : { error: 'Could not close that tab.' };
  }
  const t = hooks.tab(ask.tab);
  if (!t) return gone(ask.tab);
  const wc = t.wc;
  hooks.seen(t.id);
  if (hooks.wake) await hooks.wake(t.id);
  if (ask.do === 'look') {
    // On screen: as Sean sees it. In background: drawn by DevTools with a fresh paint flush.
    if (hooks.lazy(t.id)) return { error: 'That tab is asleep (not loaded). Switch to it or open the page again.' };
    let png;
    const autoApprove = !!(hooks.autoApprove && hooks.autoApprove());
    if (t.visible) {
      let img = await wc.capturePage();
      if (img.getSize().width > 1600) img = img.resize({ width: 1600 });
      png = img.toPNG();
    } else if (t.claude || autoApprove) png = await behind(wc);
    else return { error: "That tab is not on screen and is one of Sean's own. Ask him to show it, or read it instead." };
    if (!png || !png.length) return { error: 'Could not draw that tab.' };
    let saved = '';
    if (ask.save) {
      const r = await keep(ask.save, 'tab ' + t.id, png, 'png');
      if (r.error) return r;
      saved = r.file;
    }
    return { title: t.title, url: t.url, png: png.toString('base64'), saved, did: saved ? 'saved ' + path.basename(saved) : '' };
  }
  if (ask.do === 'navigate') {
    const autoApprove = !!(hooks.autoApprove && hooks.autoApprove());
    if (!t.claude && (t.aiWin || autoApprove)) hooks.adopt(t.id);
    if (!hooks.navigate) return { error: 'Navigate is not wired in this Kani build.' };
    const ok = await hooks.navigate(t.id, String(ask.url || ''));
    if (!ok) return { error: 'Could not navigate to that address (only http, https, or file URLs).' };
    return after(t.id, { did: 'Navigated to ' + String(ask.url || '').slice(0, 60) }, 'main', true);
  }
  if (ask.do === 'reload') {
    if (ask.hard) wc.reloadIgnoringCache();
    else wc.reload();
    await wait(350);
    return after(t.id, { did: ask.hard ? 'Hard-reloaded' : 'Reloaded' }, 'main', true);
  }
  if (ask.do === 'forward') {
    const nav = wc.navigationHistory;
    if (!nav.canGoForward()) return { error: 'This tab has nothing to go forward to.' };
    nav.goForward();
    await wait(300);
    return after(t.id, { did: 'Went forward' }, 'screen', true);
  }
  if (ask.do === 'images') {
    const r = await inPage(wc, 'images');
    if (!r || !r.items) return { error: 'Could not read the pictures on the page.' };
    return { id: t.id, title: t.title, url: t.url, images: r };
  }
  if (ask.do === 'save_image') {
    // the numbers images gave (kept in the page until it changes); a page not listed yet is listed now
    let list = await wc.executeJavaScriptInIsolatedWorld(1999, [{ code: 'window.__kaniImgInfo || null' }]).catch(() => null);
    if (!list) list = await inPage(wc, 'images');
    if (!list || !list.items || !list.items.length) return { error: 'There are no pictures on this page to save.' };
    const pick = String(ask.n || '').toLowerCase() === 'largest' ? list.items.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a)) : list.items[Math.round(Number(ask.n)) - 1];
    if (!pick) return { error: `There is no picture ${ask.n}. images lists them.` };
    const src = await wc.executeJavaScriptInIsolatedWorld(1999, [{ code: `(window.__kaniImgs || [])[${pick.n - 1}] || ''` }]).catch(() => '');
    if (!src) return { error: 'That picture is gone from the page. Call images again.' };
    const got = await picture(wc, src);
    if (got.error) return got;
    const r = await keep(ask.folder, ask.name || pick.alt || nameIn(src), got.buf, got.ext);
    if (r.error) return r;
    // the saved file's own size (a srcset's largest is bigger than what the page showed)
    let size = null;
    try {
      size = require('electron').nativeImage.createFromBuffer(got.buf).getSize();
    } catch {}
    const w = size && size.width ? size.width : pick.w;
    const h = size && size.width ? size.height : pick.h;
    return { id: t.id, title: t.title, file: r.file, bytes: got.buf.length, alt: pick.alt, w, h, did: path.basename(r.file) };
  }
  if (ask.do === 'read') {
    // The page's main part when it has one (cheaper: no menus, footers, sidebars), the whole page when asked.
    const r = await pageText(wc, ask.full ? 'full' : 'main');
    const s = String(r.text || '');
    return { title: t.title, url: t.url, text: s.slice(0, TEXT_MAX), cut: s.length > TEXT_MAX, part: r.part };
  }
  if (ask.do === 'scroll') {
    // Scrolls the page (or a targeted control's scroll container) up/down/left/right/top/bottom/into_view.
    const dir = ['up', 'down', 'top', 'bottom', 'left', 'right', 'into_view'].includes(ask.direction) ? ask.direction : 'down';
    const amount = Math.max(0.1, Math.min(20, Number(ask.amount) || 1));
    const targetN = Math.round(Number(ask.n));
    let r;
    if (targetN > 0) {
      r = await inPage(wc, 'poke', targetN, 'scrollControl', JSON.stringify({ dir, amount }));
      if (!r || r.error) return { error: (r && r.error) || `Control #${targetN} not found to scroll.` };
    } else {
      const code = `(() => {
        const horiz = ${JSON.stringify(dir === 'left' || dir === 'right')};
        const big = (e) => horiz
          ? e.scrollWidth - e.clientWidth > 40 && /auto|scroll/.test(getComputedStyle(e).overflowX)
          : e.scrollHeight - e.clientHeight > 40 && /auto|scroll/.test(getComputedStyle(e).overflowY);
        let box = document.scrollingElement || document.documentElement;
        if (horiz ? box.scrollWidth - innerWidth < 40 : box.scrollHeight - innerHeight < 40) {
          const all = [...document.querySelectorAll('body *')].filter(big).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
          if (all[0]) box = all[0];
        }
        const d = ${JSON.stringify(dir)};
        if (horiz) {
          const w = box === document.scrollingElement ? innerWidth : box.clientWidth;
          box.scrollTo({ left: box.scrollLeft + (d === 'left' ? -1 : 1) * w * 0.5 * ${amount}, behavior: 'instant' });
          const max = box.scrollWidth - w;
          return { at: max > 0 ? Math.round((box.scrollLeft / max) * 100) : 100 };
        }
        const h = box === document.scrollingElement ? innerHeight : box.clientHeight;
        const to = d === 'top' ? 0 : d === 'bottom' ? box.scrollHeight : box.scrollTop + (d === 'up' ? -1 : 1) * h * 0.45 * ${amount};
        box.scrollTo({ top: to, behavior: 'instant' });
        const max = box.scrollHeight - h;
        return { at: max > 0 ? Math.round((box.scrollTop / max) * 100) : 100 };
      })()`;
      r = (await wc.executeJavaScriptInIsolatedWorld(1999, [{ code }]).catch(() => null)) || { at: 0 };
    }
    await new Promise((ok) => setTimeout(ok, 300)); // pages that load more as you scroll
    return after(t.id, { scrolled: r.at }, 'screen', true);
  }
  if (ask.do === 'review') {
    const c = await inPage(wc, 'controls');
    if (!c || !c.items) return { error: 'Could not read the form fields on this page.' };
    const isField = (x) => /field|choice|checkbox|radio|switch|combobox|textbox|searchbox/i.test(x.kind || '');
    const fields = c.items.filter((x) => isField(x) && x.kind !== 'password field');
    const uploads = fields.filter((x) => x.kind === 'file field');
    const rest = fields.filter((x) => x.kind !== 'file field');
    const isFilled = (x) => (x.checked !== undefined ? !!x.checked : String(x.value || '').trim().length > 0);
    const isReq = (x) => !!x.required || /\*\s*$/.test(x.name || '') || /\*\s*$/.test(x.group || '');
    const reqGroups = new Map();
    for (const x of rest) {
      if ((x.kind === 'checkbox' || x.kind === 'radio') && x.group && isReq(x)) {
        const g = reqGroups.get(x.group) || { first: x, checked: false };
        if (x.checked) g.checked = true;
        reqGroups.set(x.group, g);
      }
    }
    const groupedNames = new Set(reqGroups.keys());
    const missingRequired = [
      ...rest.filter((x) => !groupedNames.has(x.group) && isReq(x) && !isFilled(x)),
      ...uploads.filter((x) => isReq(x) && !isFilled(x)),
      ...[...reqGroups.entries()].filter(([, g]) => !g.checked).map(([name, g]) => ({ n: g.first.n, kind: g.first.kind + ' group', name, where: g.first.where })),
    ];
    const filled = rest.filter((x) => isFilled(x));
    const emptyOptional = rest.filter((x) => !groupedNames.has(x.group) && !isReq(x) && !isFilled(x));
    return { id: t.id, title: t.title, url: t.url, review: { total: fields.length, missingRequired, filled, emptyOptional, uploads } };
  }
  if (ask.do === 'console') {
    const errs = hooks.errs ? hooks.errs(t.id) : [];
    return { id: t.id, title: t.title, url: t.url, errs };
  }
  if (ask.do === 'press_key') {
    const key = String(ask.key || '').trim();
    if (!key) return { error: 'Say which key to press (e.g. Escape, Tab, Enter, ArrowDown).' };
    const autoApprove = !!(hooks.autoApprove && hooks.autoApprove());
    if (!t.claude && (t.aiWin || autoApprove)) hooks.adopt(t.id);
    const targetN = Math.round(Number(ask.n));
    if (targetN > 0) await inPage(wc, 'poke', targetN, 'focus', '', false);
    const mods = Array.isArray(ask.modifiers) ? ask.modifiers.map((m) => String(m).toLowerCase()) : [];
    const evBase = { keyCode: key, ...(mods.length ? { modifiers: mods } : {}) };
    wc.sendInputEvent({ type: 'keyDown', ...evBase });
    if (key.length === 1 && !mods.includes('control') && !mods.includes('meta') && !mods.includes('alt')) {
      wc.sendInputEvent({ type: 'char', ...evBase });
    }
    wc.sendInputEvent({ type: 'keyUp', ...evBase });
    await wait(180);
    return after(t.id, { did: `Pressed ${mods.length ? mods.join('+') + '+' : ''}${key}` }, 'screen', true);
  }
  if (ask.do === 'wait_for') {
    const want = String(ask.text || '').trim().toLowerCase();
    const wantUrl = String(ask.url || '').trim().toLowerCase();
    const targetN = Math.round(Number(ask.n));
    const wantEnabled = !!ask.enabled;
    const goneFlag = !!ask.gone;
    const timeoutMs = Math.max(200, Math.min(30000, Number(ask.timeoutMs) || 5000));
    if (!want && !wantUrl && !(targetN > 0)) {
      await wait(Math.min(timeoutMs, 10000));
      return after(t.id, { waited: true }, 'screen', true);
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      checkStep(ask);
      let ok = true;
      if (wantUrl) {
        const curUrl = String(wc.getURL() || '').toLowerCase();
        const hit = curUrl.includes(wantUrl);
        if (goneFlag ? hit : !hit) ok = false;
      }
      if (ok && want) {
        const body = await wc.executeJavaScriptInIsolatedWorld(1999, [{ code: '(document.body && document.body.innerText || "").toLowerCase()' }]).catch(() => null);
        if (body === null) ok = false;
        else {
          const has = String(body).includes(want);
          if (goneFlag ? has : !has) ok = false;
        }
      }
      if (ok && targetN > 0) {
        const L = await inPage(wc, 'locate', targetN);
        if (goneFlag) {
          if (L && !L.error) ok = false;
        } else {
          if (!L || L.error || (wantEnabled && L.disabled)) ok = false;
        }
      }
      if (ok) return after(t.id, { waited: true, matched: ask.text || ask.url || `#${targetN}` }, 'screen', true);
      await wait(200);
    }
    return { error: `Timed out after ${timeoutMs}ms waiting for ${ask.text ? `"${ask.text}"` : ask.url ? `URL "${ask.url}"` : `control #${targetN}`}.` };
  }
  if (ask.do === 'drag') {
    const fromN = Math.round(Number(ask.from));
    const toN = Math.round(Number(ask.to));
    if (!(fromN > 0) || !(toN > 0)) return { error: 'Pass control numbers from and to (from controls).' };
    const autoApprove = !!(hooks.autoApprove && hooks.autoApprove());
    if (!t.claude && (t.aiWin || autoApprove)) hooks.adopt(t.id);
    const r = await inPage(wc, 'poke', fromN, 'drag', String(toN));
    if (!r || r.error) return { error: (r && r.error) || 'Could not drag between those controls.' };
    if (hooks.markEdited) hooks.markEdited(t.id);
    await wait(300);
    return after(t.id, { did: `Dragged #${fromN} to #${toN}` }, 'screen', true);
  }
  if (ask.do === 'fill_form') {
    const fields = Array.isArray(ask.fields) ? ask.fields.slice(0, 100) : [];
    if (!fields.length) return { error: 'Pass fields: [{ n, text|option|path|checked, mode?: "type"|"select"|"click"|"check"|"upload" }]' };
    const startUrl = wc.getURL();
    const results = [];
    for (const f of fields) {
      checkStep(ask);
      if (wc.getURL() !== startUrl) {
        results.push({ n: f.n, mode: f.mode || 'skipped', ok: false, error: 'Page navigated mid-batch; call controls on new page.' });
        break;
      }
      const wantCheck = typeof f.checked === 'boolean' || f.mode === 'check';
      if (wantCheck) {
        const want = f.checked !== false;
        const L = await inPage(wc, 'locate', Math.round(Number(f.n)));
        if (!L || L.error) {
          results.push({ n: f.n, mode: 'check', ok: false, error: (L && L.error) || 'Control not found' });
          continue;
        }
        if (Boolean(L.checked) === want) {
          results.push({ n: f.n, mode: 'check', ok: true, did: `Already ${want ? 'checked' : 'unchecked'}` });
          continue;
        }
        const r = await answer_({ ...ask, do: 'click', n: f.n, label: f.label });
        if (r.error) {
          results.push({ n: f.n, mode: 'check', ok: false, error: r.error });
        } else {
          const afterCheck = await inPage(wc, 'locate', Math.round(Number(f.n)));
          if (afterCheck && !afterCheck.error && afterCheck.toggleable && Boolean(afterCheck.checked) !== want) {
            results.push({ n: f.n, mode: 'check', ok: false, error: `Clicked "${L.label}" but state remained ${afterCheck.checked ? 'checked' : 'unchecked'}.` });
          } else {
            results.push({ n: f.n, mode: 'check', ok: true, did: r.did || (want ? 'Checked' : 'Unchecked') });
          }
        }
        continue;
      }
      let mode = f.mode || (f.option !== undefined ? 'select' : (f.path !== undefined || f.paths !== undefined) ? 'upload' : f.text !== undefined ? 'type' : 'click');
      let optVal = f.option;
      // If an agent passes { n, text: "No" } on a React-Select / ARIA combobox, auto-route to select so the option is actually committed.
      if (!f.mode && mode === 'type' && f.text !== undefined) {
        const Lf = await inPage(wc, 'locate', Math.round(Number(f.n))).catch(() => null);
        if (Lf && Lf.combobox) {
          mode = 'select';
          optVal = f.text;
        }
      }
      const sub = { ...ask, do: mode, n: f.n, text: f.text, option: optVal, path: f.path, paths: f.paths, append: f.append, label: f.label, overwrite: f.overwrite, clear: f.clear, enter: false };
      const r = await answer_(sub);
      if (r.error) results.push({ n: f.n, mode, ok: false, error: r.error });
      else results.push({ n: f.n, mode, ok: true, did: r.did || '', verify: r.verify || '' });
    }
    return after(t.id, { batch: results }, 'screen', true);
  }
  if (ask.do === 'controls') {
    const c = await inPage(wc, 'controls');
    if (!c || !c.items) return { error: 'Could not read what is on the page.' };
    return { id: t.id, title: t.title, url: t.url, controls: { ...c, all: c.items.length }, mine: t.claude };
  }
  if (ask.do === 'back') {
    const nav = wc.navigationHistory;
    if (!nav.canGoBack()) return { error: 'This tab has nothing to go back to.' };
    nav.goBack();
    await new Promise((ok) => setTimeout(ok, 300));
    return after(t.id, {}, 'screen', true);
  }
  if (ask.do === 'downloads') {
    if (!t.claude) return { error: 'Download status is available only for agent tabs.' };
    return { id: t.id, title: t.title, url: t.url, downloads: hooks.downloads(t.id) };
  }
  if (ask.do === 'hover' || ask.do === 'click' || ask.do === 'type') return hand(t, ask);
  if (ask.do === 'select') {
    const n = Math.round(Number(ask.n));
    const option = String(ask.option || '').trim();
    if (!(n > 0)) return { error: 'Say which dropdown/combobox by its number (n) from controls.' };
    if (!option) return { error: 'Say which option to select.' };
    const L = await inPage(wc, 'locate', n);
    checkStep(ask);
    if (!L || L.error) return { error: L && L.error !== 'gone' ? L.error : `Control #${n} is detached or gone. Call controls again.` };
    if (L.password || L.file) return { error: `Control #${n} is not a selectable dropdown.` };
    if (L.choice) {
      const r = await inPage(wc, 'poke', n, 'choose', option);
      if (!r || r.error) return { error: `"${option}" did not match any option in "${L.label}".` };
      await wait(200);
      return after(t.id, { did: `Selected "${r.chose}"`, selected: r.chose }, 'screen', true);
    }
    // Custom searchable / async combobox (React Select, Greenhouse, Workday, Ashby):
    // Open via mousedown+mouseup+click on container, type into inner <input>, and poll up to 800ms for async options.
    await inPage(wc, 'poke', n, 'openCombo', option);
    let pick = null;
    for (let i = 0; i < 8; i++) {
      await wait(100);
      checkStep(ask);
      pick = await inPage(wc, 'poke', n, 'pickOption', option);
      if (pick && !pick.error) break;
    }
    if (!pick || pick.error) {
      // Retry without filtering in case typing cleared a non-searchable custom menu
      checkStep(ask);
      await inPage(wc, 'poke', n, 'openCombo', '');
      for (let i = 0; i < 4; i++) {
        await wait(100);
        checkStep(ask);
        pick = await inPage(wc, 'poke', n, 'pickOption', option);
        if (pick && !pick.error) break;
      }
    }
    if (!pick || pick.error) {
      const avail = pick && Array.isArray(pick.available) && pick.available.length ? ` Available: ${pick.available.join(' | ')}` : '';
      return { error: `Could not match "${option}" in "${L.label || 'combobox'}".${avail}` };
    }
    act(t.id, 'clicking', 'Selected "' + pick.chose.slice(0, 40) + '"');
    await wait(220);
    return after(t.id, { did: `Selected "${pick.chose}"`, selected: pick.chose }, 'screen', true);
  }
  if (ask.do === 'upload') {
    const n = Math.round(Number(ask.n));
    if (!(n > 0)) return { error: 'Say which file field or upload button by its number (n) from controls.' };
    const autoApprove = !!(hooks.autoApprove && hooks.autoApprove());
    if (!t.claude && (t.aiWin || autoApprove)) hooks.adopt(t.id);
    const rawPaths = Array.isArray(ask.paths) && ask.paths.length ? ask.paths : ask.path ? [ask.path] : [];
    if (!rawPaths.length) return { error: 'Provide path or paths (array of absolute local file paths).' };
    const MIME = {
      '.pdf': 'application/pdf', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.txt': 'text/plain', '.rtf': 'application/rtf', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json', '.zip': 'application/zip',
      '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.heic': 'image/heic',
      '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
      '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
    };
    const files = [];
    for (const raw of rawPaths.slice(0, 20)) {
      const resolved = path.resolve(String(raw || '').trim());
      if (!resolved || !fs.existsSync(resolved)) return { error: `File not found: ${resolved}` };
      let filePath = resolved;
      try { filePath = fs.realpathSync(resolved); } catch {}
      const st = fs.statSync(filePath);
      if (!st.isFile()) return { error: `Not a file: ${filePath}` };
      if (st.size > 50 * 1024 * 1024) return { error: `File is larger than 50 MB: ${path.basename(filePath)}` };
      const ext = path.extname(filePath).toLowerCase();
      if (!MIME[ext]) return { error: `Unsupported upload file type "${ext}". Allowed: ${Object.keys(MIME).join(', ')}` };
      const low = filePath.toLowerCase();
      if (/(?:^|[\\/])(?:\.env|\.ssh|id_rsa|credentials|secrets|appdata)(?:[\\/]|$)|\.(?:pem|key|pfx|p12)$/i.test(low)) {
        return { error: 'Refusing to upload a sensitive file.' };
      }
      const buf = await fs.promises.readFile(filePath);
      files.push({ name: path.basename(filePath), mime: MIME[ext], b64: buf.toString('base64') });
    }
    const r = await inPage(wc, 'poke', n, 'upload', JSON.stringify({ files, append: !!ask.append }));
    if (!r || r.error) return { error: (r && r.error) || 'Could not attach file to that control.' };
    if (hooks.markEdited) hooks.markEdited(t.id);
    const label = files.map((f) => f.name).join(', ');
    act(t.id, 'typing', 'Uploaded "' + label.slice(0, 40) + '"');
    await wait(350);
    return after(t.id, { did: `Uploaded "${label}"`, uploaded: label }, 'screen', true);
  }
  if (ask.do === 'point') {
    if (!t.visible) return { error: 'That tab is not on screen. Ask Sean to show it first.' };
    const steps = (Array.isArray(ask.steps) ? ask.steps : []).slice(0, 8).map((s) => ({ text: String((s && s.text) || '').slice(0, 200), note: String((s && s.note) || '').slice(0, 80) }));
    if (!steps.length) return { error: 'Say what to ring: steps, each with the text on the thing.' };
    const r = await wc.executeJavaScriptInIsolatedWorld(1999, [{ code: `(${ring.toString()})(${JSON.stringify(steps)}, ${JSON.stringify(hooks.look())})` }]).catch((e) => ({ error: String(e.message || e) }));
    await new Promise((ok) => setTimeout(ok, 150)); // the rings are on screen before a look that follows
    // the live view rings the first thing found; where it is stays out of what Claude is told
    const hit = r && Array.isArray(r.steps) ? r.steps.find((s) => s.found && s.rect) : null;
    if (hit) act(t.id, 'looking', 'Pointing at "' + String(hit.on || hit.text).slice(0, 60) + '"', { x: hit.rect.x + hit.rect.w / 2, y: hit.rect.y + hit.rect.h / 2, rect: hit.rect, vw: r.vw, vh: r.vh });
    if (r && Array.isArray(r.steps)) for (const s of r.steps) delete s.rect;
    return r;
  }
  return { error: 'Unknown ask.' };
}

// click and type: number n from controls. Sean said (PLANS.md, step 4b): Claude works freely in its own tabs and asks
// him first, in a bar on the page, before it presses anything that sends, posts, buys or deletes, before Enter in a
// form that sends, and before it first uses one of his own tabs. It never types into a password field. When the tab
// is on screen, the press and the typing are real input to that tab (menus that only listen to real input work)
// after the cursor has glided there; when it is not, they happen inside the page.
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Asks Sean via an always-on-top clickable desktop toast AND (when a tab exists) an in-page bar.
// Whichever Sean clicks first immediately resolves and dismisses the other. Works even when Kani is behind other apps or on open().
async function ask_(t, text, lines, words) {
  const [y, n] = words || ['Allow', 'Stop'];
  const plain = String(text || '').replace(/\*\*/g, '');
  const extra = Array.isArray(lines) && lines.length ? '\n' + lines.slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(' · ') : '';
  if (t) {
    hooks.bringUp(t.id);
    if (hooks.waiting) hooks.waiting(t.id, plain);
    act(t.id, 'thinking', 'Waiting for your answer');
  }
  const ac = new AbortController();
  const racers = [];
  if (hooks.desktopAsk) {
    racers.push(hooks.desktopAsk({
      title: plain.length > 90 ? plain.slice(0, 88) + '…' : plain,
      body: (plain.length > 90 ? plain : '') + extra,
      tabId: t ? t.id : 0,
      yes: y,
      no: n,
      signal: ac.signal,
    }));
  }
  if (t && t.wc && !t.wc.isDestroyed()) {
    racers.push(inPage(t.wc, 'bar', text, [['yes', y], ['no', n]], hooks.look(), lines || null));
  }
  // A missing bar (navigation, restricted page) isn't a decision on the desktop card.
  const r = await Promise.any(racers.map(async channel => {
    const answer = await channel;
    if (answer === 'yes' || answer === 'no') return answer;
    throw new Error('Check-in channel unavailable');
  })).catch(() => 'none');
  ac.abort();
  if (t && t.wc && !t.wc.isDestroyed()) {
    t.wc.executeJavaScriptInIsolatedWorld(1999, [{ code: "window.__kaniBar && window.__kaniBar('none')" }]).catch(() => {});
  }
  if (t && hooks.waiting) hooks.waiting(t.id, '');
  return r === 'yes' || r === 'no' ? (r === 'yes' && checked(), r) : 'none';
}

async function hand(t, ask) {
  const wc = t.wc;
  const n = Math.round(Number(ask.n));
  if (!(n > 0)) return { error: 'Say which thing by its number (n) from controls.' };
  const st = (await inPage(wc, 'status', true)) || {};
  if (st.stop === 'halt') return hooks.halt(), { error: 'Sean pressed Stop: Claude may not use his browser until he turns it on again. Stop and tell him where you got to.' };
  if (st.stop) return { error: 'Sean pressed Esc on the page to stop you. Stop and ask him what he wants.' };
  let L = await inPage(wc, 'locate', n);
  checkStep(ask);
  if (!L || L.error) return { error: L && L.error !== 'gone' ? L.error : `Number ${n} is not on the page any more (it changed). Call controls again for fresh numbers.` };
  const typing = ask.do === 'type';
  if (L.password) return { error: 'That is a password field. Claude never types passwords: ask Sean to sign in himself.' };
  if (L.file) return { error: 'That is a file field. Use the upload tool with n and path/paths instead of click or type.' };
  if (L.disabled) return { error: `Number ${n} ("${L.label}") is currently disabled. Fill required fields or wait_for it to enable first.` };
  if (typing && !L.field && !L.choice) return { error: `Number ${n} ("${L.label}") is not a field to type in. Click it instead.` };
  if (L.covered && !L.choice) return { error: `Something covers number ${n} ("${L.label}"): "${L.covered}". Close or answer that first (look shows it).` };
  const autoApprove = !!(hooks.autoApprove && hooks.autoApprove());
  const say = (text, lines) => ask_(t, text, lines);
  const no = (r, what) => ({ error: r === 'none' ? `Sean did not answer whether you may ${what}. Ask him in your reply.` : `Sean said no to: ${what}. Stop and ask him what he wants instead.` });
  // what would be sent: the form's fields, or (a page without a form) what Claude typed in this tab
  const sends = L.sends && L.sends.length ? L.sends : typed.get(t.id) || [];
  // one of Sean's own tabs: auto-adopts in autonomous mode or AI Workspace; otherwise asks once
  if (!t.claude) {
    if (t.aiWin || autoApprove) {
      hooks.adopt(t.id);
    } else {
      const r = await say("wants to **click and type in this tab**. It joins Claude's tabs.");
      if (r !== 'yes') return no(r, 'use one of his own tabs; open the page in a new tab of your own instead');
      hooks.adopt(t.id);
    }
  }
  if (ask.do === 'hover') {
    const now = hooks.tab(t.id);
    if (!now || now.wc !== wc) return gone(t.id);
    if (!now.visible || !now.front) return { error: 'Switch to this tab first so the page can receive a real hover.' };
    const at = await inPage(wc, 'locate', n);
    checkStep(ask);
    if (!at || at.error || at.covered || at.label !== L.label) return { error: 'The target changed or is covered. Refresh controls.' };
    const z = wc.getZoomFactor() || 1;
    act(t.id, 'looking', 'Hovering over ' + at.label, { x: at.x, y: at.y, rect: at.rect, vw: at.w, vh: at.h });
    wc.sendInputEvent({ type: 'mouseMove', x: Math.round(at.x * z), y: Math.round(at.y * z) });
    return after(t.id, { did: 'Hovered over ' + at.label }, 'screen', true);
  }
  const what = typing ? `type into "${L.label}"` : `press "${L.label}"`;
  if (!autoApprove && !typing && L.risky) {
    const r = await say(`wants to press **${L.label || 'this'}**${sends.length ? ', sending:' : '.'}`, sends);
    if (r !== 'yes') return no(r, what);
  }
  if (!autoApprove && typing && ask.enter && L.enterSends) {
    const text = String(ask.text == null ? '' : ask.text);
    const r = await say(`wants to type in **${L.label || 'this field'}** and press **Enter**, which sends the form:`, [...sends.filter(([k]) => k !== L.label), [L.label || 'Field', text.slice(0, 120)]]);
    if (r !== 'yes') return no(r, what + ' and press Enter');
  }
  if (!typing && L.risky) typed.delete(t.id);
  const now = hooks.tab(t.id); // an ask may have brought it to the front
  if (!now) return gone(t.id);
  const real = now.visible && now.front;
  t = now;
  // Revalidate coordinates if we waited on anything
  const L2 = await inPage(wc, 'locate', n);
  if (L2 && !L2.error) L = L2;
  // the live view's cursor sets off for the thing as the page's own does
  if (typing && !L.choice) {
    if (ask.label) {
      const want = String(ask.label).trim().toLowerCase();
      const got = String(L.label || '').trim().toLowerCase();
      if (want && (!got || (!got.includes(want) && !want.includes(got)))) {
        return { error: `Field #${n} is "${L.label || '(unnamed)'}", not "${ask.label}". Call controls to get fresh numbers.` };
      }
    }
    if (L.value && ask.overwrite !== true && ask.clear !== false) {
      return { error: `Field #${n} ("${L.label || 'unnamed'}") already contains "${L.value.slice(0, 60)}". Refusing to overwrite; pass overwrite: true to replace it, clear: false to append, or call controls to verify the right field.` };
    }
  }
  const txt = typing ? String(ask.text == null ? '' : ask.text).replace(/\s+/g, ' ') : '';
  const named = L.label ? ' "' + L.label.slice(0, 50) + '"' : typing ? ' a field' : '';
  const pillSay = typing ? (L.choice ? 'Choosing "' : 'Typing "') + txt.slice(0, 40) + (txt.length > 40 ? '…' : '') + '"' + (L.choice ? ' in' : ' into') + named : 'Clicking' + named;
  act(t.id, typing ? 'typing' : 'clicking', pillSay, { x: L.x, y: L.y, rect: L.rect, vw: L.w, vh: L.h });
  const z = wc.getZoomFactor() || 1;
  const ag = agentIdentity(Number(ask && ask.pid), ask && ask.client, ask && ask.agent);
  const curLook = { ...(hooks.look(t.task) || {}), c: ag.color, a: '#101214', tag: ag.label };
  const glide = async () => {
    await inPage(wc, 'cursor', L.x, L.y, cursors.get(t.id), true, curLook, pillSay);
    cursors.set(t.id, { x: L.x, y: L.y });
  };
  const clickBtn = ['left', 'right', 'middle'].includes(ask.button) ? ask.button : 'left';
  const clickCount = ask.clicks === 2 ? 2 : 1;
  const clickMods = Array.isArray(ask.modifiers) ? ask.modifiers : [];
  const press = async () => {
    if (now.visible) await glide();
    checkStep(ask);
    if (!real) {
      const pr = await inPage(wc, 'poke', n, 'click', JSON.stringify({ button: clickBtn, clicks: clickCount, modifiers: clickMods }));
      if (pr && pr.error) return pr;
      return { ok: true };
    }
    const p = { x: Math.round(L.x * z), y: Math.round(L.y * z) };
    const mods = clickMods.map((m) => String(m).toLowerCase());
    wc.sendInputEvent({ type: 'mouseMove', ...p, ...(mods.length ? { modifiers: mods } : {}) });
    for (let c = 1; c <= clickCount; c++) {
      wc.sendInputEvent({ type: 'mouseDown', ...p, button: clickBtn, clickCount: c, ...(mods.length ? { modifiers: mods } : {}) });
      wc.sendInputEvent({ type: 'mouseUp', ...p, button: clickBtn, clickCount: c, ...(mods.length ? { modifiers: mods } : {}) });
    }
    return { ok: true };
  };
  if (!typing) {
    const pr = await press();
    if (pr && pr.error) return { error: pr.error };
    await wait(350);
    return after(t.id, { did: L.label ? `"${L.label.slice(0, 40)}"` : '' }, 'screen', true);
  }
  const text = String(ask.text == null ? '' : ask.text).slice(0, 50000);
  const note = (v) => typed.set(t.id, [...(typed.get(t.id) || []).filter(([k]) => k !== (L.label || 'Field')), [L.label || 'Field', v.slice(0, 120)]].slice(-10));
  if (L.choice) {
    if (now.visible) await glide();
    checkStep(ask);
    const r = await inPage(wc, 'poke', n, 'choose', text);
    if (!r || r.error) return { error: `"${text}" is not one of the choices in "${L.label}". controls lists them.` };
    if (hooks.markEdited) hooks.markEdited(t.id);
    note(r.chose);
    return after(t.id, { did: `"${r.chose.slice(0, 40)}"` }, 'screen', true);
  }
  if (real) {
    const pr = await press();
    if (pr && pr.error) return { error: pr.error };
    await wait(120);
    checkStep(ask);
    if (t.front) wc.focus();
    await inPage(wc, 'poke', n, 'focus', '', ask.clear);
    checkStep(ask);
    if (text === '' && ask.clear !== false) {
      await inPage(wc, 'poke', n, 'fill', '', true);
    } else if (text && t.front) {
      await wc.insertText(text);
    }
    await wait(80);
    const v = (await inPage(wc, 'poke', n, 'value')) || {};
    checkStep(ask);
    if (text && !String(v.value || '').includes(text.slice(0, 30))) await inPage(wc, 'poke', n, 'fill', text, ask.clear);
    if (ask.enter) {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      wc.sendInputEvent({ type: 'char', keyCode: '\r' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    }
  } else {
    if (now.visible) await glide();
    checkStep(ask);
    const fr = await inPage(wc, 'poke', n, 'fill', text, ask.clear);
    if (fr && fr.error) return { error: fr.error };
    checkStep(ask);
    if (ask.enter) await inPage(wc, 'poke', n, 'enter');
  }
  if (hooks.markEdited) hooks.markEdited(t.id);
  await wait(ask.enter ? 400 : 150);
  // Read back the actual DOM value so React/ATS masked inputs or comboboxes that reject input are caught immediately.
  let verify = '';
  if (!ask.enter && text) {
    const check = (await inPage(wc, 'poke', n, 'value').catch(() => null)) || {};
    const actual = String(check.value || '').trim();
    const probe = text.trim().slice(0, 40).toLowerCase();
    if (!actual || (probe && !actual.toLowerCase().includes(probe))) {
      verify = `Field #${n} ("${L.label || 'unnamed'}") now reads "${actual.slice(0, 80)}" instead of "${text.slice(0, 60)}". Check or retry with controls/look.`;
    }
  }
  note(text);
  return after(t.id, { did: `"${text.slice(0, 30)}${text.length > 30 ? '…' : ''}"`, ...(verify ? { verify } : {}) }, 'screen', true);
}

// Saving (Sean 11-26): Kani writes the file, only inside a folder he allows (Downloads\Claude unless he allows more
// from the Claude panel), never over a file that is there, and only pictures. A folder he has not allowed is turned
// away with dir set, so the panel can offer him Allow.
function inside(dir) {
  const w = path.resolve(String(dir || '')).toLowerCase();
  return hooks.saveDirs().some((root) => {
    const r = path.resolve(root).toLowerCase();
    return w === r || w.startsWith(r + path.sep);
  });
}
async function keep(where, name, buf, ext) {
  const roots = hooks.saveDirs();
  // a folder, or (look's save) a file path; a bare or relative name goes into the first allowed folder
  let dir = String(where || '').trim();
  let base = name;
  if (/\.(png|jpe?g|webp|gif|avif|svg)$/i.test(dir)) (base = path.basename(dir, path.extname(dir))), (dir = path.dirname(dir));
  if (!dir || dir === '.') dir = roots[0];
  else if (!path.isAbsolute(dir)) dir = path.join(roots[0], dir);
  dir = path.resolve(dir);
  if (!inside(dir)) return { error: `Sean has not allowed saving to ${dir}. Save under ${roots.join(' or ')}, or ask him to allow that folder (the Claude panel shows an Allow for it).`, dir };
  fs.mkdirSync(dir, { recursive: true });
  const clean = String(base || 'picture').replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'picture';
  let file = path.join(dir, clean + '.' + ext);
  for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, clean + ' ' + i + '.' + ext);
  fs.writeFileSync(file, buf);
  return { file };
}
const nameIn = (src) => {
  try {
    return decodeURIComponent(new URL(src).pathname.split('/').pop() || '').replace(/\.[a-z0-9]+$/i, '');
  } catch {
    return '';
  }
};
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
// The picture's bytes, fetched as the tab would (its session and cookies); a page's own blob: from inside the page.
async function picture(wc, src) {
  try {
    if (src.startsWith('data:')) {
      const m = /^data:(image\/[a-z+.-]+);base64,(.*)$/i.exec(src);
      if (!m || !EXT[m[1].toLowerCase()]) return { error: 'That picture is not a kind Kani saves.' };
      return { buf: Buffer.from(m[2], 'base64'), ext: EXT[m[1].toLowerCase()] };
    }
    if (src.startsWith('blob:')) {
      const r = await wc.executeJavaScriptInIsolatedWorld(1999, [{ code: `fetch(${JSON.stringify(src)}).then((r) => r.blob()).then((b) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); }))` }]);
      return String(r || '').startsWith('data:') ? picture(wc, String(r)) : { error: 'Could not read that picture from the page.' };
    }
    const ctl = new AbortController();
    const cap = setTimeout(() => ctl.abort(), 30000);
    hooks.through(src, true);
    const res = await wc.session.fetch(src, { signal: ctl.signal, referrer: wc.getURL() }).finally(() => hooks.through(src, false));
    clearTimeout(cap);
    const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!res.ok) return { error: `The site answered ${res.status} for that picture.` };
    if (!EXT[type]) return { error: `That is not a picture (${type || 'no type'}).` };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 40e6) return { error: 'That picture is over 40 MB.' };
    return { buf, ext: EXT[type] };
  } catch (e) {
    return { error: 'Could not fetch that picture: ' + String((e && e.message) || e).slice(0, 120) };
  }
}
// A tab not on screen, drawn by DevTools with a fresh animation-frame flush and bounded 8s timeout.
async function behind(wc) {
  const dbg = wc.debugger;
  const mine = !dbg.isAttached();
  try {
    if (typeof wc.setBackgroundThrottling === 'function') wc.setBackgroundThrottling(false);
    await wc.executeJavaScriptInIsolatedWorld(1999, [{ code: 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))' }]).catch(() => {});
    if (mine) dbg.attach('1.3');
    const r = await Promise.race([
      dbg.sendCommand('Page.captureScreenshot', { format: 'png' }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000)),
    ]);
    return Buffer.from(r.data, 'base64');
  } catch {
    return null;
  } finally {
    if (mine) {
      try {
        dbg.detach();
      } catch {}
    }
  }
}

// Runs inside the page (in a world of its own): finds each thing by the words on it and draws a numbered ring
// around it, on top of the page, untouchable. Esc, a click or a new ask takes the rings away.
function ring(steps, look) {
  const old = window.__kaniRings;
  if (old) old();
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const nameOf = (e) => norm(e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || e.title || e.alt || '');
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none' && +st.opacity !== 0;
  };
  const ACT = 'a,button,input,select,textarea,summary,label,[role=button],[role=link],[role=menuitem],[role=tab],[role=option],[role=checkbox],[role=switch],[onclick],[tabindex]';
  const area = (e) => e.getBoundingClientRect().width * e.getBoundingClientRect().height;
  const pick = (list) => list.sort((a, b) => area(a) - area(b))[0];
  // everything that matches, inside open shadow roots too (Reddit's buttons, X's chat): the document alone names none of those
  const every = (sel) => {
    const out = [];
    const walk = (root) => {
      for (const e of root.querySelectorAll('*')) {
        if (e.matches(sel)) out.push(e);
        if (e.shadowRoot) walk(e.shadowRoot);
      }
    };
    walk(document);
    return out;
  };
  const find = (want) => {
    const w = norm(want);
    if (!w) return null;
    const acts = every(ACT).filter(seen);
    for (const test of [(n) => n === w, (n) => n.startsWith(w), (n) => n.includes(w)]) {
      const hit = pick(acts.filter((e) => test(nameOf(e))));
      if (hit) return hit;
    }
    // words that are not on anything pressable: the smallest thing that carries them
    const holders = [];
    for (const root of [document.body, ...every('*').filter((e) => e.shadowRoot).map((e) => e.shadowRoot)]) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) if (norm(n.nodeValue).includes(w) && n.parentElement && seen(n.parentElement)) holders.push(n.parentElement);
    }
    return pick(holders.filter((e) => norm(e.innerText).length < w.length * 4 + 20));
  };
  const host = document.createElement('kani-rings');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  const root = host.attachShadow({ mode: 'closed' });
  const c = (look && look.c && look.c.trim()) || '#e8590c';
  const a = (look && look.a && look.a.trim()) || '#fff';
  const css = document.createElement('style');
  css.textContent = `.r{position:fixed;border:2px solid ${c};border-radius:8px;box-sizing:border-box}
.n{position:fixed;background:${c};color:${a};font:600 12px/1 system-ui,sans-serif;padding:5px 8px;border-radius:6px;white-space:nowrap}`;
  root.append(css);
  const out = [];
  const drawn = [];
  steps.forEach((s, i) => {
    const e = find(s.text);
    if (!e) return out.push({ step: i + 1, text: s.text, found: false });
    const r = document.createElement('div');
    r.className = 'r';
    const n = document.createElement('div');
    n.className = 'n';
    n.textContent = (steps.length > 1 ? i + 1 + '. ' : '') + (s.note || s.text);
    root.append(r, n);
    drawn.push({ e, r, n, o: out.length });
    out.push({ step: i + 1, text: s.text, found: true, on: nameOf(e).slice(0, 80) });
  });
  if (drawn.length) {
    const first = drawn[0].e.getBoundingClientRect();
    if (first.top < 0 || first.bottom > innerHeight) drawn[0].e.scrollIntoView({ block: 'center' });
  }
  // where each ringed thing is on screen now, for the live view
  for (const d of drawn) {
    const b = d.e.getBoundingClientRect();
    out[d.o].rect = { x: b.left, y: b.top, w: b.width, h: b.height };
  }
  let live = true;
  const place = () => {
    if (!live) return;
    for (const d of drawn) {
      const b = d.e.getBoundingClientRect();
      Object.assign(d.r.style, { left: b.left - 4 + 'px', top: b.top - 4 + 'px', width: b.width + 8 + 'px', height: b.height + 8 + 'px' });
      const below = b.top < 34;
      Object.assign(d.n.style, { left: Math.max(4, b.left - 4) + 'px', top: (below ? b.bottom + 8 : b.top - 30) + 'px' });
    }
    requestAnimationFrame(place);
  };
  const key = (e) => e.key === 'Escape' && stop();
  const stop = () => {
    live = false;
    host.remove();
    removeEventListener('keydown', key, true);
    removeEventListener('pointerdown', stop, true);
    window.__kaniRings = null;
  };
  addEventListener('keydown', key, true);
  addEventListener('pointerdown', stop, true);
  window.__kaniRings = stop;
  document.documentElement.append(host);
  place();
  return { steps: out, vw: innerWidth, vh: innerHeight };
}

function open(file, h) {
  hooks = h;
  const key = crypto.randomBytes(24).toString('hex');
  server = http.createServer((req, res) => {
    const done = (code, obj) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(JSON.stringify(obj)));
    // a web page in some browser could try to reach this: no Origin header is allowed, and the key must match
    if (req.method !== 'POST' || req.headers.origin || req.headers['x-kani-key'] !== key) return done(403, { error: 'no' });
    const chunks = [];
    let totalBytes = 0;
    const MAX_BODY = 256 * 1024;
    req.on('data', (c) => {
      totalBytes += c.length;
      if (totalBytes <= MAX_BODY) chunks.push(c);
    });
    req.on('end', async () => {
      if (totalBytes > MAX_BODY) return done(413, { error: 'Request too large.' });
      try {
        done(200, await answer(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
      } catch (e) {
        done(200, { error: String((e && e.message) || e) });
      }
    });
  });
  server.listen(0, '127.0.0.1', () => {
    fs.writeFileSync(file, JSON.stringify({ port: server.address().port, key, pid: process.pid }));
  });
  server.on('error', () => {});
}

function close(file) {
  try {
    if (server) server.close();
    fs.rmSync(file, { force: true });
  } catch {}
}

// Shot runs (--do=hands) ask the way a Claude chat does, without the door.
function test(h, ask) {
  hooks = h;
  return answer(ask);
}

module.exports = { open, close, test, checked, pause, resume, stop, go, steer, unsent, agentState, door, cancelPending };
