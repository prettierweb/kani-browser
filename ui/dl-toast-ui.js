// Renders the floating download toast and forwards button/hover events to dl-toast.js.
const safe = (v) => (typeof v === 'string' && v.length < 240 && /^[#a-z0-9 ().,%+*\/\-]+$/i.test(v) ? v : null);

function fmtBytes(n) {
  if (!n || n <= 0) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i];
}

const wrap = document.getElementById('wrap');
const card = document.getElementById('card');
const thumbBtn = document.getElementById('thumb');
const thumbImg = document.getElementById('thumb-img');
const thumbBadge = document.getElementById('thumb-badge');
const thumbSvg = document.getElementById('thumb-svg');
const nameBtn = document.getElementById('name');
const burstEl = document.getElementById('burst');
const closeBtn = document.getElementById('close');
const metaEl = document.getElementById('meta');
const barEl = document.getElementById('bar');
const fillEl = document.getElementById('fill');
const actOpen = document.getElementById('act-open');
const actShow = document.getElementById('act-show');
const actCancel = document.getElementById('act-cancel');
const actAll = document.getElementById('act-all');

let curState = 'going';

function reportSize() {
  const r = wrap.getBoundingClientRect();
  if (r.width > 0 && r.height > 0) window.dlToast.size(Math.ceil(r.width), Math.ceil(r.height));
}

function render(d) {
  if (!d) return;
  curState = d.state || 'going';
  if (d.look) {
    for (const k of ['a', 'b', 'c']) {
      if (safe(d.look[k])) document.documentElement.style.setProperty('--' + k, d.look[k]);
    }
  }

  card.classList.toggle('going', curState === 'going');
  nameBtn.textContent = d.name || 'Download';
  nameBtn.title = d.name || '';
  const canOpen = curState === 'done';
  nameBtn.disabled = !canOpen;
  thumbBtn.disabled = !canOpen;

  if (d.burst && d.burst > 1) {
    burstEl.textContent = `+${d.burst - 1}`;
    burstEl.hidden = false;
  } else {
    burstEl.hidden = true;
  }

  // Preview tile: live image thumbnail > download icon while going > file extension badge
  if (d.thumb && typeof d.thumb === 'string' && d.thumb.startsWith('data:image/')) {
    thumbImg.src = d.thumb;
    thumbImg.hidden = false;
    thumbBadge.hidden = true;
    thumbSvg.setAttribute('hidden', '');
  } else if (curState === 'going') {
    thumbImg.hidden = true;
    thumbImg.removeAttribute('src');
    thumbBadge.hidden = true;
    thumbSvg.removeAttribute('hidden');
  } else {
    thumbImg.hidden = true;
    thumbImg.removeAttribute('src');
    thumbSvg.setAttribute('hidden', '');
    thumbBadge.textContent = (d.ext || 'FILE').slice(0, 4);
    thumbBadge.hidden = false;
  }

  // Meta text + progress bar
  if (curState === 'going') {
    barEl.hidden = false;
    if (d.total > 0) {
      const pct = Math.max(0, Math.min(100, Math.round((d.got / d.total) * 100)));
      fillEl.classList.remove('indet');
      fillEl.style.width = pct + '%';
      metaEl.textContent = `${pct}% · ${fmtBytes(d.got) || '0 B'} / ${fmtBytes(d.total)}`;
    } else {
      fillEl.classList.add('indet');
      metaEl.textContent = d.got > 0 ? `Downloading · ${fmtBytes(d.got)}` : 'Downloading…';
    }
  } else {
    barEl.hidden = true;
    fillEl.classList.remove('indet');
    if (curState === 'done') {
      const sz = fmtBytes(d.got || d.total);
      metaEl.textContent = '';
      const ok = document.createElement('span');
      ok.className = 'ok';
      ok.textContent = 'Saved';
      metaEl.appendChild(ok);
      if (sz) metaEl.appendChild(document.createTextNode(' · ' + sz));
    } else if (curState === 'cancelled') {
      metaEl.textContent = 'Cancelled';
    } else {
      metaEl.textContent = 'Download failed';
    }
  }

  actOpen.hidden = curState !== 'done';
  actShow.hidden = curState !== 'done';
  actCancel.hidden = curState !== 'going';
  actAll.hidden = false;

  requestAnimationFrame(reportSize);
}

card.addEventListener('mouseenter', () => window.dlToast.hover(true));
card.addEventListener('mouseleave', () => window.dlToast.hover(false));
thumbBtn.addEventListener('click', () => { if (curState === 'done') window.dlToast.act('open'); });
nameBtn.addEventListener('click', () => { if (curState === 'done') window.dlToast.act('open'); });
actOpen.addEventListener('click', () => window.dlToast.act('open'));
actShow.addEventListener('click', () => window.dlToast.act('show'));
actCancel.addEventListener('click', () => window.dlToast.act('cancel'));
actAll.addEventListener('click', () => window.dlToast.act('all'));
closeBtn.addEventListener('click', () => window.dlToast.act('close'));

window.dlToast.onUpdate(render);
