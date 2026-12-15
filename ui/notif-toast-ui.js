const safe = (v) => (typeof v === 'string' && v.length < 240 && /^[#a-z0-9 ().,%+*\/\-]+$/i.test(v) ? v : null);
const stack = document.getElementById('stack');

function reportSize() {
  const r = stack.getBoundingClientRect();
  if (r.width > 0 && r.height > 0) window.notifToast.size(Math.ceil(r.width), Math.ceil(r.height));
}

function makeCloseSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'M2.5 2.5l7 7M9.5 2.5l-7 7');
  svg.appendChild(p);
  return svg;
}

function buildCard(it) {
  const card = document.createElement('div');
  card.className = 'card' + (it.urgent ? ' urgent' : '');
  card.dataset.id = it.id;
  card.addEventListener('mouseenter', () => window.notifToast.hover(it.id, true));
  card.addEventListener('mouseleave', () => window.notifToast.hover(it.id, false));

  const head = document.createElement('div');
  head.className = 'head';
  const dot = document.createElement('span');
  dot.className = 'dot';
  const kicker = document.createElement('span');
  kicker.className = 'kicker';
  kicker.textContent = it.kicker || 'Kani';
  const close = document.createElement('button');
  close.className = 'close';
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss');
  close.appendChild(makeCloseSvg());
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    window.notifToast.act(it.id, 'dismiss');
  });
  head.append(dot, kicker, close);
  card.appendChild(head);

  const clickArea = document.createElement('div');
  clickArea.className = 'clickArea' + (it.clickable ? ' clickable' : '');
  if (it.clickable) {
    clickArea.addEventListener('click', () => window.notifToast.act(it.id, 'click'));
  }
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = it.title || '';
  clickArea.appendChild(title);
  if (it.body) {
    const body = document.createElement('div');
    body.className = 'body';
    body.textContent = it.body;
    clickArea.appendChild(body);
  }
  card.appendChild(clickArea);

  if (Array.isArray(it.buttons) && it.buttons.length) {
    const acts = document.createElement('div');
    acts.className = 'acts';
    for (const b of it.buttons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (b.kind ? ' ' + b.kind : '');
      btn.textContent = b.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        window.notifToast.act(it.id, b.id);
      });
      acts.appendChild(btn);
    }
    card.appendChild(acts);
  }
  return card;
}

const sigOf = (it) => JSON.stringify([it.kicker, it.title, it.body, !!it.urgent, !!it.clickable, it.buttons || []]);

function render(payload) {
  if (!payload) return;
  if (payload.look) {
    for (const k of ['a', 'b', 'c']) {
      if (safe(payload.look[k])) document.documentElement.style.setProperty('--' + k, payload.look[k]);
    }
  }
  const items = Array.isArray(payload.items) ? payload.items : [];
  // Reconcile existing cards in place by id so hover state (mouseleave) is preserved and cards don't replay slideIn.
  const existing = new Map();
  for (const el of [...stack.children]) {
    if (el.dataset && el.dataset.id) existing.set(el.dataset.id, el);
  }
  const wantedIds = new Set(items.map((it) => it.id));
  for (const [id, el] of existing) {
    if (!wantedIds.has(id)) {
      el.remove();
      existing.delete(id);
    }
  }
  let prev = null;
  for (const it of items) {
    const sig = sigOf(it);
    let card = existing.get(it.id);
    if (!card || card.dataset.sig !== sig) {
      const fresh = buildCard(it);
      fresh.dataset.sig = sig;
      if (card) card.replaceWith(fresh);
      else if (prev && prev.nextSibling) stack.insertBefore(fresh, prev.nextSibling);
      else stack.appendChild(fresh);
      card = fresh;
    } else if ((prev ? prev.nextSibling : stack.firstChild) !== card) {
      if (prev && prev.nextSibling) stack.insertBefore(card, prev.nextSibling);
      else stack.appendChild(card);
    }
    prev = card;
  }
  requestAnimationFrame(reportSize);
}

window.notifToast.onRender(render);
