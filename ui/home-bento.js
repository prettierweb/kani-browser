// Kani Home v3 — Glass Studio. One search + AI bar in the middle (the real Kani bar is laid over the slot here),
// Localhost down the left, Mail and AI down the right, a frosted dock of pinned sites along the bottom.

(function () {
  const DOCK = [
    { name: 'X', url: 'https://x.com' },
    { name: 'GitHub', url: 'https://github.com' },
    { name: 'Cloudflare', url: 'https://dash.cloudflare.com' },
    { name: 'Vercel', url: 'https://vercel.com' },
    { name: 'fal.ai', url: 'https://fal.ai' },
    { name: 'PrettierWeb', url: 'https://prettierweb.com/' },
    { name: 'YouTube', url: 'https://www.youtube.com' },
    { name: 'The Grid', url: 'http://localhost:4200' },
  ];
  const DOCK_KEY = 'kani_dock_v1';
  // One listener for the whole page: a click anywhere outside the model list shuts it.
  let pickOut = () => {};
  document.addEventListener('pointerdown', (e) => pickOut(e), true);
  // The dock's + picker, while it is open: a press outside shuts it, and so does Esc, caught before Kani's own Esc
  // (which would close the new tab under it).
  let addOut = () => {};
  let addEsc = () => {};
  document.addEventListener('pointerdown', (e) => addOut(e), true);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && addEsc(e), true);
  // What the picker listed last time, so it opens full and refreshes after; and the list it was left on.
  const addSeen = { marks: null, history: null };
  // Before a provider is connected, the pill says so and its button opens the wizard; once one is, modelList
  // replaces this with that provider's models. No Claude models are shown on a fresh profile.
  const MODELS = [{ id: '', name: 'Connect an AI', noai: true }];
  const keyOf = (m) => (m.acct || '') + '|' + m.id;
  // Which rails are folded to an edge pill, and whether the slow light drifts behind home.
  const RAILS_KEY = 'kani_rails_v1';
  const FLOW_KEY = 'kani_home_flow';
  const railsGet = () => {
    try { const v = JSON.parse(localStorage.getItem(RAILS_KEY) || '{}'); return { left: !!v.left, right: !!v.right }; } catch { return { left: false, right: false }; }
  };
  const railsSet = (v) => { try { localStorage.setItem(RAILS_KEY, JSON.stringify(v)); } catch {} };
  const flowGet = () => { try { return localStorage.getItem(FLOW_KEY) !== '0'; } catch { return true; } };
  const flowSet = (on) => { try { localStorage.setItem(FLOW_KEY, on ? '1' : '0'); } catch {} };
  // What the Localhost and Mail rails showed last time, so a new tab draws them at once and refreshes after paint.
  const LOCAL_CACHE = 'kani_home_local_v1';
  const MAIL_CACHE = 'kani_home_mail_v1';
  const cacheGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const cacheSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  // Edit mode (the Edit button beside Flow): where the blocks sit, the tile size and the fences, in kani_home_layout.
  // pos is how far Clock + Search and the dock were moved from where the layout puts them; a fence has its own x, y.
  const LAYOUT_KEY = 'kani_home_layout';
  const CAL_CACHE = 'kani_home_cal_v1';
  const GRID = 24;
  const FENCE_MIN = 168; // a fence's least width: 7 grid steps
  const FENCE_MINH = 108; // and its least height: its name and one row of small tiles
  const SIZES = { s: 32, m: 40, l: 50 };
  // The pictures home can sit on (ui/wallpapers/<key>.jpg); '' is none, the plain Look.
  const WALLS = { launch: 'Launch', yosemite: 'Yosemite', dolomites: 'Dolomites', faroe: 'Faroe Cliffs', orbital: 'Orbital', monolith: 'Monolith', harbor: 'Harbor Mist', caldera: 'Caldera' };
  // A pinned site as it is stored: its name, its address, and the icon it had where it was picked (if it had one).
  const pinOf = (x) => (x.icon ? { name: x.name, url: x.url, icon: String(x.icon) } : { name: x.name, url: x.url });
  const layoutOf = (v) => {
    v = v || {};
    const pos = {};
    for (const k of ['center', 'dock']) if (v.pos && v.pos[k]) pos[k] = { x: +v.pos[k].x || 0, y: +v.pos[k].y || 0 };
    const fences = (Array.isArray(v.fences) ? v.fences : [])
      .filter((f) => f && f.id)
      .map((f) => ({ id: String(f.id), name: String(f.name || 'Fence'), x: +f.x || 0, y: +f.y || 0, ...(+f.w > 0 ? { w: +f.w } : {}), ...(+f.h > 0 ? { h: +f.h } : {}), items: (Array.isArray(f.items) ? f.items : []).filter((x) => x && x.url).map(pinOf) }));
    // ref: the size home had when things were last put where they are, and where the two blocks sat unmoved then.
    // Another size of home works out from it where everything goes (adapt, below). A layout from before 12-06 has
    // only the size (refW, refH).
    const box = (b) => (b && [b.x, b.y, b.w, b.h].every((n) => Number.isFinite(+n)) ? { x: +b.x, y: +b.y, w: +b.w, h: +b.h } : null);
    const r = v.ref && +v.ref.w > 0 && +v.ref.h > 0 ? v.ref : +v.refW > 0 && +v.refH > 0 ? { w: v.refW, h: v.refH } : null;
    const base = r && r.base && box(r.base.center) && box(r.base.dock) ? { center: box(r.base.center), dock: box(r.base.dock) } : null;
    return { size: SIZES[v.size] ? v.size : 'm', pos, fences, wallpaper: Object.hasOwn(WALLS, v.wallpaper) ? v.wallpaper : '', wallpaperTint: v.wallpaperTint !== false, ...(r ? { ref: { w: +r.w, h: +r.h, ...(base ? { base } : {}) } } : {}) };
  };
  const EDGE = 48; // a thing this near an edge of home belongs to that edge and keeps its gap to it
  const layoutGet = () => layoutOf(cacheGet(LAYOUT_KEY));
  // Undo while editing: the layout as it was before each change, newest last ({ s, what, key }). Kept across redraws
  // of home, like edit mode itself. Ctrl+Z takes the last one back.
  const hist = [];
  let histKey = () => {};
  document.addEventListener('keydown', (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 'z' && histKey(e), true);
  // A floating box put by a thing on screen (r, its rect): under it, above it when there is no room under, and
  // never nearer than 12px to the window's edge.
  const popAt = (pop, r) => {
    const w = pop.offsetWidth;
    const t = pop.offsetHeight;
    const up = r.bottom + 8 + t > window.innerHeight - 12 && r.top - 8 - t >= 12;
    pop.style.left = Math.round(Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - 12 - w))) + 'px';
    pop.style.top = Math.round(Math.max(12, Math.min(up ? r.top - 8 - t : r.bottom + 8, window.innerHeight - 12 - t))) + 'px';
  };
  const snap = (v) => Math.round(v / GRID) * GRID;
  // v on the grid, and all of size inside room (the last grid line that still fits it)
  const onGrid = (v, size, room) => Math.max(0, Math.min(snap(v), Math.floor((room - size) / GRID) * GRID));
  // Edit mode stays on when home is drawn again (a new calendar or a changed bookmark redraws it); Esc leaves it.
  let editing = false;
  let editEsc = () => {};
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !e.defaultPrevented && editEsc(e), true);
  // Up next: an event's time as he would say it, and how far off it is.
  const dayStart = (ms) => new Date(new Date(ms).setHours(0, 0, 0, 0)).getTime();
  const evWhen = (e, now) => {
    const days = Math.round((dayStart(e.start) - dayStart(now)) / 864e5);
    const day = days <= 0 ? '' : days === 1 ? 'Tomorrow' : new Date(e.start).toLocaleDateString([], { weekday: 'short' });
    if (e.allDay) return day || 'Today';
    return (day ? day + ' ' : '') + new Date(e.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };
  const evIn = (e, now) => {
    if (e.start <= now) return e.allDay ? 'all day' : 'now';
    const m = Math.round((e.start - now) / 6e4);
    const days = Math.round((dayStart(e.start) - dayStart(now)) / 864e5);
    if (m < 1) return 'now';
    if (m < 60) return 'in ' + m + 'm';
    if (m < 600) return 'in ' + Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '');
    if (days < 1) return 'in ' + Math.round(m / 60) + 'h';
    return days === 1 ? (e.allDay ? 'all day' : 'in ' + Math.round(m / 60) + 'h') : 'in ' + days + 'd';
  };
  // Runs fn after the next frame is painted (rAF, then a task), so slow IPC never sits in front of the first frame.
  const afterPaint = (fn) => requestAnimationFrame(() => setTimeout(fn, 0));

  const hostOf = (url) => {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
  };
  const fixUrl = (s) => {
    s = String(s || '').trim();
    if (!s) return '';
    // name:port (localhost:4200) is a place and a port, not a scheme
    if (!/^[a-z][\w+.-]*:(?!\d)/i.test(s)) s =(/^localhost|^127\.|^\d+\.\d+\.\d+\.\d+/.test(s) ? 'http://' : 'https://') + s;
    try { return new URL(s).href; } catch { return ''; }
  };
  // Typed text that is an address by itself (a scheme, localhost, an IP, or name.tld with no spaces), made whole; else ''.
  const urlLike = (s) => {
    s = String(s || '').trim();
    if (!s || /\s/.test(s)) return '';
    return /^[a-z][\w+.-]*:\/\/\S/i.test(s) || /^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(s) || /^[^/:]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(s) ? fixUrl(s) : '';
  };
  // Two addresses are the same pin with or without the last slash.
  const norm = (u) => (fixUrl(u) || String(u || '')).replace(/\/+$/, '');
  const same = (a, b) => norm(a) === norm(b);
  // An address as he would say it: no http://, no last slash.
  const bare = (u) => String(u || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');
  // A short name for a tile: the site's own word (dash.cloudflare.com: Cloudflare, x.com: X).
  const siteName = (url) => {
    const host = hostOf(url);
    if (/^[\d.]+$/.test(host)) return host;
    const p = host.split('.');
    const w =(p.length > 2 && p[p.length - 2].length > 3 ? p[p.length - 2] : p[0]) || 'Site';
    return w.charAt(0).toUpperCase() + w.slice(1);
  };

  // A page title as a tile's name: the first part of it ("Kani Browser · Home" is Kani Browser). '' when that is not
  // a name (an address, or too long for a tile): the site's own word names it then.
  const tidyTitle = (t) => {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    if (!t || /^[a-z][\w+.-]*:\/\//i.test(t) || urlLike(t)) return '';
    const first = t.split(/\s+[|·•—–-]\s+|:\s+/)[0].replace(/^\(\d+\+?\)\s*/, '').trim();
    return first && first.length <= 24 ? first : t.length <= 24 ? t : '';
  };
  // One row per page in the picker: http or https, www or not, a last slash or a #part are all the same page.
  const rowKey = (u) => {
    try {
      const x = new URL(fixUrl(u) || u);
      return (x.host.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '') + x.search).toLowerCase();
    } catch { return norm(u).toLowerCase(); }
  };
  // Kani's saved site icons by host, as main last sent them (asked for once per home; tiles without their own use it).
  let favs = {};
  const iconOf = (icons, url) => {
    let host = '';
    try { host = new URL(url).host; } catch {}
    return icons[host] || icons[host.replace(/^www\./, '')] || icons[hostOf(url)] || '';
  };

  // The dock lives in localStorage (kani_dock_v1). The first time, it starts from the old settings dock if there was one.
  let seed = null;
  const dockGet = () => {
    try {
      const v = JSON.parse(localStorage.getItem(DOCK_KEY) || 'null');
      if (Array.isArray(v)) return v.filter((x) => x && x.url);
    } catch {}
    return (Array.isArray(seed) && seed.length ? seed : DOCK).map(pinOf);
  };
  const dockSet = (list) => {
    try { localStorage.setItem(DOCK_KEY, JSON.stringify(list.map(pinOf))); } catch {}
  };

  function create(o) {
    const { h, api, leaveTo, tasksAll, working, onOpenMail, onOpenHub, onOpenTasks, onAsk, onSearch, modelList, modelNow, date } = o;
    const folded = railsGet();
    if (Array.isArray(o.seedDock)) seed = o.seedDock;

    const pill = (on, text) => h('span', { class: 'gs-pill' + (on ? ' on' : '') }, h('i'), text);
    const empty = (t) => h('div', { class: 'gs-empty' }, t);
    const railHead = (title, ...right) => h('div', { class: 'gs-head' }, h('span', { class: 'gs-title' }, title), ...right);
    // Fold a rail to a slim pill on its edge, and back. Remembered in kani_rails_v1.
    let wrap = null;
    // The stage's own width picks the layout (a panel docked beside home narrows the stage, not the window, so a media
    // query never saw it): mid, the rails go under the bar, from 1100px down; slim, one column, from 760px. Under
    // 980px the Mail · AI rail folds to its edge button by itself so the search field keeps its room; opened there,
    // it stays open until home is wide again.
    const NARROW = 980;
    let peek = false;
    let align = () => {}; // lays the real bar over the slot (set below, once the slot exists)
    let frames = () => {}; // edit mode: lays the drag frames over the blocks (set below)
    // A change of layout moves the slot without resizing it, and the columns glide for a moment: the bar follows the
    // slot frame by frame until it rests (the size observer alone left the bar where the slot had been).
    const settle = () => {
      let n = 0;
      const step = () => (align(), ++n < 26 && wrap && wrap.isConnected && requestAnimationFrame(step));
      requestAnimationFrame(step);
    };
    const size = () => {
      const w = wrap ? wrap.clientWidth : 0;
      if (!w) return;
      const narrow = w < NARROW;
      if (!narrow) peek = false;
      const was = wrap.className;
      wrap.classList.toggle('mid', w <= 1100);
      wrap.classList.toggle('slim', w <= 760);
      wrap.classList.toggle('fold-right', folded.right || (narrow && !peek));
      if (wrap.className !== was) settle();
    };
    const fold = (side, v) => {
      const w = wrap ? wrap.clientWidth : 0;
      if (side === 'right' && w && w < NARROW) {
        // narrow: this only shows or hides it for now; opening one he had folded himself unfolds it for good
        peek = !v;
        if (!v && folded.right) (folded.right = false), railsSet(folded);
        return size();
      }
      folded[side] = v;
      railsSet(folded);
      if (wrap) wrap.classList.toggle('fold-' + side, v), settle();
    };
    const foldBtn = (side) => h('button', { class: 'gs-fold', title: 'Fold to the edge', onclick: () => fold(side, true) }, side === 'left' ? '‹' : '›');
    const edgePill = (side, label) => h('button', { class: 'gs-edge', title: 'Open ' + label, onclick: () => fold(side, false) }, h('span', null, label));

    /* ---------- centre: search + AI dispatch ---------- */
    let models = MODELS.slice();
    const start = (modelNow && modelNow()) || {};
    // the pick is an account + model; before T3's list arrives only the model is known
    let model = start.model ? keyOf({ acct: start.acct, id: start.model }) : keyOf(models[0]);
    const cur = () => models.find((m) => keyOf(m) === model) || models.find((m) => model.endsWith('|' + m.id)) || models[0];
    const many = () => new Set(models.map((m) => m.acct || '')).size > 1;
    const modelName = () => (many() && cur().acctName ? cur().acctName + ' · ' : '') + cur().name;
    const pickEl = h('div', { class: 'gs-models', hidden: '' });
    const pickBtn = h('button', {
      class: 'gs-model',
      title: 'Which model the AI runs on',
      onclick: (e) => {
        e.stopPropagation();
        if (cur().noai) return window.KaniAI && window.KaniAI.open();
        togglePick();
      },
    });
    let askBtn = null;
    let runBtn = null;
    let askText = null;
    const drawModel = () => {
      const no = !!cur().noai;
      pickBtn.replaceChildren(h('span', null, modelName()), h('b', null, '▾'));
      pickBtn.title = no ? 'Connect an AI to choose a model' : 'Which model the AI runs on';
      pickBtn.classList.toggle('connect', no);
      const on = keyOf(cur());
      const rows = [];
      let last = null;
      for (const m of models) {
        // one heading per account (KS, SK, DeepSeek…), its models under it
        if (many() && m.acct !== last) rows.push(h('div', { class: 'gs-mhead' }, h('span', null, m.acctName || m.acct || 'Account'), m.claude === false && !m.ai ? h('i', null, 'tasks') : null));
        last = m.acct;
        rows.push(
          h(
            'button',
            {
              class: m.noai ? 'connect' : keyOf(m) === on ? 'on' : '',
              title: m.noai ? 'Open the Connect an AI wizard' : m.claude === false && !m.ai ? 'Runs tasks in AI tabs.' : '',
              onclick: (e) => {
                e.stopPropagation();
                if (m.noai) return window.KaniAI && window.KaniAI.open();
                model = keyOf(m);
                drawModel();
                togglePick(false);
              },
            },
            m.name,
          ),
        );
      }
      pickEl.replaceChildren(...rows);
      if (askText) {
        askText.textContent = no ? 'Connect AI' : 'Ask AI';
        askBtn.title = no ? 'Connect an AI first: opens the wizard' : 'Ask the AI what is typed (Alt+Enter). Opens the AI sidebar, Ctrl+E';
        runBtn.hidden = no;
      }
    };
    const togglePick = (show = pickEl.hidden) => {
      pickEl.hidden = !show;
      pickBtn.classList.toggle('open', show);
    };
    pickOut = (e) => !pickEl.hidden && !pickEl.contains(e.target) && !pickBtn.contains(e.target) && togglePick(false);
    drawModel();
    if (modelList)
      Promise.resolve(modelList()).then((list) => {
        if (!Array.isArray(list) || !list.length) return;
        models = list;
        model = keyOf(cur());
        drawModel();
      }).catch(() => {});

    const ask = (mode) => {
      if (cur().noai) return window.KaniAI && window.KaniAI.open();
      onAsk && onAsk(mode, { acct: cur().acct, model: cur().id });
    };
    askText = h('span', null, 'Ask AI');
    askBtn = h('button', { class: 'gs-ask', title: 'Ask the AI what is typed (Alt+Enter). Opens the AI sidebar, Ctrl+E', onclick: () => ask('ask') }, h('i', null, '✦'), askText);
    runBtn = h('button', { class: 'gs-run', title: 'Give it as a task: the AI works in tabs of its own while you watch', onclick: () => ask('task') }, 'Run in AI tab');
    const aiEl = h('div', { class: 'gs-ai' }, askBtn, runBtn, h('div', { class: 'gs-pickwrap' }, pickBtn, pickEl));
    drawModel(); // the buttons exist now: "Connect AI" / hide Run until a provider is connected
    // The real Kani bar is drawn over this slot (same suggestions, same Enter). With no bar open, it opens one.
    const slot = h('button', { class: 'gs-slot', onclick: () => onSearch && onSearch() }, 'Search, type an address, or > for every command');
    const keysEl = h('div', { class: 'gs-keys' }, h('span', null, 'Enter opens'), h('span', null, 'Alt+Enter asks AI'), h('span', null, 'Ctrl+E AI sidebar'), h('span', null, 'Ctrl+M Mail'));
    // Up next: the next events from his calendar feeds (main reads the .ics, cal:events). Hidden with no calendar.
    const nextEl = h('div', { class: 'gs-next', hidden: '' });
    const dispatch = h('div', { class: 'gs-dispatch' }, slot, aiEl);
    const center = h('div', { class: 'gs-center' }, date ? h('div', { class: 'gs-date' }, date) : null, dispatch, keysEl, nextEl);

    /* ---------- left rail: localhost ---------- */
    const localBody = h('div', { class: 'gs-list' }, empty('Checking localhost…'));
    const localCount = h('span', { class: 'gs-count' });
    let managing = false;
    // The last list seen, kept so a new tab draws it in its first frame; the live check replaces it after paint.
    let localCache = cacheGet(LOCAL_CACHE);
    const loadHidden = () => {
      try { return new Set(JSON.parse(localStorage.getItem('kani-local-hidden') || '[]')); } catch { return new Set(); }
    };
    const hiddenLocal = loadHidden();
    const saveHidden = () => {
      try { localStorage.setItem('kani-local-hidden', JSON.stringify([...hiddenLocal])); } catch {}
    };
    const manageBtn = h('button', { class: 'gs-act', onclick: () => ((managing = !managing), (manageBtn.textContent = managing ? 'Done' : 'Manage'), renderLocal()) }, 'Manage');
    const power = async (s, btn) => {
      btn.disabled = true;
      btn.textContent = s.on ? 'Stopping…' : 'Starting…';
      await api.invoke('local:servers', { do: s.on ? 'stop' : 'start', id: s.id }).catch(() => {});
      setTimeout(refreshLocal, s.on ? 600 : 1800);
    };
    const renderLocal = () => {
      const all = localCache || [];
      localCount.textContent = all.filter((s) => s.on && !hiddenLocal.has(s.id)).length ? all.filter((s) => s.on && !hiddenLocal.has(s.id)).length + ' live' : '';
      if (!all.length) return localBody.replaceChildren(empty('No local projects found. Start a dev server and it shows here.'));
      if (managing)
        return localBody.replaceChildren(
          ...all.map((s) => {
            const vis = !hiddenLocal.has(s.id);
            return h(
              'button',
              { class: 'gs-row' + (vis ? '' : ' off'), onclick: () => (vis ? hiddenLocal.add(s.id) : hiddenLocal.delete(s.id), saveHidden(), renderLocal()) },
              h('span', { class: 'gs-name' }, (vis ? '✓ ' : '○ ') + s.name),
              h('span', { class: 'gs-meta' }, ':' + s.port),
            );
          }),
        );
      const shown = all.filter((s) => !hiddenLocal.has(s.id)).sort((a, b) => b.on - a.on);
      if (!shown.length) return localBody.replaceChildren(empty('All hidden. Click Manage to show them.'));
      localBody.replaceChildren(
        ...shown.map((s) => {
          const btn = h('button', { class: 'gs-pwr' + (s.on ? ' on' : ''), title: s.on ? 'Stop this server' : 'Start this server', onclick: (e) => (e.stopPropagation(), power(s, e.currentTarget)) }, s.on ? 'Stop' : 'Start');
          return h(
            'div',
            { class: 'gs-row gs-srv' + (s.on ? ' on' : ''), title: s.url, tabindex: '0', onclick: (e) => leaveTo(s.url, e), onkeydown: (e) => e.key === 'Enter' && leaveTo(s.url, e) },
            h('div', { class: 'gs-srv-l' }, h('span', { class: 'gs-name' }, s.name), pill(s.on, s.on ? ':' + s.port + ' Live' : 'Stopped')),
            btn,
          );
        }),
      );
    };
    const refreshLocal = () =>
      api
        .invoke('local:servers')
        .then((res) => ((localCache = Array.isArray(res) ? res : []), cacheSet(LOCAL_CACHE, localCache), renderLocal()))
        .catch(() => localCache || localBody.replaceChildren(empty('Could not check localhost')));
    if (localCache) renderLocal();
    afterPaint(refreshLocal);
    const left = h('aside', { class: 'gs-rail gs-left' }, edgePill('left', 'Localhost'), railHead('Localhost', localCount, manageBtn, foldBtn('left')), localBody);

    /* ---------- right rail: mail + AI ---------- */
    const mailBody = h('div', { class: 'gs-list' }, empty('Loading mail…'));
    const mailCount = h('span', { class: 'gs-count' });
    const openMail = () => onOpenMail && onOpenMail();
    const renderMail = (accts, msgs) => {
      if (!accts.length) return mailBody.replaceChildren(h('button', { class: 'gs-row', onclick: openMail }, h('span', { class: 'gs-name' }, 'Connect Gmail in Mail'), h('span', { class: 'gs-meta' }, 'Ctrl+M')));
      const unreadAll = msgs.filter((m) => !m.seen).length;
      mailCount.textContent = unreadAll ? unreadAll + ' unread' : '';
      mailBody.replaceChildren(
        ...accts.slice(0, 3).map((a) => {
          const mine = msgs.filter((m) => m.acct === a.id);
          const unread = mine.filter((m) => !m.seen).length;
          const recent = (mine.some((m) => !m.seen) ? mine.filter((m) => !m.seen) : mine).slice(0, 3);
          return h(
            'div',
            { class: 'gs-acct' },
            h('button', { class: 'gs-acct-top', onclick: openMail }, h('span', null, h('i', { class: 'gs-dot', style: a.color ? `background:${a.color}` : null }), a.label || a.name || a.email || 'Mail'), unread ? h('span', { class: 'gs-cnt' }, String(unread)) : h('span', { class: 'gs-meta' }, 'all read')),
            ...(recent.length
              ? recent.map((m) => h('button', { class: 'gs-msg' + (m.seen ? '' : ' new'), title: m.subject || '', onclick: openMail }, h('b', null, (m.from || '').split('<')[0].replace(/"/g, '').trim() || 'Mail'), h('span', null, m.subject || '(no subject)')))
              : [empty('All caught up')]),
          );
        }),
      );
    };
    // Mail draws from the last copy in the first frame (only what the rail shows: three accounts, a few messages each),
    // then asks main after paint.
    const mailSeen = cacheGet(MAIL_CACHE);
    if (mailSeen && Array.isArray(mailSeen.accts)) renderMail(mailSeen.accts, mailSeen.msgs || []);
    afterPaint(() =>
      Promise.all([api.invoke('mail', { do: 'accounts' }).catch(() => []), api.invoke('mail', { do: 'inbox', cached: true }).catch(() => null)])
      .then(([accts, res]) => {
        accts = Array.isArray(accts) ? accts : [];
        const msgs = (res && res.messages) || [];
        const keep = accts.slice(0, 3);
        cacheSet(MAIL_CACHE, {
          accts: keep.map((a) => ({ id: a.id, color: a.color, label: a.label, name: a.name, email: a.email })),
          msgs: msgs.filter((m) => keep.some((a) => a.id === m.acct)).slice(0, 60).map((m) => ({ acct: m.acct, seen: m.seen, from: m.from, subject: m.subject })),
        });
        renderMail(accts, msgs);
      })
      .catch(() => mailSeen || mailBody.replaceChildren(h('button', { class: 'gs-row', onclick: openMail }, h('span', { class: 'gs-name' }, 'Open Mail'), h('span', { class: 'gs-meta' }, 'Ctrl+M')))),
    );

    const tasks = (tasksAll ? tasksAll() : []).slice(0, 4);
    const live = tasks.filter((t) => working && working(t)).length;
    const aiBody = h(
      'div',
      { class: 'gs-list' },
      ...(tasks.length
        ? tasks.map((t) => {
            const on = working && working(t);
            return h('button', { class: 'gs-row', onclick: () => (onOpenTasks || onOpenHub)() }, h('span', { class: 'gs-name' }, t.title || t.text || 'AI task'), pill(on, on ? 'Working' : t.end === 'stopped' ? 'Stopped' : 'Done'));
          })
        : [empty('No AI tasks yet. Type above and press Run in AI tab.')]),
    );
    const right = h(
      'aside',
      { class: 'gs-rail gs-right' },
      edgePill('right', 'Mail · AI'),
      h('section', { class: 'gs-sec gs-mail' }, railHead('Mail', mailCount, h('button', { class: 'gs-act', onclick: openMail }, 'Open · Ctrl+M'), foldBtn('right')), mailBody),
      h('section', { class: 'gs-sec' }, railHead('Active AI', live ? h('span', { class: 'gs-count live' }, live + ' working') : null), aiBody, h('button', { class: 'gs-dash', onclick: () => onOpenHub && onOpenHub() }, h('span', null, '✦ AI Dashboard'), h('span', { class: 'gs-meta' }, 'Ctrl+E'))),
    );

    /* ---------- bottom: the dock ---------- */
    // Click opens here (Shift: beside). Ctrl+click and middle click open the site in a tab behind this one.
    // Nothing on a tile removes it by a slip of the hand: right-click has Remove, and a removed tile can be put back.
    const openBg = o.openBg || ((url) => url && api.send('nav:go', { text: url, newTab: true, bg: true }));
    const dockEl = h('div', { class: 'gs-dock' });
    dockEl.addEventListener('dragover', (e) => {
      const d = window.__kaniDragBookmark;
      if (!d || !d.url) return;
      e.preventDefault();
      e.stopPropagation();
      dockEl.classList.add('drop');
    });
    dockEl.addEventListener('dragleave', (e) => {
      if (!dockEl.contains(e.relatedTarget)) dockEl.classList.remove('drop');
    });
    dockEl.addEventListener('drop', (e) => {
      dockEl.classList.remove('drop');
      const d = window.__kaniDragBookmark;
      if (!d || !d.url) return;
      e.preventDefault();
      e.stopPropagation();
      window.__kaniDragBookmark = null;
      document.body.classList.remove('bm-dragging');
      const cur = dockGet();
      if (!cur.some((x) => x.url === d.url)) {
        dockSet([...cur, { name: d.title || hostOf(d.url) || 'Site', url: d.url }]);
        dockG.draw(true);
      }
    });
    const dockRow = h('div', { class: 'gs-dockrow' }, dockEl);
    addOut = addEsc = () => {}; // a picker left open on a home that was redrawn is gone with it
    let adder = null; // the + picker, while it is open: { el, paint, g (whose tiles), at (a fence's box), focus }
    // A row of tiles that can be added to and taken from: the dock, and each fence. word() is its name in a sentence
    // ("the dock", "Dev"). undo is the last one taken off, with where it was; fresh, the address just pinned (its
    // tile pops in once). draw(true): something changed at the end of the row.
    const group = (word, get, set, draw) => {
      const g = { word, get, undo: null, fresh: '' };
      let t = 0;
      g.draw = (end) => {
        draw(end);
        if (adder && adder.g === g) adder.paint(), place();
      };
      g.remove = (item) => {
        const list = get();
        const i = list.findIndex((x) => x.url === item.url && x.name === item.name);
        if (i < 0) return;
        g.undo = { item: list[i], at: i };
        list.splice(i, 1);
        set(list);
        clearTimeout(t);
        t = setTimeout(() => ((g.undo = null), g.draw()), 5000);
        g.draw(true); // the Undo pill is at the end
      };
      g.putBack = () => {
        if (!g.undo) return;
        const l = get();
        l.splice(Math.min(g.undo.at, l.length), 0, g.undo.item);
        set(l);
        g.undo = null;
        clearTimeout(t);
        g.draw();
      };
      g.pin = (name, url, icon) => {
        const list = get();
        if (list.some((x) => same(x.url, url))) return;
        list.push(pinOf({ name: name || siteName(url), url, icon: icon || iconOf(favs, url) }));
        set(list);
        g.fresh = url;
        g.draw(true);
      };
      g.rename = (item, name) => {
        const list = get();
        const hit = list.find((x) => same(x.url, item.url));
        if (hit) hit.name = name;
        else item.name = name;
        set(list);
        draw();
      };
      g.undoPill = () => (g.undo ? h('button', { class: 'gs-undo', title: 'Put it back where it was', onclick: g.putBack }, h('span', null, 'Removed ' + (g.undo.item.name || 'site')), h('b', null, 'Undo')) : null);
      return g;
    };
    const dockG = group(() => 'the dock', dockGet, dockSet, (end) => (drawDock(), end && (dockEl.scrollLeft = dockEl.scrollWidth)));
    // A site's picture: the icon it was pinned with or Kani's own saved one, else (tiles only) the public favicon,
    // else its letter. The public service answers a site it does not know with a 16px globe: that counts as none.
    const favBox = (cls, url, name, src, remote) => {
      const box = h('span', { class: cls });
      const host = hostOf(url);
      const letter = h('b', null, (name || host || '?').trim().charAt(0).toUpperCase());
      const tries = [...new Set([].concat(src))].filter(Boolean).concat(remote && host && !/^(localhost|127\.)/.test(host) ? `https://www.google.com/s2/favicons?domain=${host}&sz=64` : []);
      const next = () => {
        const s = tries.shift();
        const globe = (e) => /google\.com\/s2\/favicons/.test(s) && e.target.naturalWidth <= 16 && next();
        box.replaceChildren(s ? h('img', { src: s, alt: '', draggable: 'false', onerror: next, onload: globe }) : letter);
      };
      next();
      return box;
    };
    // The icon of the open tab that is on this site, if one is.
    const tabIcon = (url) => {
      const host = hostOf(url);
      const t = host && o.tabs ? (o.tabs() || []).find((x) => x && x.favicon && hostOf(x.url) === host) : null;
      return t ? t.favicon : '';
    };
    // Rename (right-click a tile): a small box by the tile. Enter or a press outside keeps the name, Esc leaves it.
    const renameTile = (item, g, rect) => {
      document.querySelectorAll('.gs-rename-pop').forEach((x) => x.remove());
      const inp = h('input', { class: 'gs-pick-q', type: 'text', value: item.name || '', maxlength: '28', placeholder: 'Name', spellcheck: 'false', 'aria-label': 'Name of this shortcut' });
      const saveBtn = h('button', { class: 'gs-pick-go', type: 'button' }, 'Save');
      const pop = h('div', { class: 'gs-rename-pop', role: 'dialog', 'aria-label': 'Rename' }, inp, saveBtn);
      let done = false;
      const finish = (keep) => {
        if (done) return;
        done = true;
        document.removeEventListener('mousedown', onOut, true);
        pop.remove();
        const v = inp.value.trim();
        if (keep && v && v !== item.name) g.rename(item, v);
      };
      const onOut = (e) => !pop.contains(e.target) && finish(true);
      saveBtn.addEventListener('mousedown', (e) => e.preventDefault());
      saveBtn.addEventListener('click', (e) => (e.stopPropagation(), finish(true)));
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.preventDefault(), finish(true);
        else if (e.key === 'Escape') e.preventDefault(), finish(false);
      });
      pop.addEventListener('click', (e) => e.stopPropagation());
      pop.addEventListener('contextmenu', (e) => e.stopPropagation());
      document.body.appendChild(pop);
      popAt(pop, rect);
      setTimeout(() => document.addEventListener('mousedown', onOut, true), 0);
      const takeFocus = () => {
        if (done || !inp.isConnected) return;
        inp.focus();
        inp.select();
      };
      takeFocus();
      requestAnimationFrame(takeFocus);
      setTimeout(takeFocus, 40);
    };
    // The tile's place is read at the right-click: it may be drawn again while the menu is open.
    const tileMenu = (item, g, el) => {
      const rect = el.getBoundingClientRect();
      return o.menu && o.menu([
        ['Open in a new tab', () => openBg(item.url)],
        ['Rename', () => renameTile(item, g, rect)],
        '-',
        ['Remove from ' + g.word(), () => g.remove(item)],
      ]);
    };
    const tile = (item, g) => {
      const go = (e) => (e.ctrlKey || e.metaKey ? openBg(item.url) : leaveTo(item.url, e));
      return h(
        'div',
        {
          class: 'gs-app' + (g.fresh && item.url === g.fresh ? ' fresh' : ''),
          title: item.url + '\nClick opens · Ctrl+click or middle click opens it behind · right-click for more',
          tabindex: '0',
          onclick: go,
          onmousedown: (e) => e.button === 1 && e.preventDefault(), // no scroll puck under a middle click
          onauxclick: (e) => e.button === 1 && (e.preventDefault(), e.stopPropagation(), openBg(item.url)),
          onkeydown: (e) => (e.key === 'Enter' ? go(e) : e.key === 'Delete' && g.remove(item)),
          oncontextmenu: (e) => (e.preventDefault(), e.stopPropagation(), tileMenu(item, g, e.currentTarget)),
        },
        favBox('gs-ico', item.url, item.name, [item.icon, tabIcon(item.url), iconOf(favs, item.url)], true),
        h('span', { class: 'gs-lbl' }, item.name || hostOf(item.url)),
      );
    };

    // The + picker: a panel by the dock (above it) or by a fence (under it), on whichever side has the room. One field searches the open tabs, the
    // bookmarks and history at once (each row says which it is from); an address typed there is a row of its own (Add "…") and Enter pins it.
    // One row per page, and no two rows that read the same (same title on the same site): the first, the newest, stays.
    const uniq = (list) => {
      const seen = new Set();
      return list.filter((r) => {
        if (!r.url) return false;
        const k = rowKey(r.url);
        const looks = '\n' + String(r.title || '').trim().toLowerCase() + '\n' + hostOf(r.url);
        if (seen.has(k) || seen.has(looks)) return false;
        return seen.add(k), seen.add(looks), true;
      });
    };
    const flatMarks = (tree, icons) => {
      const out = [];
      const walk = (nodes) => nodes.forEach((n) => (n.children ? walk(n.children) : n.url && !/placeholder\.url/.test(n.url) && out.push({ title: n.title || hostOf(n.url), url: n.url, icon: iconOf(icons, n.url), named: true })));
      walk(Array.isArray(tree) ? tree : []);
      return uniq(out);
    };
    const pageRows = (list, icon) => uniq((list || []).filter((v) => v && /^(https?|file):/i.test(v.url || '')).map((v) => ({ title: v.title || v.url, url: v.url, icon: v[icon] || iconOf(favs, v.url) })));
    const load = {
      marks: () => api.invoke('marks:get').then((r) => (r && r.icons && (favs = r.icons), flatMarks(r && r.tree, (r && r.icons) || {}))),
      // with words, main searches the whole history; rows found only inside a page's text (snip) are left out
      history: (q) => api.invoke('history', q || '').then((rows) => pageRows((rows || []).filter((v) => !v.snip), 'icon')),
    };
    // A row's title as he would read it: the page's own, or (a page with no title, listed by its address) the
    // site's word and the end of the path.
    const rowTitle = (r) => {
      const t = String(r.title || '').replace(/\s+/g, ' ').trim();
      if (r.custom || (t && !/^[a-z][\w+.-]*:\/\//i.test(t) && !urlLike(t))) return t;
      let path = '';
      try { path = decodeURIComponent(new URL(r.url).pathname).replace(/^\/+|\/+$/g, '').split('/').slice(-2).join(' / ').replace(/[-_]+/g, ' '); } catch {}
      return siteName(r.url) + (path ? ' · ' + path : '');
    };
    const place = () => {
      if (!adder) return;
      const el = adder.el;
      const a = (adder.at || dockEl).getBoundingClientRect();
      const wr = wrap.getBoundingClientRect();
      // the room it may use: what shows of home, 12px in from every edge
      const x0 = Math.max(wr.left, 0) + 12;
      const x1 = Math.min(wr.right, window.innerWidth) - 12;
      const top = Math.max(wr.top, 0) + 12;
      const foot = Math.min(wr.bottom, window.innerHeight) - 12;
      // the real bar is drawn over home, so the picker stays off it where that still leaves it room
      const bar = dispatch.getBoundingClientRect();
      const y0 = bar.height && bar.bottom <= a.top && a.top - 8 - (bar.bottom + 12) >= 240 ? Math.max(top, bar.bottom + 12) : top;
      const y1 = bar.height && bar.top >= a.bottom && bar.top - 12 - (a.bottom + 8) >= 240 ? Math.min(foot, bar.top - 12) : foot;
      const above = a.top - 8 - y0;
      const below = y1 - a.bottom - 8;
      const want = adder.at ? 400 : 420;
      // the dock's opens above it and a fence's under it; either goes to the other side when its own is too short
      const first = adder.at ? below : above;
      const flip = first < Math.min(want, 260) && (adder.at ? above : below) > first;
      const up = adder.at ? flip : !flip;
      el.classList.toggle('up', up);
      el.style.setProperty('--gs-pick-h', Math.max(180, Math.min(want, Math.round(up ? above : below))) + 'px');
      const w = el.offsetWidth;
      const t = el.offsetHeight;
      // a fence's starts at the fence's left; the dock's ends at the dock's right (where + is), centred on a short dock
      const left = adder.at ? a.left : a.width < w ? a.left + a.width / 2 - w / 2 : a.right - w;
      const x = Math.max(x0, Math.min(left, x1 - w));
      const y = Math.max(top, Math.min(up ? a.top - 8 - t : a.bottom + 8, foot - t));
      el.style.left = Math.round(x - wr.left + wrap.scrollLeft) + 'px';
      el.style.top = Math.round(y - wr.top + wrap.scrollTop) + 'px';
      // no side kept it off the search field: the real bar steps out while the picker lies over it (.over, in ui.css)
      const sl = slot.getBoundingClientRect();
      el.classList.toggle('over', !!sl.width && x < sl.right && x + w > sl.left && y < sl.bottom && y + t > sl.top);
    };
    const closeAdder = (refocus) => {
      if (!adder) return;
      const was = adder;
      was.el.remove();
      adder = null;
      addOut = addEsc = () => {};
      was.g.draw();
      if (refocus === true) was.focus();
    };
    // g: whose tiles (the dock, or a fence). at: the fence's box, which the picker opens beside; the dock's opens by the dock.
    const openAdder = (g = dockG, at = null) => {
      const mine = adder && adder.g === g;
      closeAdder();
      if (mine) return;
      const input = h('input', { class: 'gs-pick-q', placeholder: 'Search, or type an address', spellcheck: 'false' });
      const listEl = h('div', { class: 'gs-pick-list' });
      const el = h('div', { class: 'gs-pick', role: 'dialog', 'aria-label': 'Add a site to ' + g.word() }, input, listEl);
      const home = at || dockEl;
      const me = (adder = { el, g, at, paint: () => paint(), focus: () => home.querySelector('.gs-add') && home.querySelector('.gs-add').focus() });
      let rows = []; // what the list shows now
      let sel = 0;
      let found = null; // History as main found it for the words typed: { q, rows }
      let findT = 0;
      let seq = 0;

      const act = (r) => {
        if (r.custom) return g.pin('', r.url), closeAdder(true);
        const cur = g.get().find((x) => same(x.url, r.url));
        // the tile takes the row's own name (a bookmark's, or the page title's first part) and the icon the row shows
        if (cur) g.remove(cur);
        else g.pin(tidyTitle(r.title), r.url, r.icon || tabIcon(r.url));
        input.focus();
      };
      const rowEl = (r, i, on) =>
        h(
          'button',
          { class: 'gs-pick-row' + (i === sel ? ' sel' : '') + (on ? ' in' : ''), title: r.url + (r.custom ? '\nEnter adds it to ' + g.word() : on ? '\nIn ' + g.word() + '. Click takes it off (Undo puts it back).' : '\nClick adds it to ' + g.word()), onclick: () => ((sel = i), act(r)) },
          r.custom ? h('span', { class: 'gs-pick-fav' }, h('b', null, '+')) : favBox('gs-pick-fav', r.url, rowTitle(r), r.icon),
          h('span', { class: 'gs-pick-t' }, rowTitle(r)),
          h('span', { class: 'gs-pick-h' }, r.custom ? 'New site' : hostOf(r.url) || 'File'),
          r.custom ? null : h('span', { class: 'gs-pick-src' }, r.src),
          h('span', { class: 'gs-pick-mark' }, r.custom ? 'Enter' : on ? '✓' : '+'),
        );
      const paint = () => {
        const q = input.value.trim();
        const pinned = g.get();
        const isIn = (u) => pinned.some((x) => same(x.url, u));
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        const hit = (r) => words.every((w) => (r.title + ' ' + r.url).toLowerCase().includes(w));
        // nothing typed: a few of each, so the open tabs do not push the rest out of sight
        const from = (list, src, few) => (list || []).filter(hit).slice(0, q ? 80 : few).map((r) => ({ ...r, src }));
        const hist = q && found && found.q === q ? found.rows : addSeen.history;
        // one page, one row: the open tab wins over the bookmark, the bookmark over history
        rows = uniq([...from(pageRows(o.tabs ? o.tabs() : [], 'favicon'), 'Tab', 8), ...from(addSeen.marks, 'Bookmark', 40), ...from(hist, 'History', 40)]).slice(0, 80);
        const addRow = (u) => ({ custom: true, title: 'Add "' + bare(u) + '"', url: u });
        const at = (u) => rows.findIndex((r) => rowKey(r.url) === rowKey(u));
        const typed = urlLike(q);
        // one bare word (github) is offered as word.com, under whatever it found
        const guess = !typed && /^[a-z0-9-]{2,}$/i.test(q) ? fixUrl(q + '.com') : '';
        if (typed) {
          const i = at(typed);
          if (i > 0) rows.unshift(...rows.splice(i, 1));
          else if (i < 0 && !isIn(typed)) rows.unshift(addRow(typed));
        } else if (guess && at(guess) < 0 && !isIn(guess)) rows.push(addRow(guess));
        sel = Math.max(0, Math.min(sel, rows.length - 1));
        if (!rows.length) {
          const msg = !q ? (addSeen.marks && addSeen.history ? 'Nothing to pick from yet. Type an address, like example.com.' : 'Loading…') : typed ? 'Already in ' + g.word() + '.' : 'Nothing matches. Type an address, like example.com, and press Enter.';
          return listEl.replaceChildren(h('div', { class: 'gs-empty' }, msg));
        }
        listEl.replaceChildren(...rows.map((r, i) => rowEl(r, i, isIn(r.url))));
      };
      const find = () => {
        clearTimeout(findT);
        const q = input.value.trim();
        if (!q || urlLike(q)) return;
        findT = setTimeout(() => {
          const mine = ++seq;
          load.history(q).then((r) => mine === seq && adder === me && ((found = { q, rows: r }), paint())).catch(() => {});
        }, 140);
      };
      // The lists it showed last time are drawn at once; the fresh ones replace them when main answers.
      const refresh = () => {
        paint();
        for (const k of ['marks', 'history'])
          load[k]()
            .then((r) => ((addSeen[k] = r), adder === me && paint()))
            .catch(() => addSeen[k] || ((addSeen[k] = []), adder === me && paint()));
      };
      input.addEventListener('input', () => ((sel = 0), paint(), find()));
      el.addEventListener('keydown', (e) => {
        e.stopPropagation(); // Kani's own keys (Enter, arrows, Delete) are for the page under it
        if (e.target !== input) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!rows.length) return;
          sel = (sel + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
          [...listEl.children].forEach((x, i) => x.classList.toggle('sel', i === sel));
          listEl.children[sel].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter' && rows[sel]) act(rows[sel]);
      });
      el.addEventListener('contextmenu', (e) => e.stopPropagation()); // the field's own cut/copy/paste, not the home menu
      addOut = (e) => el.isConnected && !el.contains(e.target) && !home.contains(e.target) && closeAdder();
      addEsc = (e) => el.isConnected && (e.preventDefault(), e.stopPropagation(), closeAdder(true));
      wrap.append(el);
      g.draw();
      refresh();
      place();
      setTimeout(() => input.focus(), 0);
    };
    const drawDock = () => {
      const apps = dockGet().map((x) => tile(x, dockG));
      dockG.fresh = '';
      const open = !!adder && adder.g === dockG;
      const add = h('button', { class: 'gs-add' + (open ? ' open' : ''), title: open ? 'Close (Esc)' : 'Add a site to the dock', onclick: () => openAdder() }, '+');
      const undoBtn = dockG.undoPill();
      dockEl.replaceChildren(...(apps.length ? apps : [h('span', { class: 'gs-empty' }, 'Pin a site with +')]), h('span', { class: 'gs-sep' }), add, ...(undoBtn ? [undoBtn] : []));
      if (editing) frames();
    };
    drawDock();
    let fillFences = () => {};
    const fillIcons = () => {
      const fill = (list) => list.reduce((n, x) => (x.icon ? n : (x.icon = tabIcon(x.url) || iconOf(favs, x.url)) ? n + 1 : (delete x.icon, n)), 0);
      const d = dockGet();
      if (fill(d)) dockSet(d), dockG.draw();
      fillFences(fill);
    };
    afterPaint(() => api.invoke('marks:get').then((r) => ((favs = (r && r.icons) || favs), fillIcons())).catch(() => {}));

    const aura = h('div', { class: 'gs-aura', 'aria-hidden': 'true' }, h('i'), h('i'));
    const flowBtn = h('button', { class: 'gs-flow', title: 'Slow light behind home, on or off' }, 'Flow');
    const drawFlow = (on) => (wrap.classList.toggle('flow', on), flowBtn.classList.toggle('on', on));
    flowBtn.onclick = () => {
      const on = !wrap.classList.contains('flow');
      flowSet(on);
      drawFlow(on);
    };
    const editBtn = h('button', { class: 'gs-editbtn', title: 'Move things around, add fences of shortcuts, change the tile size' }, 'Edit');
    // still: the first layout is set at once, nothing glides into place on a new tab
    wrap = h('div', { class: 'gs still fold-left' + (folded.right ? ' fold-right' : '') }, aura, center, right, dockRow, h('div', { class: 'gs-corner' }, editBtn, flowBtn));
    drawFlow(flowGet());

    /* ---------- edit mode: move the blocks, fences, tile size ---------- */
    // Off, none of this costs anything: no grid, no frames, no listeners; a home nobody rearranged has no moves to apply.
    let L = layoutGet();
    let last = JSON.stringify(L);
    let drawBar = () => {};
    // Every change to the layout ends here. what: the change in a few words, for the Undo button (false: not one
    // he made, nothing to undo). key: a run of the same change (typing a fence's name) is one step.
    const save = (what, key) => {
      rebase();
      const now = JSON.stringify(L);
      if (now === last) return;
      const top = hist[hist.length - 1];
      if (what !== false && !(key && top && top.key === key)) {
        hist.push({ s: last, what: what || 'the last change', key });
        if (hist.length > 40) hist.shift();
      }
      last = now;
      cacheSet(LAYOUT_KEY, L);
      // the Undo button wakes with the first change (not while a name is being typed: the bar is left alone then)
      if (editing && !top && !key) drawBar();
    };
    // The wallpaper: one layer behind everything on home, washed with the Look's colour when Sync tint is on.
    const wall = h('div', { class: 'gs-wall', 'aria-hidden': 'true' });
    wrap.prepend(wall);
    const drawWall = () => {
      wrap.classList.toggle('walled', !!L.wallpaper);
      wall.classList.toggle('tint', L.wallpaperTint);
      const src = L.wallpaper ? 'wallpapers/' + L.wallpaper + '.jpg' : '';
      if (wall.dataset.src === src) return;
      wall.dataset.src = src;
      wall.replaceChildren(...(src ? [h('img', { src, alt: '', draggable: 'false', onload: (e) => e.target.classList.add('in'), onerror: (e) => e.target.remove() })] : []));
    };
    drawWall();
    const drawSize = () => wrap.style.setProperty('--gs-ico', SIZES[L.size] + 'px');
    drawSize();
    // The two blocks that move. parts: what is measured (the centre column is as tall as home; its content is not).
    const BLOCKS = {
      center: { el: center, label: 'Clock + Search', parts: () => [...center.children], frame: null },
      dock: { el: dockRow, label: 'Shortcut Dock', parts: () => [dockEl], frame: null },
    };
    const shiftOf = (el) => {
      const m = getComputedStyle(el).translate.match(/-?\d+(\.\d+)?/g);
      return m ? [+m[0], +(m[1] || 0)] : [0, 0];
    };
    // Where a block's content sits when it has not been moved, in home's own coordinates (scrolling included).
    const baseBox = (k) => {
      const b = BLOCKS[k];
      const wr = wrap.getBoundingClientRect();
      const [sx, sy] = shiftOf(b.el);
      let l = Infinity, t = Infinity, r = -Infinity, u = -Infinity;
      for (const p of b.parts()) {
        const q = p.getBoundingClientRect();
        if (!q.width && !q.height) continue;
        (l = Math.min(l, q.left)), (t = Math.min(t, q.top)), (r = Math.max(r, q.right)), (u = Math.max(u, q.bottom));
      }
      if (l === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
      return { x: l - sx - wr.left + wrap.scrollLeft, y: t - sy - wr.top + wrap.scrollTop, w: r - l, h: u - t };
    };
    // The room things may be put in: home as it shows, or all of it where the narrow layouts scroll.
    const room = () => {
      const d = baseBox('dock');
      return { w: wrap.clientWidth, h: Math.max(wrap.clientHeight, Math.round(d.y + d.h) + 16) };
    };
    // The move that puts a block's corner on the grid with all of it inside home.
    // A block not moved sideways stays in its own centred column (snapping it to the grid would pull it off centre).
    const settleAt = (want, b, rm) => ({ x: want.x ? onGrid(b.x + want.x, b.w, rm.w) - b.x : 0, y: onGrid(b.y + want.y, b.h, rm.h) - b.y });
    // Another monitor, another window size. What is stored is where things were put at one size of home (L.ref).
    // At any other size the whole arrangement moves as one piece with Clock + Search, which the layout itself keeps
    // in the middle: the dock and the fences keep their distances to it and to each other, in pixels (tiles do not
    // change size with the window, so positions scaled by the window's size pulled the arrangement apart: a dock put
    // just over the date flew to the top on a smaller monitor, fences dropped to the bottom right). A thing put
    // against an edge of home (within EDGE of it) stays that far from that edge instead. Then all of it is kept inside.
    const shown = {}; // how far each block is moved as it shows now
    const measure = () => (wrap.clientWidth > 0 && wrap.clientHeight > 0 ? { w: wrap.clientWidth, h: wrap.clientHeight, base: { center: baseBox('center'), dock: baseBox('dock') } } : null);
    const sameSize = (a, b) => Math.abs(a.w - b.w) <= 8 && Math.abs(a.h - b.h) <= 8;
    const adapt = () => {
      const now = measure();
      const ref = L.ref;
      if (!now || !ref || sameSize(ref, now)) return null;
      // Where a block sat unmoved at that size. Not written down by an older layout: worked out from how the layout
      // places them (both centred across; the dock at the bottom, Clock + Search a little above the middle).
      const was = (k) => (ref.base && ref.base[k]) || { ...now.base[k], x: now.base[k].x + (ref.w - now.w) / 2, y: now.base[k].y + (ref.h - now.h) * (k === 'dock' ? 1 : 0.46) };
      const mid = (b) => [b.x + b.w / 2, b.y + b.h / 2];
      const [ax] = mid(now.base.center);
      const [rx, ry] = mid(was('center'));
      const axis = (v, size, refRoom, nowRoom, d) => {
        const lo = v;
        const hi = refRoom - v - size;
        if (lo <= EDGE && lo <= hi) return lo;
        if (hi <= EDGE) return nowRoom - size - hi;
        return v + d;
      };
      // Up and down, a thing above Clock + Search goes with its top and one below with its bottom: the date is
      // set smaller in a smaller window, and the gap to the nearer side is the one that is seen.
      const c0 = was('center');
      const c1 = now.base.center;
      const dy = (y, h) => (y + h / 2 < ry ? c1.y - c0.y : c1.y + c1.h - c0.y - c0.h);
      return { now, was, at: (x, y, w, h) => ({ x: axis(x, w, ref.w, now.w, ax - rx), y: axis(y, h, ref.h, now.h, dy(y, h)) }) };
    };
    const inside = (v0, size, room) => Math.max(0, Math.min(Math.round(v0), Math.floor(room - size)));
    // A change made at another size than the layout was arranged at: what the change did not touch is written again
    // as it shows now, so everything stored is for one size of home. Nothing moves on screen.
    const geo = (l) => JSON.stringify([l.pos, l.fences.map((f) => [f.id, f.x, f.y, f.w, f.h])]);
    const rebase = () => {
      const now = measure();
      if (!now) return;
      let old;
      try { old = JSON.parse(last); } catch { return; }
      const round = (b) => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) });
      const ref = { w: now.w, h: now.h, base: { center: round(now.base.center), dock: round(now.base.dock) } };
      if (!L.ref) return void (L.ref = ref);
      if (geo(old) === geo(L)) return;
      if (!sameSize(L.ref, now)) {
        for (const k in L.pos) {
          const o = old.pos && old.pos[k];
          if (o && o.x === L.pos[k].x && o.y === L.pos[k].y && shown[k]) L.pos[k] = { ...shown[k] };
        }
        for (const f of L.fences) {
          const o = (old.fences || []).find((x) => x.id === f.id);
          const v = fenceEls.get(f.id);
          if (o && v && o.x === f.x && o.y === f.y) (f.x = parseFloat(v.el.style.left) || 0), (f.y = parseFloat(v.el.style.top) || 0);
        }
      }
      L.ref = ref;
    };
    const shift = (k, p) => {
      shown[k] = { x: (p && p.x) || 0, y: (p && p.y) || 0 };
      const v = p && (p.x || p.y) ? p.x + 'px ' + p.y + 'px' : '';
      BLOCKS[k].el.style.translate = v;
      if (BLOCKS[k].frame) BLOCKS[k].frame.style.translate = v;
    };
    frames = () => {
      for (const k in BLOCKS) {
        const fr = BLOCKS[k].frame;
        if (!fr) continue;
        const q = baseBox(k);
        Object.assign(fr.style, { left: Math.round(q.x - 8) + 'px', top: Math.round(q.y - 8) + 'px', width: Math.round(q.w + 16) + 'px', height: Math.round(q.h + 16) + 'px' });
      }
    };
    const fenceEls = new Map(); // id -> { el, draw }
    const placeFence = (f, ad = adapt()) => {
      const v = fenceEls.get(f.id);
      if (!v) return;
      const rm = wrap.clientWidth ? room() : null;
      // a width he dragged it to: tiles wrap inside it, and a narrower home narrows it
      v.el.style.width = f.w ? f.w + 'px' : '';
      v.el.style.height = f.h ? f.h + 'px' : '';
      v.el.style.maxWidth = f.w ? 'calc(100% - 24px)' : '';
      const { x: fx, y: fy } = ad ? ad.at(f.x, f.y, v.el.offsetWidth, v.el.offsetHeight) : f;
      // kept inside home but not re-snapped: drags already land on the grid, and Tidy's even gaps must stay even
      v.el.style.left = (rm ? inside(fx, v.el.offsetWidth, rm.w) : fx) + 'px';
      v.el.style.top = (rm ? inside(fy, v.el.offsetHeight, rm.h) : fy) + 'px';
    };
    // Everything back inside home after it changed size (what is stored is kept: a wider home gets it back).
    const fit = () => {
      if (!wrap.clientWidth) return;
      const keys = Object.keys(L.pos);
      // A layout that never said what size it was arranged at (from before 12-06): the size it shows at now is taken
      // as that, so it holds from here on without him having to move anything first.
      if (!L.ref && (keys.length || L.fences.length) && !wrap.classList.contains('still')) {
        const was = JSON.stringify(L);
        rebase();
        if (L.ref && was === last) cacheSet(LAYOUT_KEY, L), (last = JSON.stringify(L));
      }
      const ad = adapt();
      if (keys.length) {
        const rm = room();
        for (const k of keys) {
          const p = L.pos[k];
          if (!ad) {
            shift(k, settleAt({ x: p.x || 0, y: p.y || 0 }, baseBox(k), rm));
            continue;
          }
          const b = ad.now.base[k];
          const r = ad.was(k);
          const to = ad.at(r.x + (p.x || 0), r.y + (p.y || 0), b.w, b.h);
          // one not moved sideways stays in its own centred column
          shift(k, { x: p.x ? inside(to.x, b.w, rm.w) - Math.round(b.x) : 0, y: inside(to.y, b.h, rm.h) - Math.round(b.y) });
        }
      }
      for (const f of L.fences) placeFence(f, ad);
      if (editing) frames();
    };
    // Subtle center alignment guides shown only while dragging near horizontal or vertical center.
    const guideX = h('div', { class: 'gs-guide gs-guide-x', 'aria-hidden': 'true' });
    const guideY = h('div', { class: 'gs-guide gs-guide-y', 'aria-hidden': 'true' });
    wrap.append(guideX, guideY);
    const showGuides = (cx, cy) => {
      guideX.classList.toggle('on', !!cx);
      guideY.classList.toggle('on', !!cy);
    };
    // A drag from a press on its handle: onMove gets how far the pointer went. The real bar follows frame by frame.
    let dragging = false;
    const drag = (e, onMove, onEnd) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const el = e.currentTarget;
      const x0 = e.clientX;
      const y0 = e.clientY;
      const held = el.closest('.gs-fence, .gs-grab');
      try { el.setPointerCapture(e.pointerId); } catch {}
      wrap.classList.add('dragging');
      if (held) held.classList.add('lifted');
      dragging = true;
      const tick = () => dragging && (align(), requestAnimationFrame(tick));
      requestAnimationFrame(tick);
      const move = (ev) => onMove(ev.clientX - x0, ev.clientY - y0);
      const up = () => {
        if (!dragging) return;
        for (const n of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) el.removeEventListener(n, n === 'pointermove' ? move : up);
        dragging = false;
        showGuides(false, false);
        wrap.classList.remove('dragging');
        if (held) held.classList.remove('lifted');
        onEnd();
        settle();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
    };
    const grabBlock = (k) => (e) => {
      const b = baseBox(k);
      const rm = room();
      // from where it shows (at another size than it was arranged at, that is not what is stored)
      const from = shown[k] || L.pos[k] || { x: 0, y: 0 };
      drag(e, (dx, dy) => {
        const p = settleAt({ x: from.x + dx, y: from.y + dy }, b, rm);
        const cx = Math.abs(b.x + p.x + b.w / 2 - rm.w / 2) <= 14;
        const cy = Math.abs(b.y + p.y + b.h / 2 - rm.h / 2) <= 14;
        if (cx) p.x = Math.round(rm.w / 2 - b.w / 2 - b.x);
        if (cy) p.y = Math.round(rm.h / 2 - b.h / 2 - b.y);
        showGuides(cx, cy);
        shift(k, (L.pos[k] = p));
      }, () => save('moved ' + BLOCKS[k].label));
    };

    // Fences: named boxes of shortcuts he puts anywhere on home. Tiles work as in the dock (middle click opens behind).
    const dropFence = (f) => {
      if (adder && adder.at === fenceEls.get(f.id).el) closeAdder();
      L.fences = L.fences.filter((x) => x !== f);
      save('deleted ' + f.name);
      fenceEls.get(f.id).el.remove();
      fenceEls.delete(f.id);
    };
    const mkFence = (f) => {
      const el = h('div', { class: 'gs-fence' });
      const g = group(() => f.name || 'this fence', () => f.items, (list) => ((f.items = list), save('changed the shortcuts in ' + f.name)), () => draw());
      const grab = (e) => {
        if (!editing || e.target.closest('button, input')) return;
        const fx = parseFloat(el.style.left) || 0;
        const fy = parseFloat(el.style.top) || 0;
        const rm = room();
        const move = (dx, dy) => {
          let nx = onGrid(fx + dx, el.offsetWidth, rm.w);
          let ny = onGrid(fy + dy, el.offsetHeight, rm.h);
          const cx = Math.abs(nx + el.offsetWidth / 2 - rm.w / 2) <= 14;
          const cy = Math.abs(ny + el.offsetHeight / 2 - rm.h / 2) <= 14;
          if (cx) nx = Math.round(rm.w / 2 - el.offsetWidth / 2);
          if (cy) ny = Math.round(rm.h / 2 - el.offsetHeight / 2);
          showGuides(cx, cy);
          f.x = nx;
          f.y = ny;
          el.style.left = f.x + 'px';
          el.style.top = f.y + 'px';
          if (adder && adder.g === g) place();
        };
        drag(e, move, () => save('moved ' + f.name));
      };
      // What its tiles measure: one tile's width, the gap between two, and the fence's own padding and border.
      const tileFit = () => {
        const tiles = [...el.querySelectorAll('.gs-fence-body > .gs-app')];
        if (!tiles.length) return null;
        const cs = getComputedStyle(el);
        const gap = parseFloat(getComputedStyle(tiles[0].parentNode).columnGap) || 0;
        const side = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, k) => sum + (parseFloat(cs[k]) || 0), 0);
        return { n: tiles.length, cols: tiles.filter((t) => t.offsetTop === tiles[0].offsetTop).length, width: (cols) => Math.ceil(cols * tiles[0].offsetWidth + (cols - 1) * gap + side) };
      };
      // The handles on its edges and corners (d: n, s, e, w or two of them). The side in the hand follows the pointer
      // a grid step at a time and the side across from it stays where it is. The right and bottom sides also catch on
      // the sizes that fit the tiles exactly (no spare strip, no scroll bar) when the pointer is within half a step.
      const size = (d) => (e) => {
        e.stopPropagation();
        const w0 = el.offsetWidth;
        const h0 = el.offsetHeight;
        const left = parseFloat(el.style.left) || 0;
        const top = parseFloat(el.style.top) || 0;
        const rm = room();
        const maxW = Math.max(FENCE_MIN, Math.floor((rm.w - left - 12) / GRID) * GRID);
        const maxH = Math.max(FENCE_MINH, Math.floor((rm.h - top - 12) / GRID) * GRID);
        const fitW = tileFit();
        const near = (v, to) => Math.abs(v - to) <= GRID / 2;
        // a left or right side alone, on a fence just as tall as its tiles: it stays that tall as they wrap (no scroll bar)
        if (f.h && !/[ns]/.test(d)) {
          el.style.height = '';
          if (el.offsetHeight === h0) delete f.h;
          else el.style.height = f.h + 'px';
        }
        const move = (dx, dy) => {
          if (d.includes('e')) {
            let w = snap(w0 + dx);
            if (fitW) for (let c = 1; c <= fitW.n; c++) if (near(w0 + dx, fitW.width(c))) w = fitW.width(c);
            f.w = Math.max(FENCE_MIN, Math.min(w, maxW));
          } else if (d.includes('w')) {
            f.x = Math.max(0, Math.min(snap(left + dx), Math.floor((left + w0 - FENCE_MIN) / GRID) * GRID));
            f.w = left + w0 - f.x;
            el.style.left = f.x + 'px';
          }
          if (f.w) (el.style.width = f.w + 'px'), (el.style.maxWidth = 'calc(100% - 24px)');
          if (d.includes('s')) {
            // as tall as its tiles need at this width
            el.style.height = '';
            const need = el.offsetHeight;
            f.h = Math.max(FENCE_MINH, Math.min(near(h0 + dy, need) ? need : snap(h0 + dy), maxH));
          } else if (d.includes('n')) {
            f.y = Math.max(0, Math.min(snap(top + dy), Math.floor((top + h0 - FENCE_MINH) / GRID) * GRID));
            f.h = top + h0 - f.y;
            el.style.top = f.y + 'px';
          }
          if (f.h) el.style.height = f.h + 'px';
          if (adder && adder.g === g) place();
        };
        el.classList.add('sizing');
        drag(e, move, () => (el.classList.remove('sizing'), save('resized ' + f.name), placeFence(f)));
      };
      // Double-click on the corner: the fence closes snugly round its tiles, in the columns they are in now.
      const fitTiles = () => {
        const t = tileFit();
        delete f.h;
        delete f.w;
        if (t) f.w = Math.max(FENCE_MIN, t.width(t.cols));
        save('fitted ' + f.name + ' to its tiles');
        placeFence(f);
      };
      // No "are you sure": Undo in the bar (Ctrl+Z) brings the fence and its shortcuts back.
      const del = () => dropFence(f);
      const draw = () => {
        const open = !!adder && adder.g === g;
        const name = editing
          ? h('input', {
              class: 'gs-fence-name',
              value: f.name,
              size: String(Math.max(3, f.name.length)),
              maxlength: '24',
              spellcheck: 'false',
              title: 'Rename',
              'aria-label': 'Fence name',
              oninput: (e) => {
                f.name = e.target.value.trim() || 'Fence';
                e.target.size = Math.max(3, e.target.value.length);
                const tab = el.querySelector(':scope > .gs-tab');
                if (tab) tab.lastChild.textContent = f.name;
                save('renamed a fence', 'name:' + f.id);
              },
              onkeydown: (e) => (e.stopPropagation(), e.key === 'Enter' && e.target.blur()),
              oncontextmenu: (e) => e.stopPropagation(),
            })
          : h('span', { class: 'gs-fence-name' }, f.name);
        const add = h('button', { class: 'gs-add' + (open ? ' open' : ''), title: open ? 'Close (Esc)' : 'Add a site to ' + g.word(), onclick: () => openAdder(g, el) }, '+');
        const x = editing
          ? h('button', { class: 'gs-fence-x', title: 'Delete this fence (Ctrl+Z brings it back)', 'aria-label': 'Delete ' + f.name, onclick: del }, '×')
          : null;
        const tiles = f.items.map((it) => tile(it, g));
        g.fresh = '';
        el.replaceChildren(
          ...[
            h('div', { class: 'gs-fence-head', onpointerdown: grab }, name, add, x),
            h('div', { class: 'gs-fence-body' }, ...(tiles.length ? tiles : [h('span', { class: 'gs-empty' }, 'Add a site with +')]), g.undoPill()),
            ...(editing ? ['n', 's', 'e', 'w', 'nw', 'ne', 'sw'].map((d) => h('i', { class: 'gs-fence-edge ' + d, 'aria-hidden': 'true', onpointerdown: size(d) })) : []),
            editing ? h('i', { class: 'gs-fence-size', title: 'Drag to resize · double-click fits it to its tiles', onpointerdown: size('se'), ondblclick: fitTiles }) : null,
            // the same tab on the top edge as Clock + Search and the dock (the head still drags too)
            editing ? h('span', { class: 'gs-tab', title: 'Drag to move ' + f.name, onpointerdown: grab }, h('i', { class: 'gs-grip', 'aria-hidden': 'true' }), f.name) : null,
          ].filter(Boolean),
        );
        placeFence(f);
      };
      fenceEls.set(f.id, { el, draw, tileFit });
      el.addEventListener('dragover', (e) => {
        const d = window.__kaniDragBookmark;
        if (!d || !d.url) return;
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('drop');
      });
      el.addEventListener('dragleave', (e) => {
        if (!el.contains(e.relatedTarget)) el.classList.remove('drop');
      });
      el.addEventListener('drop', (e) => {
        el.classList.remove('drop');
        const d = window.__kaniDragBookmark;
        if (!d || !d.url) return;
        e.preventDefault();
        e.stopPropagation();
        window.__kaniDragBookmark = null;
        document.body.classList.remove('bm-dragging');
        if (!f.items.some((x) => x.url === d.url)) {
          f.items.push({ name: d.title || hostOf(d.url) || 'Site', url: d.url });
          draw();
          save('added ' + (d.title || hostOf(d.url) || 'site') + ' to ' + f.name);
        }
      });
      wrap.append(el);
      draw();
      return el;
    };
    // Where a fence goes when nobody has put it anywhere: under the search block, one step along for each one.
    const spot = (i, n) => {
      const c = baseBox('center');
      const p = L.pos.center || { x: 0, y: 0 };
      const mid = c.x + p.x + c.w / 2;
      return { x: snap(n ? mid - 96 + (i - (n - 1) / 2) * 216 : mid - 96) + (n ? 0 : (i % 5) * GRID), y: snap(c.y + p.y + c.h + GRID) + (n ? 0 : (i % 5) * GRID) };
    };
    fillFences = (fill) => {
      let n = 0;
      for (const f of L.fences) if (fill(f.items)) n++, fenceEls.get(f.id) && fenceEls.get(f.id).draw();
      if (n) save(false);
    };
    const FENCE_NAMES = ['Dev', 'Social', 'Work', 'Read', 'Play'];
    const newFence = () => {
      const used = new Set(L.fences.map((f) => f.name));
      const n = L.fences.length;
      const f = { id: Date.now().toString(36) + n, name: FENCE_NAMES.find((x) => !used.has(x)) || 'Fence ' + (n + 1), ...spot(n), items: [] };
      L.fences.push(f);
      save('added ' + f.name);
      const input = mkFence(f).querySelector('input');
      if (input) input.focus(), input.select();
    };
    const drawFences = () => {
      for (const v of fenceEls.values()) v.el.remove();
      fenceEls.clear();
      L.fences.forEach(mkFence);
    };

    // Up next: drawn from the last copy in the first frame, asked of main after paint, the "in 18m" kept true each minute.
    const calSeen = cacheGet(CAL_CACHE) || {};
    let cal = { urls: Array.isArray(calSeen.urls) ? calSeen.urls : [], events: Array.isArray(calSeen.events) ? calSeen.events : [], errors: [] };
    let calOpen = false;
    let calBusy = false;
    let nextT = 0;
    const drawNext = () => {
      nextEl.hidden = !cal.urls.length;
      if (!cal.urls.length) return;
      const now = Date.now();
      const evs = cal.events.filter((e) => e.end >= now).slice(0, 3);
      const span = (e) => new Date(e.start).toLocaleString([], e.allDay ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) + (e.allDay || e.end <= e.start ? '' : ' to ' + new Date(e.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
      nextEl.replaceChildren(
        h('span', { class: 'gs-next-h' }, 'Up next'),
        ...(evs.length
          ? evs.map((e) => h('div', { class: 'gs-ev' + (e.start <= now ? ' now' : ''), title: e.title + '\n' + span(e) + (e.where ? '\n' + e.where : '') }, h('b', null, evWhen(e, now)), h('span', null, e.title), h('i', null, evIn(e, now))))
          : [h('span', { class: 'gs-empty' }, cal.errors.length ? 'Could not read the calendar. Its address is under Edit, Calendar.' : calBusy ? 'Reading the calendar…' : 'Nothing in the next 7 days.')]),
      );
    };
    const loadCal = () => {
      calBusy = true;
      return api
        .invoke('cal:events')
        .then((r) => {
          calBusy = false;
          if (!r || !Array.isArray(r.urls)) return;
          cal = { urls: r.urls, events: Array.isArray(r.events) ? r.events : [], errors: Array.isArray(r.errors) ? r.errors : [] };
          cacheSet(CAL_CACHE, { urls: cal.urls, events: cal.events.slice(0, 6) });
          clearInterval(nextT);
          if (cal.urls.length) nextT = setInterval(drawNext, 60e3);
        })
        .catch(() => (calBusy = false))
        .then(() => (drawNext(), fit(), settle(), editing && drawBar()));
    };
    const setCal = (urls) => {
      api.send('settings:set', { calendarUrls: urls });
      cal = { urls, events: cal.events, errors: [] };
      if (!urls.length) cal.events = [];
      loadCal();
      drawNext();
      drawBar();
      settle();
    };
    const calPanel = () => {
      const input = h('input', { class: 'gs-pick-q', placeholder: 'Paste a calendar address (https://… .ics)', spellcheck: 'false' });
      const note = h('span', { class: 'gs-meta' }, 'Google Calendar: Settings, your calendar, "Secret address in iCal format". iCloud, Outlook and Fastmail have one too.');
      const add = () => {
        const u = input.value.trim().replace(/^webcals?:\/\//i, 'https://');
        if (!/^https:\/\/[^\s/]+\.[^\s/]+\/\S+/i.test(u)) return (note.textContent = 'That needs to be the https:// address of an .ics feed.'), input.focus();
        if (cal.urls.includes(u)) return (note.textContent = 'That calendar is already here.'), input.focus();
        setCal([...cal.urls, u]);
      };
      input.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Enter' && add()));
      return h(
        'div',
        { class: 'gs-calpop', oncontextmenu: (e) => e.stopPropagation() },
        h('div', { class: 'gs-calrow' }, input, h('button', { class: 'gs-pick-go', onclick: add }, 'Add')),
        // the address is a secret: only where it lives is shown
        ...cal.urls.map((u) => {
          const err = cal.errors.find((x) => x.url === u);
          return h('div', { class: 'gs-calrow' + (err ? ' bad' : '') }, h('span', null, hostOf(u) || 'Calendar'), h('span', { class: 'gs-meta' }, err ? err.error : calBusy ? 'reading…' : 'connected'), h('button', { class: 'gs-fence-x', title: 'Remove this calendar', onclick: () => setCal(cal.urls.filter((x) => x !== u)) }, '×'));
        }),
        note,
      );
    };

    let wallOpen = false;
    const wallPanel = () =>
      h(
        'div',
        { class: 'gs-calpop gs-wallpop', oncontextmenu: (e) => e.stopPropagation() },
        h(
          'div',
          { class: 'gs-walls' },
          ...['', ...Object.keys(WALLS)].map((k) =>
            h('button', { class: 'gs-wallpick' + (L.wallpaper === k ? ' on' : ''), title: k ? WALLS[k] : 'No wallpaper: the plain Look', onclick: () => ((L.wallpaper = k), save('changed the wallpaper'), drawWall(), drawBar()) }, k ? h('img', { src: 'wallpapers/' + k + '.jpg', alt: '', draggable: 'false', loading: 'lazy' }) : h('i', { 'aria-hidden': 'true' }), h('span', null, k ? WALLS[k] : 'None')),
          ),
        ),
        h(
          'div',
          { class: 'gs-calrow' },
          h('span', null, 'Sync tint'),
          h('span', { class: 'gs-meta' }, 'Washes the picture with your Look colour'),
          h('span', { class: 'gs-eb-size gs-wall-tint' }, ...[true, false].map((v) => h('button', { class: L.wallpaperTint === v ? 'on' : '', onclick: () => ((L.wallpaperTint = v), save('changed the wallpaper tint'), drawWall(), drawBar()) }, v ? 'On' : 'Off'))),
        ),
      );

    // The bar at the top while editing: what you add, how home looks, Undo and Reset, and Done.
    const barEl = h('div', { class: 'gs-editbar', role: 'toolbar', 'aria-label': 'Edit Home' });
    const relay = () => {
      for (const k in BLOCKS) shift(k, L.pos[k]);
      drawSize();
      fit();
      settle();
      setTimeout(fit, 240); // the tiles take a moment to reach their new size
    };
    const reset = () => {
      L.pos = {};
      L.size = 'm';
      L.fences.forEach((f, i) => (delete f.w, delete f.h, Object.assign(f, spot(i, L.fences.length))));
      save('reset the layout');
      relay();
      drawBar();
    };
    // Undo (the button, or Ctrl+Z): the layout as it was before the last change: a fence deleted, a thing moved or
    // resized, a reset.
    const undo = () => {
      const u = hist.pop();
      if (!u) return;
      closeAdder();
      try { L = layoutOf(JSON.parse(u.s)); } catch { return; }
      last = JSON.stringify(L);
      cacheSet(LAYOUT_KEY, L);
      drawWall();
      drawFences();
      relay();
      drawBar();
    };
    // The Wallpaper and Calendar panels hang under the bar: never wider than home, never off its edge or its foot.
    const clampPop = () => {
      const pop = barEl.querySelector('.gs-calpop');
      if (!pop || !wrap.clientWidth) return;
      const wr = wrap.getBoundingClientRect();
      const x0 = Math.max(wr.left, 0) + 12;
      const x1 = Math.min(wr.right, window.innerWidth) - 12;
      pop.style.translate = '';
      pop.style.width = Math.min(pop.classList.contains('gs-wallpop') ? 520 : 420, x1 - x0) + 'px';
      const r = pop.getBoundingClientRect();
      const dx = r.left < x0 ? x0 - r.left : r.right > x1 ? x1 - r.right : 0;
      if (dx) pop.style.translate = 'calc(-50% + ' + Math.round(dx) + 'px) 0';
      pop.style.maxHeight = Math.max(140, Math.round(Math.min(wr.bottom, window.innerHeight) - 12 - r.top)) + 'px';
    };
    // One-click Tidy: Clock + Search and the dock back in their centred places, every fence closed snugly round its
    // tiles (an empty one as small as its name), the fences in rows under the search block with one gap between all
    // of them, each row as tall as its tallest fence and centred on the search bar. The dock steps down (and the
    // search block up, if it must) so nothing touches. Undo (Ctrl+Z) brings the old layout back.
    const tidy = () => {
      closeAdder();
      const rm = room();
      const GAP = GRID; // between fences, side by side and row to row
      const CLEAR = 2 * GRID; // from the search block's frame to the fences' tabs
      const upGrid = (v) => Math.ceil(v / GRID) * GRID;
      // 1. snug sizes, measured at the left edge (a fence near the right edge would wrap its tiles narrower there),
      //    with nothing gliding while it is measured
      const boxes = L.fences.map((f) => {
        delete f.w;
        delete f.h;
        const v = fenceEls.get(f.id);
        if (!v) return { f, w: FENCE_MIN, h: FENCE_MINH };
        const el = v.el;
        const was = el.style.left;
        el.classList.add('sizing');
        Object.assign(el.style, { left: '0px', width: '', height: '', maxWidth: '' });
        const t = v.tileFit();
        if (t) f.w = Math.max(FENCE_MIN, t.width(t.cols));
        if (f.w) el.style.width = f.w + 'px';
        const box = { f, w: Math.ceil(el.offsetWidth), h: Math.ceil(el.offsetHeight) };
        el.style.left = was;
        void el.offsetWidth; // the old place is where it glides from
        el.classList.remove('sizing');
        return box;
      });
      // 2. rows: as many as fit across home, keeping clear of its sides
      const maxRow = Math.max(FENCE_MIN, rm.w - 2 * GAP);
      const rows = [];
      for (const b of boxes) {
        const r = rows[rows.length - 1];
        if (r && r.w + GAP + b.w <= maxRow) (r.items.push(b), (r.w += GAP + b.w), (r.h = Math.max(r.h, b.h)));
        else rows.push({ items: [b], w: b.w, h: b.h });
      }
      const rowsH = rows.reduce((s, r) => s + r.h, 0) + Math.max(0, rows.length - 1) * GAP;
      // 3. room for them between the search block and the dock: lift the search block first (not under the edit
      //    bar), then step the dock down
      const c = baseBox('center');
      const d = baseBox('dock');
      const FRAME = 8; // the drag frame stands this far out from a block
      const TOP = 72; // clear of the edit bar
      const need = rows.length ? CLEAR + rowsH + CLEAR : 0;
      const short = Math.max(0, need - (d.y - FRAME - (c.y + c.h + FRAME)));
      L.pos = {};
      if (short) {
        const lift = Math.min(upGrid(short), Math.max(0, Math.floor((c.y - FRAME - TOP) / GRID) * GRID));
        if (lift) L.pos.center = settleAt({ x: 0, y: -lift }, c, rm);
        const centerUp = L.pos.center ? -L.pos.center.y : 0;
        if (short > centerUp) L.pos.dock = settleAt({ x: 0, y: upGrid(short - centerUp) }, d, rm);
      }
      // 4. the rows, from a clean gap under the search block's frame, centred on the search bar
      const cBottom = c.y + c.h + (L.pos.center ? L.pos.center.y : 0) + FRAME;
      const s = slot.getBoundingClientRect();
      const wr = wrap.getBoundingClientRect();
      const axis = s.width ? s.left - wr.left + wrap.scrollLeft + s.width / 2 : c.x + c.w / 2;
      let y = upGrid(cBottom + CLEAR);
      for (const r of rows) {
        let x = Math.round(Math.max(GAP, Math.min(axis - r.w / 2, rm.w - GAP - r.w)));
        for (const b of r.items) {
          b.f.x = x;
          b.f.y = y;
          if (b.h < r.h) b.f.h = r.h;
          x += b.w + GAP;
        }
        y += r.h + GAP;
      }
      save('tidied the layout');
      relay();
      drawBar();
    };
    drawBar = () => {
      const top = hist[hist.length - 1];
      barEl.replaceChildren(
        h('b', null, 'Edit Home'),
        h('span', { class: 'gs-eb-group' }, h('button', { title: 'A named box of shortcuts you can put anywhere', onclick: newFence }, '+ Fence')),
        h(
          'span',
          { class: 'gs-eb-group' },
          h('span', { class: 'gs-eb-lbl' }, 'Tiles'),
          h('span', { class: 'gs-eb-size', role: 'group', 'aria-label': 'Tile size', title: 'How big the tiles are, in the dock and in fences' }, ...Object.keys(SIZES).map((k) => h('button', { class: L.size === k ? 'on' : '', title: SIZES[k] + 'px icons', onclick: () => ((L.size = k), save('changed the tile size'), relay(), drawBar()) }, k.toUpperCase()))),
          h('button', { class: wallOpen ? 'on' : '', title: 'Put a picture behind home', onclick: () => ((wallOpen = !wallOpen), (calOpen = false), drawBar()) }, 'Wallpaper'),
          h('button', { class: calOpen ? 'on' : '', title: 'Show what is next in your calendar on home', onclick: () => ((calOpen = !calOpen), (wallOpen = false), drawBar(), calOpen && barEl.querySelector('.gs-calpop input').focus()) }, cal.urls.length ? 'Calendar · ' + cal.urls.length : 'Calendar'),
        ),
        h(
          'span',
          { class: 'gs-eb-group' },
          h('button', { title: 'Auto-fit every fence to its tiles and line them up cleanly under the search bar. Undo brings it back.', onclick: tidy }, 'Tidy'),
          h('button', { class: 'gs-eb-undo', disabled: top ? null : '', title: top ? 'Undo: ' + top.what + ' (Ctrl+Z)' : 'Nothing to undo yet', onclick: undo }, 'Undo'),
          h('button', { title: 'Everything back to the centred layout, medium tiles. Fences keep their shortcuts. Undo brings it back.', onclick: reset }, 'Reset'),
        ),
        h('button', { class: 'gs-eb-done', title: 'Leave edit mode (Esc)', onclick: () => setEdit(false) }, 'Done'),
        ...(calOpen ? [calPanel()] : wallOpen ? [wallPanel()] : []),
      );
      clampPop();
    };
    let editEls = null; // the dot grid, the bar and the two frames: they exist only while editing
    const setEdit = (on) => {
      editing = on;
      closeAdder();
      wrap.classList.toggle('edit', on);
      editBtn.classList.toggle('on', on);
      if (editEls) editEls.forEach((x) => x.remove());
      editEls = null;
      editEsc = histKey = () => {};
      for (const k in BLOCKS) BLOCKS[k].frame = null;
      if (on) {
        editEls = [h('div', { class: 'gs-grid', 'aria-hidden': 'true' }), barEl];
        for (const k in BLOCKS) {
          BLOCKS[k].frame = h('div', { class: 'gs-grab', title: 'Drag to move ' + BLOCKS[k].label, onpointerdown: grabBlock(k) }, h('span', { class: 'gs-tab' }, h('i',{ class: 'gs-grip', 'aria-hidden': 'true' }), BLOCKS[k].label));
          editEls.push(BLOCKS[k].frame);
          shift(k, L.pos[k]);
        }
        drawBar();
        wrap.append(...editEls);
        frames();
        editEsc = (e) => wrap.isConnected && wrap.clientWidth && (e.preventDefault(), e.stopPropagation(), setEdit(false));
        // Ctrl+Z: a field with words in it keeps its own undo; anywhere else it takes the last layout change back
        histKey = (e) => wrap.isConnected && wrap.clientWidth && hist.length && !(e.target && e.target.matches && e.target.matches('input, textarea') && e.target.value) && (e.preventDefault(), e.stopPropagation(), undo());
      } else calOpen = wallOpen = false;
      for (const v of fenceEls.values()) v.draw();
    };
    editBtn.onclick = () => setEdit(!editing);
    for (const k in L.pos) shift(k, L.pos[k]);
    drawFences();
    if (cal.urls.length) drawNext();
    afterPaint(loadCal);
    if (editing) setEdit(true);

    // Lay the real bar over the slot: its top, left and width follow the slot (resizes, scrolling, rails folding).
    align = () => {
      const bar = document.getElementById('bar');
      if (!bar || !slot.isConnected) return;
      const base = (bar.offsetParent || document.body).getBoundingClientRect();
      const r = slot.getBoundingClientRect();
      if (!r.width) return;
      const st = document.body.style;
      st.setProperty('--gs-top', Math.round(r.top - base.top) + 'px');
      st.setProperty('--gs-left', Math.round(r.left - base.left) + 'px');
      st.setProperty('--gs-w', Math.round(r.width) + 'px');
    };
    let first = true;
    const ro = new ResizeObserver(() => {
      size();
      fit();
      align();
      place();
      if (editing) clampPop();
      if (first && wrap.clientWidth) (first = false), requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.remove('still')));
    });
    ro.observe(slot);
    ro.observe(wrap);
    ro.observe(dockEl); // a dock that was moved is put back on the grid when its tiles change
    wrap.addEventListener('scroll', align, { passive: true });
    requestAnimationFrame(align);
    const stop = new MutationObserver(() => {
      if (wrap.isConnected) return;
      ro.disconnect();
      stop.disconnect();
      clearInterval(nextT);
    });
    requestAnimationFrame(() => wrap.parentNode && stop.observe(wrap.parentNode, { childList: true }));

    return wrap;
  }

  window.KaniHomeBento = { create, DEFAULT_DOCK: DOCK, dockGet, dockSet, MODELS };
})();
