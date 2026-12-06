// What you have read: the words of the pages you visited, kept on this PC only (read.db in the profile folder),
// so a half-remembered phrase finds the page again. Nothing here ever leaves the machine.
const path = require('path');

let db = null;
let put = null;
let drop = null;
let find = null;

function open(dir) {
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(path.join(dir, 'read.db'));
    db.exec("create virtual table if not exists pages using fts5(url unindexed, t unindexed, title, body, tokenize='porter unicode61 remove_diacritics 2')");
    put = db.prepare('insert into pages (url, t, title, body) values (?, ?, ?, ?)');
    drop = db.prepare('delete from pages where url = ?');
    // «» mark the words that matched; the UI turns them into bold
    find = db.prepare("select url, t, title, snippet(pages, 3, '«', '»', ' … ', 18) snip from pages where pages match ? order by rank limit ?");
  } catch (err) {
    db = null;
    console.error('read index off:', err && err.message);
  }
}

// One page's words, replacing what was kept for that address before.
function save(url, title, body) {
  if (!db) return;
  body = String(body || '').replace(/\s+/g, ' ').trim();
  if (body.length < 80) return;
  try {
    drop.run(url);
    put.run(url, Date.now(), String(title || '').slice(0, 300), body.slice(0, 40000));
  } catch {}
}

// Every word must be there (the last one may be half typed). Returns the best matches first.
function search(q, limit = 40) {
  if (!db) return [];
  const words = String(q || '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];
  if (!words.length) return [];
  const expr = words.slice(0, 8).map((w, i, all) => '"' + w + '"' + (i === all.length - 1 ? '*' : '')).join(' ');
  try {
    return find.all(expr, limit);
  } catch {
    return [];
  }
}

const forget = (url) => {
  try {
    if (db) drop.run(url);
  } catch {}
};
const clear = () => {
  try {
    if (db) db.exec('delete from pages');
  } catch {}
};
const count = () => {
  try {
    return db ? db.prepare('select count(*) n from pages').get().n : 0;
  } catch {
    return 0;
  }
};

// The vault encrypts this file on quit; close it first so no handle or WAL keeps writing after that.
function close() {
  try {
    if (db) db.close();
  } catch {}
  db = null;
}

module.exports = { open, save, search, forget, clear, count, close };
