// --shot=check.png --hidden=1 --do=browsercheck --wait=20000 --open=https://example.com
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');

module.exports = async ({ hooks, claude, tabs, createTab, ui, sitelook, app }) => {
  const server = require('node:http').createServer((req, res) => {
    if (req.url === '/export') {
      res.setHeader('Content-Disposition', 'attachment; filename="kani-check.csv"');
      return res.end('a,b');
    }
    res.setHeader('Content-Type', 'text/html');
    res.end(`<body><button onmouseenter="document.querySelector('output').textContent='hovered'">Options</button>
      <output></output><br><iframe title="Widget" srcdoc="<input aria-label='City'><button onclick='this.textContent=123'>Expand</button>"></iframe></body>`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const tab = createTab(base);
    const t = tabs.get(tab);
    t.claude = true;
    const wc = t.view.webContents;
    await once(wc, 'did-finish-load');
    const ask = (op, args) => claude.test(hooks, { do: op, tab, ...args });
    const list = await ask('controls');
    assert.ok(list.controls, list.error);
    const find = name => list.controls.items.find(i => i.name === name);
    assert.equal(find('City')?.frame, 'Widget');
    const typed = await ask('type', { n: find('City').n, text: 'Seattle' });
    assert.ok(!typed.error, typed.error);
    await ask('click', { n: find('Expand').n });
    assert.equal(await wc.executeJavaScript("document.querySelector('iframe').contentDocument.body.innerText"), '123');
    assert.equal(await wc.executeJavaScript("document.querySelector('iframe').contentDocument.querySelector('input').value"), 'Seattle');
    console.log('BROWSERCHECK embedded controls passed');
    // The hidden test window cannot gain OS focus. Keep real Chromium input dispatch.
    const lookup = hooks.tab;
    hooks.tab = id => { const found = lookup(id); return found && { ...found, front: true }; };
    const hovered = await ask('hover', { n: find('Options').n });
    assert.ok(!hovered.error, hovered.error);
    assert.equal(await wc.executeJavaScript("document.querySelector('output').textContent"), 'hovered');
    hooks.tab = lookup;
    console.log('BROWSERCHECK hover passed');
    wc.downloadURL(base + '/export');
    for (let i = 0; i < 50 && hooks.downloads(tab)[0]?.state !== 'done'; i++) await wait(100);
    const files = await ask('downloads');
    assert.equal(files.downloads[0]?.state, 'done');
    assert.equal(require('node:fs').readFileSync(files.downloads[0].path, 'utf8'), 'a,b');
    assert.deepEqual(hooks.downloads(-1), []);
    console.log('BROWSERCHECK downloads passed');
    const contrast = await ui.executeJavaScript(`(() => {
      const original = S.settings;
      const ratios = [];
      try {
        for (const material of ['clear','matte']) for (const hue of [0,90,205]) for (const swap of [false,true]) {
          S.settings = {...original, material, hue, swap, strength: 50, custom: {a:'#797979',b:'#808080',c:'#887788'}};
          applyLook();
          const {a,b,c} = lookTones();
          ratios.push(Roll.ratio(a,b), Roll.ratio(a,c));
        }
      } finally { S.settings = original; applyLook(); }
      return Math.min(...ratios);
    })()`);
    assert.ok(contrast >= 4.5, String(contrast));
    console.log('BROWSERCHECK minimum contrast', contrast);
    await sitelook.apply(wc, 'tint', sitelook.palette({ a: '#112233', b: '#ffffff', c: '#ffeedd' }, false, false));
    const result = await wc.executeJavaScript(`(async () => {
      await new Promise(requestAnimationFrame);
      const start = performance.now();
      for (let i=0; i<1500; i++) {
        const row = document.createElement('div');
        row.style.backgroundColor = 'white';
        row.textContent = 'Row ' + i;
        document.body.appendChild(row);
      }
      const inserted = performance.now();
      let maxGap=0, prev=inserted, frames=0, first=0;
      while (performance.now()-start < 5000) {
        scrollTo(0,document.body.scrollHeight);
        await new Promise(requestAnimationFrame);
        const now=performance.now();
        if (frames) maxGap=Math.max(maxGap,now-prev);
        else first=now-prev;
        prev=now; frames++;
        if (document.body.lastElementChild.hasAttribute('data-kg')) break;
      }
      return {frames,insertMs:inserted-start,first,maxGap,scrollY,tail:document.body.lastElementChild.hasAttribute('data-kg')};
    })()`);
    console.log('BROWSERCHECK feed', JSON.stringify(result), 'working set MiB', Math.round(app.getAppMetrics().reduce((s,p)=>s+p.memory.workingSetSize,0)/1024));
    assert.ok(result.tail && result.scrollY > 0);
    console.log('BROWSERCHECK passed');
  } finally { server.close(); }
};
