const assert = require('node:assert/strict');
const vm = require('node:vm');
const { watch, videoId } = require('../video-watch');
const url = 'https://www.youtube.com/watch?v=test';
assert.equal(videoId(url), 'test');
assert.equal(videoId('https://example.com/watch?v=test'), null);

async function check(video, navigate = false) {
  let timer, reloads = 0, resizes = 0, current = url;
  const page = { querySelector(s) {
    if (s.startsWith('#player-container')) return { clientWidth: 640 };
    if (s === 'h1') return { textContent: 'Example' };
    if (s.includes(' video')) return video;
    return null;
  }};
  const doc = { querySelector: s => s.startsWith('ytd-watch') ? page : null, querySelectorAll: () => [] };
  const wc = {
    isDestroyed: () => false, isLoadingMainFrame: () => false, getURL: () => current,
    reload: () => reloads++,
    executeJavaScriptInIsolatedWorld: (_, [{ code }]) => vm.runInNewContext(code, {
      document: doc, location: { href: current }, URL, Event, window: { dispatchEvent: () => resizes++ }
    })
  };
  const tab = { view: { webContents: wc, getVisible: () => true }, url,
    w: { win: { isDestroyed: () => false, isMinimized: () => false } } };
  const original = global.setTimeout;
  try {
    global.setTimeout = fn => (timer = fn);
    watch(tab);
    await timer();
    if (navigate) current = url + '2';
    if (tab.watchTimer) await timer();
    watch(tab);
    if (!navigate) assert.equal(tab.watchTimer, null);
    assert.equal(resizes, video ? 0 : 1);
    assert.equal(reloads, video || navigate ? 0 : 1);
  } finally { global.setTimeout = original; }
}
(async () => {
  await check(null);
  await check(null, true);
  await check({ paused: true, readyState: 4 });
  await check({ currentSrc: 'blob:stream', readyState: 0 });
  await check({ error: {} });
  console.log('Video watch checks passed');
})();
