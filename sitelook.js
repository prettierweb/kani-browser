// Kani's look on websites, set per site:
//   tint:   the site keeps its layout; its backgrounds, text, borders and links take your two tones.
//   reader: just the article, set in Kani's type and colours. For reading; does nothing for apps.
// Both run as small scripts inside the page. They only change how things look, never what the page does,
// and turning a site back to Off reloads it as its makers drew it.

// Runs inside the page. pal: { a: ground, b: ink, c: accent, d: surface, e: quiet ink } as [r, g, b], see: Planet
// or Clear, glass: the colour Clear's glass has on screen (main.js readGlassNow).
// Each part of the page is sorted once, by the colours the site gave it, into a kind: page ground, card, bar, line,
// menu, text by how strong it is, link. It is marked with its kind (data-kg for its ground, data-ki for its text) and
// one style sheet colours the kinds. A new look rewrites only that sheet, so the whole page changes in one frame, and a
// site that sets its own colours again (X sets its page colour once its app has started) can not undo it.
// (Until 11-25 every element had the colours written onto it one by one: a look switch showed part old, part new
// colours for a second, and X's reset left the page white until the next switch.)
function tint(pal) {
  if (window.__kaniTint && window.__kaniTint.set) return window.__kaniTint.set(pal);
  const K = (window.__kaniTint = { rec: new WeakMap(), kinds: new Set(), pins: new Set(), wait: new Set(), litq: new Set(), queue: new Set(), far: new Set(), roots: new Set(), busy: false, pal: null, sig: '', glass: null });
  // Parts of a page drawn inside a shadow root (X's chat, x.com/i/chat, is one open root inside the page): nothing
  // asked of the document finds them and no style sheet of the document reaches them, so the chat stayed X's own
  // black on a tinted page (11-30). Each open root is walked like the page, watched for new parts, and wears the
  // same rules (K.shade: one sheet shared by every root, so a look switch still changes everything in one frame).
  // Closed roots are left alone: their makers shut them, and Kani's own marks on a page live in closed ones.
  const upOf = (el) => el.parentElement || (el.parentNode && el.parentNode.host) || null;
  const OBS = { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'dark', 'theater', 'fullscreen', 'active', 'selected', 'aria-selected', 'data-selected', 'data-highlighted', 'open', 'opened', 'aria-hidden', 'data-state'] };
  const shade = () => {
    if (!K.shade || K.css == null || K.shadeCss === K.css) return;
    K.shade.replaceSync(K.css);
    K.shadeCss = K.css;
  };
  // a site that sets its root's sheets again took ours with it, as one that rebuilds its head does
  const wear = (root) => {
    try {
      if (K.shade && !root.adoptedStyleSheets.includes(K.shade)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, K.shade];
    } catch (e) {}
  };
  const adopt = (root) => {
    if (K.roots.has(root)) return;
    K.roots.add(root);
    shade();
    wear(root);
    if (K.obs) K.obs.observe(root, OBS);
  };
  // A root made after its part was sorted tells nobody. The page's attachShadow is listened in on (it does exactly
  // what it did) and the part is sorted again; what the site then puts into the root is heard by the watch on it.
  const make = Element.prototype.attachShadow;
  if (typeof make === 'function') {
    const told = function attachShadow() {
      const root = make.apply(this, arguments);
      try {
        if (!K.off && root && root.mode === 'open') (K.queue.add(this), later());
      } catch (e) {}
      return root;
    };
    Element.prototype.attachShadow = told;
    K.unhook = () => Element.prototype.attachShadow === told && (Element.prototype.attachShadow = make);
  }
  // Sites also write colours as oklab(), oklch(), color() and the like (X's top bar): a 1px canvas turns those into
  // red, green, blue; each one is worked out once.
  const seen = new Map();
  let ctx = null;
  const other = (str) => {
    if (!/^(oklab|oklch|lab|lch|color|hsl|hwb)\(/.test(str)) return null;
    if (!seen.has(str)) {
      ctx = ctx || document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = str;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      seen.set(str, [d[0], d[1], d[2], Math.round(d[3] / 2.55) / 100]);
    }
    return seen.get(str);
  };
  // A page has a few dozen colours and every part is asked for three of them: each string is read once. What comes
  // back is shared, so it is only ever read, never changed.
  const parsed = new Map();
  const parse = (s) => {
    s = s || '';
    let c = parsed.get(s);
    if (c !== undefined) return c;
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(s);
    c = m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : other(s);
    if (parsed.size > 2000) parsed.clear(); // a page that animates through colours
    parsed.set(s, c);
    return c;
  };
  const light = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  const sat = (c) => (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / 255;
  const mix = (x, y, t) => x.map((v, i) => Math.round(v + (y[i] - v) * t));
  const css = (c, al) => `rgba(${c[0]},${c[1]},${c[2]},${al == null ? 1 : +al.toFixed(3)})`;
  // Contrast as WCAG counts it. Links and names use the accent only where it reads on the ground; otherwise
  // the accent is pulled toward the ink until it does (a lime accent on a lime look turned X's names invisible).
  const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (x, y) => {
    const lx = lum(x), ly = lum(y);
    return (Math.max(lx, ly) + 0.05) / (Math.min(lx, ly) + 0.05);
  };
  const readable = (c, ground, need) => {
    for (let t = 0; t <= 1; t += 0.1) {
      const m = mix(c, K.pal.b, t);
      if (ratio(m, ground) >= need) return m;
    }
    return K.pal.b;
  };
  // A colour pulled toward black (or white) until it reads on a ground the other way round from the look's own.
  const toward = (c, end, ground, need) => {
    for (let t = 0; t <= 1; t += 0.1) {
      const m = mix(c, end, t);
      if (ratio(m, ground) >= need) return m;
    }
    return end;
  };
  // A part still showing a solid ground the look's ink can't be read on: a row lit white while it is picked or under
  // the pointer (Cloudflare's Ctrl+K list, its light footer bars), a ground still fading in when it was read. Clear
  // painted its white ink on that white. d: it needs dark words, l: light ones.
  // C: the element's computed style, when the caller already holds it (one getComputedStyle per element per batch).
  // An element's ground as the browser gives it. Inside one() (C given) it is asked for once per element, though
  // relook() and lit() both want it: one() forgets the last answer before each element.
  let bgEl = null;
  let bgStr = '';
  const bgOf = (el, C) => {
    if (!C) return getComputedStyle(el).backgroundColor;
    if (bgEl !== el) (bgStr = C().backgroundColor), (bgEl = el);
    return bgStr;
  };
  // The answer hangs only on the ground's colour and the look's ink: kept per colour until the look changes.
  let litInk = null;
  const litOf = new Map();
  const lit = (el, C) => {
    const P = K.pal;
    if (!P || el === document.documentElement || el === document.body) return null;
    const str = bgOf(el, C);
    if (litInk !== P.b) (litInk = P.b), litOf.clear();
    let v = litOf.get(str);
    if (v !== undefined) return v;
    const bg = parse(str);
    v = !bg || bg[3] < 0.6 || ratio(P.b, bg) >= 2.5 ? null : light(bg) > 0.5 ? 'd' : 'l';
    if (litOf.size > 2000) litOf.clear();
    litOf.set(str, v);
    return v;
  };

  // The page's own ground, as the site paints it (Kani's sheet is switched off for the moment it takes to read).
  // Is it light? Then light things become ground and dark things become ink, and the other way round for a dark page.
  const siteBase = () => {
    const sh = K.style && K.style.sheet;
    if (sh) sh.disabled = true;
    const b = parse(getComputedStyle(document.body || document.documentElement).backgroundColor);
    const h = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (sh) sh.disabled = false;
    return b && b[3] > 0.1 ? b : h && h[3] > 0.1 ? h : [255, 255, 255, 1];
  };
  const depth = (c) => (K.lp ? 1 - light(c) : light(c)); // 0: like the page ground, 1: like its ink
  // How far a background stands from the page's own ground. Near enough counts as the ground itself: X's ground is
  // not pure black, so its black side column and its grey ground came out as two tints with a hard edge between.
  const away = (c) => {
    const d = Math.abs(depth(c) - depth(K.base));
    return d < 0.13 ? 0 : d;
  };
  const q = (v, n) => Math.max(0, Math.min(n, Math.round(v * n)));
  // Clear: the colour of a dense pane (a bar the page scrolls under, and what sits in it) where the glass is g: the
  // glass pulled most of the way to the look's ground, so the pane is the look's colour and not a slab of grey, and
  // on toward the ground until the look's ink reads on it. (Until 11-30 a bar was the glass's own colour as read off
  // the screen: neutral grey whatever the look, and light grey when the read came out lighter than the glass is.)
  // k: how far toward the ground. A bar is solid now (0.97, so nothing scrolls through its words), and at the old
  // 0.6 a solid bar was a near-black slab on tinted glass (YouTube's header and chips, X's top bar and side cards,
  // 12-05). 0.34 is the very colour the old 0.55 pane came to over empty glass: the bar is the page's own glass a
  // shade deeper. Pop-outs (PANE_OVER) are a step denser again, and Kani's own menus and small sheets take the same
  // tone (dense() below), so a bar, a site's menu and Kani's menu are one material.
  const PANE_BAR = 0.34;
  const PANE_OVER = 0.5;
  const pane = (g, k) => toward(mix(g, K.pal.a, k == null ? PANE_BAR : k), K.pal.a, K.pal.b, 4.5);

  // Parts that open over the page with no ARIA role to say so (most drawers and modals a site builds itself). Until
  // 12-01 only role="dialog" and the like counted, so a fixed slide-over drawer was sorted as a pinned bar (fixed, under
  // half the window): a 0.55 pane in Clear, and the page's headlines ran straight through the drawer's words.
  // The shape of a pop-out: no bar or toast (low), no round button (narrow), no side rail (YouTube's guide, X's left
  // column), and not the whole page.
  const panel = (w, h) => w >= 200 && h > 140 && !(w >= innerWidth * 0.92 && h >= innerHeight * 0.92) && !(h >= innerHeight * 0.6 && w < Math.max(300, innerWidth * 0.2));
  // A fixed part: 'over' if it is a pop-out (a panel the site lifted above the page, or one with a drawer's shape:
  // a fifth to most of the window wide, 40% of it high), 'layer' if it is the whole page lifted above the rest (a
  // scrim, or the see-through holder a modal sits in), else null. The whole page in one fixed box that is not lifted
  // (an app) is neither, so its ground still opens up.
  const above = (el, cs) => {
    const w = el.offsetWidth, h = el.offsetHeight;
    if (!w || !h) return null; // not shown yet (display: none): asked again when it changes (rise())
    const z = parseInt(cs.zIndex, 10) || 0;
    if (w >= innerWidth * 0.92 && h >= innerHeight * 0.92) return z >= 5 ? 'layer' : null;
    if (!panel(w, h)) return null;
    return z >= 5 || (w >= 360 && w >= innerWidth * 0.2 && w <= innerWidth * 0.85 && h >= innerHeight * 0.4) ? 'over' : null;
  };
  // Inside such a layer: a box with a ground of its own is the modal or drawer itself.
  const boxed = (el, bg) => !!bg && bg[3] >= 0.5 && panel(el.offsetWidth, el.offsetHeight);
  const whole = (el) => el.offsetWidth >= innerWidth * 0.92 && el.offsetHeight >= innerHeight * 0.92;

  // What a background-image is made of. A picture (url, image-set) is the site's own and stays. A gradient with no
  // picture in it is paint: strong if any stop is a colour (a brand button), and avg is the one colour it comes to
  // when every stop is solid enough to be a ground (a card drawn as white running to grey), else null (a fade that
  // runs out to nothing, a sheen). null: no gradient in it. Each string is worked out once.
  const painted = new Map();
  const STOP = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g;
  const paint = (str) => {
    let v = painted.get(str);
    if (v !== undefined) return v;
    v = null;
    if (/gradient\(/.test(str)) {
      let k = 0, r = 0, g = 0, b = 0, a = 0, lo = 1, strong = false;
      for (const m of str.replace(/url\("[^"]*"\)/g, '').match(STOP) || []) {
        const c = parse(m);
        if (!c) continue;
        k++;
        lo = Math.min(lo, c[3]);
        a += c[3];
        r += c[0] * c[3];
        g += c[1] * c[3];
        b += c[2] * c[3];
        if (c[3] > 0.3 && sat(c) > 0.25) strong = true;
      }
      v = { img: /url\(|image-set\(/.test(str), strong, avg: k && lo >= 0.5 ? [Math.round(r / a), Math.round(g / a), Math.round(b / a), +(a / k).toFixed(2)] : null };
    }
    if (painted.size > 500) painted.clear();
    painted.set(str, v);
    return v;
  };
  // A small part in a brand's colours (a button, a badge, a progress line): the gradient is the brand, kept.
  const little = (w, h) => w > 0 && h > 0 && w <= 480 && h <= 96;
  // What ::before or ::after (p) paints behind a part, as the classes that answer it, or null. A gradient with no
  // picture in it is taken off (fades and sheens in the site's colours showed as white bars on a tinted page).
  // A big neutral ground (a card whose ground is its ::before, a sheet laid over a list) is a ground like any other:
  // it takes its kind's colour (until 12-03 it kept the site's white under the look's white ink). Small ones are
  // knobs, ticks and arrows, left alone, as are pictures and small brand gradients.
  const pseudo = (el, p, over) => {
    const ps = getComputedStyle(el, p);
    const bi = ps.backgroundImage;
    const bc = ps.backgroundColor;
    if (bi === 'none' && bc === 'rgba(0, 0, 0, 0)') return null;
    const G = bi === 'none' ? null : paint(bi);
    if (G && G.img) return null;
    const w = parseFloat(ps.width), h = parseFloat(ps.height);
    if (G && G.strong && little(w, h)) return null;
    let c = parse(bc);
    if (G && G.avg && !(c && c[3] > 0.05)) c = G.avg;
    const out = [];
    if (G) out.push(p === '::before' ? '__kfb' : '__kfa');
    if (c && c[3] > 0.05 && sat(c) <= 0.25 && w >= 120 && h >= 40) out.push((p === '::before' ? '__kb-' : '__ka-') + (over ? 'o' : 'c') + q(away(c), 10) + '-' + q(c[3], 20));
    return out.length ? out : null;
  };
  const SKIP = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'IFRAME', 'svg', 'SVG', 'image', 'path', 'SOURCE', 'SCRIPT', 'STYLE', 'META', 'LINK', 'HEAD', 'BR', 'TITLE', 'NOSCRIPT']);
  const HOVER = 'a,button,[role=button],[role=link],[role=tab],[role=menuitem]';
  const INLINE = new Set(['A', 'SPAN', 'B', 'I', 'EM', 'STRONG', 'SMALL', 'SUP', 'SUB', 'CODE', 'ABBR', 'CITE', 'LABEL', 'TIME', 'S', 'U', 'MARK', 'Q', 'KBD', 'VAR', 'BDI', 'BDO', 'FONT']);
  // What one element is, read from the site's own colours. Reads only: nothing is written while a batch is read.
  // colors: the text colour of parts above, asked once per batch (siblings share a parent); C as for lit().
  const read = (el, colors, C) => {
    // Nothing inside a text editor (ProseMirror, Lexical, Slate, a plain contenteditable): the editor owns those parts
    // and redraws any it did not change itself, so each mark was wiped by a fresh copy that got marked again, forever.
    // The Grid's journal rebuilt about 1,000 lines a second, and a new task lost its caret to the line under it
    // (Nov 25). The editor's own box is still sorted; what is inside it keeps the site's colours.
    if (el.parentElement && el.parentElement.closest('[contenteditable]:not([contenteditable="false"])')) return null;
    // A small drawn logo (an SVG file) is ink meant for the site's own ground; on a ground the other way round it
    // vanished (Wikipedia's name). The sheet turns it over when the look's ground is. Photos are never touched.
    if (el.tagName === 'IMG') return /\.svg(\?|#|$)/i.test(el.currentSrc || el.src) && el.getBoundingClientRect().height <= 120 ? { svg: true } : null;
    if (el.nodeType !== 1 || SKIP.has(el.tagName)) return null;
    // some site elements have a 'style' of their own that is not a style (YouTube's yt-attributed-string)
    if (!el.style || typeof el.style.setProperty !== 'function') return null;
    const cs = C ? C() : getComputedStyle(el);
    // each of these is asked for once: every ask makes the browser write the value out as text again
    const pos = cs.position;
    const bgi = cs.backgroundImage;
    const mask = cs.webkitMaskImage;
    const root = el === document.documentElement;
    const G = bgi === 'none' ? null : paint(bgi);
    // a small brand gradient stays as drawn, and so do the words on it (as on a picture)
    const brand = !!G && !G.img && G.strong && little(el.offsetWidth, el.offsetHeight);
    // the nearest part above it that has been sorted (an SVG or the like in between is not)
    let upEl = upOf(el);
    let up = null;
    for (let i = 0; upEl && i < 8 && !(up = K.rec.get(upEl)); i++) upEl = upOf(upEl);
    up = up || {};
    const bg = root ? null : parse(cs.backgroundColor);
    const o = {
      bg,
      bd: parse(cs.borderTopColor),
      bw: parseFloat(cs.borderTopWidth) || 0,
      link: el.tagName === 'A',
      // an icon drawn as a shape cut out of a fill (mask-image): its fill is the icon's colour, not a ground
      // A picture's shape, or a small empty part cut by a gradient (a spinner's ring). A box with parts in it that is
      // cut by a gradient is a scroll box fading at its ends: sorted as an icon (until 12-03) its ground was painted
      // in the look's ink, a light grey slab under light words (Grok on X, 1.4:1).
      mask: !!mask && mask !== 'none' && (/url\(|image-set\(/.test(mask) ? !el.firstElementChild || el.offsetWidth * el.offsetHeight <= 40000 : !el.firstElementChild && el.offsetWidth <= 64 && el.offsetHeight <= 64),
      // Bars that stay put while the page scrolls under them (and what sits inside them). A side column that sticks
      // (X's right column, short on a tall window) or the whole app in one fixed box is not a bar. A site's own frosting
      // counts too. Nor is a box that sticks inside a column that itself sticks (X's search box): nothing scrolls under
      // it, and its square ground showed as corners around the round search field.
      pinned: up.pinned || cs.backdropFilter !== 'none' || (pos === 'sticky' && el.offsetHeight <= 140 && !up.stuck && parseFloat(cs.top) <= 16) || (pos === 'fixed' && el.offsetWidth * el.offsetHeight < innerWidth * innerHeight * 0.5),
      stuck: up.stuck || pos === 'sticky' || pos === 'fixed',
      // A box laid over other parts (absolute, not the whole page): a phone's screen over a picture on a
      // landing page. Its ground is what keeps the picture behind from showing through, so it never opens up, even
      // when it is the page's own colour (reception.sh's phone showed the $100 bill through its screen, 11-25).
      // Not inside a part that sticks or is fixed: that is a side column or a bar (YouTube's side menu went solid).
      front: pos === 'absolute' && !up.stuck && el.offsetWidth >= 120 && el.offsetHeight >= 120 && el.offsetWidth < innerWidth * 0.8,
      // menus and dialogs that open over the page, by their role; drawers and modals without one are found below
      over: up.over || /^(menu|dialog|alertdialog|listbox|tooltip)$/.test(el.getAttribute('role') || '') || el.getAttribute('aria-modal') === 'true' || el.tagName === 'DIALOG',
      // Fades and sheens made of gradients in the site's colours: they showed as white bars on a tinted page. Not a
      // gradient laid over a picture (taking it off took the picture too: an avatar under a sheen), nor a brand's.
      grad: !!G && !G.img && !brand,
      // A banner drawn as a picture behind words (Fidelity's signed-in page, white fading to green, 11-26): the picture
      // keeps its colours, so the words on it keep the site's too; tinted to the look's light ink they vanished into
      // the white. A picture behind the whole page (taller than the window) is a backdrop, not a banner.
      // Do not propagate pic into a child that paints its own opaque solid ground (e.g. a video preview card's caption box).
      pic: (up.pic && !(bg && bg[3] >= 0.8)) || brand || (!root && el !== document.body && /url\(/.test(bgi) && el.offsetHeight < innerHeight * 0.9 && el.offsetWidth * el.offsetHeight > 60000),
    };
    // A ground drawn only as a gradient (white running to light grey, no colour under it): the gradient goes, and
    // the part is sorted by the colour it came to, so a card, a bar or a drawer still gets its kind's ground.
    if (o.grad && G.avg && !root && !(o.bg && o.bg[3] > 0.05)) o.bg = G.avg;
    // A fixed pop-out with no role (above()), and a box inside a lifted whole-page layer.
    o.fx = pos === 'fixed';
    const k = o.fx && !root ? above(el, cs) : null;
    o.layer = !!up.layer || k === 'layer';
    if (!o.over && (k === 'over' || (up.layer && boxed(el, o.bg)))) o.over = true;
    // the pop-out's own box (not what is in it, and not a scrim over the whole page): mark() makes its ground solid
    o.top = o.over && !up.over && !whole(el);
    // what ::before and ::after paint behind it: classes that answer them (pseudo())
    // (not looked for on words and drawings: half the time of a first pass went on asking them)
    if (!o.pic && !(el instanceof SVGElement) && !(INLINE.has(el.tagName) && cs.display === 'inline')) {
      const pb = pseudo(el, '::before', o.over), pa = pseudo(el, '::after', o.over);
      if (pb || pa) o.ps = (pb || []).concat(pa || []);
    }
    // Its text. The same colour as the part above it, as the site gave that part or as Kani has tinted it, is that
    // part's kind: whether the site wrote the colour again or it is inherited can not be told apart, and a word the
    // site wrote its colour on kept the site's colour (X's names and tabs stayed white on a light look). Any other
    // colour is its own, sorted by how strong it is; coloured words and links the site set apart from the words
    // around them take the accent.
    const col = cs.color;
    const upCol = () => {
      if (!colors) return getComputedStyle(upEl).color;
      let c = colors.get(upEl);
      if (c == null) colors.set(upEl, (c = getComputedStyle(upEl).color));
      return c;
    };
    if (!root && up.site && (col === up.site || col === upCol())) {
      o.site = up.site;
      o.ki = up.ki;
    } else {
      o.site = col;
      const fg = parse(col);
      // see-through text (YouTube's 70% white) is quiet text: judge it by how it shows on the page
      if (fg) o.ki = (sat(fg) > 0.25 || (o.link && !root && up.site) ? 'L' : 't' + q(depth(fg[3] < 1 ? mix(K.base, fg, fg[3]) : fg), 10)) + '-' + q(fg[3], 20);
    }
    if (o.bg && o.bg[3] > 0.05) o.line = el.offsetHeight > 0 && el.offsetHeight <= 6 && el.offsetWidth > 24;
    // Small saturated colour swatches, status dots, and toggle switches keep their real colour so pickers stay usable.
    if (o.bg && o.bg[3] > 0.5 && !o.mask && sat(o.bg) > 0.25 && el.offsetWidth > 0 && el.offsetWidth <= 64 && el.offsetHeight > 0 && el.offsetHeight <= 48 && !el.textContent.trim()) o.swatch = true;
    return o;
  };
  // An element that had no ground when first seen may get one later: sites switch a class (YouTube's theatre mode and
  // next video), which left those parts near-black on a tinted page. Not while the pointer is on a link or button,
  // though: that ground is its hover, and once taken it never went away again (X's side menu stayed lit after the
  // pointer left). Nor while its colour is still moving: a hover fading out, the pointer already gone.
  const relook = (el, o, C) => {
    if (o.svg || o.mask || (o.bg && o.bg[3] > 0.05) || el === document.documentElement) return false;
    const now = parse(bgOf(el, C));
    // Never stamp a permanent ground onto interactive controls or small rows while hovered (or animating out of hover):
    // otherwise hover highlights on X sidebar, search suggestions, and list rows stay stuck forever.
    // Page-level containers (body, #root, form wrappers) are excluded since :hover matches the entire ancestor chain.
    if (!now || now[3] <= 0.05) return false;
    const hoverable = el !== document.body && !o.over && !o.front && (el.matches(HOVER) || (el.offsetWidth > 0 && el.offsetWidth < innerWidth * 0.5 && el.offsetHeight > 0 && el.offsetHeight < 120));
    if (hoverable && el.matches(':hover')) return false;
    // Only block on animations that are actually animating background-color (e.g. hover fade-out), not opacity/transform entrances.
    if (el.getAnimations && el.getAnimations().some((a) => {
      try {
        const kf = a.effect && a.effect.getKeyframes && a.effect.getKeyframes();
        return Array.isArray(kf) && kf.some((f) => f && ('backgroundColor' in f || 'background' in f));
      } catch {
        return false;
      }
    })) return false;
    o.bg = now;
    o.line = el.offsetHeight > 0 && el.offsetHeight <= 6 && el.offsetWidth > 24;
    return true;
  };
  // A fixed part that was no pop-out when first sorted and is one now: a drawer or modal the site keeps in the page
  // with display: none (no size to judge then) and shows by a class. It and the sorted parts in it change kind; parts
  // in it not sorted yet take it from the part above them as they are read.
  const rise = (el, o, C, todo) => {
    const k = above(el, C());
    if (!k) return;
    if (k === 'over') (o.over = true), (o.top = true), todo.push(el);
    else o.layer = true;
    for (const x of el.querySelectorAll('*')) {
      const r = K.rec.get(x);
      if (!r || r.over || r.svg) continue;
      let u = upOf(x);
      let ur = null;
      for (let i = 0; u && i < 8 && !(ur = K.rec.get(u)); i++) u = upOf(u);
      if (!ur) continue;
      if (ur.over) r.over = true;
      else if (ur.layer) {
        r.layer = true;
        if (boxed(x, r.bg)) r.over = r.top = true;
      }
      if (r.over) todo.push(x);
    }
  };
  // The kinds. Ground: m mask icon, O the box of a menu, dialog, drawer or pop-out and o what is in it, l line, p pinned bar, f a box laid over other parts, c anything else; then how far it stands
  // from the page's ground (0 is the ground itself, 10 its ink) and how solid it is (of 20). Text: t and how strong
  // (0 like the ground, 10 the ink) or L for coloured words and links set apart; then how solid.
  // Kani's classes on a part (what its ::before and ::after take, pseudo()), taken off again
  const unclass = (scope) => {
    for (const el of scope.querySelectorAll('[class*="__k"]')) for (const c of [...el.classList]) if (/^__k(f[ab]$|[ab]-)/.test(c)) el.classList.remove(c);
  };
  const ATTRS = ['data-kg', 'data-ki', 'data-kb', 'data-kx', 'data-ksv', 'data-kl'];
  const put = (el, a, v) => {
    if (v == null) {
      if (el.hasAttribute(a)) el.removeAttribute(a);
    } else if (el.getAttribute(a) !== v) el.setAttribute(a, v);
  };
  const mark = (el, o) => {
    if (o.svg) return put(el, 'data-ksv', '');
    if (o.pic) return ATTRS.forEach((a) => put(el, a, null)); // on a picture: as the site drew it
    let kg = null;
    const ki = o.ki || null;
    // A pop-out's own box is solid even where the site made it part see-through for its frosting (a drawer at 80%
    // over a blur): Clear has no frosting, and at 80% the page's words came through it.
    if (o.bg && o.bg[3] > 0.05 && !o.swatch) kg = o.mask ? 'm' + (o.link ? 'L' : '') + '-' + q(o.bg[3], 20) : (o.over ? (o.top ? 'O' : 'o') : o.line ? 'l' : o.pinned ? 'p' : o.front ? 'f' : 'c') + q(away(o.bg), 10) + '-' + q(o.top && o.bg[3] >= 0.5 ? 1 : o.bg[3], 20);
    put(el, 'data-kg', kg);
    put(el, 'data-ki', ki);
    put(el, 'data-kb', o.bd && o.bw > 0 && o.bd[3] > 0.05 ? '' : null);
    put(el, 'data-kx', o.grad ? '' : null);
    let pk = null;
    if (o.ps) for (const c of o.ps) {
      if (!el.classList.contains(c)) el.classList.add(c);
      if (c[4] === '-') (pk || (pk = [])).push(c.slice(5));
    }
    for (const k of pk ? [kg, ki, ...pk] : [kg, ki]) if (k && !K.kinds.has(k)) (K.kinds.add(k), (K.dirty = true));
    if (kg && kg[0] === 'p') {
      K.pins.add(el);
      bar(el);
    } else if (K.pins.has(el)) {
      // was a bar and is a pop-out now (rise()): the bar's painted glass would lie over the pop-out's ground
      unbar(el);
      K.pins.delete(el);
    }
  };
  // One element, read only: sorted if new, looked at again if already sorted. Writes are gathered in todo and lits.
  const one = (el, todo, lits, colors) => {
    K.far.delete(el);
    // one odd element must not stop the rest of the page being sorted
    try {
      let cs = null;
      const C = () => cs || (cs = getComputedStyle(el));
      bgEl = null;
      const had = K.rec.get(el);
      // fresh: sorted in this batch, so the ground read here is still the site's own and its kind's colour takes its
      // place once the marks are written. Judged as lit on the site's ground, a page shell that opens up kept the
      // mark for good and every word in it took the wrong ink: YouTube's ytd-app (near-black, or white on its Light
      // theme) made a light look's words the ground's colour and a dark look's words dark on the glass (11-30).
      let fresh = false;
      if (!had) {
        const o = read(el, colors, C);
        if (o) (K.rec.set(el, o), todo.push(el), (fresh = true));
      } else {
        if (relook(el, had, C)) (todo.push(el), (fresh = true));
        // a site that wrote the part's class again took Kani's classes with it
        else if (had.ps && !had.pic && !el.classList.contains(had.ps[0])) todo.push(el);
        if (had.fx && !had.over && !had.layer) rise(el, had, C, todo);
      }
      const o = K.rec.get(el);
      if (o && !o.pic && !o.svg && !o.mask) {
        const v = fresh ? null : lit(el, C);
        if (v !== (o.kl || null)) lits.push([el, o, v]);
        // its ground is still fading (a row lighting up as it is picked): look again once it has settled
        if (el.getAnimations && el.getAnimations().length) settle(el);
      }
    } catch (e) {
      K.err = K.err || String((e && e.stack) || e) + ' @ ' + el.tagName;
    }
  };
  const write = (todo, lits) => {
    for (const el of todo) {
      try {
        mark(el, K.rec.get(el));
      } catch (e) {
        K.err = K.err || String((e && e.stack) || e) + ' @ ' + el.tagName;
      }
    }
    for (const [el, o, v] of lits) {
      o.kl = v;
      put(el, 'data-kl', v);
    }
  };
  // Reads every element under the roots first, then marks them, so the page is laid out once per batch, not once per
  // element. Each element once per batch, however many of the roots hold it. all: every part now (the first pass, a
  // rebase). Otherwise only what is on screen or within 400px of it is sorted now; the rest (a feed's next screens on
  // X, YouTube, Reddit) is sorted in small slices when the page is idle, so scrolling never waits on it.
  const NEAR = 400;
  const sweep = (roots, all) => {
    const done = new Set();
    const els = [];
    // a part with an open shadow root: what is drawn inside it comes right after it
    const add = (el) => {
      if (done.has(el)) return;
      done.add(el);
      els.push(el);
      const sr = el.shadowRoot;
      if (sr) {
        adopt(sr);
        for (const x of sr.querySelectorAll('*')) add(x);
      }
    };
    for (const root of Array.isArray(roots) ? roots : [roots]) {
      add(root);
      if (root.querySelectorAll) for (const el of root.querySelectorAll('*')) add(el);
    }
    let now = els;
    if (!all && els.length > 60) {
      const near = new Set();
      const lo = -NEAR, hi = innerHeight + NEAR;
      for (const el of els) {
        if (near.has(el)) continue;
        let r = null;
        try {
          r = el.getBoundingClientRect();
        } catch (e) {}
        // near: it and the parts above it in this batch, so a part is never read before the one it sits in
        if (!r || (r.top < hi && r.bottom > lo)) for (let p = el; p && done.has(p) && !near.has(p); p = upOf(p)) near.add(p);
      }
      if (near.size < els.length) {
        now = [];
        for (const el of els) near.has(el) ? now.push(el) : K.far.add(el);
        idle();
      }
    }
    const todo = [];
    const lits = [];
    const colors = new Map();
    for (const el of now) one(el, todo, lits, colors);
    write(todo, lits);
  };
  // The parts left for later, in page order, a slice at a time: under 6ms (3ms while the page scrolls, so a 240Hz frame
  // still has room), reads first, then writes.
  const pump = (dl, ms) => {
    if (dl) K.idling = false;
    if (K.off || !K.far.size) return;
    let budget = ms || 6;
    if (dl && !dl.didTimeout && dl.timeRemaining) budget = Math.max(1, Math.min(budget, dl.timeRemaining()));
    const end = performance.now() + budget;
    const todo = [];
    const lits = [];
    const colors = new Map();
    let n = 0;
    for (const el of K.far) {
      if (n++ && performance.now() > end) break;
      if (!el.isConnected) {
        K.far.delete(el);
        continue;
      }
      one(el, todo, lits, colors);
    }
    write(todo, lits);
    if (K.dirty) render();
    idle();
  };
  const idle = () => {
    if (K.idling || K.off || !K.far.size) return;
    K.idling = true;
    if (typeof requestIdleCallback === 'function') requestIdleCallback((dl) => pump(dl), { timeout: 150 });
    else setTimeout(() => pump({ didTimeout: true }), 16);
  };
  const settle = (el) => {
    if (K.off || K.wait.has(el)) return;
    K.wait.add(el);
    setTimeout(() => {
      K.wait.delete(el);
      if (!K.off && el.isConnected) (K.queue.add(el), later());
    }, 400);
  };

  // The sheet: every kind's colours in the look now on. Each rule carries an id it can never match, so it outweighs
  // the site's own rules, !important ones too (YouTube keeps its page black with html[dark] {...!important}).
  const X = ':not(#__kani_)';
  const rule = (k) => {
    const P = K.pal;
    const clear = P.see === 'clear';
    const bgRef = clear ? P.glass || mix(P.a, light(P.a) < 0.5 ? [48, 48, 48] : [225, 225, 225], 0.55) : P.a;
    const [head, aq] = k.split('-');
    const al = +aq / 20;
    const type = head[0];
    if (type === 't' || type === 'L') {
      let c;
      if (type === 'L') c = css(readable(P.c, bgRef, clear ? 4.5 : 3.5), al);
      else {
        // Quiet text (times, counts, 'Translated from') stays dimmer than the main text but never below 4.5:1;
        // on Clear, check against the actual glass tone so text stays crisp over blurred wallpaper.
        const t = +head.slice(1) / 10;
        const need = clear ? 5.2 : 4.5;
        c = P.e && t < 0.8 ? css(readable(P.e, bgRef, need), al) : css(readable(mix(P.a, P.b, 0.55 + 0.45 * t), bgRef, need), al);
      }
      return `[data-ki="${k}"]${X}{color:${c}!important}`;
    }
    let c;
    if (type === 'm') c = css(head[1] === 'L' ? readable(P.c, bgRef, clear ? 4.5 : 3) : mix(P.a, P.b, 0.8), al); // icons take the text colour
    else {
      // Grounds stay near the page's; the further one was from the site's own, the more ink it takes. A four or five
      // tone look gives cards and boxes their own surface tone.
      const dd = +head.slice(1) / 10;
      const ground = P.d && dd >= 0.06 ? mix(P.d, P.b, Math.min(0.2, dd * 0.25)) : mix(P.a, P.b, Math.min(0.32, dd * 0.4));
      // Planet and Clear: whatever was the page's own ground opens up, so the world or the desktop shows through.
      const open = P.see && dd < 0.06;
      // Menus, dialogs, drawers and pop-outs never open up. In Clear the box itself is the look's ground, solid: at
      // 0.84 (until 12-01) the page's headlines ghosted through a drawer's words, and at 0.96 a big headline could
      // still be made out. What is in the box is all but solid on top of it. A box laid over a picture stays the
      // lighter pane.
      // Solid, but in the glass's tone (pane(), a step denser than a bar) and not the look's bare ground: a dark
      // look's ground is near black, and every menu and dialog was a black box on tinted glass (12-05).
      if (type === 'O') c = clear ? css(pane(bgRef, PANE_OVER), al) : css(ground, al);
      else if (type === 'o') c = clear ? css(pane(bgRef, PANE_OVER), 0.96 * al) : css(ground, al);
      else if (type === 'f') c = clear ? css(P.a, (light(P.a) > 0.5 ? 0.86 : 0.84) * al) : css(ground, al);
      else if (clear && type === 'l') c = css(P.b, 0.14 * al); // a hairline or thin track is a crisp glass line
      // Clear: a bar the page scrolls under is nearly solid (0.97) in the glass-matched pane tone: without
      // backdrop-filter, 0.55 let scrolling thumbnails and tweets bleed straight through header text.
      else if (clear && type === 'p') c = css(pane(bgRef), 0.97);
      // cards and boxes: a lighter pane of the same ground, as Kani's own rails are (ui.css body.clear .gs-rail)
      else if (clear) c = open ? 'transparent' : css(P.a, (light(P.a) > 0.5 ? 0.5 : 0.42) * al);
      else c = open ? 'transparent' : css(ground, al);
    }
    // the same ground where ::before or ::after draws it (pseudo())
    const ps = type === 'c' || type === 'o' ? `,.__kb-${k}${X}::before,.__ka-${k}${X}::after` : '';
    return `[data-kg="${k}"]${X}${ps}{background-color:${c}!important}`;
  };
  const render = () => {
    const P = K.pal;
    const r = [
      `html${X}{background-color:${css(P.a, P.see === 'clear' ? 0.22 : P.see ? 0.74 : 1)}!important;color-scheme:${light(P.a) > 0.5 ? 'light' : 'dark'}!important;` +
        // the scrollbar (main.js SCROLLBAR) in the look's ink, the accent while it is held
        `--kani-sb:${css(P.b, 0.34)};--kani-sb-on:${css(P.b, 0.62)};--kani-sb-held:${css(P.c, 0.9)}}`,
      `body${X}{background-color:${css(P.a, P.see === 'clear' ? 0.22 : P.see ? 0.74 : 1)}!important;color:${css(P.b)}!important}`,
      `[data-kx]${X}{background-image:none!important}`,
      `.__kfb${X}::before,.__kfa${X}::after{background-image:none!important}`,
      // YouTube's ambient mode paints a blurred copy of the video behind the player, up under the header: on a tinted
      // page it showed as a near-black block.
      '#cinematics,#cinematics-container,ytd-watch-flexy #cinematics{display:none!important}',
      `[data-kb]${X}{border-color:${P.see === 'clear' ? css(P.b, 0.14) : css(mix(P.a, P.b, 0.22))}!important}`,
      `html${X} :where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=submit]):not([type=button]):not([type=reset]):not([type=file]):not([type=image]):not([type=hidden]),textarea,select)${X}{color:${css(P.b)}!important;caret-color:${css(P.c)}!important;background-color:${P.see === 'clear' ? css(mix(P.a, P.b, 0.08), 0.72) : css(mix(P.a, P.b, 0.08))}!important;border-color:${css(mix(P.a, P.b, 0.24))}!important}`,
    ];
    // Clear: no frosting anywhere on the page. Over a see-through page Chromium draws a site's frosting black (X's top
    // bar), and draws no blur at all for ours.
    if (P.see === 'clear') {
      r.push(`*${X},*${X}::before,*${X}::after{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}`);
      // Shadow DOM components (e.g. Reddit shreddit-comment threadlines) inherit CSS variables from html;
      // clearing neutral page-ground tokens prevents opaque dark cutouts over Clear glass.
      r.push(`html${X}{--color-neutral-background:transparent!important;--color-neutral-background-weak:transparent!important;--color-neutral-background-strong:transparent!important}`);
    }
    if (K.lp ? light(P.a) < 0.4 : light(P.a) > 0.6) r.push(`img[data-ksv]${X}{filter:invert(1) hue-rotate(180deg)!important}`);
    for (const k of K.kinds) r.push(rule(k));
    // Words on a ground the look's ink can't be read on (lit() above) take ink checked against that ground, not the
    // glass. After the kinds and weightier than them, so they win.
    const dk = toward(light(P.a) < 0.5 ? P.a : [40, 40, 44], [0, 0, 0], [222, 222, 222], 7);
    const lt = toward(light(P.a) > 0.5 ? P.a : [235, 235, 235], [255, 255, 255], [60, 60, 60], 7);
    for (const [v, ink, g, end] of [['d', dk, [245, 245, 245], [0, 0, 0]], ['l', lt, [28, 28, 28], [255, 255, 255]]]) {
      r.push(`[data-kl="${v}"]${X},[data-kl="${v}"]${X} [data-ki]${X}{color:${css(ink)}!important}`);
      r.push(`[data-kl="${v}"]${X} [data-ki^="L"]${X},[data-kl="${v}"][data-ki^="L"]${X}{color:${css(toward(P.c, end, g, 4.5))}!important}`);
      // Tinted form fields always paint their own P.a/P.b background above, so keep their text in P.b even inside a data-kl container.
      r.push(`[data-kl="${v}"]${X} :where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=submit]):not([type=button]):not([type=reset]):not([type=file]):not([type=image]):not([type=hidden]),textarea,select)${X}{color:${css(P.b)}!important}`);
    }
    K.css = r.join('\n');
    K.style.textContent = K.css;
    if (K.roots.size) shade();
    K.dirty = false;
  };

  // Clear's bars: the look's ground over the colours the glass has right where a bar sits (pane()), read from the map
  // of the glass main.js hands over (K.glass), at a few points along the bar, so it follows the page around it while
  // hiding what scrolls under. The map is dropped the moment the look changes and the bar shows the sheet's plain colour until a map of
  // the new look comes. (A picture of the map held to the window was tried first, 11-25: a white or black strip.)
  const BAR = ['background-color', 'background-image'];
  const bar = (el) => {
    const G = K.glass;
    const o = K.rec.get(el);
    if (!G || !o || K.pal.see !== 'clear') return;
    const b = el.getBoundingClientRect();
    if (!(b.width > 0 && b.height > 0)) return;
    const at = (x, y) => {
      const u = Math.max(0, Math.min(G.w - 1, ((x - G.pos[0]) / G.size[0]) * G.w - 0.5));
      const v = Math.max(0, Math.min(G.h - 1, ((y - G.pos[1]) / G.size[1]) * G.h - 0.5));
      const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(G.w - 1, x0 + 1), y1 = Math.min(G.h - 1, y0 + 1);
      const px = (i, j, c) => G.px[(j * G.w + i) * 3 + c];
      return [0, 1, 2].map((c) => Math.round((px(x0, y0, c) * (x1 - u) + px(x1, y0, c) * (u - x0)) * (y1 - v) + (px(x0, y1, c) * (x1 - u) + px(x1, y1, c) * (u - x0)) * (v - y0) || px(x0, y0, c)));
    };
    const wide = b.width >= b.height;
    const n = Math.max(1, Math.min(8, Math.ceil((wide ? b.width : b.height) / 150)));
    const stops = [];
    for (let i = 0; i <= n; i++) stops.push(css(pane(wide ? at(b.left + (b.width * i) / n, b.top + b.height / 2) : at(b.left + b.width / 2, b.top + (b.height * i) / n)), 0.97));
    if (!o.own) o.own = BAR.map((k) => [k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)]);
    el.style.setProperty('background-color', 'transparent', 'important');
    el.style.setProperty('background-image', 'linear-gradient(' + (wide ? 'to right' : 'to bottom') + ', ' + stops.join(', ') + ')', 'important');
    o.gl = true;
  };
  const unbar = (el) => {
    const o = K.rec.get(el);
    if (!o || !o.gl) return;
    for (const [k, v, pr] of o.own) v ? el.style.setProperty(k, v, pr) : el.style.removeProperty(k);
    o.gl = false;
  };
  K.drop = () => {
    K.glass = null;
    for (const el of K.pins) unbar(el);
  };
  K.paintGlass = (g) => {
    K.glass = g;
    for (const el of [...K.pins]) el.isConnected ? bar(el) : (unbar(el), K.pins.delete(el));
  };

  // The page or its body changed its style or class. If the site switched its own light or dark (its page ground went
  // from light to dark or back), everything is sorted again from the site's own colours, read with Kani's sheet off.
  const rebase = () => {
    if (K.off) return;
    // Read body's real site ground with Kani's sheet disabled so we never stamp Kani's own P.a onto document.body.
    const rb = document.body && K.rec.get(document.body);
    if (rb && !(rb.bg && rb.bg[3] > 0.05)) {
      const sh = K.style && K.style.sheet;
      if (sh) sh.disabled = true;
      try {
        if (relook(document.body, rb)) mark(document.body, rb);
      } finally {
        if (sh) sh.disabled = false;
      }
    }
    const nb = siteBase();
    if (Math.abs(light(nb) - light(K.base)) < 0.25) return;
    K.base = nb;
    K.lp = light(nb) > 0.5;
    K.drop();
    if (K.style && K.style.sheet) K.style.sheet.disabled = true;
    if (K.shade) K.shade.disabled = true;
    try {
      for (const scope of [document, ...K.roots]) for (const el of scope.querySelectorAll('[data-kg],[data-ki],[data-kb],[data-kx],[data-ksv],[data-kl]')) for (const a of ATTRS) el.removeAttribute(a);
      for (const scope of [document, ...K.roots]) unclass(scope);
      K.rec = new WeakMap();
      K.pins.clear();
      K.kinds.clear();
      K.far.clear();
      sweep(document.documentElement, true);
      render(); // a new sheet, on again
    } finally {
      if (K.style && K.style.sheet) K.style.sheet.disabled = false;
      if (K.shade) K.shade.disabled = false;
    }
  };

  const watch = () => {
    if (K.obs || K.off) return;
    // New parts of the page (feeds, menus, comments) are sorted as they arrive, a batch a frame.
    K.obs = new MutationObserver((list) => {
      if (K.off) return;
      for (const m of list) {
        if (m.type === 'attributes') K.queue.add(m.target);
        else for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          // Late CSS-in-JS <style> or <link rel=stylesheet> injection (React/Emotion/Ashby) can paint containers white after first sweep.
          if ((n.tagName === 'STYLE' && n.id !== '__kani_tint') || (n.tagName === 'LINK' && /stylesheet/i.test(n.rel || ''))) {
            if (document.body) K.queue.add(document.body);
            if (n.tagName === 'LINK') n.addEventListener('load', () => { if (!K.off && document.body) { K.queue.add(document.body); later(); } }, { once: true });
          } else K.queue.add(n);
        }
      }
      later();
    });
    K.obs.observe(document.documentElement, OBS);
    for (const root of K.roots) K.obs.observe(root, OBS);
    // A row lit only by :hover changes nothing the observer hears: the part under the pointer and a few above it are
    // looked at again for a ground the ink can't be read on (lit()). Inside a shadow root the event names only the
    // root's own part; its path says which part it really was.
    const onOver = (e) => {
      if (K.off) return;
      for (let el = (e.composedPath && e.composedPath()[0]) || e.target, i = 0; el && el.nodeType === 1 && i < 4; el = upOf(el), i++) K.litq.add(el);
      later();
    };
    const onScroll = () => {
      if (K.kick || K.off || !K.far.size) return;
      K.kick = true;
      setTimeout(() => ((K.kick = false), !K.off && pump(null, 3)), 0);
    };
    document.addEventListener('mouseover', onOver, { capture: true, passive: true });
    addEventListener('scroll', onScroll, { capture: true, passive: true });
    K.unwatch = () => {
      document.removeEventListener('mouseover', onOver, { capture: true });
      removeEventListener('scroll', onScroll, { capture: true });
    };
    // The page and its body: a change to their style or class may be the site switching its own light or dark.
    K.top = new MutationObserver(() => {
      if (K.off) return;
      K.recheck = true;
      later();
    });
    K.top.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme', 'dark'] });
    if (document.body) K.top.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
  };
  let lastRebase = 0;
  const later = () => {
    if (K.off || K.busy) return;
    K.busy = true;
    K.raf = requestAnimationFrame(() => {
      K.busy = false;
      K.raf = 0;
      if (K.off) return;
      // a site that rebuilds its head took the sheet with it
      if (!K.style.isConnected) (document.head || document.documentElement).append(K.style);
      for (const root of K.roots) root.host.isConnected ? wear(root) : K.roots.delete(root);
      const qd = [];
      // Cap per-frame mutation sweep so heavy SPAs (SoundCloud, X) never lock the main thread. What is over the cap
      // waits for the next frame: until 12-05 it was dropped, and a feed that arrived in one big batch (X's timeline,
      // YouTube's grid on a restored tab) kept parts that were never sorted, in the site's own colours on the glass.
      // Draining in place avoids rebuilding the entire backlog on every frame.
      let scanned = 0;
      for (const n of K.queue) {
        K.queue.delete(n);
        if (n.isConnected) qd.push(n);
        if (++scanned >= 160 || qd.length >= 80) break;
      }
      if (K.queue.size) later();
      if (qd.length) sweep(qd);
      // just these parts, not all under them (the pointer's way across the page)
      const lq = [];
      let checked = 0;
      for (const el of K.litq) {
        K.litq.delete(el);
        const o = K.rec.get(el);
        if (el.isConnected && o && !o.pic && !o.svg && !o.mask) lq.push([el, o]);
        if (++checked >= 100) break;
      }
      if (K.litq.size) later();
      const lv = lq.map(([el]) => lit(el));
      lq.forEach(([el, o], i) => o.kl !== lv[i] && ((o.kl = lv[i]), put(el, 'data-kl', lv[i])));
      if (K.recheck && performance.now() - lastRebase > 1000) (K.recheck = false), (lastRebase = performance.now()), rebase();
      else K.recheck = false;
      if (K.dirty) render();
    });
  };

  K.set = (p) => {
    if (K.off) return false;
    // Ignore out-of-order stale theme updates from rapid rolls.
    if (p.seq && K.seq && p.seq < K.seq) return true;
    if (p.seq) K.seq = p.seq;
    // The page may show (tab-preload.js held it back, its own ground taken away, until it was tinted). Said first:
    // the site's ground must be back before it is read, or a dark site (X) was read as having none and taken for a
    // light one, and its black came back untinted. Nothing is drawn before this run ends, so it still shows tinted.
    // Taking the tint off leaves it on.
    if (!document.documentElement.hasAttribute('data-kin')) document.documentElement.setAttribute('data-kin', '');
    const sig = JSON.stringify([p.a, p.b, p.c, p.d, p.e, p.see, p.glass || null]);
    const prevA = K.pal && K.pal.a;
    const relit = K.sig && K.sig !== sig;
    const flipped = !!(prevA && (light(prevA) > 0.5) !== (light(p.a) > 0.5));
    if (relit) K.drop(); // the glass was read under the last look
    K.pal = p;
    K.sig = sig;
    if (!K.style) {
      K.style = document.createElement('style');
      K.style.id = '__kani_tint';
    }
    if (!K.style.isConnected) (document.head || document.documentElement).append(K.style);
    if (!K.shade && typeof CSSStyleSheet === 'function') {
      try {
        K.shade = new CSSStyleSheet();
      } catch (e) {}
    }
    if (!K.base) {
      K.base = siteBase();
      K.lp = light(K.base) > 0.5;
    }
    if (!K.swept) {
      K.swept = true;
      // Large restored feeds get the same viewport-first treatment as live updates.
      sweep(document.documentElement, document.getElementsByTagName('*').length < 600);
    }
    render();
    watch();
    // parts marked as lit were judged against the last look's ink: looked at again under this one
    if (relit) {
      for (const s of [document, ...K.roots]) {
        for (const el of s.querySelectorAll('[data-kl]')) K.litq.add(el);
        if (flipped) {
          for (const el of s.querySelectorAll('div,section,main,article,header,aside,form')) {
            if (K.rec.has(el)) K.litq.add(el);
          }
        }
      }
      if (K.litq.size) later();
    }
    return true;
  };
  return K.set(pal);
}

// Runs inside the page: finds the article and shows only it, in Kani's type and colours.
function reader(pal) {
  if (document.getElementById('__kani_reader')) return true;
  const css = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
  const score = (el) => [...el.querySelectorAll('p')].reduce((n, p) => n + (p.innerText || '').trim().length, 0);
  const cands = [...document.querySelectorAll('article, main, [role=main], #content, .post, .entry, .article, #mw-content-text, div, section')];
  let best = null;
  let top = 0;
  for (const el of cands) {
    const s = score(el);
    // prefer the smallest element that still holds most of the text
    if (s > top * 1.15 || (s >= top * 0.85 && best && best.contains(el))) {
      best = el;
      top = Math.max(top, s);
    }
  }
  if (!best || top < 400) return false;
  const keep = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'UL', 'OL', 'PRE', 'FIGURE', 'IMG', 'TABLE']);
  const out = document.createElement('div');
  out.id = '__kani_reader';
  const title = document.createElement('h1');
  title.textContent = (document.querySelector('h1') || {}).innerText || document.title;
  out.append(title);
  const walk = (el) => {
    for (const c of el.children) {
      if (/^(nav|aside|footer|header|form|button|script|style)$/i.test(c.tagName) || /nav|footer|sidebar|comment|share|related|promo|advert|cookie|banner|infobox|navbox|toc|reference/i.test(c.className + ' ' + c.id)) continue;
      if (keep.has(c.tagName)) {
        if (c.tagName === 'H1' && c.innerText === title.textContent) continue;
        const k = c.cloneNode(true);
        for (const bad of k.querySelectorAll('script, style, button, sup.reference, .mw-editsection')) bad.remove();
        out.append(k);
      } else walk(c);
    }
  };
  walk(best);
  const st = document.createElement('style');
  st.id = '__kani_reader_css';
  st.textContent = `
    html, body { background: ${css(pal.a)} !important; margin: 0 !important; }
    body > *:not(#__kani_reader) { display: none !important; }
    #__kani_reader { max-width: 680px; margin: 0 auto; padding: 56px 24px 120px; color: ${css(pal.b)}; font: 18px/1.7 Bahnschrift, 'Segoe UI', sans-serif; }
    #__kani_reader *:not(img) { background: transparent !important; border-color: rgba(127,127,127,.3) !important; float: none !important; width: auto !important; }
    #__kani_reader a, #__kani_reader a * { color: ${css(pal.c)} !important; }
    #__kani_reader h1 { font-size: 44px; line-height: 1.05; font-weight: 700; font-stretch: 75%; color: ${css(pal.c)}; margin: 0 0 32px; }
    #__kani_reader h2, #__kani_reader h3 { font-stretch: 75%; color: ${css(pal.c)}; margin: 1.6em 0 .4em; line-height: 1.15; }
    #__kani_reader p, #__kani_reader li { color: ${css(pal.b)}; opacity: .92; }
    #__kani_reader a { color: ${css(pal.c)}; text-underline-offset: 3px; }
    #__kani_reader img { max-width: 100%; height: auto; border-radius: 8px; }
    #__kani_reader figure { margin: 24px 0; }
    #__kani_reader figcaption { font-size: 14px; opacity: .6; }
    #__kani_reader blockquote { border-left: 3px solid ${css(pal.c)}; margin: 1em 0; padding-left: 18px; }
    #__kani_reader pre { white-space: pre-wrap; background: rgba(255,255,255,.06); padding: 12px; border-radius: 8px; }
    #__kani_reader table { border-collapse: collapse; font-size: 15px; }
    #__kani_reader td, #__kani_reader th { border: 1px solid rgba(127,127,127,.3); padding: 4px 8px; }
  `;
  document.head.append(st);
  document.body.append(out);
  window.scrollTo(0, 0);
  return true;
}

const hex = (h) => {
  const s = String(h || '').replace('#', '');
  const v = s.length === 3 ? s.split('').map((x) => x + x).join('') : s;
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) || 0);
};
// see: the page's ground lets the world behind it through (Planet).
// Four and five tone looks: d is the surface (cards, boxes, bars), e the quiet ink (times, counts, names).
const palette = (p, swap, see) => ({ a: hex(swap ? p.b : p.a), b: hex(swap ? p.a : p.b), c: hex(p.c && !swap ? p.c : swap ? p.a : p.b), d: p.d && !swap ? hex(p.d) : null, e: p.e && !swap ? hex(p.e) : null, see: see === true ? 'planet' : see || false });

// Runs inside the page: takes Tint or Reader off again, leaving the page as the site made it.
function undo() {
  const K = window.__kaniTint;
  const scopes = [document, ...((K && K.roots) || [])];
  if (K) {
    K.off = true;
    if (K.raf) cancelAnimationFrame(K.raf);
    if (K.unwatch) K.unwatch();
    if (K.obs) K.obs.disconnect();
    if (K.top) K.top.disconnect();
    if (K.drop) K.drop();
    if (K.unhook) K.unhook();
    if (K.far) K.far.clear();
    if (K.queue) K.queue.clear();
    if (K.litq) K.litq.clear();
    if (K.wait) K.wait.clear();
    if (K.pins) K.pins.clear();
  }
  for (const s of scopes) {
    for (const el of s.querySelectorAll('[class*="__k"]')) for (const c of [...el.classList]) if (/^__k(f[ab]$|[ab]-)/.test(c)) el.classList.remove(c);
    for (const el of s.querySelectorAll('[data-kg],[data-ki],[data-kb],[data-kx],[data-ksv],[data-kl]')) for (const a of ['data-kg', 'data-ki', 'data-kb', 'data-kx', 'data-ksv', 'data-kl']) el.removeAttribute(a);
    if (s !== document && K && K.shade) {
      try {
        s.adoptedStyleSheets = s.adoptedStyleSheets.filter((x) => x !== K.shade);
      } catch (e) {}
    }
  }
  for (const id of ['__kani_reader', '__kani_reader_css', '__kani_tint', '__kani_tint_pre']) {
    const el = document.getElementById(id);
    if (el) el.remove();
  }
  for (const el of document.querySelectorAll('style[id^="__kani_tint"]')) el.remove();
  try {
    document.documentElement.style.removeProperty('--kani-sb');
    document.documentElement.style.removeProperty('--kani-sb-on');
    document.documentElement.style.removeProperty('--kani-sb-held');
  } catch {}
  if (K && K.roots) K.roots.clear();
  delete window.__kaniTint;
  return true;
}
// A frame inside the page that a look can go onto: a web page of its own. Not the empty ones a page writes itself
// (about:blank, srcdoc): those are mostly unseen helpers, dozens on some pages, and each would carry the whole tint.
const inner = (f) => {
  try {
    return !!f && !(f.isDestroyed && f.isDestroyed()) && /^https?:/.test(f.url || '');
  } catch {
    return false;
  }
};
const within = (wc) => {
  try {
    return ((wc.mainFrame && wc.mainFrame.framesInSubtree) || []).filter((f) => f !== wc.mainFrame && inner(f));
  } catch {
    return [];
  }
};
const clear = (wc) => {
  if (!wc || wc.isDestroyed() || !/^https?:/.test(wc.getURL())) return Promise.resolve(false);
  const code = `(${undo.toString()})()`;
  for (const f of within(wc)) f.executeJavaScript(code, true).catch(() => {});
  return wc.executeJavaScript(code, true).catch(() => false);
};

// Puts a site's look on a page once it has loaded. look: 'tint' or 'reader'.
function apply(wc, look, pal) {
  if (!wc || wc.isDestroyed() || !/^https?:/.test(wc.getURL())) return Promise.resolve(false);
  const fn = look === 'reader' ? reader : look === 'tint' ? tint : null;
  if (!fn) return Promise.resolve(false);
  const code = `(${fn.toString()})(${JSON.stringify(pal)})`;
  if (look === 'tint') for (const f of within(wc)) f.executeJavaScript(code, true).catch(() => {});
  return wc.executeJavaScript(code, true).catch(() => false);
}
// Tint on one frame inside a tinted page, when that frame has loaded: apply() reaches only the frames there at the
// moment it runs, so one the page made or filled later (a chat pane, an embed) kept the site's colours until the
// next look switch.
function frame(wc, f, pal) {
  if (!wc || wc.isDestroyed() || !/^https?:/.test(wc.getURL()) || !inner(f) || f === wc.mainFrame) return Promise.resolve(false);
  return f.executeJavaScript(`(${tint.toString()})(${JSON.stringify(pal)})`, true).catch(() => false);
}

// Runs inside the page: keeps the map of the glass (main.js readGlassNow) and paints the bars from it again.
// g: { w, h, px: red, green, blue per cell, size and pos: where the map lies on this page, in its own points }.
function glassVars(g) {
  const K = window.__kaniTint;
  if (!K || !K.paintGlass) return false;
  K.paintGlass(g);
  return true;
}
const ok = (wc) => wc && !wc.isDestroyed() && /^https?:/.test(wc.getURL());
const glass = (wc, g) => (ok(wc) ? wc.executeJavaScript(`(${glassVars.toString()})(${JSON.stringify(g)})`, true).catch(() => false) : Promise.resolve(false));
// Runs inside the page: where its bars are now, as [left, top, width, height].
function barRects() {
  const K = window.__kaniTint;
  const out = [];
  for (const el of (K && K.pins) || []) {
    if (!el.isConnected) {
      K.pins.delete(el);
      continue;
    }
    const b = el.getBoundingClientRect();
    if (b.width > 0 && b.height > 0 && out.length < 300) out.push([b.left, b.top, b.width, b.height]);
  }
  return out;
}
const bars = (wc) => (ok(wc) ? wc.executeJavaScript(`(${barRects.toString()})()`, true).catch(() => []) : Promise.resolve([]));

// The colour tint gives the page itself (render() above: html), for a page's first paint before the tint is on
// (tab-preload.js): the look's ground, thin where the world or the desktop shows through it.
const ground = (pal) => `rgba(${pal.a[0]},${pal.a[1]},${pal.a[2]},${pal.see === 'clear' ? 0.22 : pal.see ? 0.74 : 1})`;

// Clear: the tone of a dense pane (a menu, a small sheet) as '#rrggbb', for Kani's own UI: the same sum tint() does
// for a site's pop-outs (pane() with PANE_OVER above; keep the two alike). The glass as read off the screen, pulled
// halfway to the look's ground and on toward it until the look's ink reads at 4.5:1. null when the glass is not known.
const dense = (pal) => {
  if (!pal || !pal.glass || !pal.a || !pal.b) return null;
  const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (x, y) => (Math.max(lum(x), lum(y)) + 0.05) / (Math.min(lum(x), lum(y)) + 0.05);
  const mix = (x, y, t) => x.map((v, i) => Math.round(v + (y[i] - v) * t));
  let c = pal.a;
  for (let t = 0.5; t <= 1.001; t += 0.05) {
    c = mix(pal.glass, pal.a, Math.min(1, t));
    if (ratio(c, pal.b) >= 4.5) break;
  }
  return '#' + c.map((n) => n.toString(16).padStart(2, '0')).join('');
};

// Tint as a script a tab's preload can start itself, in the page's first frame (tab-preload.js), so a tinted page
// shows when the site's first words would, not once the site's scripts have run and Kani has been told.
let src = null;
const source = () => src || (src = tint.toString());

module.exports = { apply, frame, clear, palette, glass, bars, source, ground, dense };
