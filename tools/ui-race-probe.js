// Run in Kani's own page by a shot run:
//   --hidden=1 --open=<any page> --uijsfile=tools/ui-race-probe.js --uiat=5000 --wait=18500
// Clicks faster than a panel can open or close (each waits: for the pages' picture, for a fade). After every
// burst, what Kani thinks is open (ui) must be what is on screen, and a click beside a panel must close it.
// 12-05: two quick clicks on a bar button left the panel up with ui empty; Esc and a click beside it did nothing.
// Prints "uijs said: { ok: true, ... }".
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const st = () => ({ ui, sheet: !sheet.hidden, kind: sheet.className, scrim: !scrim.hidden, bar: !barEl.hidden, home: !homeEl.hidden });
  // a panel shown means ui names it; the bar shown means ui is the bar or a panel floating over home
  const sane = (s) => (s.sheet ? s.ui === s.kind : s.ui === null || s.ui === 'bar') && (s.ui !== 'bar' || s.bar);
  const out = {};
  const b = document.querySelector('#b-marks');
  b.click(); b.click();
  await wait(1800);
  out.doubleClick = st();
  scrim.click();
  await wait(700);
  out.thenClickBeside = st();
  b.click();
  await wait(1200);
  closeUi(); openSheet('about');
  await wait(1500);
  out.closeThenOpenOther = st();
  closeUi(); openBar('edit');
  await wait(1500);
  out.closeThenBar = st();
  closeUi(); await wait(30); document.querySelector('#plus').click();
  await wait(1800);
  out.closeThenNewTab = st();
  b.click(); await wait(40); b.click(); await wait(40); b.click();
  await wait(1800);
  out.tripleClick = st();
  const ok = Object.values(out).every(sane) && out.doubleClick.ui === 'marks' && out.thenClickBeside.ui === null && !out.thenClickBeside.sheet &&
    out.closeThenOpenOther.ui === 'about' && out.closeThenBar.ui === 'bar' && out.closeThenNewTab.home && out.tripleClick.ui === 'marks';
  return { ok, ...out };
})()
