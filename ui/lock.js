// The lock screen. The launcher owns the vault and the files; this window only gathers the secret, shows progress
// and reports errors. It stays usable for a direct HTML preview, where window.vault does not exist.
const $ = (id) => document.getElementById(id);

const bridge = window.vault;
const hasBridge = !!bridge && ['status', 'unlock', 'recover', 'reset', 'quit', 'onProgress']
  .every((name) => typeof bridge[name] === 'function');

const icon = $('icon');
const iconFallback = $('iconFallback');
const subtitle = $('subtitle');
const crash = $('crash');
const progress = $('progress');
const bar = $('bar');
const barFill = $('progressBar');
const progressText = $('progressText');
const bridgeError = $('bridgeError');

const unlockView = $('unlockView');
const recoverView = $('recoverView');
const resetView = $('resetView');

const RESET_HINT = 'Capitals only. This cannot be undone.';
const COPY = {
  unlock: 'Enter your password or PIN to open your browser.',
  recover: 'Enter your recovery code, then choose a new password or PIN.',
  reset: 'This erases the encrypted vault permanently.',
};
const PHASE = {
  unlock: 'Checking your password…',
  decrypt: 'Decrypting your profile…',
  encrypt: 'Encrypting your profile…',
  lock: 'Locking Kani…',
  locked: 'Locked.',
  unlocked: 'Unlocked.',
};
const ERRORS = {
  unlock: { box: $('error'), text: $('errorText'), hint: $('errorHint') },
  recover: { box: $('recoverError'), text: $('recoverErrorText'), hint: $('recoverErrorHint') },
  reset: { box: $('resetError'), text: $('resetErrorText'), hint: null },
};

const state = {
  bridge: hasBridge,
  busy: false,
  done: false,
  view: 'unlock',
  statusOk: false,
  hasRecovery: false,
  crash: false,
  waitUntil: 0,
  waitTimer: 0,
  waitView: 'unlock',
  waitKeep: false,
  attemptNote: '',
  armed: false,
};

// ---------- small helpers ----------

function setError(view, text, hint) {
  const error = ERRORS[view];
  error.text.textContent = text;
  if (error.hint) {
    error.hint.textContent = hint || '';
    error.hint.hidden = !hint;
  }
  // The reset panel's hint is only guidance; an error takes its place.
  if (view === 'reset') $('resetHint').hidden = true;
  error.box.hidden = false;
}

function clearError(view) {
  const error = ERRORS[view];
  error.text.textContent = '';
  if (error.hint) {
    error.hint.textContent = '';
    error.hint.hidden = true;
  }
  if (view === 'reset') $('resetHint').hidden = false;
  error.box.hidden = true;
}

function renderControls() {
  const blocked = state.busy || !state.bridge;
  const waiting = state.waitUntil > Date.now();
  for (const input of document.querySelectorAll('input')) input.disabled = blocked;
  $('unlockBtn').disabled = blocked || waiting;
  $('forgot').disabled = blocked;
  $('quit').disabled = state.busy || !state.bridge;
  $('recoverBtn').disabled = blocked || waiting;
  $('recoverBack').disabled = state.busy;
  $('resetBack').disabled = state.busy;
  $('resetBtn').disabled = blocked || $('resetWord').value !== 'RESET';
}

function showView(name) {
  state.view = name;
  unlockView.hidden = name !== 'unlock';
  recoverView.hidden = name !== 'recover';
  resetView.hidden = name !== 'reset';
  subtitle.textContent = COPY[name];
  crash.hidden = name !== 'unlock' || !state.crash;
}

function focusWhenReady(element) {
  element.focus();
}

// ---------- progress ----------

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

function applyProgress(label, pct, bytes, total) {
  progress.hidden = false;
  const known = Number.isFinite(pct);
  const value = known ? Math.max(0, Math.min(100, pct)) : null;
  bar.classList.toggle('indeterminate', value === null);
  if (value === null) {
    bar.removeAttribute('aria-valuenow');
    bar.setAttribute('aria-valuetext', label);
    barFill.style.width = '';
  } else {
    bar.setAttribute('aria-valuenow', String(Math.round(value)));
    bar.removeAttribute('aria-valuetext');
    barFill.style.width = value + '%';
  }
  let detail = '';
  if (value !== null) detail = ' ' + Math.round(value) + '%';
  else if (bytes != null && total) detail = ' ' + formatBytes(bytes) + ' / ' + formatBytes(total);
  progressText.textContent = label + detail;
}

function showProgress(phase) {
  state.done = false;
  applyProgress(typeof phase === 'string' && PHASE[phase] ? PHASE[phase] : phase || 'Working…', null);
}

function updateProgress(message) {
  if (!message || state.done) return;
  if (!state.busy) {
    state.busy = true;
    renderControls();
  }
  let pct = Number.isFinite(message.pct) ? message.pct : null;
  if (pct === null && Number.isFinite(message.done) && Number.isFinite(message.total) && message.total > 0) {
    pct = (message.done / message.total) * 100;
  } else if (pct === null && Number.isFinite(message.bytes) && Number.isFinite(message.total) && message.total > 0) {
    pct = (message.bytes / message.total) * 100;
  }
  if (pct === null && (message.phase === 'locked' || message.phase === 'unlocked')) pct = 100;
  const label = typeof message.phase === 'string' && PHASE[message.phase] ? PHASE[message.phase] : 'Working…';
  applyProgress(label, pct, message.bytes, message.total);
}

function finishProgress(text) {
  state.done = true;
  state.busy = true;
  bar.classList.remove('indeterminate');
  bar.setAttribute('aria-valuenow', '100');
  bar.removeAttribute('aria-valuetext');
  barFill.style.width = '100%';
  progressText.textContent = text;
  progress.hidden = false;
  renderControls();
}

// ---------- waiting after a wrong secret ----------

function waiting() {
  return state.waitUntil > Date.now();
}

function stopWait() {
  if (state.waitTimer) clearInterval(state.waitTimer);
  state.waitTimer = 0;
  state.waitUntil = 0;
}

function waitHint() {
  const left = state.waitUntil - Date.now();
  if (left <= 0) return '';
  const parts = [];
  if (state.attemptNote) parts.push(state.attemptNote);
  parts.push('Try again in ' + Math.ceil(left / 1000) + 's.');
  return parts.join(' ');
}

function paintWait() {
  const error = ERRORS[state.waitView];
  if (!error.hint) return;
  const hint = waitHint();
  error.hint.textContent = hint;
  error.hint.hidden = !hint;
}

function clearWaitErrors() {
  for (const view of ['unlock', 'recover']) {
    if (ERRORS[view].text.textContent === 'Too many attempts.') clearError(view);
  }
}

function startWait(waitMs, attemptsLeft, view, keepError) {
  // Moving the countdown to another panel leaves its attempts note behind.
  if (state.waitView !== view && ERRORS[state.waitView].hint) {
    const old = ERRORS[state.waitView].hint;
    old.textContent = state.attemptNote;
    old.hidden = !state.attemptNote;
  }
  stopWait();
  state.waitUntil = Date.now() + waitMs;
  state.waitView = view || 'unlock';
  state.waitKeep = !!keepError;
  if (attemptsLeft !== undefined) {
    state.attemptNote = '';
    if (Number.isFinite(attemptsLeft)) {
      state.attemptNote = attemptsLeft > 0
        ? attemptsLeft + (attemptsLeft === 1 ? ' attempt left.' : ' attempts left.')
        : 'No attempts left right now.';
    }
  }

  const tick = () => {
    if (state.waitUntil <= Date.now()) {
      stopWait();
      if (state.waitKeep) {
        const error = ERRORS[state.waitView];
        const note = state.attemptNote.startsWith('No attempts left') ? '' : state.attemptNote;
        if (error.hint) {
          error.hint.textContent = note;
          error.hint.hidden = !note;
        }
      } else {
        clearWaitErrors();
      }
      renderControls();
      if (state.view === state.waitView) {
        (state.waitView === 'recover' ? $('recoveryCode') : $('secret')).focus();
      }
      return;
    }
    paintWait();
  };

  paintWait();
  state.waitTimer = setInterval(tick, 250);
  renderControls();
}

function showWait(view) {
  const left = state.waitUntil - Date.now();
  if (left <= 0) return;
  setError(view, 'Too many attempts.', '');
  startWait(left, null, view, false);
  (view === 'recover' ? $('recoveryCode') : $('secret')).focus();
}

function handleUnlockFailure(result) {
  const error = result && result.error;
  const attemptsLeft = result && Number.isFinite(result.attemptsLeft) ? result.attemptsLeft : null;
  const waitMs = result && Number.isFinite(result.waitMs) ? Math.max(0, result.waitMs) : 0;

  if (error === 'WRONG_SECRET') {
    setError('unlock', 'Wrong password or PIN.', '');
    if (waitMs > 0) {
      startWait(waitMs, attemptsLeft, 'unlock', true);
    } else {
      state.attemptNote = attemptsLeft != null
        ? (attemptsLeft > 0 ? attemptsLeft + (attemptsLeft === 1 ? ' attempt left.' : ' attempts left.') : 'No attempts left right now.')
        : '';
      const hint = $('errorHint');
      hint.textContent = state.attemptNote;
      hint.hidden = !state.attemptNote;
      renderControls();
    }
    $('secret').focus();
    $('secret').select();
  } else if (error === 'WAIT') {
    if (waitMs > 0) {
      setError('unlock', 'Too many attempts.', '');
      startWait(waitMs, attemptsLeft, 'unlock', false);
    } else {
      setError('unlock', 'Too many attempts.', 'Try again shortly.');
    }
    $('secret').focus();
  } else if (error === 'BAD_SECRET') {
    setError('unlock', 'Use a password or PIN of at least 6 characters.');
    $('secret').focus();
    $('secret').select();
  } else if (error === 'TAMPERED') {
    setError('unlock', 'Kani could not verify the vault.', 'It may have been changed or damaged.');
    $('secret').focus();
  } else {
    setError('unlock', 'Kani could not unlock.', 'Try again, or quit and reopen Kani.');
    $('secret').focus();
  }
}

// ---------- views ----------

function openRecovery() {
  clearError('recover');
  showView('recover');
  if (waiting()) showWait('recover');
  focusWhenReady($('recoveryCode'));
}

function resetResetForm() {
  state.armed = false;
  $('resetWord').value = '';
  $('resetBtn').classList.remove('armed');
  $('resetBtn').textContent = 'Reset Kani…';
  $('resetHint').textContent = RESET_HINT;
}

function openReset() {
  clearError('reset');
  resetResetForm();
  showView('reset');
  renderControls();
  focusWhenReady($('resetWord'));
}

function closePanels() {
  resetResetForm();
  clearError('recover');
  clearError('reset');
  $('recoveryCode').value = '';
  $('newSecret').value = '';
  $('confirmSecret').value = '';
  showView('unlock');
  if (waiting() && state.waitView !== 'unlock') showWait('unlock');
  renderControls();
  focusWhenReady($('forgot'));
}

function disarmReset() {
  if (!state.armed) return;
  state.armed = false;
  $('resetBtn').classList.remove('armed');
  $('resetBtn').textContent = 'Reset Kani…';
  $('resetHint').textContent = RESET_HINT;
}

// ---------- actions ----------

$('unlockForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.bridge || state.busy || state.waitUntil > Date.now()) return;

  const secret = $('secret').value;
  if (!secret) {
    setError('unlock', 'Enter your password or PIN.');
    $('secret').focus();
    return;
  }

  clearError('unlock');
  stopWait();
  state.busy = true;
  renderControls();
  showProgress('unlock');

  try {
    const result = await bridge.unlock(secret);
    if (result && result.ok) {
      finishProgress('Unlocked. Opening Kani…');
      return;
    }
    state.busy = false;
    progress.hidden = true;
    renderControls();
    handleUnlockFailure(result || {});
  } catch {
    state.busy = false;
    progress.hidden = true;
    renderControls();
    setError('unlock', 'Kani could not unlock.', 'Try again, or quit and reopen Kani.');
    $('secret').focus();
  }
});

$('recoverForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.bridge || state.busy || waiting()) return;
  stopWait();

  const code = $('recoveryCode').value.trim();
  const nextPassword = $('newSecret').value;
  const confirm = $('confirmSecret').value;

  if (!code) {
    setError('recover', 'Enter your recovery code.');
    $('recoveryCode').focus();
    return;
  }
  if (nextPassword.length < 6) {
    setError('recover', 'Use a password or PIN of at least 6 characters.');
    $('newSecret').focus();
    return;
  }
  if (nextPassword !== confirm) {
    setError('recover', 'The passwords do not match.');
    $('confirmSecret').focus();
    $('confirmSecret').select();
    return;
  }

  clearError('recover');
  state.busy = true;
  renderControls();
  showProgress('Checking your recovery code…');

  try {
    const result = await bridge.recover(code, nextPassword);
    if (result && result.ok) {
      finishProgress('Recovered. Opening Kani…');
      return;
    }
    state.busy = false;
    progress.hidden = true;
    renderControls();
    const error = result && result.error;
    const attemptsLeft = result && Number.isFinite(result.attemptsLeft) ? result.attemptsLeft : null;
    const waitMs = result && Number.isFinite(result.waitMs) ? Math.max(0, result.waitMs) : 0;
    if (error === 'WAIT') {
      if (waitMs > 0) {
        setError('recover', 'Too many attempts.', '');
        startWait(waitMs, attemptsLeft, 'recover', false);
      } else {
        setError('recover', 'Too many attempts.', 'Try again shortly.');
      }
      $('recoveryCode').focus();
    } else if (error === 'WRONG_SECRET' || error === 'BAD_RECOVERY' || error === 'BAD_RECOVERY_CODE' || error === 'WRONG_CODE') {
      setError('recover', 'That recovery code did not work.');
      $('recoveryCode').focus();
      $('recoveryCode').select();
    } else if (error === 'BAD_SECRET') {
      setError('recover', 'Use a password or PIN of at least 6 characters.');
      $('newSecret').focus();
    } else if (error === 'TAMPERED') {
      setError('recover', 'Kani could not verify the vault.');
    } else {
      setError('recover', 'Kani could not recover the vault.', 'Try again, or quit and reopen Kani.');
    }
  } catch {
    state.busy = false;
    progress.hidden = true;
    renderControls();
    setError('recover', 'Kani could not recover the vault.', 'Try again, or quit and reopen Kani.');
  }
});

$('resetForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.bridge || state.busy) return;

  if ($('resetWord').value !== 'RESET') {
    setError('reset', 'Type RESET in capitals to confirm.');
    $('resetWord').focus();
    return;
  }

  // First press arms the destructive button; a second press is the confirmation.
  if (!state.armed) {
    clearError('reset');
    state.armed = true;
    $('resetBtn').classList.add('armed');
    $('resetBtn').textContent = 'Click again to erase';
    $('resetHint').textContent = 'This is the last step. Click again to erase the vault.';
    $('resetBtn').focus();
    return;
  }

  clearError('reset');
  state.busy = true;
  renderControls();
  showProgress('Resetting Kani…');

  try {
    const result = await bridge.reset();
    if (result && result.ok) {
      finishProgress('Kani has been reset. Opening…');
      return;
    }
    state.busy = false;
    progress.hidden = true;
    disarmReset();
    renderControls();
    setError('reset', 'Kani could not reset the vault.', 'Try again, or quit and reopen Kani.');
  } catch {
    state.busy = false;
    progress.hidden = true;
    disarmReset();
    renderControls();
    setError('reset', 'Kani could not reset the vault.', 'Try again, or quit and reopen Kani.');
  }
});

$('forgot').addEventListener('click', () => {
  if (!state.bridge || state.busy) return;
  if (!state.statusOk) {
    setError('unlock', 'Kani could not check the recovery options.', 'Try your password, or quit and reopen Kani.');
    $('secret').focus();
    return;
  }
  if (state.hasRecovery) openRecovery();
  else openReset();
});

$('recoverBack').addEventListener('click', closePanels);
$('resetBack').addEventListener('click', closePanels);

$('resetWord').addEventListener('input', () => {
  disarmReset();
  clearError('reset');
  const word = $('resetWord').value;
  $('resetHint').textContent = word && word !== 'RESET' ? 'Capitals only: type RESET.' : RESET_HINT;
  renderControls();
});

$('quit').addEventListener('click', () => {
  if (!state.bridge || state.busy) return;
  try {
    bridge.quit();
  } catch {}
});

// Escape backs out of a panel before anything else, and never quits Kani by accident.
addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || state.busy) return;
  if (state.view === 'reset') {
    event.preventDefault();
    if (state.armed) {
      disarmReset();
      $('resetHint').textContent = RESET_HINT;
      $('resetWord').focus();
    } else {
      closePanels();
    }
  } else if (state.view === 'recover') {
    event.preventDefault();
    closePanels();
  }
});

// ---------- icon fallback and startup ----------

function showFallbackIcon() {
  icon.hidden = true;
  iconFallback.hidden = false;
}
icon.addEventListener('error', showFallbackIcon);
if (icon.complete && icon.naturalWidth === 0) showFallbackIcon();

async function loadStatus() {
  try {
    const status = await bridge.status();
    state.statusOk = true;
    state.hasRecovery = !!(status && status.hasRecovery);
    state.crash = !!(status && status.crash);
    crash.hidden = state.view !== 'unlock' || !state.crash;
    $('forgot').title = state.hasRecovery ? 'Use your recovery code' : 'Reset Kani';
    $('forgot').setAttribute('aria-label', state.hasRecovery ? 'Forgot password? Use your recovery code' : 'Forgot password? Reset Kani');
    const waitMs = status && Number.isFinite(status.waitMs) ? Math.max(0, status.waitMs) : 0;
    if (waitMs > 0) {
      setError('unlock', 'Too many attempts.', '');
      startWait(waitMs, null, 'unlock', false);
    }
  } catch {
    state.statusOk = false;
    setError('unlock', 'Kani could not read the vault status.', 'You can still try your password.');
  } finally {
    renderControls();
  }
}

renderControls();
if (!state.bridge) {
  bridgeError.hidden = false;
  $('secret').disabled = true;
  renderControls();
} else {
  try {
    bridge.onProgress(updateProgress);
  } catch {}
  focusWhenReady($('secret'));
  loadStatus();
}
