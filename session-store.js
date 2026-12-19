// The primary state includes settings. Recovery copies contain window layouts only.
const fs = require('node:fs');
const path = require('node:path');

function layouts(state) {
  return [state, ...(Array.isArray(state?.more) ? state.more : [])]
    .filter(w => Array.isArray(w?.tabs) && w.tabs.length && w.tabs.every(t => typeof t?.url === 'string'))
    .map(({ tabs, trees, ws, active, bounds, max, pipBox }) => ({ tabs, trees, ws, active, bounds, max, pipBox }));
}

function open(dir, initial, now = Date.now) {
  const file = path.join(dir, 'state.json');
  const history = path.join(dir, 'session-recovery.json');
  const atomic = (name, data) => {
    fs.writeFileSync(name + '.tmp', data, { mode: 0o600 });
    fs.renameSync(name + '.tmp', name);
  };
  let copies = [];
  try {
    const rows = JSON.parse(fs.readFileSync(history, 'utf8'));
    copies = rows.filter(r => Number.isSafeInteger(r?.at) && Array.isArray(r.windows) &&
      r.windows.length && r.windows.every(w => layouts(w).length === 1)).slice(0, 8);
  } catch {}
  let previous = layouts(initial);
  const count = windows => windows.reduce((n, w) => n + w.tabs.length, 0);
  const remember = windows => {
    if (!windows.length || JSON.stringify(windows) === JSON.stringify(copies[0]?.windows)) return;
    const at = Math.max(now(), (copies[0]?.at || 0) + 1);
    const next = [{ at, windows }, ...copies].slice(0, 8);
    try {
      atomic(history, JSON.stringify(next));
      copies = next;
    } catch {}
  };
  let last = '';
  let revision = 0;
  return {
    save(state, closing = false, onError) {
      const data = JSON.stringify(state);
      if (!closing && data === last) return;
      const current = layouts(state);
      // Preserve the larger session before a close, even during the five-minute interval.
      if (!last || count(previous) > count(current) || current.length < previous.length) remember(previous);
      if ((!copies.length || now() - copies[0].at >= 300000 || closing) && count(current) >= count(previous)) remember(current);
      const version = ++revision;
      if (closing || !onError) atomic(file, data);
      else {
        // A late background write must never overwrite the final close snapshot.
        const temp = file + '.pending-' + version;
        fs.writeFile(temp, data, { mode: 0o600 }, err => {
          if (version !== revision) return fs.unlink(temp, () => {});
          if (!err) {
            try { fs.renameSync(temp, file); return; } catch (e) { err = e; }
          }
          last = '';
          fs.unlink(temp, () => {});
          onError(err);
        });
      }
      last = data;
      previous = current;
    },
    list: () => copies.map(({ at, windows }) => ({ at, windows: windows.length, tabs: count(windows) })),
    get: at => copies.find(c => c.at === at)?.windows || [],
    clear() {
      atomic(history, '[]');
      copies = [];
      previous = [];
    }
  };
}
module.exports = { open, layouts };
