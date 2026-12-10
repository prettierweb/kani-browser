// End-to-end Electron verification for Kani's tint, rapid Roll, Clear/Matte, and Original restoration.
// Run with: Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue; npx electron tools/test-tints.js
const { app, BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const sitelook = require('../sitelook.js');

const LIGHT_FORM_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Light Form (Ashby-like)</title>
<style>
  html, body { margin: 0; padding: 0; background: #ffffff; color: #111827; font-family: system-ui, sans-serif; }
  .wrap { max-width: 560px; margin: 24px auto; padding: 24px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; }
  h1 { margin: 0 0 12px; font-size: 22px; color: #111827; }
  label { display: block; margin: 12px 0 4px; font-size: 13px; font-weight: 600; color: #374151; }
  input[type=text], textarea, select { width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid #d1d5db; border-radius: 8px; background: #ffffff; color: #111827; font-size: 14px; }
  a { color: #2563eb; }
</style></head><body>
<div class="wrap">
  <h1>Product Operations Manager</h1>
  <p>Apply below. <a href="#more">Overview</a></p>
  <label>Name*</label><input id="inp" type="text" value="Sean Kanishov">
  <label>Why are you interested?*</label><textarea id="ta" rows="4">Building open-source agent browsers.</textarea>
  <label>Role</label><select id="sel"><option>Engineering</option><option>Product</option></select>
</div>
<script>
  // Simulate late CSS-in-JS style injection (Emotion / Ashby)
  setTimeout(() => {
    const s = document.createElement('style');
    s.textContent = '.wrap { background: #ffffff; }';
    document.head.appendChild(s);
  }, 150);
</script></body></html>`;

const DARK_SPA_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Dark SPA (X-like)</title>
<style>
  html, body { margin: 0; padding: 0; background: #000000; color: #e7e9ea; font-family: system-ui, sans-serif; }
  .feed { max-width: 560px; margin: 24px auto; padding: 16px; }
  .post { padding: 16px; border: 1px solid #2f3336; border-radius: 12px; margin-bottom: 12px; background: #000000; }
  .handle { color: #71767b; font-size: 13px; }
  a { color: #1d9bf0; }
  @media (prefers-color-scheme: light) {
    html, body, .post { background: #ffffff; color: #0f1419; }
  }
</style></head><body>
<div class="feed">
  <div class="post"><strong>Kani Browser</strong> <span class="handle">@kanibrowser</span><p>Live multi-agent tiling + instant theme rolling. <a href="#link">Show more</a></p></div>
  <div class="post"><strong>Sean</strong> <span class="handle">@prettierweb</span><p>Testing rapid Roll theme dark to light to dark and clean Original restore.</p></div>
</div></body></html>`;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => {
  if (!cond) throw new Error('FAIL: ' + msg);
  console.log('  PASS:', msg);
};

async function inspect(wc) {
  return wc.executeJavaScript(`(() => {
    const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    const bodyCol = getComputedStyle(document.body).color;
    const ta = document.getElementById('ta');
    const inp = document.getElementById('inp');
    return {
      htmlBg,
      bodyBg,
      bodyCol,
      taBg: ta ? getComputedStyle(ta).backgroundColor : null,
      taCol: ta ? getComputedStyle(ta).color : null,
      inpBg: inp ? getComputedStyle(inp).backgroundColor : null,
      inpCol: inp ? getComputedStyle(inp).color : null,
      tintStyles: document.querySelectorAll('style[id^="__kani_tint"]').length,
      kAttrs: document.querySelectorAll('[data-kg],[data-ki],[data-kl]').length,
      hasGlobal: !!window.__kaniTint,
    };
  })()`, true);
}

app.whenReady().then(async () => {
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(req.url === '/dark' ? DARK_SPA_HTML : LIGHT_FORM_HTML);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const port = srv.address().port;

  const wLight = new BrowserWindow({ width: 700, height: 640, show: false, webPreferences: { contextIsolation: true, sandbox: true } });
  const wDark = new BrowserWindow({ width: 700, height: 640, show: false, webPreferences: { contextIsolation: true, sandbox: true } });

  try {
    await Promise.all([
      wLight.loadURL(`http://127.0.0.1:${port}/light`),
      wDark.loadURL(`http://127.0.0.1:${port}/dark`),
    ]);
    await wait(300);

    // Emulate dark on Dark SPA like Kani's tellDark(t, true)
    wDark.webContents.debugger.attach('1.3');
    await wDark.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });

    const origLight = await inspect(wLight.webContents);
    const origDark = await inspect(wDark.webContents);
    assert(origLight.bodyBg === 'rgb(255, 255, 255)' && origLight.taCol === 'rgb(17, 24, 39)', 'Baseline light form is white with dark text');
    assert(origDark.bodyBg === 'rgb(0, 0, 0)', 'Baseline dark SPA is black');

    // 1. Tint ON (Dark Purple)
    const purple = { ...sitelook.palette({ a: '#1e1224', b: '#f3e8ff', c: '#d8b4fe' }, false, false), seq: 1 };
    await Promise.all([
      sitelook.apply(wLight.webContents, 'tint', purple),
      sitelook.apply(wDark.webContents, 'tint', purple),
    ]);
    await wait(120);
    const t1L = await inspect(wLight.webContents);
    const t1D = await inspect(wDark.webContents);
    assert(t1L.htmlBg === 'rgb(30, 18, 36)' && t1D.htmlBg === 'rgb(30, 18, 36)', 'Both light & dark tiles tinted to Dark Purple');
    assert(t1L.taCol === 'rgb(243, 232, 255)' && t1L.inpCol === 'rgb(243, 232, 255)', 'Form inputs & textarea have crisp light ink on Dark Purple');

    // Capture shot 1: Dark Purple tinted form
    fs.writeFileSync(path.join(__dirname, '../shots/test-tint-purple.png'), (await wLight.webContents.capturePage()).toPNG());

    // 2. Rapid Roll theme x5 (Light -> Dark -> Light -> Dark Green) + inject stale seq=1 AFTER seq=5!
    const rolls = [
      { ...sitelook.palette({ a: '#f5efe6', b: '#1c1917', c: '#b45309' }, false, false), seq: 2 },
      { ...sitelook.palette({ a: '#0f172a', b: '#e2e8f0', c: '#38bdf8' }, false, false), seq: 3 },
      { ...sitelook.palette({ a: '#ecfdf5', b: '#064e3b', c: '#059669' }, false, false), seq: 4 },
      { ...sitelook.palette({ a: '#0f241c', b: '#dcfce7', c: '#4ade80' }, false, false), seq: 5 },
    ];
    for (const p of rolls) {
      await Promise.all([
        sitelook.apply(wLight.webContents, 'tint', p),
        sitelook.apply(wDark.webContents, 'tint', p),
      ]);
    }
    // Now fire a stale out-of-order seq=1 (purple) and verify it is IGNORED!
    await Promise.all([
      sitelook.apply(wLight.webContents, 'tint', purple),
      sitelook.apply(wDark.webContents, 'tint', purple),
    ]);
    await wait(150);
    const t2L = await inspect(wLight.webContents);
    const t2D = await inspect(wDark.webContents);
    assert(t2L.htmlBg === 'rgb(15, 36, 28)' && t2D.htmlBg === 'rgb(15, 36, 28)', 'Rapid rolls + stale seq guard: both tiles match final Dark Green');
    assert(t2L.bodyBg === 'rgb(15, 36, 28)', 'Light form body matches Dark Green (no white-page-with-dark-inputs glitch)');
    assert(t2L.taCol === 'rgb(220, 252, 231)', 'Form textarea ink updated to Dark Green ink');

    // Capture shot 2: Dark Green rolled form
    fs.writeFileSync(path.join(__dirname, '../shots/test-tint-green.png'), (await wLight.webContents.capturePage()).toPNG());

    // 3. Clear mode -> Matte mode
    const clearGreen = { ...sitelook.palette({ a: '#0f241c', b: '#dcfce7', c: '#4ade80' }, false, 'clear'), seq: 6 };
    await sitelook.apply(wLight.webContents, 'tint', clearGreen);
    await wait(80);
    const tClear = await inspect(wLight.webContents);
    assert(tClear.htmlBg.startsWith('rgba(15, 36, 28, 0.22'), 'Clear mode applies translucent 0.22 wash on html');
    const matteGreen = { ...sitelook.palette({ a: '#0f241c', b: '#dcfce7', c: '#4ade80' }, false, false), seq: 7 };
    await sitelook.apply(wLight.webContents, 'tint', matteGreen);
    await wait(80);
    const tMatte = await inspect(wLight.webContents);
    assert(tMatte.htmlBg === 'rgb(15, 36, 28)', 'Matte mode restores opaque ground after Clear');

    // 4. Tint -> Original (undo) + ZOMBIE RESURRECTION STRESS TEST (mouseover + scroll + wait)
    await Promise.all([
      sitelook.clear(wLight.webContents),
      sitelook.clear(wDark.webContents),
    ]);
    // Trigger mouseover & scroll to prove zombie listeners CANNOT resurrect #__kani_tint!
    await wLight.webContents.executeJavaScript(`(() => {
      document.getElementById('ta').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      window.dispatchEvent(new Event('scroll'));
    })()`, true);
    await wait(500);

    const restL = await inspect(wLight.webContents);
    const restD = await inspect(wDark.webContents);
    assert(restL.tintStyles === 0 && restD.tintStyles === 0, 'Original restore: ZERO __kani_tint styles remain after mouseover/scroll (zombie bug fixed)');
    assert(restL.kAttrs === 0 && restD.kAttrs === 0, 'Original restore: ZERO data-kg/data-ki/data-kl attributes remain');
    assert(!restL.hasGlobal && !restD.hasGlobal, 'Original restore: window.__kaniTint cleanly removed');
    assert(restL.bodyBg === 'rgb(255, 255, 255)' && restL.taBg === 'rgb(255, 255, 255)' && restL.taCol === 'rgb(17, 24, 39)', 'Original restore: Light form & textarea 100% back to original white bg + dark text');
    assert(restD.bodyBg === 'rgb(0, 0, 0)', 'Original restore: Dark SPA 100% back to original black');

    // Capture shot 3: Restored Original form
    fs.writeFileSync(path.join(__dirname, '../shots/test-tint-original.png'), (await wLight.webContents.capturePage()).toPNG());

    console.log('\nALL TINT / ROLL / CLEAR / ORIGINAL TESTS PASSED!');
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  } finally {
    try { wLight.destroy(); } catch {}
    try { wDark.destroy(); } catch {}
    srv.close();
  }
});
