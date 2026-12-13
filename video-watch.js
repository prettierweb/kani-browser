// A YouTube watch page can finish rendering its metadata without mounting its player.
// Check the visible tab only. Never reset a player with media, an error or a user draft.
function videoId(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /^(www\.|m\.)?youtube\.com$/.test(u.hostname) &&
      u.pathname === '/watch' ? u.searchParams.get('v') : null;
  } catch { return null; }
}

function blankPlayer(id, retry) {
  if (document.hidden || document.pictureInPictureElement || document.fullscreenElement ||
      new URL(location.href).searchParams.get('v') !== id) return false;
  const page = document.querySelector('ytd-watch-flexy:not([hidden]),ytm-watch');
  const slot = page?.querySelector('#player-container-outer, #player-container, #player');
  if (!slot || slot.clientWidth < 160 || !page.querySelector('h1')?.textContent.trim()) return false;
  const player = page.querySelector('#movie_player');
  const video = page.querySelector('#movie_player video, #player video');
  if (video && (video.currentSrc || video.src || video.srcObject || video.readyState || video.error ||
      video.played.length || video.querySelector('source'))) return false;
  if (player?.matches('.ad-showing,.ytp-error,.playing-mode,.paused-mode,.ended-mode') ||
      page.querySelector('ytd-player-error-message-renderer,.ytp-error-content-wrap,.ytp-cued-thumbnail-overlay[style*="display: block"]') ||
      document.querySelector('textarea:focus,input:focus,[contenteditable=true]:focus')) return false;
  for (const el of document.querySelectorAll('[role=dialog],dialog,.ytp-error,.ytp-cued-thumbnail-overlay'))
    if (el.getClientRects().length && getComputedStyle(el).visibility === 'visible') return false;
  for (const el of document.querySelectorAll('textarea,[contenteditable=true]'))
    if ((el.value || el.innerText || '').trim()) return false;
  if (!retry) window.dispatchEvent(new Event('resize'));
  return true;
}

function watch(t) {
  const wc = t.view.webContents;
  const id = videoId(t.url);
  if (t.watchId !== id) {
    clearTimeout(t.watchTimer);
    t.watchId = id;
    t.watchTimer = null;
    t.watchDone = false;
  }
  if (!id || t.watchDone || t.watchTimer || !t.view.getVisible() || t.lazy || t.asleep) return;
  const valid = () => !wc.isDestroyed() && !t.lazy && !t.asleep && t.view.getVisible() &&
    !t.w.win.isDestroyed() && !t.w.win.isMinimized() && !wc.isLoadingMainFrame() &&
    t.watchId === id && videoId(wc.getURL()) === id;
  const schedule = retry => {
    const timer = t.watchTimer = setTimeout(async () => {
      try {
        if (!valid()) return;
        const code = '(' + blankPlayer.toString() + ')(' + JSON.stringify(id) + ',' + retry + ')';
        const missing = await wc.executeJavaScriptInIsolatedWorld(1014, [{ code }]);
        if (t.watchTimer !== timer || !valid()) return;
        if (missing && !retry) return schedule(true);
        t.watchDone = true;
        if (missing) wc.reload();
      } catch {
        // Navigation or closing the tab can discard the document while inspecting it.
      } finally {
        if (t.watchTimer === timer) t.watchTimer = null;
      }
    }, retry ? 3500 : 6500);
  };
  schedule(false);
}
module.exports = { videoId, watch, blankPlayer };
