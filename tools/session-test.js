const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sessions = require('../session-store');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kani-recovery-test-'));
try {
  let time = 1000000;
  const state = n => ({ settings: { example: true }, tabs: Array.from({length:n}, (_,i) => ({ url: 'https://example.com/' + i, ws: 'work' })) });
  const first = { ...state(6), more: [state(2)], active: 3, trees: [{ dir: 'row', kids: [{ id: 0 }, { id: 1 }] }] };
  const store = sessions.open(dir, first, () => time);
  store.save(state(1));
  const original = store.list()[0];
  assert.deepEqual(original, { at: time, tabs: 8, windows: 2 });
  const reopened = sessions.open(dir, {});
  assert.deepEqual(reopened.get(time), JSON.parse(JSON.stringify(sessions.layouts(first))));
  assert.equal(reopened.get(time)[0].settings, undefined);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')), state(1));
  for (let i = 2; i < 15; i++) {
    time += 300001;
    store.save(state(i));
  }
  assert.equal(store.list().length, 8);
  assert.equal(store.list()[0].tabs, 14);
  store.save(state(0), true);
  assert.equal(store.list()[0].tabs, 14);
  store.clear();
  assert.deepEqual(sessions.open(dir, {}).list(), []);
  console.log('SESSION passed: shrink, reopen, window layouts, retention, empty close and clearing');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
