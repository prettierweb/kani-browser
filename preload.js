const { contextBridge, ipcRenderer, webUtils } = require('electron');

// The UI may only use these channels. Pages never get this bridge.
const SEND = new Set([
  'chat:send', 'chat:new', 'chat:set', 'claude:group', 'claude:halt', 'ai:window', 'ai:prompt-reply', 'agent:pip', 'agent:stage', 'claude:savedir', 'emoji:put', 'ui:ready', 'ui:rects', 'ui:cover', 'tab:close', 'tab:activate', 'tab:menu', 'tab:tile', 'tab:untile',
  'tab:reopen', 'nav:go', 'nav:back', 'nav:forward', 'nav:reload', 'page:focus', 'settings:set', 'session:restore', 'ui:zoom',
  'marks:toggle', 'marks:import', 'find', 'find:stop', 'pass:open', 'ext:bar', 'ext:click', 'ext:menu', 'ext:options', 'ext:remove', 'ext:store', 'win:min', 'win:max', 'win:close', 'shield:level', 'download:do', 'jobs:do', 'notifs:do', 'ui:look', 'marks:menu', 'tab:mute', 'tab:copy-clean', 'tab:screenshot', 'tab:translate', 'tab:move', 'tab:untile-all', 'tab:sync-scroll', 'tab:layout', 'tab:split', 'tab:sizes', 'site:lookmenu', 'site:tint-toggle', 'live:start', 'live:stop', 'tab:out', 'phone:menu', 'phone:twin', 'download:drag', 'tip:show', 'tip:hide', 'tab:new', 'tab:back', 'nav:shrunk', 'ws:menu', 'ws:do',
]);
const INVOKE = new Set(['session:copies', 'browser:performance', 'agent', 'local:servers', 'find:replace', 'md:list', 'chat:files', 'chat:usage', 't3', 'chat:opts', 'freeze', 'thumbs', 'suggest', 'marks:get', 'home', 'shelf', 'marks:edit', 'menu', 'mail', 'shield', 'shield:refresh', 'site:forget', 'data:clear', 'mail:google', 'downloads', 'jobs', 'notifs:list', 'suggest:forget', 'trash', 'trash:do', 'closed', 'closed:open', 'marks:check', 'history', 'thumb', 'marks:retitle', 'grow:ready', 'cursor', 'mcp', 'tab:errs', 'cal:events', 'ai:providers', 'ai:save', 'ai:remove', 'ai:active', 'ai:task', 'ai:testDraft', 'ai:modelsDraft']);
const ON = new Set(['state', 'cmd', 'found', 'shot', 'live', 'chat', 'stage']);

contextBridge.exposeInMainWorld('api', {
  send: (ch, ...a) => SEND.has(ch) && ipcRenderer.send(ch, ...a),
  invoke: (ch, ...a) => (INVOKE.has(ch) ? ipcRenderer.invoke(ch, ...a) : Promise.reject(new Error('blocked'))),
  on: (ch, fn) => ON.has(ch) && ipcRenderer.on(ch, (_e, ...a) => fn(...a)),
  filePath: (f) => {
    try {
      return webUtils && typeof webUtils.getPathForFile === 'function' ? webUtils.getPathForFile(f) : (f && f.path) || '';
    } catch {
      return '';
    }
  },
});
