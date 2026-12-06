// Kani vault core: at-rest encryption of the browser profile.
// No Electron import: safeStorage is injected so this runs under plain Node.
const fs = require('fs');
const fsp = fs.promises;
const crypto = require('crypto');
const path = require('path');
const { Readable, Writable } = require('stream');
const { pipeline } = require('stream/promises');

const MAGIC = Buffer.from('KANIVLT1', 'latin1');
const VERSION = 1;
const HEADER_BYTES = MAGIC.length + 2 + 12;
const TAG_BYTES = 16;
const KEY_AAD = Buffer.from('kani-vault-key-v1', 'utf8');
const KDF = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

// Regenerable or noisy data never enters the container; it is deleted with the profile.
const EXCLUDE_DIRS = new Set([
  'Cache', 'Code Cache', 'GPUCache', 'GPUPersistentCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
  'ShaderCache', 'GrShaderCache', 'Crashpad', 'Dictionaries', 'filterlists', 'node_modules',
]);
const EXCLUDE_FILES = new Set(['blocklists.bin', 'session.key', 'session.open']);
const RUNTIME_FILES = new Set(['SingletonLock', 'SingletonSocket', 'SingletonCookie', 'DevToolsActivePort']);

function coded(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function exists(file) {
  try { fs.lstatSync(file); return true; } catch { return false; }
}

function layout(userDataDir) {
  const profileDir = path.resolve(userDataDir);
  const vaultDir = profileDir + '-vault';
  return {
    profileDir,
    vaultDir,
    vaultFile: path.join(vaultDir, 'vault.bin'),
    configFile: path.join(vaultDir, 'vault.json'),
    backupFile: path.join(vaultDir, 'vault.bin.bak'),
    tmpFile: path.join(vaultDir, 'vault.bin.tmp'),
    sessionKeyFile: path.join(vaultDir, 'session.key'),
    sessionOpenFile: path.join(profileDir, 'session.open'),
  };
}

function readConfig(userDataDir) {
  try {
    const config = JSON.parse(fs.readFileSync(layout(userDataDir).configFile, 'utf8'));
    return config && typeof config === 'object' && !Array.isArray(config) ? config : null;
  } catch {
    return null;
  }
}

function status(userDataDir) {
  const L = layout(userDataDir);
  const config = readConfig(userDataDir);
  const enabled = !!(config && config.enabled);
  const profileExists = exists(L.profileDir);
  const vaultExists = exists(L.vaultFile);
  const configExists = exists(L.configFile);
  const sessionOpen = exists(L.sessionOpenFile);
  const sessionKey = exists(L.sessionKeyFile);
  return {
    enabled,
    locked: !!(enabled && vaultExists && !sessionOpen),
    crash: !!(enabled && vaultExists && profileExists && sessionOpen),
    hasRecovery: !!(config && config.recovery),
    profileExists,
    vaultExists,
    configExists,
    sessionOpen,
    sessionKey,
  };
}

function entryMode({ userDataDir, argv = [], isShot = false } = {}) {
  if (isShot) return null;
  const args = Array.isArray(argv) ? argv : [];
  if (args.includes('--kani-vault=main')) return null;

  const config = readConfig(userDataDir);
  if (!config || !config.enabled) return null;

  const L = layout(userDataDir);
  const profileExists = exists(L.profileDir);
  const vaultExists = exists(L.vaultFile);
  const sessionOpen = exists(L.sessionOpenFile);
  return {
    kind: 'lock',
    crash: !!(profileExists && sessionOpen && vaultExists),
    firstRun: !vaultExists,
    userDataDir: L.profileDir,
  };
}

function normalizeSecret(value) {
  // Spaces are meaningful; only Unicode composition is normalized.
  return (value == null ? '' : String(value)).normalize('NFKC');
}

function encodeBase32(buf) {
  let out = '';
  let value = 0;
  let bits = 0;
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32[(value >>> bits) & 31];
      value &= (1 << bits) - 1;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function generateRecoveryCode() {
  const raw = encodeBase32(crypto.randomBytes(20));
  return 'KANI-' + raw.match(/.{4}/g).join('-');
}

function normalizeRecoveryCode(code) {
  let s = String(code == null ? '' : code).toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (s.startsWith('KANI')) s = s.slice(4);
  // Crockford reads these as digits, not letters.
  s = s.replace(/[IL]/g, '1').replace(/O/g, '0');
  if (s.length !== 32 || /[^0-9A-HJKMNP-TV-Z]/.test(s)) return '';
  return 'KANI-' + s.match(/.{4}/g).join('-');
}

function isSafeRelPath(rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0')) return false;
  // Archives always use forward slashes; a backslash would mean something else on Windows.
  if (rel.includes('\\')) return false;
  if (path.posix.isAbsolute(rel) || path.win32.isAbsolute(rel)) return false;
  if (/^[A-Za-z]:/.test(rel)) return false;
  for (const part of rel.split('/')) {
    if (!part || part === '.' || part === '..') return false;
  }
  return true;
}

function safeResolve(root, rel) {
  if (!isSafeRelPath(rel)) throw coded('TAMPERED', `Unsafe archive path: ${rel}`);
  const base = path.resolve(root);
  const dest = path.resolve(base, ...rel.split('/'));
  const check = path.relative(base, dest);
  if (!check || check.startsWith('..') || path.isAbsolute(check)) {
    throw coded('TAMPERED', `Archive path escapes profile: ${rel}`);
  }
  return dest;
}

function b64(buf) {
  return buf.toString('base64');
}

function decodeB64(value, length) {
  if (typeof value !== 'string') return null;
  const buf = Buffer.from(value, 'base64');
  return buf.length === length ? buf : null;
}

function shapedRecord(record) {
  if (!record || typeof record !== 'object' || record.kdf !== 'scrypt') return null;
  const { N, r, p } = record;
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return null;
  if (N < 2 || N > (1 << 20) || r < 1 || r > 32 || p < 1 || p > 16) return null;
  const salt = decodeB64(record.salt, 16);
  const nonce = decodeB64(record.nonce, 12);
  const wrapped = decodeB64(record.wrappedKey, 32);
  const tag = decodeB64(record.tag, 16);
  if (!salt || !nonce || !wrapped || !tag) return null;
  return { N, r, p, salt, nonce, wrapped, tag };
}

function deriveKek(secret, salt, params) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(Buffer.from(secret, 'utf8'), salt, 32, {
      N: params.N, r: params.r, p: params.p, maxmem: KDF.maxmem,
    }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

async function wrapKey(masterKey, secret) {
  const salt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const kek = await deriveKek(normalizeSecret(secret), salt, KDF);
  const cipher = crypto.createCipheriv('aes-256-gcm', kek, nonce);
  cipher.setAAD(KEY_AAD);
  const wrapped = Buffer.concat([cipher.update(masterKey), cipher.final()]);
  return {
    kdf: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p,
    salt: b64(salt), nonce: b64(nonce), wrappedKey: b64(wrapped), tag: b64(cipher.getAuthTag()),
  };
}

async function unwrapRecord(record, secret, failCode) {
  const shape = shapedRecord(record);
  if (!shape) throw coded('TAMPERED', 'Vault key record is damaged');
  try {
    const kek = await deriveKek(normalizeSecret(secret), shape.salt, shape);
    const decipher = crypto.createDecipheriv('aes-256-gcm', kek, shape.nonce);
    decipher.setAAD(KEY_AAD);
    decipher.setAuthTag(shape.tag);
    const masterKey = Buffer.concat([decipher.update(shape.wrapped), decipher.final()]);
    if (masterKey.length !== 32) throw new Error('bad key length');
    return masterKey;
  } catch {
    throw coded(failCode, failCode === 'BAD_RECOVERY' ? 'Invalid recovery code' : 'Wrong password');
  }
}

async function ensureVaultDir(L) {
  await fsp.mkdir(L.vaultDir, { recursive: true, mode: 0o700 });
  try { await fsp.chmod(L.vaultDir, 0o700); } catch (err) { if (process.platform !== 'win32') throw err; }
}

async function fsyncDir(dir) {
  let fh;
  try {
    fh = await fsp.open(dir, 'r');
    await fh.sync();
  } catch (err) {
    if (process.platform === 'win32' || ['EINVAL', 'ENOTSUP', 'EPERM', 'EISDIR'].includes(err.code)) return;
    throw err;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

async function writeConfig(L, config) {
  await ensureVaultDir(L);
  const tmp = L.configFile + '.tmp';
  const data = Buffer.from(JSON.stringify(config, null, 2) + '\n');
  const fh = await fsp.open(tmp, 'w', 0o600);
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
  try { await fsp.chmod(tmp, 0o600); } catch (err) { if (process.platform !== 'win32') throw err; }
  await fsp.rename(tmp, L.configFile);
  try { await fsp.chmod(L.configFile, 0o600); } catch (err) { if (process.platform !== 'win32') throw err; }
  await fsyncDir(L.vaultDir);
}

function safeStorageUsable(safeStorage) {
  try {
    return !!(safeStorage
      && typeof safeStorage.isEncryptionAvailable === 'function'
      && typeof safeStorage.encryptString === 'function'
      && typeof safeStorage.decryptString === 'function'
      && safeStorage.isEncryptionAvailable());
  } catch {
    return false;
  }
}

async function writeSessionKey(L, safeStorage, masterKey) {
  if (!safeStorageUsable(safeStorage)) {
    await fsp.rm(L.sessionKeyFile, { force: true }).catch(() => {});
    return false;
  }
  try {
    const encrypted = safeStorage.encryptString(masterKey.toString('base64'));
    await fsp.writeFile(L.sessionKeyFile, Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted), { mode: 0o600 });
    try { await fsp.chmod(L.sessionKeyFile, 0o600); } catch (err) { if (process.platform !== 'win32') throw err; }
    return true;
  } catch {
    // A failed handoff is not fatal: the caller can ask for the password at lock time.
    await fsp.rm(L.sessionKeyFile, { force: true }).catch(() => {});
    return false;
  }
}

async function readSessionKey(L, safeStorage) {
  if (!safeStorageUsable(safeStorage)) throw coded('NO_SESSION_KEY', 'No OS key store; use the password');
  let buf;
  try {
    buf = await fsp.readFile(L.sessionKeyFile);
  } catch (err) {
    if (err.code === 'ENOENT') throw coded('NO_SESSION_KEY', 'Session key is missing; use the password');
    throw err;
  }
  try {
    const masterKey = Buffer.from(String(safeStorage.decryptString(buf)), 'base64');
    if (masterKey.length !== 32) throw new Error('bad key length');
    return masterKey;
  } catch {
    throw coded('NO_SESSION_KEY', 'Session key cannot be read; use the password');
  }
}

async function writeSessionOpen(L) {
  await fsp.mkdir(L.profileDir, { recursive: true, mode: 0o700 });
  await fsp.writeFile(L.sessionOpenFile, Buffer.from(String(Date.now()) + '\n'), { mode: 0o600 });
  try { await fsp.chmod(L.sessionOpenFile, 0o600); } catch (err) { if (process.platform !== 'win32') throw err; }
}

async function removeProfile(L) {
  await fsp.rm(L.profileDir, { recursive: true, force: true, maxRetries: 3 });
  await fsp.rm(L.sessionOpenFile, { force: true });
}

function progress(onProgress, event) {
  if (typeof onProgress !== 'function') return;
  try { onProgress(event); } catch { /* UI progress must never break a lock. */ }
}

function excludedFile(name) {
  const lower = name.toLowerCase();
  return lower.endsWith('.log')
    || name.startsWith('vault.bin')
    || EXCLUDE_FILES.has(name)
    || RUNTIME_FILES.has(name);
}

async function collectEntries(root) {
  const entries = [];

  async function walk(dir) {
    const dirents = await fsp.readdir(dir, { withFileTypes: true });
    dirents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const dirent of dirents) {
      const abs = path.join(dir, dirent.name);
      if (dirent.isSymbolicLink()) continue;
      if (dirent.isDirectory()) {
        if (EXCLUDE_DIRS.has(dirent.name)) continue;
        const stat = await fsp.lstat(abs);
        if (stat.isSymbolicLink() || !stat.isDirectory()) continue;
        const rel = path.relative(root, abs).split(path.sep).join('/');
        if (!isSafeRelPath(rel)) throw coded('TAMPERED', `Unsafe profile path: ${rel}`);
        entries.push({ rel, abs, kind: 2, size: 0, mode: stat.mode & 0o777, mtimeMs: Math.trunc(stat.mtimeMs) });
        await walk(abs);
      } else if (dirent.isFile()) {
        if (excludedFile(dirent.name)) continue;
        const stat = await fsp.lstat(abs);
        if (stat.isSymbolicLink() || !stat.isFile()) continue;
        const rel = path.relative(root, abs).split(path.sep).join('/');
        if (!isSafeRelPath(rel)) throw coded('TAMPERED', `Unsafe profile path: ${rel}`);
        entries.push({ rel, abs, kind: 1, size: stat.size, mode: stat.mode & 0o777, mtimeMs: Math.trunc(stat.mtimeMs) });
      }
      // Sockets, FIFOs and devices are not profile data and must not block the walk.
    }
  }

  await walk(root);
  entries.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return entries;
}

function entryHeader(entry) {
  const rel = Buffer.from(entry.rel, 'utf8');
  if (rel.length > 0xFFFF) throw coded('ENAMETOOLONG', `Profile path is too long: ${entry.rel}`);
  const head = Buffer.alloc(2 + rel.length + 1 + 8 + 4 + 8);
  let off = 0;
  head.writeUInt16BE(rel.length, off); off += 2;
  rel.copy(head, off); off += rel.length;
  head.writeUInt8(entry.kind, off); off += 1;
  head.writeBigUInt64BE(BigInt(entry.size), off); off += 8;
  head.writeUInt32BE(entry.mode >>> 0, off); off += 4;
  head.writeBigInt64BE(BigInt(entry.mtimeMs), off);
  return head;
}

async function* archiveChunks(entries, onProgress) {
  const count = Buffer.alloc(4);
  count.writeUInt32BE(entries.length, 0);
  yield count;

  let done = 0;
  for (const entry of entries) {
    yield entryHeader(entry);
    if (entry.kind === 1 && entry.size > 0) {
      let read = 0;
      const stream = fs.createReadStream(entry.abs, { start: 0, end: entry.size - 1 });
      for await (const chunk of stream) {
        read += chunk.length;
        yield chunk;
      }
      if (read !== entry.size) {
        throw new Error(`File changed while locking: ${entry.rel}`);
      }
    }
    done += 1;
    progress(onProgress, { phase: 'encrypt', done, total: entries.length, file: entry.rel });
  }
}

async function writeAll(fh, buf) {
  let off = 0;
  while (off < buf.length) {
    const { bytesWritten } = await fh.write(buf, off, buf.length - off);
    if (!bytesWritten) throw new Error('short write');
    off += bytesWritten;
  }
}

async function writeVault(L, masterKey, onProgress) {
  const entries = await collectEntries(L.profileDir);
  await ensureVaultDir(L);

  let fh;
  try {
    fh = await fsp.open(L.tmpFile, 'wx', 0o600);
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    // A crashed lock can leave a stale .tmp; it was never authoritative.
    await fsp.rm(L.tmpFile, { force: true });
    fh = await fsp.open(L.tmpFile, 'wx', 0o600);
  }

  let size = 0;
  let written = false;
  try {
    const nonce = crypto.randomBytes(12);
    const header = Buffer.alloc(HEADER_BYTES);
    MAGIC.copy(header, 0);
    header.writeUInt16BE(VERSION, MAGIC.length);
    nonce.copy(header, MAGIC.length + 2);
    await writeAll(fh, header);
    size += header.length;

    const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, nonce);
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        writeAll(fh, chunk).then(() => callback(), callback);
      },
    });
    await pipeline(
      Readable.from(archiveChunks(entries, onProgress), { objectMode: false }),
      cipher,
      sink,
    );
    const tag = cipher.getAuthTag();
    await writeAll(fh, tag);
    size += tag.length;

    await fh.sync();
    try { await fh.chmod(0o600); } catch (err) { if (process.platform !== 'win32') throw err; }
    written = true;
  } finally {
    await fh.close().catch(() => {});
    if (!written) await fsp.rm(L.tmpFile, { force: true }).catch(() => {});
  }

  // Keep exactly one previous container for a rollback window.
  await fsp.rm(L.backupFile, { force: true }).catch(() => {});
  let hadOld = false;
  try {
    await fsp.rename(L.vaultFile, L.backupFile);
    hadOld = true;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  try {
    await fsp.rename(L.tmpFile, L.vaultFile);
  } catch (err) {
    if (hadOld) await fsp.rename(L.backupFile, L.vaultFile).catch(() => {});
    throw err;
  }
  await fsyncDir(L.vaultDir);
  return { bytes: size, files: entries.length };
}

async function readExactAt(fh, buf, position) {
  let off = 0;
  while (off < buf.length) {
    const { bytesRead } = await fh.read(buf, off, buf.length - off, position + off);
    if (!bytesRead) throw coded('TAMPERED', 'Vault is truncated');
    off += bytesRead;
  }
}

async function* decryptChunks(fh, masterKey, nonce, tag, start, end) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, nonce);
  decipher.setAuthTag(tag);
  const buf = Buffer.allocUnsafe(1024 * 1024);
  let pos = start;

  while (pos <= end) {
    const want = Math.min(buf.length, end - pos + 1);
    const { bytesRead } = await fh.read(buf, 0, want, pos);
    if (!bytesRead) throw coded('TAMPERED', 'Vault is truncated');
    pos += bytesRead;
    let out;
    try {
      out = decipher.update(buf.subarray(0, bytesRead));
    } catch {
      throw coded('TAMPERED', 'Vault authentication failed');
    }
    if (out.length) yield out;
  }

  let final;
  try {
    final = decipher.final();
  } catch {
    throw coded('TAMPERED', 'Vault authentication failed');
  }
  if (final.length) yield final;
}

class ByteReader {
  constructor(stream) {
    this.iterator = stream[Symbol.asyncIterator]();
    this.buf = Buffer.alloc(0);
    this.done = false;
  }

  async pull() {
    const next = await this.iterator.next();
    if (next.done) {
      this.done = true;
      return false;
    }
    const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);
    if (!chunk.length) return true;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    return true;
  }

  async read(length) {
    if (!Number.isInteger(length) || length < 0) throw coded('TAMPERED', 'Bad archive length');
    while (this.buf.length < length) {
      if (!await this.pull()) throw coded('TAMPERED', 'Archive is truncated');
    }
    const out = this.buf.subarray(0, length);
    this.buf = this.buf.subarray(length);
    return out;
  }

  async writeTo(fh, length) {
    let left = length;
    while (left > 0) {
      if (!this.buf.length) {
        if (!await this.pull()) throw coded('TAMPERED', 'Archive is truncated');
        continue;
      }
      const take = Math.min(left, this.buf.length);
      await writeAll(fh, this.buf.subarray(0, take));
      this.buf = this.buf.subarray(take);
      left -= take;
    }
  }

  async expectEnd() {
    if (this.buf.length) throw coded('TAMPERED', 'Trailing archive data');
    while (!this.done) {
      const next = await this.iterator.next();
      if (next.done) {
        this.done = true;
        return;
      }
      if (next.value && next.value.length) throw coded('TAMPERED', 'Trailing archive data');
    }
  }
}

async function applyMtime(fh, mtimeMs) {
  if (!Number.isFinite(mtimeMs)) return;
  const date = new Date(mtimeMs);
  if (Number.isNaN(date.getTime())) return;
  try { await fh.utimes(date, date); } catch { /* mtime is cosmetic */ }
}

async function parseArchive(reader, destRoot, onProgress) {
  const count = (await reader.read(4)).readUInt32BE(0);
  if (count > 5000000) throw coded('TAMPERED', 'Archive has too many entries');
  const seen = new Set();

  for (let i = 0; i < count; i += 1) {
    const pathLength = (await reader.read(2)).readUInt16BE(0);
    if (!pathLength) throw coded('TAMPERED', 'Archive contains an empty path');
    const pathBuf = await reader.read(pathLength);
    const rel = pathBuf.toString('utf8');
    if (!Buffer.from(rel, 'utf8').equals(pathBuf)) throw coded('TAMPERED', 'Archive path is not UTF-8');
    if (!isSafeRelPath(rel) || seen.has(rel)) throw coded('TAMPERED', `Unsafe archive path: ${rel}`);
    seen.add(rel);

    const meta = await reader.read(21);
    const kind = meta.readUInt8(0);
    const sizeBig = meta.readBigUInt64BE(1);
    if (sizeBig > BigInt(Number.MAX_SAFE_INTEGER)) throw coded('TAMPERED', 'Archive entry is too large');
    const size = Number(sizeBig);
    const mode = meta.readUInt32BE(9) & 0o777;
    const mtimeMs = Number(meta.readBigInt64BE(13));
    const dest = safeResolve(destRoot, rel);

    if (kind === 2) {
      if (size !== 0) throw coded('TAMPERED', 'Directory entry has data');
      await fsp.mkdir(dest, { recursive: true, mode: 0o700 });
      if (process.platform !== 'win32') await fsp.chmod(dest, mode).catch(() => {});
      await applyMtime({ utimes: (a, b) => fsp.utimes(dest, a, b) }, mtimeMs);
    } else if (kind === 1) {
      await fsp.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
      const fh = await fsp.open(dest, 'wx', 0o600);
      try {
        await reader.writeTo(fh, size);
        if (process.platform !== 'win32') await fh.chmod(mode).catch(() => {});
        await applyMtime(fh, mtimeMs);
      } finally {
        await fh.close();
      }
    } else {
      throw coded('TAMPERED', 'Unknown archive entry kind');
    }

    progress(onProgress, { phase: 'decrypt', done: i + 1, total: count, file: rel });
  }

  await reader.expectEnd();
  return count;
}

async function decryptVault(vaultFile, destRoot, masterKey, onProgress) {
  const fh = await fsp.open(vaultFile, 'r');
  try {
    const stat = await fh.stat();
    if (stat.size < HEADER_BYTES + TAG_BYTES) throw coded('TAMPERED', 'Vault is truncated');

    const header = Buffer.alloc(HEADER_BYTES);
    await readExactAt(fh, header, 0);
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw coded('TAMPERED', 'Bad vault magic');
    if (header.readUInt16BE(MAGIC.length) !== VERSION) throw coded('TAMPERED', 'Unsupported vault version');
    const nonce = Buffer.from(header.subarray(MAGIC.length + 2, HEADER_BYTES));

    const tag = Buffer.alloc(TAG_BYTES);
    await readExactAt(fh, tag, stat.size - TAG_BYTES);

    const start = HEADER_BYTES;
    const end = stat.size - TAG_BYTES - 1;
    const stream = Readable.from(
      decryptChunks(fh, masterKey, nonce, tag, start, end),
      { objectMode: false },
    );
    const files = await parseArchive(new ByteReader(stream), destRoot, onProgress);
    return { bytes: stat.size, files };
  } finally {
    await fh.close().catch(() => {});
  }
}

async function decryptToProfile(L, masterKey, onProgress) {
  const newDir = L.profileDir + '.new';
  await fsp.rm(newDir, { recursive: true, force: true });
  await fsp.mkdir(newDir, { recursive: true, mode: 0o700 });

  let authenticated = false;
  let complete = false;
  try {
    const result = await decryptVault(L.vaultFile, newDir, masterKey, onProgress);
    authenticated = true;
    // Only now may the old plaintext (or an empty leftovers dir) be replaced.
    if (exists(L.profileDir)) await fsp.rm(L.profileDir, { recursive: true, force: true, maxRetries: 3 });
    await fsp.rename(newDir, L.profileDir);
    await fsyncDir(path.dirname(L.profileDir));
    complete = true;
    return result;
  } finally {
    if (!complete && !authenticated) {
      await fsp.rm(newDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

async function lockInternal(L, masterKey, onProgress) {
  const config = readConfig(L.profileDir);
  if (!config || !config.enabled) throw coded('NO_CONFIG', 'Vault is not enabled');
  if (!exists(L.profileDir)) throw coded('NO_PROFILE', 'There is no plaintext profile to lock');

  const started = Date.now();
  const { bytes } = await writeVault(L, masterKey, onProgress);

  // vault.json lives in the sibling vault dir; read it while the profile still exists.
  const latest = readConfig(L.profileDir);
  // The container is durable; now the plaintext may go. A file still held open (Windows) must not turn a good
  // container into a failed quit: the markers go, and the detached cleaner gets another chance after exit.
  let leftover = false;
  try {
    await removeProfile(L);
  } catch {
    leftover = true;
  }
  await fsp.rm(L.sessionKeyFile, { force: true });
  await fsp.rm(L.sessionOpenFile, { force: true });

  const ms = Date.now() - started;
  if (latest) {
    try {
      latest.lastLockAt = Date.now();
      await writeConfig(L, latest);
    } catch { /* metadata only */ }
  }

  progress(onProgress, { phase: 'locked', bytes, ms, leftover });
  return { ok: true, bytes, ms, leftover };
}

async function unlockInternal(L, masterKey, safeStorage, onProgress) {
  const profileExists = exists(L.profileDir);
  const vaultExists = exists(L.vaultFile);
  const sessionOpen = exists(L.sessionOpenFile);
  let recoveredCrash = false;

  if (profileExists && sessionOpen && vaultExists) {
    // The plaintext is newer than the container after a crash. Re-encrypt it,
    // drop the old plaintext, then restore a clean profile from the new container.
    progress(onProgress, { phase: 'encrypt' });
    await writeVault(L, masterKey, onProgress);
    await removeProfile(L);
    await fsp.rm(L.sessionKeyFile, { force: true });
    recoveredCrash = true;
    await decryptToProfile(L, masterKey, onProgress);
  } else if (!profileExists) {
    if (!vaultExists) throw coded('NO_VAULT', 'There is no vault to unlock');
    await decryptToProfile(L, masterKey, onProgress);
  } else if (vaultExists) {
    // A profile without session.open is an incomplete unlock: the container wins.
    await decryptToProfile(L, masterKey, onProgress);
  } else {
    // Enabled but never locked: encrypt the current plaintext and keep it.
    await writeVault(L, masterKey, onProgress);
  }

  if (!exists(L.profileDir)) throw coded('NO_PROFILE', 'Unlock did not produce a profile');
  await writeSessionKey(L, safeStorage, masterKey);
  await writeSessionOpen(L);
  progress(onProgress, { phase: 'unlocked' });
  return { ok: true, recoveredCrash };
}

async function enable({ userDataDir, password, withRecovery = false, safeStorage } = {}) {
  const L = layout(userDataDir);
  const secret = normalizeSecret(password);
  if (secret.length < 6) throw coded('BAD_SECRET', 'Password must be at least 6 characters');

  const existing = readConfig(userDataDir);
  if ((existing && existing.enabled) || exists(L.vaultFile)) {
    throw coded('ALREADY_ENABLED', 'Vault data already exists');
  }

  const masterKey = crypto.randomBytes(32);
  let recoveryCode = null;
  const config = {
    version: 1,
    enabled: true,
    scope: 'all-except-caches',
    password: await wrapKey(masterKey, secret),
    createdAt: Date.now(),
    lastLockAt: null,
  };
  if (withRecovery) {
    recoveryCode = generateRecoveryCode();
    config.recovery = await wrapKey(masterKey, recoveryCode);
  }

  await ensureVaultDir(L);
  await fsp.mkdir(L.profileDir, { recursive: true, mode: 0o700 });
  await writeConfig(L, config);
  await writeSessionKey(L, safeStorage, masterKey);
  await writeSessionOpen(L);
  return { recoveryCode, status: status(userDataDir) };
}

async function disable({ userDataDir, password } = {}) {
  const L = layout(userDataDir);
  const config = readConfig(userDataDir);
  if (!config) throw coded('NO_CONFIG', 'Vault is not configured');
  await unwrapRecord(config.password, normalizeSecret(password), 'WRONG_SECRET');
  if (!exists(L.profileDir)) throw coded('NO_PROFILE', 'Unlock Kani before turning the vault off');

  await fsp.rm(L.vaultFile, { force: true });
  await fsp.rm(L.backupFile, { force: true });
  await fsp.rm(L.tmpFile, { force: true });
  await fsp.rm(L.configFile, { force: true });
  await fsp.rm(L.configFile + '.tmp', { force: true });
  await fsp.rm(L.sessionKeyFile, { force: true });
  await fsp.rm(L.sessionOpenFile, { force: true });
  await fsp.rmdir(L.vaultDir).catch(() => {});
  return { ok: true };
}

async function changePassword({ userDataDir, current, next } = {}) {
  const L = layout(userDataDir);
  const config = readConfig(userDataDir);
  if (!config) throw coded('NO_CONFIG', 'Vault is not configured');
  const masterKey = await unwrapRecord(config.password, normalizeSecret(current), 'WRONG_SECRET');
  const secret = normalizeSecret(next);
  if (secret.length < 6) throw coded('BAD_SECRET', 'Password must be at least 6 characters');
  config.password = await wrapKey(masterKey, secret);
  await writeConfig(L, config);
  return { ok: true };
}

async function rotateRecovery({ userDataDir, password } = {}) {
  const L = layout(userDataDir);
  const config = readConfig(userDataDir);
  if (!config) throw coded('NO_CONFIG', 'Vault is not configured');
  const masterKey = await unwrapRecord(config.password, normalizeSecret(password), 'WRONG_SECRET');
  const recoveryCode = generateRecoveryCode();
  config.recovery = await wrapKey(masterKey, recoveryCode);
  await writeConfig(L, config);
  return { recoveryCode };
}

async function verify({ userDataDir, secret, kind = 'password' } = {}) {
  const config = readConfig(userDataDir);
  if (!config) throw coded('NO_CONFIG', 'Vault is not configured');
  if (kind === 'password') {
    await unwrapRecord(config.password, normalizeSecret(secret), 'WRONG_SECRET');
  } else if (kind === 'recovery') {
    if (!config.recovery) throw coded('NO_CONFIG', 'No recovery code is configured');
    const code = normalizeRecoveryCode(secret);
    if (!code) throw coded('BAD_RECOVERY', 'Invalid recovery code');
    await unwrapRecord(config.recovery, code, 'BAD_RECOVERY');
  } else {
    throw coded('BAD_SECRET', `Unknown secret kind: ${kind}`);
  }
  return { ok: true };
}

async function unlock({ userDataDir, secret, kind = 'password', safeStorage, onProgress } = {}) {
  const config = readConfig(userDataDir);
  if (!config || !config.enabled) throw coded('NO_CONFIG', 'Vault is not enabled');

  let masterKey;
  if (kind === 'password') {
    masterKey = await unwrapRecord(config.password, normalizeSecret(secret), 'WRONG_SECRET');
  } else if (kind === 'recovery') {
    if (!config.recovery) throw coded('NO_CONFIG', 'No recovery code is configured');
    const code = normalizeRecoveryCode(secret);
    if (!code) throw coded('BAD_RECOVERY', 'Invalid recovery code');
    masterKey = await unwrapRecord(config.recovery, code, 'BAD_RECOVERY');
  } else {
    throw coded('BAD_SECRET', `Unknown secret kind: ${kind}`);
  }

  return unlockInternal(layout(userDataDir), masterKey, safeStorage, onProgress);
}

async function recover({ userDataDir, recoveryCode, nextPassword, safeStorage, onProgress } = {}) {
  const L = layout(userDataDir);
  const config = readConfig(userDataDir);
  if (!config || !config.enabled) throw coded('NO_CONFIG', 'Vault is not enabled');
  if (!config.recovery) throw coded('NO_CONFIG', 'No recovery code is configured');

  const code = normalizeRecoveryCode(recoveryCode);
  if (!code) throw coded('BAD_RECOVERY', 'Invalid recovery code');
  const masterKey = await unwrapRecord(config.recovery, code, 'BAD_RECOVERY');

  const secret = normalizeSecret(nextPassword);
  if (secret.length < 6) throw coded('BAD_SECRET', 'Password must be at least 6 characters');
  config.password = await wrapKey(masterKey, secret);
  await writeConfig(L, config);

  // The launcher treats recovery as the unlock step, so restore the profile too.
  await unlockInternal(L, masterKey, safeStorage, onProgress);
  return { ok: true };
}

async function lock({ userDataDir, safeStorage, onProgress } = {}) {
  const L = layout(userDataDir);
  const config = readConfig(userDataDir);
  if (!config || !config.enabled) throw coded('NO_CONFIG', 'Vault is not enabled');
  const masterKey = await readSessionKey(L, safeStorage);
  return lockInternal(L, masterKey, onProgress);
}

async function lockWithPassword({ userDataDir, password, onProgress } = {}) {
  const L = layout(userDataDir);
  const config = readConfig(userDataDir);
  if (!config || !config.enabled) throw coded('NO_CONFIG', 'Vault is not enabled');
  const masterKey = await unwrapRecord(config.password, normalizeSecret(password), 'WRONG_SECRET');
  return lockInternal(L, masterKey, onProgress);
}

async function reset({ userDataDir } = {}) {
  const L = layout(userDataDir);
  await fsp.rm(L.vaultDir, { recursive: true, force: true });
  await fsp.rm(L.profileDir, { recursive: true, force: true });
  await fsp.rm(L.profileDir + '.new', { recursive: true, force: true });
  return { ok: true };
}

module.exports = {
  layout,
  readConfig,
  status,
  entryMode,
  normalizeSecret,
  generateRecoveryCode,
  normalizeRecoveryCode,
  isSafeRelPath,
  enable,
  disable,
  changePassword,
  rotateRecovery,
  verify,
  unlock,
  recover,
  lock,
  lockWithPassword,
  reset,
};
