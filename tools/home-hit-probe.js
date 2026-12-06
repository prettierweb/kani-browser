// Run in Kani's own page by a shot run:
//   --hidden=1 --open=<any page> --uijsfile=tools/home-hit-probe.js --uiat=5000 --wait=9500
// Home's dock moved up into the room above the date (Edit mode lets you; Sean's sits there). Every one of its
// shortcuts must be the thing under the pointer, and so must the search field and the Ask AI buttons.
// 12-05: the clock and search block was raised above the dock and its empty room took every click meant for it.
// Prints "uijs said: { ok: true, ... }".
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const lay = JSON.parse(localStorage.getItem('kani_home_layout') || '{}');
  lay.pos = { ...(lay.pos || {}), dock: { x: 0, y: -684 } }; // 36 less than before the bookmark bar took that much of home's height
  localStorage.setItem('kani_home_layout', JSON.stringify(lay));
  document.querySelector('#plus').click();
  await wait(2000);
  const dock = document.querySelector('.gs-dock');
  if (!dock) return { ok: false, why: 'no dock' };
  const under = (el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el.contains(hit) ? 'ok' : 'covered by ' + (hit ? hit.tagName + '.' + String(hit.className).slice(0, 30) : 'nothing');
  };
  const hits = [...dock.querySelectorAll('button, a, .gs-app')].slice(0, 6).map(under);
  const inner = ['.gs-ask', '.gs-run', '.gs-model', '#q'].map((s) => {
    const el = document.querySelector(s);
    return s + ' ' + (el ? under(el) : 'missing');
  });
  const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
  const d = box(dock);
  const c = box(document.querySelector('.gs-center'));
  // the check only means something while the dock really lies inside the block
  const inside = d[0] >= c[0] && d[1] <= c[1];
  return { ok: inside && hits.length > 0 && hits.every((x) => x === 'ok') && inner.every((x) => x.endsWith(' ok')), inside, hits, inner, dock: d, center: c };
})()
