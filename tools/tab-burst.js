// Run with --shot=burst.png --hidden=1 --do=tabburst --wait=12000
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

module.exports = async ({ createTab, tabs, activate, sleepTab, startTabLoad, go, ask }) => {
  const server = require('node:http').createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    const send = () => res.end('<body>' + encodeURIComponent(req.url) + '<script>window.firstSize=[innerWidth,innerHeight]</script>');
    if (req.url === '/delayed') setTimeout(() => res.end('<body>Loading<script>setTimeout(() => document.body.innerText = "Ready after render", 150)</script>'), 1100);
    else send();
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const list = Array.from({ length: 10 }, (_, i) =>
      createTab(base + '/' + i, { activate: false, lazy: i >= 8 }));
    for (const [i, id] of list.entries()) {
      activate(id);
      const t = tabs.get(id);
      const wc = t.view.webContents;
      for (let n = 0; n < 100 && (!wc.getURL() || wc.isLoading()); n++) await delay(30);
      assert.equal(wc.getURL(), base + '/' + i);
      const [body, size] = await wc.executeJavaScript('[document.body.innerText, window.firstSize]');
      assert.equal(body, '%2F' + i);
      assert.ok(size.every(n => n > 100), 'initial viewport ' + size);
    }
    console.log('TABBURST 10 passed');
    const t = tabs.get(list[0]);
    sleepTab(t);
    activate(list[0]);
    await delay(750);
    assert.equal(t.view.webContents.getURL(), base + '/0');
    assert.equal(t.url, base + '/0');
    console.log('TABBURST wake passed');
    let release;
    const box = { proxy: true, ready: new Promise(resolve => { release = resolve; }) };
    let replayed = false;
    startTabLoad(t, box, () => { replayed = true; });
    const loaded = require('node:events').once(t.view.webContents, 'did-finish-load');
    go({ text: base + '/latest' });
    release();
    await box.ready;
    assert.equal(replayed, false);
    await loaded;
    assert.equal(t.view.webContents.getURL(), base + '/latest');
    console.log('TABBURST superseded load passed');
    setTimeout(() => go({ text: base + '/delayed' }), 100);
    const result = await ask({ do: 'switch', tab: list[0] });
    assert.equal(result.url, base + '/delayed', JSON.stringify(result));
    assert.match(result.text, /Ready after render/);
    console.log('TABBURST delayed MCP navigation passed');
  } finally {
    server.close();
  }
};
