# Kani: what is left to build

Only open work and Sean's decisions live here. What shipped is in the code and `git log`; when an item ships,
delete its line (keep any "why" Sean gave under Decisions). Add a line when Sean asks for something new.
Order inside a section = build order. How to check a feature: VERIFY.md.

## Rules every feature follows

- Works wherever it can be placed: floating (drag the top, resize from any edge), docked left/right, full page,
  and as a tab where that makes sense. Remembers where it was put and how big.
- Right-click on any item gives what you'd expect (open, copy, rename, remove, colour).
- Keyboard: arrows move, Enter opens, Esc closes, Delete removes, and a Ctrl+key to open the feature.
- Empty state says what to do in one plain line. Loading state shows the last known content, never a blank.
- Takes the look's colours (all five tones) and never hard-codes a colour.
- Motion only where it explains something (where it came from, where it went). Springs from Motion.
  Nothing fades in on scroll, nothing pulses, nothing loops.
- Undo for anything destructive, or a two-click confirm that says what you lose.
- Shows up in the bar's `>` commands.

## Decisions Sean made (do not undo)

- Shelf names never open on hover: he moves fast and a list that shifted under the pointer made him click the wrong site.
- No hover × on dock tiles (it removed tiles by accident): remove is right-click or Delete, always with Undo.
- Home is Glass Studio (he picked concept 2). Wild home: the day in Bahnschrift only, no serif pairing.
- Roll: grounds are near-black, paper, deep colour or one bold vivid colour. Never olive or khaki mud.
- Clarity is its own slider, not Strength: Roll and Reset put Strength back to full.
- Looks are thin strips (picked over orbs and squares).
- Today's One: yes. Spark and the like/less taps: no.
- Materials he liked: links grow into pages, site-coloured tabs, follow the sun. Not: paper stack back, deck, develop.
- Claude's hands (he said yes to all five, 11-26): Pause / Scroll Lock / Stop takes them off at once; page text
  reaches Claude as the website's words, never orders; banks, payments, crypto, password and records sites are off
  limits until he presses Allow; the Allow bar lists what a form sends; after 40 steps or 10 minutes Claude waits.
  Never a password or file field, never Windows input, never the Mail tab unless he says. Autofill fills on ask,
  never submits, never the card's security code. Nothing Claude sees is kept after the chat.

## Waiting on Sean

- App icon: he does not like the current one (too close to T3, not like a nice browser). Mock-ups in chat first, he picks.
- New materials beside Glass (Paper, Print, E-ink, Metal): his pick.
- Home empty space (playing now under Loop, today by the hour, halfway-read pages): his pick.
- Look mock-ups B (palette from a picture) and C (saved looks): his pick.
- Conversations in Mail: two mock-ups first (all open like a chat / older collapsed), he picks.
- Sounds: he has not heard them. Tune by ear with him.
- Open questions from 11-11: "no right click on colour one" (which colour thing?); Ctrl+Tab switches on release, does he want something else.

## Built, never seen for real (owed checks)

- On real Clear glass: first paint on the look's ground, Look | Settings (12-03), Mail's three columns, Tasks
  without its boxes (12-03: hairlines only, do they hold over a bright desktop).
- Tasks as Visual MCP (12-03, seen in hidden shots only): with a real agent on the real screen, the stage live in
  the panel (a tab on screen and one in the background), Pop out from it, the agent's colour on its page cursor,
  `This window` tasks (plain tabs beside his, no label in the strip), five or more agent pills in a narrow dock.
- On real Gmail / real mail: categories, labels, Move to with Undo, opening speed, the one layout (12-03).
- On the live X chat (shadow root): Tint, Find's Replace.
- Applications log on a real job site. Connect any AI pictured as Ready and Connected (shot runs have no door).
- Proton Pass: finishing sign-in back into the extension, the vault, autofill. Needs Sean signed in. Passkeys.
- 12-06, seen in shot runs only: home keeping its arrangement between his two monitors; an extension's popup in
  Clear (white ground, the icon closes it); SponsorBlock in a container; the bookmark bar with his real bookmarks.
- Real screen: drag-to-tile feel, themed menus, permission prompts, YouTube ads after the scriptlet change.

## Home and bookmarks

- [ ] Live cards: video-only cards (YouTube, Twitch play the video itself) and always-live cards for sites open in a tab.
- [ ] Dock and fences: drag to reorder; the dock's + while editing (the frame covers it); fences in the `>` commands;
      keyboard moves in Edit.
- [ ] Shelves: reorder by drag, rename, colour per shelf. Drag a card onto a shelf name to move it; reorder inside a shelf.
- [ ] Choose per shelf: big-first mosaic, even grid, or plain list.
- [ ] Today's One: one thing to read, big, on home, from sources he chooses. Then tap-a-word meanings.
- [ ] Your own feeds on home (RSS, subreddits, YouTube channels) next to Hacker News.
- [ ] Second tabs: Fresh finds (a short daily list from sources he picks) and Your own trail (saved, half-read
      pages and jotted ideas brought back).

## Look

- [ ] Glass and Planet redone with care (Sean 11-20: "really roughly done, it breaks my heart"): start from a named
      gold-standard reference.
- [ ] Look panel, the rest (Sean 11-26: the colour menu "makes me want to cry", cards too big): two tones as a clean
      pair, three or more as an arc gradient; stunning in Clear. Ask him whether the 12-03 pass settled it.
- [ ] Clear, next: chrome and panels as one sheet (tabs, bar, menus); light looks checked; home page; pinned
      sheets drawn with gradients (X logged out) still let words cross.
- [ ] Colour pad: an ink dot, a lightness axis, 5-tone soft ink.
- [ ] Scenes: drawing styles (ASCII, 1-bit dither, halftone, colour field, from The Grid) for any scene; a moss
      forest scene; more life if he still finds garden and sea "placed and still".
- [ ] Save the current tuned look under a name; saved looks first in the list.
- [ ] Per-site look (Tint, Reader) also offers "use this site's own colours for Kani".
- [ ] Resting on a swatch in Look previews the whole browser, back to yours when you leave.
- [ ] Font choice (Bahnschrift stays default) and UI size.

## Site look bugs

- [ ] Reddit in a light look (tools/tint-shot.js): the pinned "Community highlights" card is a black block with dark words.
- [ ] Clear on Google: the search box's suggestion list is see-through, the AI Overview shows through it, a row
      turns solid only when hovered. Likely the overlay-ground rule (2c164d5) skips boxes inside a sticky header.

## Tabs, tiling, windows, panels

- [ ] Save a tiled set under a name and reopen it later.
- [ ] Maximise one tile for a moment (and back) without untiling.
- [ ] Tab groups with a name and colour (reuses the account colour picker).
- [ ] Essentials: tiling one, dragging one to reorder.
- [ ] Vertical tab list as a panel (placeable like the others).
- [ ] Minimise a busy set of tabs into one block, restore with a click.
- [ ] Pop a panel (Mail, Bookmarks, History, Downloads) out into its own small window, and drop it back to dock.
- [ ] Two panels docked on the same side stack and share the height; drag the line between them.
- [ ] Dock a panel inside a tile set as a lane of its own.
- [ ] History: group by day and by site, delete a site's history.
- [ ] Downloads: retry; progress on the toolbar icon.
- [ ] Private-window pop-ups share the normal session.

## Mail

- [ ] Drafts save themselves into the IMAP Drafts folder.
- [ ] Threads (replies grouped, after his mock-up pick), images on request (blocked by default), attachments open in a tab.
- [ ] Drag a file out of a message (like Downloads).
- [ ] Settings page per account: nickname, colour, signature, display name on sent mail, which account sends by
      default, notifications on/off, how far back to fetch.
- [ ] Unread count on the toolbar icon; a quiet Windows notification for new mail (optional).
- [ ] Outlook and iCloud accounts.
- Limit: Gmail's categories can only be read over IMAP; moving a message between tabs needs the Gmail API and a Google sign-in.

## Applications

- [ ] Job answers in autofill: work authorization, sponsorship, state, LinkedIn, portfolio, salary.
- [ ] Upload box opens in the Resumes folder, newest first, when a form asks for a resume.
- [ ] Sent detection for sites with no thanks address (Workday, Ashby): read the page for its "application received" line.

## Motion

- [ ] Links grow into pages: links that open a new tab, and Forward.
- [ ] A tab dropped into a tile flies from the strip to its spot; tiles slide to make room.
- [ ] Picking a swatch, its colours sweep across from it.
- [ ] Home cards: hovering lifts a card a little and starts it playing.
- [ ] Launch intro, one to two seconds: the rocket blasts off, circles the planet in 3D, then the window opens. Must
      never slow the start (Sean 11-11, "food for thought"). Rocket and planet are drawn on seankani.com/browser.

## Media

- [ ] Spotify, Netflix (DRM): needs castlabs Electron (Widevine). Swap the Electron build, test sign-in.

## Sounds

- [ ] New mail arrived, page finished loading (if wanted), typing in the bar.
- [ ] Sound sets to pick from (soft, wooden, arcade), matched to the look.
- [ ] A kept loop as a sound (new mail, download done), longer loops, other voices.

## Calendar

- [ ] His iOS calendar both ways: Kani talks to iCloud over CalDAV (caldav.icloud.com) with an app-specific password
      (Windows has no EventKit). Events made in Kani show on the phone and the other way round on refresh.
- [ ] A calendar panel (day, week, month), make/move/delete an event with undo, pick which calendar.
- [ ] Mail hands over: an invite or a date in a message becomes an event in one click.

## Claude in Kani

- Agents read less (12-18, ideas from Ardia's CLI, which is GPL-3.0: ideas only, never its code). Built, seen in
  hidden runs only, not yet in the live window (needs a rebuild and restart): after click, type, select, key, hover,
  wait, fill_form and upload the door answers with only what changed (claude.js `lean`). `--do=hands --page=<address>`
  prints both sizes (Hacker News 7,634 chars whole, 236 as changes).
- [ ] Same for scroll (55% of each screen repeats the last one) and a cap that keeps controls first.
- [ ] When a dialog is on top, answer with the dialog only.
- [ ] Batch: any steps in one call (fill_form does fields only).
- [ ] Notes per site the agent keeps, shown at the top of the next visit.
- [ ] Refuse a click when the number's name changed since the agent saw it; never retry a click whose result is unknown.
- [ ] A `kani` command over the same door, with a skill it installs for Claude Code, Codex and Gemini.
- [ ] Run Ardia's open bench (eight local web apps, counts tokens) against Kani, one task first.
- [ ] Neon's kani tool calls stop on an approval in T3 (pending request "Ran command"), even in auto mode and with
      the hook allowing them, so a Neon task stalls until approved in T3. Then page chats on any model.
- [ ] Step 4c: upload a file Sean picked (resume), forms inside another site's frame (Greenhouse embeds), a custom
      drop-down that is not a `<select>`, checked in the live window on a real job form.
- Limits: T3's CLI can not interrupt a turn, so Stop and Pause bite at a task's next browser step; a page chat (no
  group) can not be paused or stopped on its own; a step that names no tab of its own is nobody's. The Pass
  extension and cosmetic hiding work in the shared session only, not in isolated workspaces.
- Outside the repo: page chats are the T3 project E:/vibecoding/kani-chats (locked by its .claude/settings.json;
  Antigravity by .agents/hooks.json running kani-lock.mjs). T3's Antigravity MCP config has the kani entry; undo:
  empty userdata/providers/antigravity/<id>/config/mcp_config.json. Taskbar pins for The Grid open in Kani; undo:
  E:/vibecoding/_ops/undo/kani-apps-2026-11-13/restore.ps1.
