// Claude's hands on a page (PLANS.md, "Claude in Kani", step 4). Each function here is sent into the page as text
// and runs in Kani's own world there (1999), apart from the page's scripts: they share the page's elements but not
// its variables, so the page cannot see or change the list Claude works from.

// The things on the page Claude can press or fill, numbered in page order. The list stays in the page until it
// changes, so click and type can find number 7 again. Gives each one's kind, words, and value (never a password).
function controls() {
  const ACT =
    'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=menuitem],[role=menuitemcheckbox],[role=tab],[role=option],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=textbox],[role=searchbox],[contenteditable=""],[contenteditable=true],[onclick],[tabindex]:not([tabindex="-1"])';
  const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none' && +st.opacity > 0.05;
  };
  // Open shadow roots (12-01): buttons and fields drawn inside one (Reddit's vote and comment buttons, X's chat) are
  // found by nothing asked of the document, so Claude could not press them. A page that has any is walked root by
  // root, each root's things listed where its host stands. Closed roots stay shut.
  let rooted = false;
  for (const e of document.querySelectorAll('*')) if (e.shadowRoot) { rooted = true; break; }
  const every = (sel) => {
    if (!rooted) return [...document.querySelectorAll(sel)];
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
  const up = (e) => e.parentElement || (e.parentNode && e.parentNode.host) || null; // out of a root to its host
  // the words a thing shows when it has none of its own: those drawn in its root, or handed in through a slot
  const said = (e) => {
    const s = e.innerText || '';
    if (!rooted || s.trim()) return s;
    let out = '';
    const walk = (n) => {
      if (out.length > 200) return;
      if (n.nodeType === 3) out += n.nodeValue + ' ';
      else if (n.nodeType === 1 && !/^(style|script|svg|template)$/i.test(n.tagName)) {
        const given = n.tagName === 'SLOT' ? n.assignedNodes({ flatten: true }) : [];
        for (const k of n.shadowRoot ? n.shadowRoot.childNodes : given.length ? given : n.childNodes) walk(k);
      }
    };
    walk(e);
    return out;
  };
  // a checkbox drawn by the site is often a see-through input under its label: press the label instead
  const target = (e) => {
    if (shown(e)) return e;
    if (e.labels && e.labels[0] && shown(e.labels[0])) return e.labels[0];
    const p = e.parentElement;
    return p && /^(INPUT)$/.test(e.tagName) && shown(p) && p.getBoundingClientRect().width < 400 ? p : null;
  };
  const name = (e) => {
    const isPw = e.tagName === 'INPUT' && (e.getAttribute('type') || '').toLowerCase() === 'password';
    let s = e.getAttribute('aria-label') || '';
    const by = e.getAttribute('aria-labelledby');
    const scope = e.getRootNode && e.getRootNode().getElementById ? e.getRootNode() : document; // ids are per root
    if (!s && by) s = by.split(/\s+/).map((id) => (scope.getElementById(id) || {}).innerText || '').join(' ');
    if (!s && e.labels && e.labels.length) s = [...e.labels].map((l) => l.innerText).join(' ');
    if (!s && /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) s = e.placeholder || e.title || e.name || '';
    if (!s) s = said(e) || (!isPw && e.tagName === 'INPUT' ? e.value : '') || e.title || e.alt || '';
    if (!s) {
      const img = e.querySelector('img[alt],svg title,[title]');
      s = img ? img.alt || img.textContent || img.title : '';
    }
    return tidy(s).slice(0, 90);
  };
  const kind = (e) => {
    const role = e.getAttribute('role');
    const tag = e.tagName;
    const type = (e.getAttribute('type') || '').toLowerCase();
    if (tag === 'INPUT') {
      if (['checkbox', 'radio', 'file', 'password'].includes(type)) return type === 'file' ? 'file field' : type === 'password' ? 'password field' : type;
      if (['submit', 'button', 'reset', 'image'].includes(type)) return 'button';
      return 'text field';
    }
    if (tag === 'TEXTAREA' || e.isContentEditable) return 'big text field';
    if (tag === 'SELECT') return 'choice';
    if (role === 'combobox') return 'choice field';
    if (role === 'textbox' || role === 'searchbox') return 'text field';
    if (role && role !== 'button' && role !== 'link') return role.replace('menuitem', 'menu item').replace('menu itemcheckbox', 'menu item');
    if (tag === 'A' || role === 'link') return 'link';
    return 'button';
  };
  const candidates = every(ACT);
  const actSet = new Set(candidates);
  // Catch custom React/Vue tabs, cards, and dropdown triggers styled with cursor:pointer (no href/role/onclick)
  const addPointerControls = (root) => {
    for (const el of root.querySelectorAll('div,span,li,label,p,a')) {
      if (actSet.has(el) || !shown(el)) continue;
      if (getComputedStyle(el).cursor !== 'pointer') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 18 || r.width > 700 || r.height < 16 || r.height > 110) continue;
      const t = tidy(el.innerText || el.getAttribute('aria-label') || '');
      if (!t || t.length > 90) continue;
      if (el.querySelector(ACT)) continue;
      candidates.push(el);
      actSet.add(el);
    }
  };
  addPointerControls(document);
  const embedded = every('iframe').filter(shown);
  // contentDocument is available only where the page itself can access the frame.
  for (const frame of embedded.slice(0, 16)) {
    const doc = frame.contentDocument;
    if (doc) {
      for (const el of doc.querySelectorAll(ACT)) candidates.push(el);
      addPointerControls(doc);
    }
  }
  const all = candidates.filter((e) => target(e));
  // a span inside a button is the same press as the button: keep the outer one (fields and real buttons always stay)
  const set = new Set(all);
  const keepOwn = (e) => /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(e.tagName);
  const list = all.filter((e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) return true;
    for (let p = up(e); p; p = up(p)) {
      if (set.has(p) && !/^(INPUT|TEXTAREA|SELECT)$/.test(p.tagName)) {
        if (keepOwn(e) && !keepOwn(p)) return true;
        return false;
      }
    }
    return true;
  }).slice(0, 600);
  const map = (window.__kaniMap = window.__kaniMap || new Map());
  const elemIds = (window.__kaniElemIds = window.__kaniElemIds || new WeakMap());
  for (const [id, el] of map) {
    const doc = el.ownerDocument;
    if (!el.isConnected || (doc !== document && doc.defaultView?.frameElement?.contentDocument !== doc)) map.delete(id);
  }
  let seq = window.__kaniSeq || 0;
  const items = list.map((e) => {
    let id = elemIds.get(e) || 0;
    if (!id || map.get(id) !== e) {
      id = ++seq;
      elemIds.set(e, id);
      try { e.setAttribute('data-kani-id', String(id)); } catch {}
    }
    map.set(id, e);
    const r = target(e).getBoundingClientRect();
    const k = kind(e);
    const it = { n: id, kind: k, name: name(e), where: r.bottom < 0 ? 'above' : r.top > innerHeight ? 'below' : '' };
    if (e.disabled || e.getAttribute('aria-disabled') === 'true') it.disabled = true;
    if (e.ownerDocument !== document) {
      const frame = e.ownerDocument.defaultView.frameElement;
      const box = frame.getBoundingClientRect();
      it.frame = (frame.title || frame.name || 'frame').slice(0, 80);
      it.where = box.bottom < 0 || r.bottom < 0 ? 'above' : box.top > innerHeight || r.top > frame.clientHeight ? 'below' : '';
    }
    if (k === 'checkbox' || k === 'radio') it.checked = !!e.checked;
    else if (e.getAttribute('aria-checked')) it.checked = e.getAttribute('aria-checked') === 'true';
    if (k === 'text field' || k === 'big text field' || k === 'choice field') {
      let val = tidy(e.isContentEditable ? e.innerText : e.value);
      if (!val && (k === 'choice field' || e.getAttribute('role') === 'combobox' || e.closest('.select__control, [class*="select__control"]'))) {
        const box = e.closest('.select__control, [class*="select__control"], [role="combobox"]') || e.parentElement;
        if (box) {
          const sv = box.querySelector('.select__single-value, [class*="single-value" i], [class*="singleValue" i], [class*="multi-value" i], [class*="multiValue" i]');
          if (sv) val = tidy(sv.innerText || sv.textContent);
          else if (box.querySelector('button[aria-label*="Clear" i], [class*="clear-indicator" i], [class*="clearIndicator" i]')) val = '(selected)';
        }
      }
      it.value = val.slice(0, 80);
    }
    if (k === 'choice') {
      it.value = tidy(e.selectedOptions[0] ? e.selectedOptions[0].text : '');
      it.options = [...e.options].slice(0, 15).map((o) => tidy(o.text)).filter(Boolean);
      if (e.options.length > 15) it.options.push('and ' + (e.options.length - 15) + ' more');
    }
    if (k === 'file field') it.value = e.files && e.files.length ? [...e.files].map((f) => f.name).join(', ') : '';
    if (e.getAttribute('aria-expanded')) it.open = e.getAttribute('aria-expanded') === 'true';
    if (e.required || e.getAttribute('aria-required') === 'true') it.required = true;
    if (k === 'checkbox' || k === 'radio') {
      const grp = e.closest('fieldset, [role="group"], [role="radiogroup"], [class*="field" i]');
      if (grp) {
        const lbl = grp.querySelector('legend, label, [class*="label" i], h3, h4, p');
        const gt = lbl && !lbl.contains(e) ? tidy(lbl.innerText || lbl.textContent).slice(0, 90) : '';
        if (gt) {
          it.group = gt;
          if (/\*\s*$/.test(gt)) it.required = true;
        }
      }
    }
    return it;
  });
  window.__kaniSeq = seq;
  // forms from another site sit in frames Kani cannot reach into: name them so Claude can open them on their own
  const frames = embedded
    .filter((f) => !f.contentDocument && f.getBoundingClientRect().width > 250 && f.getBoundingClientRect().height > 150)
    .map((f) => f.src)
    .filter((s) => /^https?:/.test(s))
    .slice(0, 4);
  // one name per document (Kani's world keeps it until the page is replaced), so the door can tell "the same page,
  // changed" from "another page" and answer an action with only what changed
  const doc = (window.__kaniDoc = window.__kaniDoc || Math.random().toString(36).slice(2));
  return { items, frames, more: all.length > 600, doc };
}

// Finds number n again, scrolls it on screen, and says where its middle is, what it is, whether something covers it,
// and whether pressing it could send, post, buy or delete something (then Sean says yes first).
function locate(n) {
  const e = (window.__kaniMap && window.__kaniMap.get(n)) || document.querySelector('[data-kani-id="' + n + '"]');
  if (!e || !e.isConnected) return { error: 'gone' };
  const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const shown = (x) => {
    const r = x.getBoundingClientRect();
    const st = getComputedStyle(x);
    return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none' && +st.opacity > 0.05;
  };
  const at = shown(e) ? e : (e.labels && e.labels[0]) || e.parentElement;
  const doc = e.ownerDocument;
  const frame = doc === document ? null : doc.defaultView?.frameElement;
  if (doc !== document && (!frame?.isConnected || frame.contentDocument !== doc)) return { error: 'gone' };
  const holds = (a, b) => {
    for (let n = b; n; n = n.assignedSlot || n.parentNode || n.host) if (n === a) return true;
    return false;
  };
  const isKaniOverlay = (h) => !!(h && /^(KANI-CURSOR|KANI-ASK|KANI-RINGS)$/i.test(h.tagName || ''));
  const mine = (h) => !!h && (holds(at, h) || holds(e, h) || (h.tagName === 'LABEL' && h.control === e) || (h.closest && h.closest('label') && h.closest('label').control === e));
  const deepHit = (px, py) => {
    const stack = typeof doc.elementsFromPoint === 'function' ? doc.elementsFromPoint(px, py) : [doc.elementFromPoint(px, py)].filter(Boolean);
    let hit = stack.find((el) => !isKaniOverlay(el)) || null;
    for (let i = 0; hit && hit.shadowRoot && i < 20; i++) {
      const inner = hit.shadowRoot.elementFromPoint(px, py);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  };
  const pickPoint = () => {
    const r = at.getBoundingClientRect();
    const pts = [
      [r.left + Math.min(r.width / 2, 60), r.top + r.height / 2],
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + Math.min(r.width - 4, 16), r.top + r.height / 2],
      [r.left + r.width / 2, r.top + Math.max(4, r.height * 0.25)],
      [r.left + r.width / 2, r.top + Math.min(r.height - 4, r.height * 0.75)],
    ];
    let firstHit = null;
    for (const [px, py] of pts) {
      if (px < 0 || py < 0 || px > innerWidth || py > innerHeight) continue;
      const h = deepHit(px, py);
      if (!firstHit) firstHit = h;
      if (mine(h)) return { r, x: px, y: py, hit: h, ok: true };
    }
    return { r, x: pts[0][0], y: pts[0][1], hit: firstHit, ok: false };
  };
  let r = at.getBoundingClientRect();
  if (frame || r.top < 72 || r.bottom > innerHeight - 72 || r.left < 0 || r.right > innerWidth) {
    at.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  }
  let probe = pickPoint();
  if (!probe.ok) {
    at.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    probe = pickPoint();
  }
  r = probe.r;
  const x = probe.x;
  const y = probe.y;
  const hit = probe.hit;
  const box = frame?.getBoundingClientRect();
  const sx = frame ? box.width / frame.offsetWidth : 1;
  const sy = frame ? box.height / frame.offsetHeight : 1;
  const dx = frame ? box.left + frame.clientLeft * sx : 0;
  const dy = frame ? box.top + frame.clientTop * sy : 0;
  if (frame) {
    const outerStack = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(dx + x * sx, dy + y * sy) : [document.elementFromPoint(dx + x * sx, dy + y * sy)].filter(Boolean);
    const outerHit = outerStack.find((el) => !isKaniOverlay(el));
    if (!hit || outerHit !== frame) return { error: 'The embedded control is covered or outside the page.' };
  }
  const type = (e.getAttribute('type') || '').toLowerCase();
  const isPw = e.tagName === 'INPUT' && type === 'password';
  const label = tidy(e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.innerText || (!isPw ? e.value : '') || e.placeholder || e.title || '').slice(0, 80);
  const tag = e.tagName;
  const field = (tag === 'INPUT' && !['checkbox', 'radio', 'submit', 'button', 'reset', 'image', 'file'].includes(type)) || tag === 'TEXTAREA' || e.isContentEditable || /^(textbox|searchbox|combobox)$/.test(e.getAttribute('role') || '');
  // a search box sends nothing anyone else sees: its form is never asked about
  const form = e.form || e.closest('form');
  const searchy = (f) => !!f && (f.getAttribute('role') === 'search' || !!f.querySelector('input[type=search],[role=searchbox]') || /search/i.test((f.action || '') + ' ' + (f.id || '') + ' ' + (f.className || '')) || [...f.querySelectorAll('input:not([type=hidden])')].length === 1);
  const WORDS = /\b(send|submit|post|publish|tweet|reply|comment|buy|order|pay|checkout|check out|purchase|apply|follow|subscribe|unsubscribe|like|delete|remove|confirm|sign up|register|book|reserve|donate|transfer|share|place|unfollow|block|report)\b/i;
  const submits = tag === 'BUTTON' ? (type || 'submit') === 'submit' && !!form : tag === 'INPUT' && (type === 'submit' || type === 'image');
  const risky = !field && (WORDS.test(label) || (submits && !searchy(form)));
  return {
    x: dx + x * sx,
    y: dy + y * sy,
    w: innerWidth,
    h: innerHeight,
    // the thing's own box on screen, for the live view's ring round it (main.js agentPip)
    rect: { x: dx + r.left * sx, y: dy + r.top * sy, w: r.width * sx, h: r.height * sy },
    label,
    tag,
    field,
    disabled: !!(e.disabled || e.getAttribute('aria-disabled') === 'true'),
    choice: tag === 'SELECT',
    combobox: (e.getAttribute('role') || '').toLowerCase() === 'combobox' || !!e.closest('.select__control, [class*="select__control"]'),
    toggleable: type === 'checkbox' || type === 'radio' || /^(checkbox|radio|switch)$/.test(e.getAttribute('role') || ''),
    checked: Boolean(e.checked || e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-pressed') === 'true'),
    password: type === 'password',
    file: type === 'file',
    value: field && type !== 'password' ? tidy(e.isContentEditable ? e.innerText : e.value).slice(0, 120) : '',
    risky,
    enterSends: field && !!form && !searchy(form) && tag !== 'TEXTAREA',
    covered: probe.ok ? '' : hit ? tidy(hit.getAttribute('aria-label') || hit.innerText || hit.tagName).slice(0, 60) : 'outside viewport',
    // what the form would send, so Sean says yes to the words and not only to a button (never a password)
    sends: form && !searchy(form) ? sent(form) : [],
  };
  function sent(f) {
    const out = [];
    for (const x of f.querySelectorAll('input:not([type=hidden]):not([type=password]):not([type=submit]):not([type=button]),textarea,select,[contenteditable=true],[role=textbox]')) {
      const k = (x.getAttribute('type') || '').toLowerCase();
      if ((k === 'checkbox' || k === 'radio') && !x.checked) continue;
      const v = k === 'checkbox' || k === 'radio' ? 'yes' : k === 'file' ? (x.files && x.files[0] ? x.files[0].name : '') : x.tagName === 'SELECT' ? (x.selectedOptions[0] ? x.selectedOptions[0].text : '') : x.isContentEditable ? x.innerText : x.value;
      if (!tidy(v) || (x.tagName === 'SELECT' && x.selectedIndex === 0 && /choose|select|^-+$/i.test(v))) continue;
      const name = tidy(x.getAttribute('aria-label') || (x.labels && x.labels[0] && x.labels[0].innerText) || x.placeholder || x.name || '').slice(0, 40);
      out.push([name || 'Field', tidy(v).slice(0, 120)]);
      if (out.length >= 10) break;
    }
    return out;
  }
}

// The cursor Sean watches: an arrow in the look's colour with "Claude" beside it, gliding to where Claude will
// press. It fades when Claude has been still a while. Esc on the page stops Claude (window.__kaniStop).
function cursor(x, y, from, press, look, say) {
  let c = window.__kaniCur;
  const col = (look && look.c && look.c.trim()) || '#e8590c';
  const tagName = String((look && look.tag) || 'Claude').replace(/[<>]/g, '').slice(0, 24);
  if (c && c.host.isConnected && (c.col !== col || c.tagName !== tagName)) {
    c.host.remove();
    c = null;
  }
  if (!c || !c.host.isConnected) {
    const host = document.createElement('kani-cursor');
    host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    const root = host.attachShadow({ mode: 'closed' });
    const ink = (look && look.a && look.a.trim()) || '#fff';
    root.innerHTML = `<style>
.c{position:fixed;left:0;top:0;transition:transform .5s cubic-bezier(.3,.7,.2,1),opacity .4s;will-change:transform;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
.c.fade{opacity:0}
.tag{position:absolute;left:18px;top:20px;background:${col};color:${ink};font:600 11px/1 system-ui,sans-serif;padding:4px 7px;border-radius:5px;white-space:nowrap;display:inline-flex;align-items:center;gap:5px}
.spin{width:9px;height:9px;border-radius:50%;border:1.8px solid ${ink};border-top-color:transparent;animation:sp .75s linear infinite;flex:none}
@keyframes sp{to{transform:rotate(360deg)}}
.p{position:fixed;width:28px;height:28px;margin:-14px 0 0 -14px;border:2px solid ${col};border-radius:50%;animation:p .5s ease-out forwards}
@keyframes p{from{transform:scale(.4);opacity:1}to{transform:scale(1.6);opacity:0}}
.s{position:fixed;right:16px;bottom:16px;pointer-events:auto;display:flex;align-items:center;gap:8px;padding:6px 6px 6px 12px;border-radius:9px;background:${col};color:${ink};font:600 12px/1 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3);transition:opacity .4s}
.s button{all:unset;cursor:pointer;padding:6px 10px;border-radius:6px;background:${ink};color:${col};font:650 12px/1 system-ui,sans-serif}
.s.fade{opacity:0;pointer-events:none}
</style><div class="c"><svg width="22" height="24" viewBox="0 0 22 24"><path d="M2 1.5 2 19.5 7 15 10.5 22.5 14 21 10.6 13.6 17.5 13.2Z" fill="${col}" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="tag"><i class="spin"></i><b>${tagName}</b></span></div>
<div class="s"><span>${tagName} is working here</span><button title="Stops Claude everywhere in Kani. So does Pause, from any app.">Stop</button></div>`;
    const el = root.querySelector('.c');
    el.style.transition = 'none';
    el.style.transform = `translate(${from ? from.x : innerWidth / 2}px, ${from ? from.y : innerHeight / 2}px)`;
    // Stop: Claude's hands off everywhere (main reads 'halt' on its next step); Esc: Claude stops and asks
    const pill = root.querySelector('.s');
    pill.querySelector('button').addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      window.__kaniStop = 'halt';
      host.remove();
      window.__kaniCur = null;
    });
    const key = (e) => {
      if (e.key !== 'Escape' || !e.isTrusted) return;
      window.__kaniStop = window.__kaniStop || 'esc';
      el.querySelector('.tag').textContent = 'Stopped';
    };
    addEventListener('keydown', key, true);
    document.documentElement.append(host);
    el.getBoundingClientRect();
    el.style.transition = '';
    c = window.__kaniCur = { host, root, el, pill, col, tagName, x: from ? from.x : innerWidth / 2, y: from ? from.y : innerHeight / 2, fade: 0 };
  }
  c.el.classList.remove('fade');
  c.pill.classList.remove('fade');
  const tagB = c.el.querySelector('.tag b');
  if (tagB) tagB.textContent = tagName;
  if (say) c.pill.querySelector('span').textContent = say;
  const far = Math.hypot(x - c.x, y - c.y);
  c.el.style.transform = `translate(${x}px, ${y}px)`;
  c.x = x;
  c.y = y;
  clearTimeout(c.fade);
  clearTimeout(c.think);
  c.think = setTimeout(() => {
    if (c.pill && c.pill.isConnected) c.pill.querySelector('span').textContent = tagName + ' is thinking…';
  }, 1600);
  c.fade = setTimeout(() => (c.el.classList.add('fade'), c.pill.classList.add('fade')), 30000);
  return new Promise((ok) =>
    setTimeout(() => {
      if (press) {
        const p = document.createElement('div');
        p.className = 'p';
        p.style.left = x + 'px';
        p.style.top = y + 'px';
        c.root.append(p);
        setTimeout(() => p.remove(), 600);
      }
      ok(true);
    }, far < 4 ? 60 : 520),
  );
}

// Sean's yes or no, in a bar at the top of the page: "Claude wants to press Submit application" Allow / Stop.
// Only his own clicks count (a page's script cannot press Allow). Gives 'yes', 'no', or 'none' after 3 minutes.
// With only an OK button it is a notice and goes away on its own after a minute. lines: what a form would send,
// shown under the question as "Full name: Sean K".
function bar(text, buttons, look, lines) {
  const old = window.__kaniBar;
  if (old) old('none');
  const host = document.createElement('kani-ask');
  host.style.cssText = 'all:initial;position:fixed;left:0;right:0;top:12px;display:flex;justify-content:center;pointer-events:none;z-index:2147483647';
  const root = host.attachShadow({ mode: 'closed' });
  const col = (look && look.c && look.c.trim()) || '#e8590c';
  const ground = (look && look.a && look.a.trim()) || '#fff';
  const ink = (look && look.b && look.b.trim()) || '#1b1b1b';
  root.innerHTML = `<style>
.b{pointer-events:auto;display:flex;align-items:center;gap:10px;max-width:min(640px,calc(100vw - 32px));padding:8px 8px 8px 14px;border-radius:10px;background:${ground};color:${ink};border:2px solid ${col};box-shadow:0 8px 28px rgba(0,0,0,.35);font:500 13px/1.35 system-ui,sans-serif;animation:in .25s cubic-bezier(.3,.7,.2,1)}
.t{flex:1;min-width:0}
.t b{font-weight:650}
button{all:unset;cursor:pointer;padding:6px 12px;border-radius:7px;font:600 12.5px/1 system-ui,sans-serif;border:1.5px solid ${col};color:${ink}}
button.y{background:${col};color:${ground}}
@keyframes in{from{transform:translateY(-14px);opacity:0}}
.l{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;margin-top:8px;padding-top:8px;border-top:1px solid color-mix(in srgb,${ink} 18%,transparent);font-size:12.5px}
.l span:nth-child(odd){opacity:.65}
.l span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
</style><div class="b"><span class="t"></span></div>`;
  const b = root.querySelector('.b');
  const t = root.querySelector('.t');
  t.append('Claude ', ...String(text).split('**').map((s, i) => (i % 2 ? Object.assign(document.createElement('b'), { textContent: s }) : s)));
  if (Array.isArray(lines) && lines.length) {
    b.style.alignItems = 'flex-start';
    const l = document.createElement('div');
    l.className = 'l';
    for (const [k, v] of lines) l.append(Object.assign(document.createElement('span'), { textContent: k }), Object.assign(document.createElement('span'), { textContent: v }));
    t.append(l);
  }
  return new Promise((ok) => {
    const end = (v) => {
      clearTimeout(cap);
      removeEventListener('keydown', key, true);
      host.remove();
      window.__kaniBar = null;
      ok(v);
    };
    for (const [k, word] of buttons) {
      const btn = document.createElement('button');
      btn.textContent = word;
      if (k === 'yes' || k === 'ok') btn.className = 'y';
      btn.addEventListener('click', (e) => e.isTrusted && end(k));
      b.append(btn);
    }
    const key = (e) => e.isTrusted && e.key === 'Escape' && end('no');
    addEventListener('keydown', key, true);
    const cap = setTimeout(() => end('none'), buttons.length > 1 ? 180000 : 60000);
    window.__kaniBar = end;
    document.documentElement.append(host);
  });
}

// When the tab is not on screen, presses and typing happen inside the page instead of as real input.
function poke(n, how, text, clear) {
  const e = (window.__kaniMap && window.__kaniMap.get(n)) || document.querySelector('[data-kani-id="' + n + '"]');
  if (!e || !e.isConnected) return { error: 'gone' };
  if (how === 'click') {
    const opts = text && typeof text === 'string' && text.startsWith('{') ? JSON.parse(text) : {};
    const at = e.labels && getComputedStyle(e).opacity < 0.05 ? e.labels[0] || e : e;
    const r = at.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const btn = opts.button === 'right' ? 2 : opts.button === 'middle' ? 1 : 0;
    const mods = Array.isArray(opts.modifiers) ? opts.modifiers : [];
    const ev = {
      bubbles: true, cancelable: true, button: btn, buttons: btn === 2 ? 2 : 1, clientX: cx, clientY: cy, view: window,
      shiftKey: mods.includes('Shift'), ctrlKey: mods.includes('Control'), altKey: mods.includes('Alt'), metaKey: mods.includes('Meta'),
    };
    at.dispatchEvent(new PointerEvent('pointerover', ev));
    at.dispatchEvent(new MouseEvent('mouseover', ev));
    const count = opts.clicks === 2 ? 2 : 1;
    for (let i = 1; i <= count; i++) {
      at.dispatchEvent(new PointerEvent('pointerdown', { ...ev, detail: i }));
      at.dispatchEvent(new MouseEvent('mousedown', { ...ev, detail: i }));
      if (typeof at.focus === 'function') try { at.focus({ preventScroll: true }); } catch {}
      at.dispatchEvent(new PointerEvent('pointerup', { ...ev, buttons: 0, detail: i }));
      at.dispatchEvent(new MouseEvent('mouseup', { ...ev, buttons: 0, detail: i }));
      if (btn === 0) at.click();
      else if (btn === 2) at.dispatchEvent(new MouseEvent('contextmenu', { ...ev, buttons: 0, detail: i }));
    }
    if (count === 2 && btn === 0) at.dispatchEvent(new MouseEvent('dblclick', { ...ev, buttons: 0, detail: 2 }));
    return { ok: true };
  }
  if (how === 'focus') {
    e.focus();
    if (clear !== false) {
      if (typeof e.select === 'function') e.select();
      else if (e.isContentEditable) {
        const r = document.createRange();
        r.selectNodeContents(e);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
      }
    } else if (typeof e.setSelectionRange === 'function' && /text|search|url|tel|email|^$/.test(e.type || '')) {
      e.setSelectionRange(e.value.length, e.value.length);
    }
    const act = (e.getRootNode && e.getRootNode().activeElement) || document.activeElement; // inside a shadow root the document names only the host
    return { ok: act === e || e.contains(act) };
  }
  if (how === 'fill') {
    // Full focus -> value update -> InputEvent + change + optional blur so React/Formik/Angular/App Store Connect Save buttons always activate.
    const next = String(text == null ? '' : text);
    try { e.focus({ preventScroll: true }); } catch {}
    if (e.isContentEditable) {
      if (clear !== false) {
        const r = document.createRange();
        r.selectNodeContents(e);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        try { document.execCommand('delete', false); } catch { e.textContent = ''; }
      }
      let inserted = false;
      if (next) {
        try { inserted = document.execCommand('insertText', false, next); } catch {}
      }
      if (next && !inserted) e.textContent = (clear !== false ? '' : e.textContent) + next;
    } else {
      const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const val = (clear !== false ? '' : e.value) + next;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, val);
    }
    try {
      e.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: false, inputType: next ? 'insertText' : 'deleteContentBackward', data: next || null }));
    } catch {
      e.dispatchEvent(new Event('input', { bubbles: true }));
    }
    e.dispatchEvent(new Event('change', { bubbles: true }));
    // Trigger blur/focusout so frameworks that validate on blur (e.g. App Store Connect URL/contact modals) enable Save immediately.
    try {
      e.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      e.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
    } catch {}
    return { ok: true };
  }
  if (how === 'value') return { value: String(e.isContentEditable ? e.innerText : e.value || '') };
  if (how === 'choose') {
    const want = String(text).replace(/\s+/g, ' ').trim().toLowerCase();
    const opts = [...e.options];
    const tidy = (o) => o.text.replace(/\s+/g, ' ').trim().toLowerCase();
    const o =
      opts.find((o) => tidy(o) === want) ||
      opts.find((o) => String(o.value || '').trim().toLowerCase() === want) ||
      opts.find((o) => tidy(o).startsWith(want)) ||
      (() => { const m = opts.filter((o) => tidy(o).includes(want)); return m.length === 1 ? m[0] : m.find((x) => new RegExp('(^|\\b|\\$)' + want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\b|$)', 'i').test(tidy(x))) || m[0]; })();
    if (!o) return { error: 'no such option' };
    e.value = o.value;
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
    return { chose: o.text.trim() };
  }
  if (how === 'upload') {
    const data = JSON.parse(String(text || '{}'));
    const findFileInput = (el) => {
      if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'file') return el;
      const forId = el.getAttribute && el.getAttribute('for');
      if (forId) {
        const byFor = document.getElementById(forId);
        if (byFor && byFor.tagName === 'INPUT' && (byFor.type || '').toLowerCase() === 'file') return byFor;
      }
      let cur = el;
      for (let i = 0; i < 6 && cur; i++, cur = cur.parentElement) {
        const hit = cur.querySelector && cur.querySelector('input[type="file"]');
        if (hit) return hit;
      }
      return null;
    };
    const input = findFileInput(e);
    if (!input) return { error: 'no file input found near control' };
    const entries = Array.isArray(data.files) ? data.files : [{ name: data.name, mime: data.mime, b64: data.b64 }];
    const dt = new DataTransfer();
    if (data.append && input.files && input.files.length) {
      for (const existing of input.files) dt.items.add(existing);
    }
    const names = [];
    for (const item of entries) {
      const bin = atob(item.b64 || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], item.name || 'file', { type: item.mime || 'application/octet-stream' });
      dt.items.add(file);
      names.push(file.name);
    }
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, name: names.join(', '), count: input.files.length };
  }
  if (how === 'drag') {
    const toN = Math.round(Number(text));
    const dest = (window.__kaniMap && window.__kaniMap.get(toN)) || document.querySelector('[data-kani-id="' + toN + '"]');
    if (!dest || !dest.isConnected) return { error: 'target control gone' };
    e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    dest.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const a = e.getBoundingClientRect();
    const b = dest.getBoundingClientRect();
    const x1 = a.left + a.width / 2, y1 = a.top + a.height / 2;
    const x2 = b.left + b.width / 2, y2 = b.top + b.height / 2;
    const dt = new DataTransfer();
    const mk = (x, y, btns) => ({ bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: btns, view: window });
    e.dispatchEvent(new PointerEvent('pointerdown', mk(x1, y1, 1)));
    e.dispatchEvent(new MouseEvent('mousedown', mk(x1, y1, 1)));
    try { e.dispatchEvent(new DragEvent('dragstart', { ...mk(x1, y1, 1), dataTransfer: dt })); } catch {}
    for (let i = 1; i <= 4; i++) {
      const mx = x1 + ((x2 - x1) * i) / 4;
      const my = y1 + ((y2 - y1) * i) / 4;
      const tEl = document.elementFromPoint(mx, my) || dest;
      tEl.dispatchEvent(new PointerEvent('pointermove', mk(mx, my, 1)));
      tEl.dispatchEvent(new MouseEvent('mousemove', mk(mx, my, 1)));
      try { tEl.dispatchEvent(new DragEvent('dragover', { ...mk(mx, my, 1), dataTransfer: dt })); } catch {}
    }
    try { dest.dispatchEvent(new DragEvent('drop', { ...mk(x2, y2, 0), dataTransfer: dt })); } catch {}
    dest.dispatchEvent(new PointerEvent('pointerup', mk(x2, y2, 0)));
    dest.dispatchEvent(new MouseEvent('mouseup', mk(x2, y2, 0)));
    try { e.dispatchEvent(new DragEvent('dragend', { ...mk(x2, y2, 0), dataTransfer: dt })); } catch {}
    return { ok: true };
  }
  if (how === 'scrollControl') {
    const cfg = JSON.parse(String(text || '{}'));
    if (cfg.dir === 'into_view') {
      e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      return { ok: true, at: 50 };
    }
    let box = e;
    while (box && box !== document.body && box !== document.documentElement) {
      const st = getComputedStyle(box);
      const canY = box.scrollHeight - box.clientHeight > 20 && /auto|scroll/.test(st.overflowY);
      const canX = box.scrollWidth - box.clientWidth > 20 && /auto|scroll/.test(st.overflowX);
      if ((/left|right/.test(cfg.dir) && canX) || (!/left|right/.test(cfg.dir) && canY)) break;
      box = box.parentElement;
    }
    if (!box || box === document.body) box = document.scrollingElement || document.documentElement;
    const amt = Math.max(0.1, Math.min(20, Number(cfg.amount) || 1));
    if (cfg.dir === 'left' || cfg.dir === 'right') {
      const w = box === document.scrollingElement ? innerWidth : box.clientWidth;
      box.scrollTo({ left: box.scrollLeft + (cfg.dir === 'left' ? -1 : 1) * w * 0.5 * amt, behavior: 'instant' });
      const maxX = box.scrollWidth - w;
      return { ok: true, at: maxX > 0 ? Math.round((box.scrollLeft / maxX) * 100) : 100 };
    }
    const h = box === document.scrollingElement ? innerHeight : box.clientHeight;
    const to = cfg.dir === 'top' ? 0 : cfg.dir === 'bottom' ? box.scrollHeight : box.scrollTop + (cfg.dir === 'up' ? -1 : 1) * h * 0.45 * amt;
    box.scrollTo({ top: to, behavior: 'instant' });
    const maxY = box.scrollHeight - h;
    return { ok: true, at: maxY > 0 ? Math.round((box.scrollTop / maxY) * 100) : 100 };
  }
  if (how === 'openCombo') {
    const container =
      e.closest('.select__control, [class*="select__control"], [role="combobox"]') ||
      e.parentElement ||
      e;
    const menuOpen = () => {
      const cid = e.getAttribute('aria-controls') || e.getAttribute('aria-owns') || '';
      if (cid && cid.split(/\s+/).some((id) => { const b = document.getElementById(id); return b && b.getBoundingClientRect().height > 4; })) return true;
      if (e.getAttribute('aria-expanded') === 'false') return false;
      return !![...document.querySelectorAll('[role="listbox"], [class*="select__menu" i], [class*="listbox" i]')].find((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 4 && r.height > 4 && getComputedStyle(b).visibility !== 'hidden';
      });
    };
    const fireClick = (el) => {
      if (!el) return;
      const ev = { bubbles: true, cancelable: true, button: 0, view: window };
      el.dispatchEvent(new PointerEvent('pointerdown', ev));
      el.dispatchEvent(new MouseEvent('mousedown', ev));
      el.dispatchEvent(new PointerEvent('pointerup', ev));
      el.dispatchEvent(new MouseEvent('mouseup', ev));
      el.click();
    };
    if (!menuOpen()) {
      fireClick(container);
      if (container !== e && !menuOpen()) fireClick(e);
      if (!menuOpen()) {
        const flyout = container.querySelector('button[aria-label*="Toggle" i], button[aria-label*="flyout" i]');
        if (flyout && flyout !== e && flyout !== container) fireClick(flyout);
      }
    }
    const inp =
      e.tagName === 'INPUT'
        ? e
        : container.querySelector('input:not([type=hidden])') || e.querySelector('input:not([type=hidden])');
    if (inp) {
      inp.focus();
      if (text !== undefined && text !== null) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, String(text));
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return { ok: true, hasInput: !!inp };
  }
  if (how === 'pickOption') {
    const want = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none' && +st.opacity > 0.05;
    };
    const isRadio = (el) =>
      el.matches('input[type="radio"], [role="radio"]') ||
      !!el.closest('[role="radiogroup"]') ||
      (el.tagName === 'LABEL' && !!el.querySelector('input[type="radio"]'));
    // Scope to the open listbox/menu first (via aria-controls/aria-owns or visible listbox/menu containers)
    const roots = [];
    const cid = e.getAttribute('aria-controls') || e.getAttribute('aria-owns') || '';
    if (cid) {
      for (const id of cid.split(/\s+/)) {
        const box = document.getElementById(id);
        if (box && vis(box)) roots.push(box);
      }
    }
    if (!roots.length) {
      for (const box of document.querySelectorAll('[role="listbox"], [role="menu"], [class*="select__menu" i], [class*="listbox" i]')) {
        if (vis(box)) roots.push(box);
      }
    }
    const sels = '[role="option"], [class*="select__option" i], [id*="react-select-"][id*="-option-"], [role="menuitem"], li[data-value]';
    const raw = (roots.length
      ? roots.flatMap((r) => [...r.querySelectorAll(sels + ', [class*="option" i]:not(select):not(optgroup)')])
      : [...document.querySelectorAll(sels)]
    ).filter((el) => vis(el) && !el.contains(e) && !isRadio(el));
    const seen = new Set();
    const opts = [];
    for (const el of raw) {
      const t = tidy(el.innerText || el.textContent || '');
      if (!t || t.length > 160 || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      opts.push({ el, text: t, low: t.toLowerCase() });
    }
    const hit =
      opts.find((o) => o.low === want) ||
      opts.find((o) => o.low.startsWith(want)) ||
      opts.find((o) => o.low.includes(want)) ||
      opts.find((o) => want && want.includes(o.low));
    if (!hit) {
      return { error: 'no match', available: opts.slice(0, 20).map((o) => o.text) };
    }
    hit.el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const ev = { bubbles: true, cancelable: true, button: 0, view: window };
    hit.el.dispatchEvent(new PointerEvent('pointerdown', ev));
    hit.el.dispatchEvent(new MouseEvent('mousedown', ev));
    hit.el.dispatchEvent(new PointerEvent('pointerup', ev));
    hit.el.dispatchEvent(new MouseEvent('mouseup', ev));
    hit.el.click();
    return { ok: true, chose: hit.text };
  }
  if (how === 'enter') {
    try { e.focus({ preventScroll: true }); } catch {}
    const opt = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    const down = e.dispatchEvent(new KeyboardEvent('keydown', opt));
    e.dispatchEvent(new KeyboardEvent('keypress', opt));
    e.dispatchEvent(new KeyboardEvent('keyup', opt));
    if (down && e.tagName === 'INPUT' && e.form && typeof e.form.requestSubmit === 'function') e.form.requestSubmit();
    return { ok: true };
  }
  return { error: 'unknown' };
}

// Whether the page wants Sean to sign in (a password field on screen), and whether Esc was pressed on it.
function status(consume) {
  const pw = [...document.querySelectorAll('input[type=password]')].some((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).visibility !== 'hidden';
  });
  const stop = window.__kaniStop || ''; // 'halt' (the Stop button) or 'esc'
  if (consume) window.__kaniStop = false;
  return { signIn: pw, stop };
}

// The pictures on the page, numbered (Sean 11-26: collecting a shop's product photos). Each at the largest size the
// page offers: the biggest candidate of its srcset or <picture> sources, else what it shows. Tiny icons and spacers
// are left out. The list stays in the page for save_image.
function images() {
  const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const best = (img) => {
    const cands = [];
    const add = (set) => {
      for (const part of String(set || '').split(/,\s+(?=\S)/)) {
        const [u, d] = part.trim().split(/\s+/);
        if (!u) continue;
        const w = /(\d+)w$/.exec(d || '') ? +/(\d+)w$/.exec(d)[1] : /([\d.]+)x$/.exec(d || '') ? +/([\d.]+)x$/.exec(d)[1] * (img.naturalWidth || 1) : 0;
        try {
          cands.push([new URL(u, document.baseURI).href, w]);
        } catch {}
      }
    };
    add(img.getAttribute('srcset'));
    const pic = img.parentElement && img.parentElement.tagName === 'PICTURE' ? img.parentElement : null;
    if (pic) for (const s of pic.querySelectorAll('source')) add(s.getAttribute('srcset'));
    for (const k of ['data-zoom-image', 'data-large', 'data-full', 'data-src-large', 'data-original']) if (img.getAttribute(k)) add(img.getAttribute(k) + ' 99999w');
    cands.sort((a, b) => b[1] - a[1]);
    return cands[0] && cands[0][1] > (img.naturalWidth || 0) ? cands[0][0] : img.currentSrc || img.src;
  };
  const list = [...document.images].filter((i) => (i.naturalWidth >= 80 && i.naturalHeight >= 80) || (!i.complete && (i.currentSrc || i.src)));
  const seen = new Set();
  const out = [];
  window.__kaniImgs = [];
  for (const img of list) {
    const src = best(img);
    if (!src || seen.has(src) || !/^(https?:|data:image\/|blob:)/.test(src)) continue;
    seen.add(src);
    const r = img.getBoundingClientRect();
    window.__kaniImgs.push(src);
    out.push({ n: out.length + 1, alt: tidy(img.alt || img.title || (img.closest('figure') && img.closest('figure').innerText) || '').slice(0, 90), w: img.naturalWidth, h: img.naturalHeight, shown: r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight, src: src.startsWith('data:') ? 'data:…' : src.slice(0, 160) });
    if (out.length >= 120) break;
  }
  window.__kaniImgInfo = { items: out, more: list.length > 120 };
  return window.__kaniImgInfo;
}

module.exports = { controls, locate, cursor, bar, poke, status, images };
