// The small process that runs before the browser when Kani Vault is on. It asks for the password, puts the profile
// back on disk, then starts the real Kani with --kani-vault=main. Keeping it separate means Chromium never starts
// against a half-decrypted profile, and the main process has no window to draw before the password is known.
const { app, BrowserWindow, Menu, ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const vault = require('./vault.js');

// 5 wrong tries, then 30 s and doubling. In memory only: a restart is allowed to try again, but a script cannot
// hammer the password through one lock window.
let failures = 0;
let lockedUntil = 0;
const gate = () => {
  const wait = Math.max(0, lockedUntil - Date.now());
  return wait ? { ok: false, error: 'WAIT', waitMs: wait, attemptsLeft: 0 } : null;
};
const failed = () => {
  failures++;
  const wait = failures >= 5 ? Math.min(15 * 60000, 30000 * 2 ** (failures - 5)) : 0;
  if (wait) lockedUntil = Date.now() + wait;
  return { ok: false, error: 'WRONG_SECRET', attemptsLeft: Math.max(0, 5 - (failures % 5 || 5)), waitMs: wait };
};

function start(entry) {
  const userDataDir = entry.userDataDir;
  const lockDir = userDataDir + '-lock';
  // A detached cleanup helper normally removes the plaintext leftovers. If it was killed, remove old ones here
  // (never one from a session that is still closing).
  try {
    const parent = path.dirname(userDataDir);
    const prefix = path.basename(userDataDir) + '.leftover-';
    for (const name of fs.readdirSync(parent)) {
      if (!name.startsWith(prefix)) continue;
      const p = path.join(parent, name);
      try {
        if (Date.now() - fs.statSync(p).mtimeMs > 3600000) fs.rmSync(p, { recursive: true, force: true });
      } catch {}
    }
  } catch {}
  app.setPath('userData', lockDir);
  app.setPath('sessionData', lockDir);
  Menu.setApplicationMenu(null);
  if (!app.requestSingleInstanceLock()) return app.exit(0);

  let win = null;
  let leaving = false;
  const send = (ch, v) => {
    try {
      if (win && !win.isDestroyed()) win.webContents.send(ch, v);
    } catch {}
  };
  const progress = (p) => send('vault:progress', p);
  // See main.js: basic_text is not real protection, so do not keep the session key there.
  const vaultSafe = () => {
    try {
      if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return null;
      return safeStorage.isEncryptionAvailable() ? safeStorage : null;
    } catch {
      return null;
    }
  };
  // The previous session's cleanup helper deletes the plaintext after its process exits. Do not decrypt on top of
  // it: wait for the claim beside the profile to disappear (a stuck/old claim is cleared after a minute).
  const waitForCleanup = async () => {
    const claim = userDataDir + '.cleanup';
    for (let i = 0; i < 80; i++) {
      try {
        if (!fs.existsSync(claim)) return;
        if (Date.now() - fs.statSync(claim).mtimeMs > 60000) {
          fs.rmSync(claim, { force: true });
          return;
        }
      } catch {
        return;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    try { fs.rmSync(claim, { force: true }); } catch {}
  };

  // The key never leaves the main process; the renderer gets only yes/no and progress.
  ipcMain.handle('vault:status', () => {
    const st = vault.status(userDataDir);
    return { ...st, version: 1, waitMs: Math.max(0, lockedUntil - Date.now()) };
  });
  ipcMain.handle('vault:unlock', async (_e, secret) => {
    const wait = gate();
    if (wait) return wait;
    if (!secret || String(secret).length < 6) return { ok: false, error: 'BAD_SECRET' };
    try {
      await waitForCleanup();
      await vault.unlock({ userDataDir, secret: String(secret), safeStorage: vaultSafe(), onProgress: progress });
      relaunch();
      return { ok: true };
    } catch (e) {
      if (e && e.code === 'WRONG_SECRET') return failed();
      return { ok: false, error: (e && e.code) || (e && e.message) || 'UNLOCK_FAILED' };
    }
  });
  ipcMain.handle('vault:recover', async (_e, code, nextPassword) => {
    const wait = gate();
    if (wait) return wait;
    if (!nextPassword || String(nextPassword).length < 6) return { ok: false, error: 'BAD_SECRET' };
    try {
      await waitForCleanup();
      await vault.recover({ userDataDir, recoveryCode: String(code || ''), nextPassword: String(nextPassword), safeStorage: vaultSafe(), onProgress: progress });
      relaunch();
      return { ok: true };
    } catch (e) {
      if (e && e.code === 'BAD_RECOVERY') return { ok: false, error: 'BAD_RECOVERY' };
      return { ok: false, error: (e && e.code) || (e && e.message) || 'RECOVER_FAILED' };
    }
  });
  // The UI makes the user type RESET and confirm before calling this. It is the only way out without the password.
  ipcMain.handle('vault:reset', async () => {
    try {
      await waitForCleanup();
      await vault.reset({ userDataDir });
      relaunch();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e && e.code) || (e && e.message) || 'RESET_FAILED' };
    }
  });
  ipcMain.on('vault:quit', () => app.exit(0));

  const relaunch = () => {
    if (leaving) return;
    leaving = true;
    const args = process.argv.slice(1).filter((a) => !a.startsWith('--kani-vault=') && !a.startsWith('--kani-profile='));
    try {
      app.releaseSingleInstanceLock();
    } catch {}
    app.relaunch({ args: [...args, `--kani-profile=${userDataDir}`, '--kani-vault=main'] });
    app.exit(0);
  };

  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(() => {
    win = new BrowserWindow({
      width: 420,
      height: 360,
      minWidth: 380,
      minHeight: 320,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      show: false,
      backgroundColor: '#111114',
      title: 'Kani is locked',
      icon: path.join(__dirname, 'build', 'icon.png'),
      webPreferences: {
        preload: path.join(__dirname, 'lock-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    win.setMenuBarVisibility(false);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.once('ready-to-show', () => !leaving && win.show());
    win.on('closed', () => !leaving && app.exit(0));
    win.loadFile(path.join(__dirname, 'ui', 'lock.html'));
  });

  app.on('window-all-closed', () => !leaving && app.quit());
}

module.exports = { start };
