// Runs in extension pages and the extension's background worker, after electron-chrome-extensions' own preload.
// Chromium gives extensions two names for the same API: `chrome` and `browser`. The library only completes
// `chrome` (tabs.create and friends), and Proton Pass uses `browser`, so its sign-in button found no tabs.create.
// This points `browser` at the completed `chrome`.
const { contextBridge } = require('electron');

if (process.type === 'service-worker' || location.protocol === 'chrome-extension:') {
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        if (typeof chrome === 'undefined') return;
        // electron-chrome-extensions freezes `chrome` once it has completed it. Some extensions add their own API to
        // it (SponsorBlock assigns `chrome.contentScripts` before anything else) and throw on a non-extensible object,
        // which kills its whole background worker. The global is writable, so hand them a copy that can take new
        // members; every native member is carried over.
        if (!Object.isExtensible(chrome)) {
          // Member by member, so one API that throws when read can not cost the rest (or the `browser` line below).
          const copy = {};
          for (const k of Object.getOwnPropertyNames(chrome)) {
            try {
              copy[k] = chrome[k];
            } catch {}
          }
          try {
            Object.defineProperty(globalThis, 'chrome', { value: copy, configurable: true, writable: true, enumerable: true });
          } catch {}
        }
        const native = globalThis.browser || {};
        // Chromium's own permission check stays: the library's compares text and says no to
        // "account.proton.me" even though the extension is allowed on every https site.
        const keepNative = ['permissions'];
        const merged = {};
        for (const key of new Set([...Object.keys(native), ...Object.keys(chrome)])) {
          merged[key] = keepNative.includes(key) && native[key] ? native[key] : chrome[key] !== undefined ? chrome[key] : native[key];
        }
        try {
          Object.defineProperty(globalThis, 'browser', { value: merged, configurable: true, writable: true });
        } catch {}
        if (globalThis.browser === merged) return;
        // `browser` could not be swapped: copy the completed parts onto it instead.
        for (const key of Object.keys(merged)) {
          try {
            Object.defineProperty(native, key, { value: merged[key], configurable: true, enumerable: true });
          } catch {}
        }
      },
    });
  } catch (err) {
    console.error('pass-preload:', err);
  }
}
