// Plain-Node tests for vault.js. Run: node tools/vault-test.js
// No Electron and no npm dependencies: safeStorage is faked in memory.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const vault = require('../vault');

const TMP_ROOT = '/tmp/opencode';
let pass = 0;
let fail = 0;
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function fakeSafeStorage() {
  const key = crypto.randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    encryptString(value) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decryptString(buf) {
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

function unavailableSafeStorage() {
  const nope = () => { throw new Error('safeStorage unavailable'); };
  return { isEncryptionAvailable: () => false, encryptString: nope, decryptString: nope };
}

function sorted(map) {
  return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

async function scratch(root) {
  return fsp.mkdtemp(path.join(root, 't-'));
}

async function writeTree(root, files) {
  for (const [rel, contents] of Object.entries(files)) {
    const dest = path.join(root, ...rel.split('/'));
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, contents);
  }
}

async function tree(root, { ignore = [] } = {}) {
  const out = new Map();
  if (!fs.existsSync(root)) return out;

  async function walk(dir, prefix) {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (ignore.includes(rel)) continue;
      const abs = path.join(dir, entry.name);
      const stat = await fsp.lstat(abs);
      if (stat.isSymbolicLink()) {
        out.set(rel, `symlink:${await fsp.readlink(abs)}`);
      } else if (stat.isDirectory()) {
        await walk(abs, rel);
      } else if (stat.isFile()) {
        out.set(rel, await fsp.readFile(abs));
      }
    }
  }

  await walk(root, '');
  return out;
}

async function expectCode(fn, code) {
  try {
    await fn();
  } catch (err) {
    assert.strictEqual(err.code, code, `expected ${code}, got ${err.code || err.message}`);
    return err;
  }
  assert.fail(`expected ${code}, but the call succeeded`);
}

async function modeOf(file) {
  return (await fsp.stat(file)).mode & 0o777;
}

test('enable -> lock -> unlock round-trips every file', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, {
    'a.txt': 'alpha',
    'sub/b.bin': Buffer.from([0, 1, 2, 255]),
    'sub/deep/c.txt': 'gamma',
  });
  const before = await tree(D);
  const ss = fakeSafeStorage();

  const enabled = await vault.enable({ userDataDir: D, password: 'secret1', withRecovery: false, safeStorage: ss });
  assert.strictEqual(enabled.recoveryCode, null);
  let st = vault.status(D);
  assert.strictEqual(st.enabled, true);
  assert.strictEqual(st.locked, false);
  assert.strictEqual(st.profileExists, true);
  assert.strictEqual(st.sessionKey, true);
  assert.strictEqual(st.sessionOpen, true);

  const locked = await vault.lock({ userDataDir: D, safeStorage: ss });
  assert.ok(locked.bytes > 0);
  assert.ok(locked.ms >= 0);
  st = vault.status(D);
  assert.strictEqual(st.locked, true);
  assert.strictEqual(st.profileExists, false);
  assert.strictEqual(st.vaultExists, true);
  assert.strictEqual(st.sessionOpen, false);
  assert.strictEqual(st.sessionKey, false);
  assert.strictEqual(typeof vault.readConfig(D).lastLockAt, 'number');

  const unlocked = await vault.unlock({ userDataDir: D, secret: 'secret1', safeStorage: ss });
  assert.strictEqual(unlocked.recoveredCrash, false);
  assert.deepStrictEqual(sorted(await tree(D, { ignore: ['session.open'] })), sorted(before));
  st = vault.status(D);
  assert.strictEqual(st.profileExists, true);
  assert.strictEqual(st.sessionOpen, true);
  assert.strictEqual(st.sessionKey, true);
});

test('wrong password fails without writing a profile', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha' });
  const ss = fakeSafeStorage();
  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });
  await vault.lock({ userDataDir: D, safeStorage: ss });

  await expectCode(
    () => vault.unlock({ userDataDir: D, secret: 'wrongpass', safeStorage: ss }),
    'WRONG_SECRET',
  );
  assert.strictEqual(vault.status(D).profileExists, false);
  assert.strictEqual(fs.existsSync(D + '.new'), false);
});

test('a tampered container fails authentication and writes no profile', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha', 'sub/b.txt': 'beta' });
  const ss = fakeSafeStorage();
  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });
  await vault.lock({ userDataDir: D, safeStorage: ss });

  const L = vault.layout(D);
  const bytes = await fsp.readFile(L.vaultFile);
  const at = Math.floor(bytes.length / 2);
  bytes[at] ^= 0xff;
  await fsp.writeFile(L.vaultFile, bytes);

  await expectCode(
    () => vault.unlock({ userDataDir: D, secret: 'secret1', safeStorage: ss }),
    'TAMPERED',
  );
  assert.strictEqual(vault.status(D).profileExists, false);
  assert.strictEqual(fs.existsSync(D + '.new'), false);
});

test('a stale .tmp does not replace the usable container', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha', 'sub/b.txt': 'beta' });
  const before = await tree(D);
  const ss = fakeSafeStorage();
  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });
  await vault.lock({ userDataDir: D, safeStorage: ss });

  const L = vault.layout(D);
  await fsp.writeFile(L.tmpFile, 'interrupted garbage', { mode: 0o600 });

  const unlocked = await vault.unlock({ userDataDir: D, secret: 'secret1', safeStorage: ss });
  assert.strictEqual(unlocked.recoveredCrash, false);
  assert.deepStrictEqual(sorted(await tree(D, { ignore: ['session.open'] })), sorted(before));
});

test('crash recovery treats the plaintext as authoritative', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'old.txt': 'before crash' });
  const ss = fakeSafeStorage();
  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });
  await vault.lock({ userDataDir: D, safeStorage: ss });

  // Simulate a killed browser: live profile plus session.open, old vault still present.
  await writeTree(D, {
    'old.txt': 'before crash',
    'after.txt': 'written just before the crash',
    'sub/inside.bin': Buffer.from([9, 8, 7]),
  });
  await fsp.writeFile(path.join(D, 'session.open'), 'alive\n');
  const authoritative = await tree(D, { ignore: ['session.open'] });
  assert.strictEqual(vault.status(D).crash, true);

  const unlocked = await vault.unlock({ userDataDir: D, secret: 'secret1', safeStorage: ss });
  assert.strictEqual(unlocked.recoveredCrash, true);
  assert.deepStrictEqual(sorted(await tree(D, { ignore: ['session.open'] })), sorted(authoritative));
  assert.strictEqual(vault.status(D).sessionOpen, true);
});

test('session.key is optional, deleted on lock, and never required by lockWithPassword', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha' });
  const ss = fakeSafeStorage();
  const L = vault.layout(D);

  const enabled = await vault.enable({
    userDataDir: D, password: 'secret1', safeStorage: unavailableSafeStorage(),
  });
  assert.strictEqual(enabled.status.sessionKey, false);
  assert.strictEqual(fs.existsSync(L.sessionKeyFile), false);

  await expectCode(() => vault.lock({ userDataDir: D, safeStorage: ss }), 'NO_SESSION_KEY');
  assert.strictEqual(vault.status(D).profileExists, true);

  const locked = await vault.lockWithPassword({ userDataDir: D, password: 'secret1' });
  assert.ok(locked.bytes > 0);
  assert.strictEqual(vault.status(D).profileExists, false);
  assert.strictEqual(vault.status(D).sessionKey, false);

  // Unlock without safeStorage still restores the profile, just no handoff key.
  const unlocked = await vault.unlock({ userDataDir: D, secret: 'secret1', safeStorage: unavailableSafeStorage() });
  assert.strictEqual(unlocked.ok, true);
  assert.strictEqual(vault.status(D).sessionKey, false);
});

test('recovery code unlocks and replaces the password', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha' });
  const ss = fakeSafeStorage();

  const { recoveryCode } = await vault.enable({
    userDataDir: D, password: 'secret1', withRecovery: true, safeStorage: ss,
  });
  assert.match(recoveryCode, /^KANI(?:-[0-9A-Z]{4}){8}$/);
  await vault.lock({ userDataDir: D, safeStorage: ss });

  await expectCode(
    () => vault.recover({ userDataDir: D, recoveryCode: 'KANI-0000-0000', nextPassword: 'newpass1' }),
    'BAD_RECOVERY',
  );
  await vault.recover({
    userDataDir: D,
    recoveryCode: recoveryCode.toLowerCase().replace(/-/g, ' '),
    nextPassword: 'newpass1',
    safeStorage: ss,
  });
  assert.strictEqual(vault.status(D).profileExists, true);

  await expectCode(() => vault.verify({ userDataDir: D, secret: 'secret1' }), 'WRONG_SECRET');
  await vault.verify({ userDataDir: D, secret: 'newpass1' });

  await vault.lockWithPassword({ userDataDir: D, password: 'newpass1' });
  const unlocked = await vault.unlock({ userDataDir: D, secret: 'newpass1', safeStorage: ss });
  assert.strictEqual(unlocked.recoveredCrash, false);

  await vault.lockWithPassword({ userDataDir: D, password: 'newpass1' });
  await expectCode(
    () => vault.unlock({ userDataDir: D, secret: 'secret1', safeStorage: ss }),
    'WRONG_SECRET',
  );
});

test('change password rewraps the key and keeps recovery working', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha' });
  const ss = fakeSafeStorage();

  const { recoveryCode } = await vault.enable({
    userDataDir: D, password: 'secret1', withRecovery: true, safeStorage: ss,
  });
  await vault.changePassword({ userDataDir: D, current: 'secret1', next: 'newpass1' });
  await expectCode(() => vault.verify({ userDataDir: D, secret: 'secret1' }), 'WRONG_SECRET');
  await vault.verify({ userDataDir: D, secret: 'newpass1' });

  await vault.lockWithPassword({ userDataDir: D, password: 'newpass1' });
  await vault.unlock({ userDataDir: D, secret: 'newpass1', safeStorage: ss });

  await vault.lockWithPassword({ userDataDir: D, password: 'newpass1' });
  await vault.recover({ userDataDir: D, recoveryCode, nextPassword: 'recovered1', safeStorage: ss });
  await vault.verify({ userDataDir: D, secret: 'recovered1' });

  const rotated = await vault.rotateRecovery({ userDataDir: D, password: 'recovered1' });
  assert.notStrictEqual(rotated.recoveryCode, recoveryCode);
  await vault.lockWithPassword({ userDataDir: D, password: 'recovered1' });
  await expectCode(
    () => vault.recover({ userDataDir: D, recoveryCode, nextPassword: 'again123', safeStorage: ss }),
    'BAD_RECOVERY',
  );
  await vault.recover({
    userDataDir: D, recoveryCode: rotated.recoveryCode, nextPassword: 'again123', safeStorage: ss,
  });
  await vault.verify({ userDataDir: D, secret: 'again123' });
});

test('unsafe archive paths are rejected and symlinks are skipped', async (root) => {
  for (const bad of ['../evil', '/abs', 'a/../../b', 'a\0b', 'C:\\abs', 'a//b', 'a/./b', 'a\\b', '']) {
    assert.strictEqual(vault.isSafeRelPath(bad), false, `should reject ${JSON.stringify(bad)}`);
  }
  for (const good of ['a', 'a/b', 'dir/file.txt', '.hidden', 'a b/c d']) {
    assert.strictEqual(vault.isSafeRelPath(good), true, `should accept ${JSON.stringify(good)}`);
  }

  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(base, { 'outside/secret.txt': 'not part of the profile' });
  await writeTree(D, { 'keep.txt': 'keep me' });
  if (process.platform !== 'win32') {
    await fsp.symlink(path.join(D, 'keep.txt'), path.join(D, 'link-file'));
    await fsp.symlink(path.join(base, 'outside'), path.join(D, 'link-dir'));
  }

  const ss = fakeSafeStorage();
  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });
  await vault.lock({ userDataDir: D, safeStorage: ss });
  await vault.unlock({ userDataDir: D, secret: 'secret1', safeStorage: ss });

  assert.strictEqual(await fsp.readFile(path.join(D, 'keep.txt'), 'utf8'), 'keep me');
  assert.strictEqual(fs.existsSync(path.join(D, 'link-file')), false);
  assert.strictEqual(fs.existsSync(path.join(D, 'link-dir')), false);
});

test('POSIX permissions are 0700/0600', async (root) => {
  if (process.platform === 'win32') return;
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha' });
  const ss = fakeSafeStorage();
  const L = vault.layout(D);

  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });
  assert.strictEqual(await modeOf(L.vaultDir), 0o700);
  assert.strictEqual(await modeOf(L.configFile), 0o600);
  assert.strictEqual(await modeOf(L.sessionKeyFile), 0o600);

  await vault.lock({ userDataDir: D, safeStorage: ss });
  assert.strictEqual(await modeOf(L.vaultDir), 0o700);
  assert.strictEqual(await modeOf(L.vaultFile), 0o600);
  assert.strictEqual(fs.existsSync(L.sessionKeyFile), false);
});

test('empty profile and many small files round-trip', async (root) => {
  const ss = fakeSafeStorage();

  const emptyBase = await scratch(root);
  const emptyD = path.join(emptyBase, 'Kani');
  await fsp.mkdir(emptyD, { recursive: true });
  await vault.enable({ userDataDir: emptyD, password: 'secret1', safeStorage: ss });
  await vault.lock({ userDataDir: emptyD, safeStorage: ss });
  await vault.unlock({ userDataDir: emptyD, secret: 'secret1', safeStorage: ss });
  assert.deepStrictEqual(sorted(await tree(emptyD, { ignore: ['session.open'] })), []);

  const manyBase = await scratch(root);
  const manyD = path.join(manyBase, 'Kani');
  const files = { 'empty.bin': Buffer.alloc(0) };
  for (let i = 0; i < 120; i += 1) {
    files[`d${i % 12}/f${i}.txt`] = `value-${i}-${'x'.repeat(i % 37)}`;
  }
  await writeTree(manyD, files);
  const before = await tree(manyD);
  await vault.enable({ userDataDir: manyD, password: 'secret1', safeStorage: ss });
  await vault.lock({ userDataDir: manyD, safeStorage: ss });
  await vault.unlock({ userDataDir: manyD, secret: 'secret1', safeStorage: ss });
  assert.deepStrictEqual(sorted(await tree(manyD, { ignore: ['session.open'] })), sorted(before));
});

test('entryMode bypasses shots/main and reports lock, crash and first run', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha' });
  const ss = fakeSafeStorage();

  assert.strictEqual(vault.entryMode({ userDataDir: D, argv: ['electron', '.'] }), null);
  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });

  let entry = vault.entryMode({ userDataDir: D, argv: ['electron', '.'], isShot: false });
  assert.strictEqual(entry.kind, 'lock');
  assert.strictEqual(entry.firstRun, true);
  assert.strictEqual(entry.crash, false);
  assert.strictEqual(entry.userDataDir, path.resolve(D));

  assert.strictEqual(
    vault.entryMode({ userDataDir: D, argv: ['electron', '.', '--kani-vault=main'] }),
    null,
  );
  assert.strictEqual(vault.entryMode({ userDataDir: D, argv: ['electron', '.'], isShot: true }), null);

  await vault.lock({ userDataDir: D, safeStorage: ss });
  entry = vault.entryMode({ userDataDir: D, argv: ['electron', '.'] });
  assert.strictEqual(entry.kind, 'lock');
  assert.strictEqual(entry.firstRun, false);
  assert.strictEqual(entry.crash, false);

  await fsp.mkdir(D, { recursive: true });
  await fsp.writeFile(path.join(D, 'session.open'), 'alive\n');
  entry = vault.entryMode({ userDataDir: D, argv: ['electron', '.'] });
  assert.strictEqual(entry.kind, 'lock');
  assert.strictEqual(entry.firstRun, false);
  assert.strictEqual(entry.crash, true);
});

test('disable needs the password and removes the vault but keeps the profile', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha' });
  const ss = fakeSafeStorage();
  const L = vault.layout(D);

  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });
  await expectCode(() => vault.disable({ userDataDir: D, password: 'wrongpass' }), 'WRONG_SECRET');
  assert.strictEqual(vault.status(D).enabled, true);

  await vault.disable({ userDataDir: D, password: 'secret1' });
  const st = vault.status(D);
  assert.strictEqual(st.enabled, false);
  assert.strictEqual(st.configExists, false);
  assert.strictEqual(st.vaultExists, false);
  assert.strictEqual(st.sessionKey, false);
  assert.strictEqual(st.sessionOpen, false);
  assert.strictEqual(st.profileExists, true);
  assert.strictEqual(await fsp.readFile(path.join(D, 'a.txt'), 'utf8'), 'alpha');
  assert.strictEqual(fs.existsSync(L.vaultDir), false);
  assert.strictEqual(vault.entryMode({ userDataDir: D, argv: ['electron', '.'] }), null);
});

test('disable refuses while the profile is locked', async (root) => {
  const base = await scratch(root);
  const D = path.join(base, 'Kani');
  await writeTree(D, { 'a.txt': 'alpha' });
  const ss = fakeSafeStorage();

  await vault.enable({ userDataDir: D, password: 'secret1', safeStorage: ss });
  await vault.lock({ userDataDir: D, safeStorage: ss });

  await expectCode(
    () => vault.disable({ userDataDir: D, password: 'secret1' }),
    'NO_PROFILE',
  );
  const st = vault.status(D);
  assert.strictEqual(st.vaultExists, true);
  assert.strictEqual(st.enabled, true);
  assert.strictEqual(st.profileExists, false);

  await vault.unlock({ userDataDir: D, secret: 'secret1', safeStorage: ss });
  assert.strictEqual(vault.status(D).profileExists, true);
});

test('secret and recovery-code normalization', async () => {
  assert.strictEqual(vault.normalizeSecret('  \uFB01  '), '  fi  ');
  assert.strictEqual(vault.normalizeSecret('e\u0301'), '\u00e9');
  assert.strictEqual(vault.normalizeSecret(' a b '), ' a b ');

  const first = vault.generateRecoveryCode();
  const second = vault.generateRecoveryCode();
  assert.match(first, /^KANI(?:-[0-9A-Z]{4}){8}$/);
  assert.notStrictEqual(first, second);
  assert.strictEqual(vault.normalizeRecoveryCode(first), first);
  assert.strictEqual(vault.normalizeRecoveryCode(first.toLowerCase().replace(/-/g, ' ')), first);
  assert.strictEqual(
    vault.normalizeRecoveryCode('IIII-LLLL-OOOO-1111-2222-3333-4444-5555'),
    'KANI-1111-1111-0000-1111-2222-3333-4444-5555',
  );
  assert.strictEqual(vault.normalizeRecoveryCode('not a code'), '');
});

(async () => {
  await fsp.mkdir(TMP_ROOT, { recursive: true });
  const root = await fsp.mkdtemp(path.join(TMP_ROOT, 'kani-vault-test-'));

  try {
    for (const { name, fn } of tests) {
      try {
        await fn(root);
        pass += 1;
        console.log('  PASS', name);
      } catch (err) {
        fail += 1;
        console.error('  FAIL', name, '->', err && (err.stack || err.message || err));
      }
    }
  } finally {
    await fsp.rm(root, { recursive: true, force: true }).catch(() => {});
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})();
