// Runs as a second, hidden Kani instance after a quit/lock. Chromium can recreate cache/network files for a moment
// after the last window closes, so plaintext deletion has to happen after the old process is gone. Using the app's
// own binary (not ELECTRON_RUN_AS_NODE) keeps working in the packaged build, where the RunAsNode fuse is off.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const arg = (name) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : '';
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (p) => {
  try {
    process.kill(p, 0);
    return true;
  } catch (e) {
    return e && e.code === 'EPERM';
  }
};

function run() {
  const profile = path.resolve(arg('kani-vault-clean'));
  const pid = Number(arg('kani-vault-clean-pid')) || 0;
  const then = arg('kani-vault-then') || 'exit';
  const claim = profile + '.cleanup';
  const own = profile + '-cleanup';
  if (!profile) return app.exit(0);

  app.setPath('userData', own);
  app.setPath('sessionData', own);
  if (app.dock) app.dock.hide();

  app.whenReady().then(async () => {
    // The old Electron main (and its Chromium children) must be gone before the profile can be deleted for good.
    for (let i = 0; i < 300 && pid && alive(pid); i++) await sleep(100);
    await sleep(400);

    for (let i = 0; i < 50; i++) {
      if (!fs.existsSync(claim)) break;
      try {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch {}
      if (!fs.existsSync(profile)) break;
      await sleep(150);
    }
    try { fs.rmSync(claim, { force: true }); } catch {}
    try { fs.rmSync(own, { recursive: true, force: true, maxRetries: 3 }); } catch {}

    if (then === 'lock') {
      // The next process is a fresh launcher: no debug ports, no old vault flags, one explicit profile.
      const args = process.argv.slice(1).filter((a) => !a.startsWith('--kani-vault') && !a.startsWith('--kani-profile='));
      app.relaunch({ args: [...args, `--kani-profile=${profile}`] });
    }
    app.exit(0);
  });
}

module.exports = { run };
