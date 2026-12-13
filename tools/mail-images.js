// --shot=mail.png --hidden=1 --do=mailimages --wait=15000
const assert = require('node:assert/strict');
const { BrowserWindow } = require('electron');

module.exports = async ({ mailPage, mailHasRemotePictures }) => {
  const hits = [];
  const server = require('node:http').createServer((req, res) => {
    hits.push(req.url);
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>');
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const w = new BrowserWindow({ show: false });
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const parts = [
      '<img src="' + base + '/plain">',
      '<img srcset="' + base + '/responsive 1x">',
      '<div style="height:40px;background-image:url(' + base + '/background)"></div>'
    ];
    for (const part of parts) assert.ok(mailHasRemotePictures(part), part);
    assert.ok(!mailHasRemotePictures('<a href="https://example.com">link</a>'));
    const key = mailPage(parts.join('') + '<img width="1" height="1" src="' + base + '/tracker">');
    for (const mode of ['kani', 'orig']) {
      const url = 'kani-mail://m/' + key + '?v=' + mode;
      hits.length = 0;
      await w.loadURL(url);
      assert.deepEqual(hits, []);
      await w.loadURL(url + '&img=1');
      assert.deepEqual(hits.sort(), ['/background', '/plain', '/responsive']);
      assert.ok(await w.webContents.executeJavaScript('Array.from(document.images).every(i => i.naturalWidth && i.offsetWidth)'));
      console.log('MAILIMAGES passed', mode);
    }
  } finally {
    w.destroy();
    server.close();
  }
};
