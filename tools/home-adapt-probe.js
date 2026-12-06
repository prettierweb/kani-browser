// Run in Kani's own page by a shot run:
//   --hidden=1 --open=<any page> --uijsfile=tools/home-adapt-probe.js --uiat=5000 --resize=1300x760 --resizeat=9500 --wait=14000
// Home arranged at one window size and shown at another (Kani moved to a smaller monitor). The dock is put just
// over the date, three fences in a row under the search field, a fourth in the top right corner. After the resize
// the dock and the row must be as far from Clock + Search as before, the row as wide and as far off the middle,
// and the corner fence as far from its corner.
// 12-06: positions were scaled by the window's size: the dock flew to the top and the fences fell to the bottom right.
// Prints "uijs said: { ok: true, ... }".
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // home drawn again from what is stored (the first time: a new tab's home)
  let drawn = false;
  const open = async () => (drawn ? await showHome(true) : document.querySelector('#plus').click(), (drawn = true), await wait(1500), [...document.querySelectorAll('.gs')].filter((x) => x.clientWidth).pop());
  const union = (els, wr) => {
    const rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width || r.height);
    const x = Math.min(...rs.map((r) => r.left)) - wr.left;
    const y = Math.min(...rs.map((r) => r.top)) - wr.top;
    return { x, y, w: Math.max(...rs.map((r) => r.right)) - wr.left - x, h: Math.max(...rs.map((r) => r.bottom)) - wr.top - y };
  };
  localStorage.setItem('kani_home_layout', '{}');
  let home = await open();
  if (!home) return { ok: false, why: 'no home' };
  const wr = home.getBoundingClientRect();
  const c = union([...home.querySelector('.gs-center').children], wr);
  const d = union([home.querySelector('.gs-dock')], wr);
  const site = [{ name: 'Example', url: 'https://example.com/' }];
  const top = Math.round(c.y + c.h + 24);
  const fences = [0, 1, 2].map((i) => ({ id: 'f' + i, name: 'Row ' + i, x: Math.round(wr.width / 2 - 300 + i * 200), y: top, items: site }));
  fences.push({ id: 'corner', name: 'Corner', x: Math.round(wr.width - 168 - 24), y: 24, items: site });
  localStorage.setItem('kani_home_layout', JSON.stringify({ pos: { dock: { x: 0, y: Math.round((c.y - 24 - d.h) / 24) * 24 - Math.round(d.y) } }, fences, ref: { w: home.clientWidth, h: home.clientHeight, base: { center: c, dock: d } } }));
  const read = async () => {
    home = await open();
    const w = home.getBoundingClientRect();
    const cc = union([...home.querySelector('.gs-center').children], w);
    const dd = union([home.querySelector('.gs-dock')], w);
    const f = Object.fromEntries([...home.querySelectorAll('.gs-fence')].map((el, i) => [i, union([el], w)]));
    return {
      size: [Math.round(w.width), Math.round(w.height)],
      dockGap: Math.round(cc.y - dd.y - dd.h),
      rowGap: Math.round(f[0].y - cc.y - cc.h),
      rowOff: Math.round(f[0].x - (cc.x + cc.w / 2)),
      step: [Math.round(f[1].x - f[0].x), Math.round(f[2].x - f[1].x)],
      corner: [Math.round(w.width - f[3].x - f[3].w), Math.round(f[3].y)],
    };
  };
  const before = await read();
  await wait(4500); // main changes the window's size meanwhile (--resize at --resizeat)
  const after = await read();
  // within 2px: Clock + Search sits on half pixels at some sizes
  const same = (k) => [before[k]].flat().every((v, i) => Math.abs(v - [after[k]].flat()[i]) <= 2);
  const kept = ['dockGap', 'rowGap', 'rowOff', 'step', 'corner'].filter((k) => !same(k));
  return { ok: !same('size') && !kept.length, changed: kept, before, after };
})()
