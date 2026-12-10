// Mail: every account in one inbox. Runs in the main process only; the UI gets plain text back.
// Each account signs in with an app password you type once. It is kept encrypted by Windows (DPAPI)
// in mail.json inside the profile, and is never sent to the UI, logged or written anywhere else.
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const G = { imap: 'imap.gmail.com', smtp: 'smtp.gmail.com', port: 465 };
const I = { imap: 'imap.mail.me.com', smtp: 'smtp.mail.me.com', port: 587 };
const KINDS = {
  gmail: G,
  icloud: I,
  yahoo: { imap: 'imap.mail.yahoo.com', smtp: 'smtp.mail.yahoo.com', port: 465 },
  fastmail: { imap: 'imap.fastmail.com', smtp: 'smtp.fastmail.com', port: 465 },
};

const file = () => path.join(app.getPath('userData'), 'mail.json');
let accounts = null;
function load() {
  if (accounts) return accounts;
  try {
    accounts = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    accounts = [];
  }
  return accounts;
}
const save = () => fs.writeFileSync(file(), JSON.stringify(accounts));
const secret = (a) => safeStorage.decryptString(Buffer.from(a.secret, 'base64'));
const text = (v, max) => String(v == null ? '' : v).slice(0, max);
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(what + ' took too long')), ms))]);
const why = (e) => {
  const m = String((e && (e.responseText || e.message)) || e);
  if (/auth|credential|password|login/i.test(m)) return 'Sign-in refused. Check the address and use an app password, not your normal one.';
  return m.slice(0, 160);
};

function imap(a, pass) {
  const { ImapFlow } = require('imapflow');
  const c = new ImapFlow({ host: a.imap, port: 993, secure: true, auth: { user: a.email, pass: pass || secret(a) }, logger: false });
  c.on('error', () => {});
  return c;
}

// An account's folders, as the provider has them. On Gmail every label of yours is a folder here too.
// `use` is what the provider says a folder is for (\\Sent, \\Trash, \\All, \\Drafts, \\Junk, \\Archive).
const folders = new Map();
async function foldersOf(c, a) {
  let f = folders.get(a.id);
  if (!f) {
    f = (await c.list())
      .filter((b) => b.path && !(b.flags && b.flags.has('\\Noselect')))
      .map((b) => ({ path: text(b.path, 200), use: b.path.toUpperCase() === 'INBOX' ? '\\Inbox' : text(b.specialUse, 20) }))
      .slice(0, 300);
    folders.set(a.id, f);
  }
  return f;
}
async function folderOf(c, a, use) {
  const f = await foldersOf(c, a);
  const by = (u) => (f.find((b) => b.use.toLowerCase() === '\\' + u) || {}).path || null;
  // Gmail has no Archive folder: taking a message out of the inbox leaves it in All Mail.
  if (use === 'archive') return by('archive') || by('all');
  return by(use);
}

const withInbox = (a, fn, pass) => withBox(a, 'INBOX', fn, pass);
// box: a folder's path, or a use ("\\Sent"). `or` is what to answer when the account has no folder for that use;
// without it the inbox is opened instead.
// Connecting and signing in is the slow part of every mail job, so a connection is kept for a minute and a
// half after its last use and the next job rides on it. Two lanes per account: one for lists and changes, one
// for opening messages, so opening never waits behind a refresh.
const live = new Map();
const drop = (key, k) => {
  if (live.get(key) === k) live.delete(key);
  clearTimeout(k.t);
  try {
    if (k.c) k.c.close();
  } catch {}
};
function client(a, lane) {
  const key = a.id + '|' + lane;
  let k = live.get(key);
  if (k && k.ready && !k.c.usable) (drop(key, k), (k = null));
  if (!k) {
    k = { key, c: imap(a), n: 0, t: 0, ready: false };
    k.p = within(k.c.connect(), 20000, 'Connecting').then(() => ((k.ready = true), k.c.on('close', () => drop(key, k)), k.c));
    k.p.catch(() => drop(key, k));
    live.set(key, k);
  }
  return k;
}
async function withBox(a, box, fn, pass, or, lane) {
  if (pass) {
    // signing in for the first time: a connection of its own with the password just typed
    const c = imap(a, pass);
    await within(c.connect(), 20000, 'Connecting');
    try {
      const lock = await c.getMailboxLock('INBOX');
      try {
        return await fn(c);
      } finally {
        lock.release();
      }
    } finally {
      c.logout().catch(() => {});
    }
  }
  for (let again = 0; ; again++) {
    const k = client(a, lane || 'main');
    let c;
    try {
      c = await k.p;
    } catch (e) {
      // Transient connect timeout or dropped handshake: retry once after a brief backoff.
      if (!again) {
        drop(k.key, k);
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      throw e;
    }
    k.n++;
    clearTimeout(k.t);
    let ran = false;
    let late = false;
    // a job that hangs must not hold up the ones behind it: the connection is cut, and the next job makes a new one
    const dog = setTimeout(() => ((late = true), drop(k.key, k)), lane === 'open' ? 75000 : 40000);
    try {
      let path = box || 'INBOX';
      if (path[0] === '\\') {
        const found = await folderOf(c, a, path.slice(1).toLowerCase());
        if (!found && or !== undefined) return or;
        path = found || 'INBOX';
      }
      const lock = await c.getMailboxLock(path);
      try {
        ran = true;
        return await fn(c);
      } finally {
        lock.release();
      }
    } catch (e) {
      if (late) throw new Error('The mail server took too long');
      // a kept connection that had gone quiet on the server's side: once more on a new one
      if (!ran && !again && !c.usable) {
        drop(k.key, k);
        continue;
      }
      throw e;
    } finally {
      clearTimeout(dog);
      k.n--;
      if (!k.n && live.get(k.key) === k) k.t = setTimeout(() => !k.n && live.get(k.key) === k && (live.delete(k.key), c.logout().catch(() => {})), 90000);
    }
  }
}

const pub = (a) => ({ id: a.id, email: a.email, name: a.name, kind: a.kind, label: a.label || '', color: a.color || '', aliases: a.aliases || [] });

async function add(op) {
  const email = text(op.email, 200).trim().toLowerCase();
  const pass = text(op.password, 200).replace(/\s+/g, '');
  const k = KINDS[op.kind];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !pass || !k) return { error: 'Fill in the address, the app password and the provider.' };
  if (!safeStorage.isEncryptionAvailable()) return { error: 'Windows encryption is not available, so the password cannot be kept safely.' };
  if (load().some((a) => a.email === email)) return { error: 'That account is already here.' };
  const a = { id: Date.now().toString(36), email, name: text(op.name, 80).trim() || email.split('@')[0], kind: op.kind, imap: k.imap, smtp: k.smtp, port: k.port };
  try {
    await withInbox(a, async () => true, pass);
  } catch (e) {
    return { error: why(e) };
  }
  a.secret = safeStorage.encryptString(pass).toString('base64');
  accounts.push(a);
  save();
  return { ok: true };
}

// People: the addresses mail came from and the ones you wrote to, kept in the profile (names and addresses
// only) so To can offer them. Ranked by how often you wrote to them, then by how lately they were seen.
const cfile = () => path.join(app.getPath('userData'), 'mail-contacts.json');
let people = null;
let peopleT = 0;
function contacts() {
  if (people) return people;
  try {
    people = JSON.parse(fs.readFileSync(cfile(), 'utf8'));
  } catch {}
  if (!people || typeof people !== 'object' || Array.isArray(people)) people = {};
  return people;
}
const ROBOT = /(^|[._+-])(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?)([._+-]|@)/i;
function meet(list, wrote, date) {
  const all = contacts();
  let changed = false;
  for (const x of list || []) {
    const email = text(x && x.address, 200).trim().toLowerCase();
    if (!/^[^@\s<>"',;]+@[^@\s<>"',;]+\.[^@\s<>"',;]+$/.test(email) || email === '__proto__') continue;
    if (!wrote && ROBOT.test(email)) continue;
    let p = Object.prototype.hasOwnProperty.call(all, email) ? all[email] : null;
    if (!p) {
      p = all[email] = { n: '', w: 0, t: 0 };
      changed = true;
    }
    const name = text(x.name, 80).replace(/["<>]/g, '').trim();
    if (name && !/@/.test(name) && p.n !== name && (!p.n || wrote)) ((p.n = name), (changed = true));
    const t = wrote ? Date.now() : +new Date(date || 0) || 0;
    if (wrote) (p.w++, (changed = true));
    if (t > p.t) ((p.t = t), (changed = true));
  }
  if (!changed) return;
  clearTimeout(peopleT);
  peopleT = setTimeout(() => {
    const keys = Object.keys(all);
    // never grows without end: the ones you never wrote to and saw longest ago go first
    if (keys.length > 4000) for (const k of keys.filter((k) => !all[k].w).sort((x, y) => all[x].t - all[y].t).slice(0, keys.length - 3000)) delete all[k];
    try {
      fs.writeFileSync(cfile(), JSON.stringify(all));
    } catch {}
  }, 1500);
}
const peopleList = () =>
  Object.entries(contacts())
    .map(([email, p]) => ({ email, name: p.n || '', w: p.w || 0, t: p.t || 0 }))
    .sort((x, y) => y.w - x.w || y.t - x.t)
    .slice(0, 3000)
    .map(({ email, name, w }) => ({ email, name, w }));

// The first words of a message, for the list: a small piece of its text part is fetched, not the message.
const previews = new Map();
const textPart = (n) => {
  let plain = null;
  let html = null;
  const walk = (x) => {
    if (!x || x.disposition === 'attachment') return;
    if (Array.isArray(x.childNodes)) return x.childNodes.forEach(walk);
    if (x.type === 'text/plain' && !plain) plain = x;
    else if (x.type === 'text/html' && !html) html = x;
  };
  walk(n);
  return plain && plain.size > 0 ? plain : html || plain;
};
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", zwnj: '', zwj: '', shy: '', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', copy: '(c)', reg: '', trade: '' };
function firstWords(buf, part, decoded) {
  try {
    const enc = String(part.encoding || '').toLowerCase();
    if (!decoded && enc === 'base64') {
      const b = buf.toString('latin1').replace(/[^A-Za-z0-9+/]/g, '');
      buf = Buffer.from(b.slice(0, b.length - (b.length % 4)), 'base64');
    } else if (!decoded && enc === 'quoted-printable') buf = require('libqp').decode(buf.toString('latin1').replace(/=[0-9A-Fa-f]?$/, ''));
    const iconv = require('iconv-lite');
    const cs = String((part.parameters && part.parameters.charset) || 'utf-8');
    let t = iconv.decode(buf, iconv.encodingExists(cs) ? cs : 'utf-8');
    if (part.type === 'text/html') {
      t = t
        .replace(/<(head|style|script|title)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ')
        .replace(/<!--[\s\S]*?(-->|$)/g, ' ')
        .replace(/<[^>]*(>|$)/g, ' ');
    } else {
      t = t
        .split(/\r?\n/)
        .filter((l) => !/^\s*>/.test(l) && !/^\s*On .{4,120} wrote:\s*$/.test(l) && !/^[-_=*\s]{4,}$/.test(l))
        .join(' ')
        // senders put Outlook's hidden comments in the plain part too (Google's account mail)
        .replace(/<!--[\s\S]*?(-->|$)/g, ' ');
    }
    // Character codes become what they stand for, in both parts: PlayStation's plain part was full of &#8199;.
    // The invisible ones senders pad previews with (figure space, joiners, soft hyphens) become nothing.
    return t
      .replace(/&#(x?)([0-9a-f]+);?/gi, (_, x, n) => {
        const c = parseInt(n, x ? 16 : 10);
        return c > 31 && c < 0x10ffff ? String.fromCodePoint(c) : ' ';
      })
      .replace(/&([a-z]+);/gi, (m, k) => (k.toLowerCase() in ENT ? ENT[k.toLowerCase()] : ' '))
      .replace(/&[a-z#0-9]*$/i, '')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/[\u200b-\u200f\u2060\ufeff\u00ad\u034f\u2007\u180e\ufffd]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  } catch {
    return '';
  }
}
// rows: [{ row, node }] of one open mailbox. Never fails the list: a row without first words is still a row.
async function addPreviews(c, a, rows) {
  const groups = new Map();
  for (const { row, node } of rows) {
    const key = a.id + '|' + row.box + '|' + row.uid;
    if (previews.has(key)) {
      row.preview = previews.get(key);
      continue;
    }
    const part = textPart(node);
    if (!part) continue;
    const id = part.part || '1';
    const g = id + '|' + (part.type === 'text/html' ? 'h' : 'p');
    if (!groups.has(g)) groups.set(g, { id, len: part.type === 'text/html' ? 16000 : 1500, uids: [], by: new Map() });
    groups.get(g).uids.push(row.uid);
    groups.get(g).by.set(row.uid, { row, part, key });
  }
  for (const g of groups.values()) {
    try {
      for await (const m of c.fetch(g.uids, { uid: true, bodyParts: [{ key: g.id, start: 0, maxLength: g.len }] }, { uid: true })) {
        const x = g.by.get(m.uid);
        const got = m.bodyParts && [...m.bodyParts.entries()][0];
        if (!x || !got || !got[1]) continue;
        x.row.preview = firstWords(got[1], x.part, !!(m.binaryParts && m.binaryParts.has(got[0])));
        previews.set(x.key, x.row.preview);
      }
    } catch {}
  }
  while (previews.size > 3000) previews.delete(previews.keys().next().value);
}

const utf7 = (s) => {
  try {
    return /&[^-]/.test(s) ? require('iconv-lite').decode(Buffer.from(s, 'latin1'), 'utf-7-imap') : s;
  } catch {
    return s;
  }
};
// out: the folder holds mail you wrote (Sent, Drafts), so the row names who it went to
const rowOf = (a, m, box, out) => {
  const env = m.envelope || {};
  const f = (out && (env.to || [])[0]) || (env.from || [])[0] || {};
  if (!out) meet([f], false, env.date);
  const got = [...(env.to || []), ...(env.cc || [])].map((x) => String((x && x.address) || '').toLowerCase());
  return {
    acct: a.id,
    uid: m.uid,
    box,
    from: (out ? 'To ' : '') + text(f.name || f.address, 120),
    // Gmail: your own labels on it (its system ones, \\Inbox and the like, are left out)
    labels: labelsOf(m),
    addr: text(f.address, 200),
    subject: text(env.subject, 300) || '(no subject)',
    date: +new Date(env.date || 0) || 0,
    seen: m.flags ? m.flags.has('\\Seen') : true,
    star: !!(m.flags && m.flags.has('\\Flagged')),
    size: m.size || 0,
    clip: !!(m.bodyStructure && hasFile(m.bodyStructure)),
    // which of your own addresses it came to, when that is not the account's main one
    to: ((a.aliases || []).find((y) => got.includes(y.email)) || {}).email || '',
    // mail you wrote: the address it left from (an alias, when it went out as one)
    sentAs: out ? text(String(((env.from || [])[0] || {}).address || '').toLowerCase(), 200) : '',
    preview: '',
  };
};
// true when a message carries a file (so the list can show a paperclip without opening it)
const hasFile = (n) => !!n && ((n.disposition === 'attachment' && true) || (Array.isArray(n.childNodes) && n.childNodes.some(hasFile)));

// Gmail sorts the inbox into these; a message in none of them is Primary.
const CATS = ['social', 'promotions', 'updates', 'forums'];
// What each folder's list held last time, so a refresh only asks for what changed: one light pass for read,
// star and labels, and the full details only of mail that is new.
const lists = new Map();
const rowAt = (a, box, uid) => {
  const L = lists.get(a.id + '|' + box);
  return L && L.rows.get(+uid);
};
const labelsOf = (m) => (m.labels ? [...m.labels].filter((l) => l && l[0] !== '\\').map((l) => text(utf7(String(l)), 200)).slice(0, 20) : []);
async function inboxOf(a, limit, box) {
  // labels and folders made elsewhere are picked up every few minutes, not on every refresh
  if (folders.has(a.id) && Date.now() - (folders.get(a.id).at || 0) > 240000) folders.delete(a.id);
  return within(
    withBox(a, box || 'INBOX', async (c) => {
      await c.noop().catch(() => {}); // lets the server say what arrived since this connection last looked
      const total = c.mailbox.exists;
      const path = c.mailbox.path;
      const gmail = c.capabilities.has('X-GM-EXT-1');
      const all = await foldersOf(c, a);
      if (!all.at) all.at = Date.now();
      const use = (all.find((b) => b.path === path) || {}).use || '';
      const key = a.id + '|' + path;
      const old = lists.get(key) || { rows: new Map(), cats: 0 };
      if (!total) return lists.set(key, { rows: new Map(), cats: old.cats }), [];
      const now = [];
      for await (const m of c.fetch(`${Math.max(1, total - limit + 1)}:*`, { flags: true, uid: true, ...(gmail ? { labels: true } : {}) })) now.push(m);
      const fresh = now.filter((m) => !old.rows.has(m.uid)).map((m) => m.uid);
      const rows = [];
      if (fresh.length) {
        for await (const m of c.fetch(fresh, { envelope: true, flags: true, uid: true, bodyStructure: true, size: true, ...(gmail ? { labels: true } : {}) }, { uid: true })) {
          const row = rowOf(a, m, path, use === '\\Sent' || use === '\\Drafts');
          old.rows.set(m.uid, row);
          rows.push({ row, node: m.bodyStructure });
        }
      }
      const out = [];
      for (const m of now) {
        const r = old.rows.get(m.uid);
        if (!r) continue;
        if (m.flags) ((r.seen = m.flags.has('\\Seen')), (r.star = m.flags.has('\\Flagged')));
        if (m.labels) r.labels = labelsOf(m);
        out.push(r);
      }
      const L = { rows: new Map(out.map((r) => [r.uid, r])), cats: old.cats };
      lists.set(key, L);
      if (gmail && use === '\\Inbox' && out.length) {
        // which tab: asked for new mail only, and for all of it again every ten minutes (you may have moved some)
        const stale = Date.now() - L.cats > 600000;
        const ask = out.filter((r) => stale || !r.cat);
        if (ask.length) {
          const low = Math.min(...ask.map((r) => r.uid));
          const got = new Map();
          let ok = true;
          for (const k of CATS) {
            try {
              for (const u of (await c.search({ gmraw: 'category:' + k, uid: low + ':*' }, { uid: true })) || []) got.set(u, k);
            } catch {
              ok = false;
            }
          }
          for (const r of ask) r.cat = got.get(r.uid) || (ok || !r.cat ? 'primary' : r.cat);
          if (stale && ok) L.cats = Date.now();
        }
      }
      await addPreviews(c, a, rows);
      return out;
    }, undefined, []),
    45000,
    'Reading ' + a.email,
  );
}

// The inbox of every account; or, with op.use, that kind of folder in every account ("\\Sent"); or, with
// op.acct and op.path, one folder or label of one account. With op.cached, only what is already known is
// answered, at once and without asking the provider, so the list is never blank while it refreshes.
async function inbox(op) {
  const one = op.acct && op.path ? load().find((a) => a.id === op.acct) : null;
  const list = one ? [one] : load();
  const box = one ? text(op.path, 200) : /^\\[A-Za-z]{2,12}$/.test(op.use || '') ? op.use : 'INBOX';
  const f = () => {
    const out = {};
    for (const a of load()) if (folders.has(a.id)) out[a.id] = folders.get(a.id);
    return out;
  };
  if (op.cached) {
    const sets = [];
    for (const a of list) {
      const path = box[0] === '\\' ? ((folders.get(a.id) || []).find((b) => b.use.toLowerCase() === box.toLowerCase()) || {}).path : box;
      const L = path && lists.get(a.id + '|' + path);
      if (L) sets.push([...L.rows.values()]);
    }
    return sets.length ? { messages: sets.flat().sort((x, y) => y.date - x.date), errors: [], folders: f() } : null;
  }
  const errors = [];
  const sets = await Promise.all(
    list.map((a) =>
      inboxOf(a, 40, box).catch((e) => {
        errors.push(a.email + ': ' + why(e));
        return [];
      }),
    ),
  );
  return { messages: sets.flat().sort((x, y) => y.date - x.date), errors, folders: f() };
}

// Read or unread, starred or not. The provider keeps it, so the phone shows the same.
async function flag(op) {
  const a = load().find((x) => x.id === op.acct);
  const uid = String(parseInt(op.uid, 10));
  if (!a || uid === 'NaN') return { error: 'That message is gone.' };
  const f = op.what === 'star' ? '\\Flagged' : '\\Seen';
  try {
    await within(withBox(a, text(op.box, 200) || 'INBOX', (c) => (op.on ? c.messageFlagsAdd(uid, [f], { uid: true }) : c.messageFlagsRemove(uid, [f], { uid: true }))), 30000, 'Marking the message');
    const row = rowAt(a, text(op.box, 200) || 'INBOX', uid);
    if (row) row[op.what === 'star' ? 'star' : 'seen'] = !!op.on;
    return { ok: true };
  } catch (e) {
    return { error: why(e) };
  }
}

// Gmail: put one of your labels on a message, or take it off. Gmail itself changes, so the phone shows it too.
async function label(op) {
  const a = load().find((x) => x.id === op.acct);
  const uid = String(parseInt(op.uid, 10));
  const name = text(op.label, 200);
  if (!a || uid === 'NaN' || !name) return { error: 'That message is gone.' };
  try {
    return await within(
      withBox(a, text(op.box, 200) || 'INBOX', async (c) => {
        if (!c.capabilities.has('X-GM-EXT-1')) return { error: 'Only Gmail has labels. Move it to a folder instead.' };
        if (!(await foldersOf(c, a)).some((b) => b.path === name && !b.use)) return { error: 'There is no label called ' + name + '.' };
        if (!op.remove) {
          // on Gmail, copying a message into a label's folder is how it gets that label
          await c.messageCopy(uid, name, { uid: true });
          return { ok: true };
        }
        const enc = /[&\u0080-\uffff]/.test(name) ? require('iconv-lite').encode(name, 'utf-7-imap').toString() : name;
        const r = await c.exec('UID STORE', [{ type: 'SEQUENCE', value: uid }, { type: 'ATOM', value: '-X-GM-LABELS' }, [{ type: 'STRING', value: enc }]]);
        r.next();
        return { ok: true };
      }),
      30000,
      'Labelling the message',
    );
  } catch (e) {
    return { error: why(e) };
  }
}

// The last few messages opened, kept in memory so their files can be shown, played, saved or forwarded
// without fetching the message again.
const opened = new Map();
const KIND = (type, name) => {
  type = String(type || '').toLowerCase();
  if (/^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(type)) return 'image';
  if (/^audio\//.test(type)) return 'audio';
  if (/^video\/(mp4|webm|ogg|quicktime)$/.test(type)) return 'video';
  if (type === 'application/pdf' || /\.pdf$/i.test(name || '')) return 'pdf';
  if (/^text\/(plain|csv|markdown)$/.test(type)) return 'text';
  return 'other';
};
const opening = new Map(); // being fetched right now, so a second ask for the same message waits on the first
let openedBytes = 0;
function fetchParsed(a, box, uid, lane) {
  const key = a.id + '|' + box + '|' + uid;
  if (opened.has(key)) return Promise.resolve(opened.get(key));
  if (opening.has(key)) return opening.get(key);
  const job = within(
    withBox(a, box, async (c) => {
      const m = await c.fetchOne(uid, { source: true }, { uid: true });
      if (!m || !m.source) return null;
      const { simpleParser } = require('mailparser');
      const parsed = await simpleParser(m.source);
      parsed.bytes = m.source.length;
      return parsed;
    }, undefined, undefined, lane || 'open'),
    70000,
    'Opening the message',
  )
    .then((p) => {
      if (!p) return null;
      opened.set(key, p);
      openedBytes += p.bytes;
      // the last 30 opened stay ready, or fewer when they are heavy
      while (opened.size > 30 || (openedBytes > 150e6 && opened.size > 2)) {
        const old = opened.keys().next().value;
        openedBytes -= opened.get(old).bytes;
        opened.delete(old);
      }
      return p;
    })
    .finally(() => opening.delete(key));
  opening.set(key, job);
  return job;
}
// Fetch a message before it is asked for (the one under the pointer, the next one down), so opening it is instant.
// These wait in a line of their own and go one at a time over a connection of their own (the 'warm' lane), so a
// message the user clicks never queues behind them. op.first puts one at the head of the line (the neighbours
// of the message being read, ahead of the top of the list).
const warmQ = [];
let warming = false;
async function warmRun() {
  if (warming) return;
  warming = true;
  for (let j; (j = warmQ.shift()); ) await fetchParsed(j.a, j.box, j.uid, 'warm').catch(() => {});
  warming = false;
}
function warm(op) {
  const a = load().find((x) => x.id === op.acct);
  const uid = String(parseInt(op.uid, 10));
  if (!a || uid === 'NaN') return null;
  const box = text(op.box, 200) || 'INBOX';
  const key = a.id + '|' + box + '|' + uid;
  if (opened.has(key) || opening.has(key)) return { ok: true };
  const at = warmQ.findIndex((j) => j.key === key);
  if (at >= 0 && !op.first) return { ok: true };
  if (at >= 0) warmQ.splice(at, 1);
  warmQ[op.first ? 'unshift' : 'push']({ key, a, box, uid });
  if (warmQ.length > 16) warmQ.length = 16;
  warmRun();
  return { ok: true };
}
// Files a person attached. Pictures that sit inside the message itself are already part of its page.
const filesOf = (p) => (p.attachments || []).filter((x) => x && x.content && !(x.related && x.contentDisposition !== 'attachment'));

async function read(op) {
  const a = load().find((x) => x.id === op.acct);
  const uid = String(parseInt(op.uid, 10));
  const box = text(op.box, 200) || 'INBOX';
  if (!a || uid === 'NaN') return { error: 'That message is gone.' };
  try {
    const p = await fetchParsed(a, box, uid);
    if (!p) return { error: 'That message is gone.' };
    withBox(a, box, (c) => c.messageFlagsAdd(uid, ['\\Seen'], { uid: true })).catch(() => {});
    if (rowAt(a, box, uid)) rowAt(a, box, uid).seen = true;
    const first = (p.from && p.from.value && p.from.value[0]) || {};
    const people = (v) => ((v && v.value) || []).map((x) => text(x.address, 200)).filter(Boolean);
    meet([...((p.from && p.from.value) || []), ...((p.to && p.to.value) || []), ...((p.cc && p.cc.value) || [])], false, p.date);
    let budget = 14e6; // how much picture data goes to the UI with the message
    return {
      subject: text(p.subject, 300) || '(no subject)',
      from: text(p.from && p.from.text, 300),
      replyTo: text((p.replyTo && p.replyTo.value && p.replyTo.value[0] && p.replyTo.value[0].address) || first.address, 200),
      to: text(p.to && p.to.text, 300),
      // everyone else on it, for Reply all (never your own address)
      others: [...new Set([...people(p.to), ...people(p.cc)])].filter((x) => x.toLowerCase() !== a.email && !(a.aliases || []).some((y) => y.email === x.toLowerCase()) && x !== first.address).slice(0, 40),
      // which of your own addresses it was sent to, so a reply leaves from the same one
      sentTo: ((a.aliases || []).find((y) => [...people(p.to), ...people(p.cc)].some((x) => x.toLowerCase() === y.email)) || {}).email || '',
      date: +new Date(p.date || 0) || 0,
      text: text(p.text, 200000).replace(/\n{4,}/g, '\n\n\n'),
      // the message as its sender made it; only main sees this, the UI gets a page to show it in
      html: p.html ? text(p.html, 3000000) : '',
      files: filesOf(p).slice(0, 30).map((x, i) => {
        const kind = KIND(x.contentType, x.filename);
        const f = { i, name: text(x.filename, 160) || 'file', type: text(x.contentType, 100), size: x.size || x.content.length, kind };
        if (kind === 'image' && f.size < 5e6 && budget - f.size > 0) {
          budget -= f.size;
          f.src = 'data:' + f.type + ';base64,' + x.content.toString('base64');
        }
        return f;
      }),
      id: text(p.messageId, 300),
    };
  } catch (e) {
    return { error: why(e) };
  }
}

// One attached file: as data (to play it), written where it can be opened in a tab, or saved to Downloads.
async function fileOp(op) {
  const a = load().find((x) => x.id === op.acct);
  const uid = String(parseInt(op.uid, 10));
  if (!a || uid === 'NaN') return { error: 'That message is gone.' };
  try {
    const p = await fetchParsed(a, text(op.box, 200) || 'INBOX', uid, false);
    const x = p && filesOf(p)[op.i | 0];
    if (!x) return { error: 'That file is gone.' };
    const name = (text(x.filename, 160) || 'file').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const kind = KIND(x.contentType, name);
    if (op.how === 'data') return x.content.length > 60e6 ? { error: 'Too big to play here. Save it instead.' } : { data: x.content.toString('base64'), type: text(x.contentType, 100) };
    if (op.how === 'open') {
      // only kinds Kani can show itself; anything else could be a program and is only ever saved
      if (kind === 'other') return { error: 'Kani cannot show this kind of file. Save it instead.' };
      const dir = path.join(app.getPath('userData'), 'mailfiles', Date.now().toString(36));
      fs.mkdirSync(dir, { recursive: true });
      const to = path.join(dir, name);
      fs.writeFileSync(to, x.content);
      return { open: to };
    }
    const dir = app.getPath('downloads');
    const ext = path.extname(name);
    let to = path.join(dir, name);
    for (let n = 2; fs.existsSync(to); n++) to = path.join(dir, `${path.basename(name, ext)} (${n})${ext}`);
    fs.writeFileSync(to, x.content);
    return { saved: to, name: path.basename(to) };
  } catch (e) {
    return { error: why(e) };
  }
}

// Archive or delete: the message moves to that folder. The answer says where it went, so it can be put back.
async function move(op) {
  const a = load().find((x) => x.id === op.acct);
  const uid = String(parseInt(op.uid, 10));
  const from = text(op.box, 200) || 'INBOX';
  if (!a || uid === 'NaN') return { error: 'That message is gone.' };
  try {
    return await within(
      withBox(a, from, async (c) => {
        const to = op.to ? text(op.to, 200) : await folderOf(c, a, op.where === 'trash' ? 'trash' : 'archive');
        if (!to) return { error: 'This account has no folder for that.' };
        if (to === from) return { error: 'It is already there.' };
        const r = await c.messageMove(uid, to, { uid: true });
        const L = lists.get(a.id + '|' + c.mailbox.path);
        if (L) L.rows.delete(+uid);
        const now = r && r.uidMap && r.uidMap.get(+uid);
        return { ok: true, box: to, uid: now || null, from };
      }),
      30000,
      'Moving the message',
    );
  } catch (e) {
    return { error: why(e) };
  }
}

// Search every account: who it is from, the subject, and the text. Gmail searches all mail, not only the inbox.
async function search(op) {
  const q = text(op.q, 200).trim();
  if (!q) return { messages: [], errors: [] };
  const errors = [];
  const sets = await Promise.all(
    load().map((a) =>
      within(
        withBox(a, a.kind === 'gmail' ? '\\all' : 'INBOX', async (c) => {
          const uids = (await c.search(a.kind === 'gmail' ? { gmraw: q } : { or: [{ subject: q }, { from: q }, { body: q }] }, { uid: true })) || [];
          const out = [];
          const rows = [];
          const pick = uids.slice(-40);
          if (!pick.length) return out;
          for await (const m of c.fetch(pick, { envelope: true, flags: true, uid: true, bodyStructure: true, size: true }, { uid: true })) {
            const row = rowOf(a, m, c.mailbox.path);
            out.push(row);
            rows.push({ row, node: m.bodyStructure });
          }
          await addPreviews(c, a, rows);
          return out;
        }),
        45000,
        'Searching ' + a.email,
      ).catch((e) => {
        errors.push(a.email + ': ' + why(e));
        return [];
      }),
    ),
  );
  return { messages: sets.flat().sort((x, y) => y.date - x.date), errors };
}

async function send(op) {
  const a = load().find((x) => x.id === op.from);
  const to = text(op.to, 2000).trim();
  if (!a) return { error: 'Pick an account to send from.' };
  if (!/@/.test(to)) return { error: 'Who is it to?' };
  try {
    let carried = [];
    if (op.fwd && typeof op.fwd === 'object') {
      const fa = load().find((x) => x.id === op.fwd.acct);
      const p = fa && (await fetchParsed(fa, text(op.fwd.box, 200) || 'INBOX', String(parseInt(op.fwd.uid, 10)), false));
      const keep = Array.isArray(op.fwd.keep) ? op.fwd.keep : null;
      if (p) carried = filesOf(p).filter((_, i) => !keep || keep.includes(i)).map((x) => ({ filename: text(x.filename, 200) || 'file', content: x.content, contentType: text(x.contentType, 100) }));
    }
    const nodemailer = require('nodemailer');
    // attachments are always bytes handed over here: the sender may never read a file path or fetch a link itself
    const t = nodemailer.createTransport({ host: a.smtp, port: a.port, secure: a.port === 465, auth: { user: a.email, pass: secret(a) }, disableFileAccess: true, disableUrlAccess: true });
    await within(
      t.sendMail({
        // an address of your own domain that this account is allowed to send as (set up once at the provider)
        from: { name: a.name, address: ((a.aliases || []).find((y) => y.email === text(op.as, 200).toLowerCase()) || a).email },
        to,
        ...(text(op.cc, 2000).trim() ? { cc: text(op.cc, 2000).trim() } : {}),
        ...(text(op.bcc, 2000).trim() ? { bcc: text(op.bcc, 2000).trim() } : {}),
        subject: text(op.subject, 300),
        text: text(op.text, 500000),
        ...(op.html ? { html: text(op.html, 2000000) } : {}),
        attachments: carried.concat((Array.isArray(op.files) ? op.files : []).slice(0, 30).map((f) => ({
          filename: text(f && f.name, 200).replace(/[\\/]/g, '_') || 'file',
          content: Buffer.from(text(f && f.data, 40000000), 'base64'),
          ...(f && f.type ? { contentType: text(f.type, 100) } : {}),
        }))),
        ...(op.inReplyTo ? { inReplyTo: text(op.inReplyTo, 300), references: text(op.inReplyTo, 300) } : {}),
      }),
      45000,
      'Sending',
    );
    try {
      const parse = require('nodemailer/lib/addressparser');
      meet(parse([to, text(op.cc, 2000), text(op.bcc, 2000)].filter((x) => x.trim()).join(', '), { flatten: true }), true);
    } catch {}
    return { ok: true };
  } catch (e) {
    return { error: why(e) };
  }
}

// A name of your own for an account, shown instead of its address (handy when sharing your screen).
function rename(op) {
  load();
  const a = accounts.find((x) => x.id === op.id);
  if (!a) return { error: 'No such account.' };
  a.label = text(op.label, 60).trim();
  save();
  return { ok: true };
}
// Another address this account may send as (you@yourdomain.com, set up as "Send mail as" at the provider).
function alias(op) {
  load();
  const a = accounts.find((x) => x.id === op.id);
  if (!a) return { error: 'No such account.' };
  const email = text(op.email, 200).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: 'That does not look like an address.' };
  a.aliases = (a.aliases || []).filter((y) => y.email !== email);
  if (!op.remove) a.aliases.push({ email });
  save();
  return { ok: true };
}
// A colour of your own for an account, so its mail is easy to tell apart in the shared inbox.
function recolor(op) {
  load();
  const a = accounts.find((x) => x.id === op.id);
  if (!a) return { error: 'No such account.' };
  a.color = /^#[0-9a-f]{6}$/i.test(op.color || '') ? op.color : '';
  save();
  return { ok: true };
}

function remove(op) {
  load();
  for (const k of [...live.values()]) if (k.key.startsWith(op.id + '|')) drop(k.key, k);
  accounts = accounts.filter((a) => a.id !== op.id);
  save();
  return { ok: true };
}

module.exports = function mail(op) {
  if (!op || typeof op !== 'object') return null;
  if (op.do === 'accounts') return load().map(pub);
  if (op.do === 'add') return add(op);
  if (op.do === 'inbox') return inbox(op);
  if (op.do === 'label') return label(op);
  if (op.do === 'flag') return flag(op);
  if (op.do === 'read') return read(op);
  if (op.do === 'warm') return warm(op);
  if (op.do === 'send') return send(op);
  if (op.do === 'file') return fileOp(op);
  if (op.do === 'move') return move(op);
  if (op.do === 'search') return search(op);
  if (op.do === 'people') return peopleList();
  if (op.do === 'remove') return remove(op);
  if (op.do === 'rename') return rename(op);
  if (op.do === 'color') return recolor(op);
  if (op.do === 'alias') return alias(op);
  return null;
};
