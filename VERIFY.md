# Verify kani-browser
Start:   npm exec -- electron . ; ready when the home page shows (NOTES.md has the --shot flags for off-screen checks)
Look:    the thing you changed, in Clear (Sean always uses Clear); never pop windows on Sean's main screen
Quick:   node tools/invariant-test.js, then one --shot --hidden=1 run and look at the picture

## Tests (no window; prefix electron with `env -u ELECTRON_RUN_AS_NODE` from the Bash tool)
- `node tools/invariant-test.js`: syntax, preload channels both ways, settings keys in DEFAULTS, Roll contrast, https rule.
- `npx electron tools/shields-test.js`: about 5 s. Noise, cookies, https upgrades, service-worker calls, held requests, hardware.
- `npx electron tools/tint-layer-test.js`: Tint on a layered page (gradients, masks, ::before grounds), judged by pixels.
- A rule a test already holds does not get a line in this file. A new breakage becomes a test first, a line here only if it can't.

## Checks by feature (add to a `--shot=<png> --hidden=1` run)
- Tabs load: `--do=tabload [--via=bar|link|bg|lazy|sleep] [--to=<url>]` prints TABLOAD lines; `"ok":true` by the
  last one (8 s) means the page arrived, is full size, has words, and no cover or home is left over it.
  `--via=lazy` needs `--lazy=1` and no `--open`.
- Tray: `--do=trayback --open=file:///E:/vibecoding/kani-browser/tools/chatty-test.html --wait=17000` prints
  TRAYBACK; `"ok":true` means the last window closed left no page running, came back with the tabs it had, still
  saves, and its bar answers a click.
- A page handing a link to an app: `--do=handoff --peekhold=1 --open=about:blank --wait=22000` prints HANDOFF;
  `"ok":true` means a link's preview got no box and saved no file, the tab in front got a card (window still
  usable), a tab behind got nothing. `--hold=1` with `--screen` keeps the card up for the picture.
- Sleep with a draft: `--do=sleepkeep --open=about:blank --wait=13000` prints SLEEPKEEP; `"ok":true` means a tab
  behind the others with typed text stayed awake and nobody was asked "Leave this page?" (`asked` must be 0).
- Sleep frees memory: `--open=about:blank --do=sleepmem --at=2500 --wait=20500`, run alone, prints SLEEPMEM and
  SLEEPWAKE; `"ok":true` on both means two heavy 3D pages lost their processes and gave their graphics memory back,
  then loaded again (one looked at, one asked for by an agent). 12-21: 1483 MB awake, 544 asleep.
- Tint per site: `--open=about:blank --do=sitelooks --material=clear --wait=13000` prints SITELOOKS; `"ok":true`
  means localhost starts as made and a site set by hand keeps its look when Websites is switched.
- Fast clicks on the bar: `--open=<any page> --uijsfile=tools/ui-race-probe.js --uiat=5000 --wait=18500` prints
  `uijs said: {"ok":true,...}`: after double and triple clicks and a close chased by an open, what `ui` says is
  open is what is on screen. Run it after any change to openBar, openSheet or closeUi.
- Home takes clicks: `--open=<any page> --uijsfile=tools/home-hit-probe.js --uiat=5000 --wait=9500` prints
  `uijs said: {"ok":true,...}`: with the dock moved up over the clock and search block, its shortcuts, the search
  field and the AI buttons are each the thing under the pointer. Run it after any z-index or layout change on home.
- Home on another monitor: `--open=<any page> --uijsfile=tools/home-adapt-probe.js --uiat=5000 --resize=1300x760
  --resizeat=9500 --wait=14500` prints `uijs said: {"ok":true,...}`: after the window changes size the dock and the
  fences are as far from Clock + Search and from each other as before. Run it after any change to fit or placeFence.
- Start-up: `--do=bench` prints BENCH marks in ms. A bare Electron window on this PC is ready-to-show at ~290 ms
  (the graphics process takes ~230 ms, nothing in Kani can shorten that); Kani is ~350 (12-03).
- New profile does not hang: `--do=probe` on a `--profile` name never used before must print PROBE.
- Shields live: `--do=bench --open=http://example.com/?utm_source=x` with a `--jsfile` probe: the page must be https
  with the parameter gone. Third-party cookies: two probe runs on one `--profile` (fetch
  httpbin.org/response-headers?Set-Cookie=... with SameSite=None and Max-Age, then /cookies): set and sent with `--level=0`, neither without.
- Look: `--do=lookpair [--dock=right] [--tone=2 --hex=ff4f9a] [--glass=1 --tint=1]`; click `.lktabs [data-k="settings"]`
  and `.cats [data-k="keys"]` by `--uijsfile` for Settings.
- Tint, any site: `npx electron tools/tint-shot.js --url=<site> --out=<dir> [--tones=a,b;a,b] [--see=clear|planet|none]
  [--early=1] [--probe=<file.js>]`, then `python tools/tint-shot.py <dir>` for one sheet. Cost:
  `npx electron tools/tint-time.js [--urls=a,b]` (11-25: X 0.27 s off / 0.32 on, YouTube 1.05 / 1.04).
- Strip: `--do=ws [--wsmenu=1] [--wsend=dev]` (workspaces, Essentials), `--do=box` (containers, prints PASS/FAIL),
  `--do=edge --compact=1`, Find: `--uijs="openFind();setFindRep(true)"`.
- Mail: `--do=mailtest` (message 3 is a newsletter, 2 plain words); docked: `--uijs="movePanel('mail','right')"`.
- Claude: `--do=hands`, `--do=shadow` (tools/shadow-test.html), `--do=pics`, `--do=chat --pop=place|model`,
  `--do=taskbar [--pick=acct:model:effort]`, `--do=task [--done=1] [--ask=1: T3 waits for approval] [--groups=1] [--where=window] [--agents=1 --view=docs]`.
- Others: `--do=jobs`, `--do=split --open=<url>` then tools/split-shot.py, `--uijs="openSheet('about')"`.
- Wild: `python tools/wild-shot.py <scene...> --t 8 20 40` puts frames, numbers and sheet.png in shots/wild/.
  black% >97 = blank frame, blown% >2, lit% <3 empty / >45 mush, calm >1.6 = busy behind the headline.
  Reference: the garden (Sean's favourite).

## Breakages no test holds yet (trigger -> what to check)
- a patch script that rewrites source (node -e, a heredoc) -> backslashes and `$&` do not survive it: `/\s+/` became
  `/s+/` (the trouble log lost every "s" for weeks) and a `'$&$&'` became the text it matched. Use real edits, then
  read the changed lines (12-05)
- Kani's own bar or home stops answering -> net.log in the profile now has "ui error", "ui stopped answering" and
  "ui page gone" lines; read them before guessing (12-05)
- many tabs made at once (start-up) -> one state to the UI, not one per tab (main.js holdPush), or home flashes
  and the first picture is 56 ms late (12-03)
- a second webRequest.onBeforeRequest on one session -> it replaces the first without a word; what must see a
  page address first goes through shield.first (12-01)
- an extension joining the session while a request is held -> the held request never arrives, no error. Nothing may
  be held when an extension loads: pass.js waits on shield.settle() (12-01)
- tint sorting a fixed part -> a drawer or modal with no role must come out data-kg="O..." (solid in Clear), a fixed
  bar under 140px "p...", an app in one fixed box "c..."; a part kept with display: none has no size when first
  sorted, so open it by its class and look again (sitelook.js above(), rise()) (12-01)
- tint judging a part by its computed colours -> not in the batch that sorts it, the ground read there is still
  the site's own; probe: no [data-kl] on a settled page (11-30)
- tint marking parts of a page -> never inside a contenteditable: editors redraw what they did not change and the
  tint marks the redraw, forever (The Grid's journal lost its caret) (11-25)
- Gradient in Clear -> picture it with Clarity at 100% over a strongly coloured desktop: a stop far from the
  ground's hue or a thin top edge shows as the wrong colour (ui.js washStops) (12-01)
- frosting anything in Clear -> backdrop-filter does nothing in an acrylic window; blur the thing behind itself
  or make the surface dense (11-30)
- a pop-up window of Windows' glass -> transparent: false with backgroundColor #00000000; transparent: true gives
  square corners, no shadow, and glass past the rounded box (menu.js make) (11-30)
- menu wider than its rows -> measure the box with max-height off, or a scroll bar's 8px is counted (menu-ui.js draw) (11-30)
- anything laid over a page (Compact's strip) -> pages are native views above the UI: it shows only over the cover
  (coverOn), and whatever turns it on must turn it off by keyboard too, or the page stays a frozen picture (11-30)
- home laid out by class toggles -> the real bar sits over .gs-slot by measured position; a change that moves the
  slot without resizing it needs align() again (home-bento.js settle) (11-30)
- new panel rows using class "row" -> global .row is 44px high and nowrap; reset both or lines overlap (11-23)
