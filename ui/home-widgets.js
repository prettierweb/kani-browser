// Home's date line and its weather chip. The date's language comes from Intl, so the weekday and month names are
// right in every language; the shape picks the order. The weather is fetched by main (weather), which asks
// Open-Meteo, a service with no key, and takes the place from Settings or this machine's address. Loaded before
// home-bento.js so both it and ui.js can use it; plain enough to be required by the invariant test.
(function (root) {
  // The languages the date can be written in. '' follows the system. The labels are each language's own name.
  const LANGS = [
    ['', 'Automatic'],
    ['en-GB', 'English'],
    ['hu-HU', 'Magyar'],
    ['de-DE', 'Deutsch'],
    ['fr-FR', 'Français'],
    ['es-ES', 'Español'],
    ['it-IT', 'Italiano'],
    ['pt-PT', 'Português'],
    ['nl-NL', 'Nederlands'],
    ['pl-PL', 'Polski'],
    ['cs-CZ', 'Čeština'],
    ['ro-RO', 'Română'],
    ['sv-SE', 'Svenska'],
    ['da-DK', 'Dansk'],
    ['fi-FI', 'Suomi'],
    ['nb-NO', 'Norsk'],
    ['ru-RU', 'Русский'],
    ['uk-UA', 'Українська'],
    ['tr-TR', 'Türkçe'],
    ['el-GR', 'Ελληνικά'],
    ['ja-JP', '日本語'],
    ['zh-CN', '中文'],
    ['ko-KR', '한국어'],
    ['ar-EG', 'العربية'],
  ];
  // The shapes, in the words of the picker. The panel shows the real one beside it.
  const FORMATS = [
    ['wd', 'Weekday, 6 December'],
    ['wdFull', 'Weekday, 6 December 2026'],
    ['dmy', '06/12/2026'],
    ['dmyDot', '06.12.2026'],
    ['mdy', '12/06/2026'],
    ['ymd', '2026.12.06'],
    ['iso', '2026-12-06'],
  ];
  // Wild's time of day, in the languages above (0-3h, 4-7h, 8-11h, 12-15h, 16-19h, 20-23h).
  const PART = {
    en: ['night', 'night', 'morning', 'afternoon', 'evening', 'night'],
    hu: ['éjjel', 'éjjel', 'reggel', 'délután', 'este', 'éjjel'],
    de: ['nachts', 'nachts', 'morgens', 'nachmittags', 'abends', 'nachts'],
    fr: ['nuit', 'nuit', 'matin', 'après-midi', 'soir', 'nuit'],
    es: ['noche', 'noche', 'mañana', 'tarde', 'noche', 'noche'],
    it: ['notte', 'notte', 'mattina', 'pomeriggio', 'sera', 'notte'],
    pt: ['noite', 'noite', 'manhã', 'tarde', 'noite', 'noite'],
    nl: ['nacht', 'nacht', 'ochtend', 'middag', 'avond', 'nacht'],
    pl: ['noc', 'noc', 'rano', 'popołudnie', 'wieczór', 'noc'],
    cs: ['noc', 'noc', 'ráno', 'odpoledne', 'večer', 'noc'],
    ro: ['noapte', 'noapte', 'dimineață', 'după-amiază', 'seară', 'noapte'],
    sv: ['natt', 'natt', 'morgon', 'eftermiddag', 'kväll', 'natt'],
    da: ['nat', 'nat', 'morgen', 'eftermiddag', 'aften', 'nat'],
    fi: ['yö', 'yö', 'aamu', 'iltapäivä', 'ilta', 'yö'],
    nb: ['natt', 'natt', 'morgen', 'ettermiddag', 'kveld', 'natt'],
    ru: ['ночь', 'ночь', 'утро', 'день', 'вечер', 'ночь'],
    uk: ['ніч', 'ніч', 'ранок', 'день', 'вечір', 'ніч'],
    tr: ['gece', 'gece', 'sabah', 'öğleden sonra', 'akşam', 'gece'],
    el: ['νύχτα', 'νύχτα', 'πρωί', 'απόγευμα', 'βράδυ', 'νύχτα'],
    ja: ['夜', '夜', '朝', '午後', '夕方', '夜'],
    zh: ['深夜', '深夜', '上午', '下午', '傍晚', '深夜'],
    ko: ['밤', '밤', '아침', '오후', '저녁', '밤'],
    ar: ['ليل', 'ليل', 'صباح', 'بعد الظهر', 'مساء', 'ليل'],
  };
  const pad = (n) => String(n).padStart(2, '0');
  const locale = (lang) => {
    if (lang) return lang;
    const nav = root.navigator || {};
    return (nav.languages && nav.languages[0]) || nav.language || 'en-GB';
  };
  const withLocale = (lc, now, opts, fallback) => {
    try {
      return new Intl.DateTimeFormat(lc, opts).format(now);
    } catch {
      return new Intl.DateTimeFormat(fallback || 'en-GB', opts).format(now);
    }
  };
  // The title: the weekday and month in the chosen language, in the chosen order. Numeric shapes stay numeric.
  const title = (now, lang, shape) => {
    const d = now || new Date();
    const lc = locale(lang);
    if (shape === 'dmy') return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    if (shape === 'dmyDot') return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
    if (shape === 'mdy') return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
    if (shape === 'ymd') return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
    if (shape === 'iso') return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return withLocale(lc, d, shape === 'wdFull' ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' });
  };
  // Wild's two-line title: the weekday and the time of day, above the day and month, each in the chosen language.
  const parts = (now, lang) => {
    const d = now || new Date();
    const lc = locale(lang);
    const words = PART[String(lc).slice(0, 2).toLowerCase()] || PART.en;
    return {
      weekday: withLocale(lc, d, { weekday: 'long' }),
      dayMonth: withLocale(lc, d, { day: 'numeric', month: 'long' }),
      part: words[Math.min(5, Math.floor(d.getHours() / 4))],
      locale: lc,
    };
  };
  // WMO codes (Open-Meteo) to an icon and a word. A clear sky and a partly cloudy one have a night picture too.
  const WMO = {
    0: ['clear', 'Clear sky'],
    1: ['mostly', 'Mostly clear'],
    2: ['partly', 'Partly cloudy'],
    3: ['cloud', 'Overcast'],
    45: ['fog', 'Fog'],
    48: ['fog', 'Freezing fog'],
    51: ['drizzle', 'Light drizzle'],
    53: ['drizzle', 'Drizzle'],
    55: ['drizzle', 'Heavy drizzle'],
    56: ['sleet', 'Freezing drizzle'],
    57: ['sleet', 'Freezing drizzle'],
    61: ['rain', 'Light rain'],
    63: ['rain', 'Rain'],
    65: ['rain', 'Heavy rain'],
    66: ['sleet', 'Freezing rain'],
    67: ['sleet', 'Freezing rain'],
    71: ['snow', 'Light snow'],
    73: ['snow', 'Snow'],
    75: ['snow', 'Heavy snow'],
    77: ['snow', 'Snow grains'],
    80: ['rain', 'Light showers'],
    81: ['rain', 'Showers'],
    82: ['rain', 'Heavy showers'],
    85: ['snow', 'Snow showers'],
    86: ['snow', 'Heavy snow showers'],
    95: ['thunder', 'Thunderstorm'],
    96: ['thunder', 'Thunderstorm and hail'],
    99: ['thunder', 'Thunderstorm and hail'],
  };
  // 16px line icons, the same weight as the toolbar's.
  const SHAPE = {
    clear: '<circle cx="8" cy="8" r="3"/><path d="M8 1.6v1.4M8 13v1.4M1.6 8h1.4M13 8h1.4M3.5 3.5l1 1M11.5 11.5l1 1M3.5 12.5l1-1M11.5 4.5l1-1"/>',
    moon: '<path d="M13.2 9.8A5.6 5.6 0 0 1 6.2 2.8a5.6 5.6 0 1 0 7 7z"/>',
    cloud: '<path d="M4.7 12.4h6.8a2.5 2.5 0 0 0 .2-5 3.5 3.5 0 0 0-6.7-.6 2.8 2.8 0 0 0-.3 5.6z"/>',
    partly: '<circle cx="5.1" cy="5.1" r="2"/><path d="M5.1 1.8v.8M1.8 5.1h.8M2.8 2.8l.6.6"/><path d="M7.3 12.4h5a2.3 2.3 0 0 0 .2-4.6 3.2 3.2 0 0 0-6.1-.5 2.6 2.6 0 0 0 .9 5.1z"/>',
    partlyNight: '<path d="M8.6 4.9a2.7 2.7 0 0 1-3.4-3.3 3 3 0 1 0 3.4 3.3z"/><path d="M7.6 12.4h5a2.3 2.3 0 0 0 .2-4.6 3.2 3.2 0 0 0-6.1-.5 2.6 2.6 0 0 0 .9 5.1z"/>',
    fog: '<path d="M4.7 10.2h6.8a2.3 2.3 0 0 0 .2-4.6 3.3 3.3 0 0 0-6.3-.5 2.6 2.6 0 0 0-.7 5.1z"/><path d="M4.4 12.4h7.2M6.1 14.1h4.8"/>',
    drizzle: '<path d="M4.7 10.2h6.8a2.3 2.3 0 0 0 .2-4.6 3.3 3.3 0 0 0-6.3-.5 2.6 2.6 0 0 0-.7 5.1z"/><path d="M6.2 12.2v1.2M9.5 12.2v1.2"/>',
    rain: '<path d="M4.7 9.8h6.8a2.3 2.3 0 0 0 .2-4.6 3.3 3.3 0 0 0-6.3-.5 2.6 2.6 0 0 0-.7 5.1z"/><path d="M5.9 11.6l-.6 2.1M8.3 11.6l-.6 2.1M10.7 11.6l-.6 2.1"/>',
    sleet: '<path d="M4.7 9.8h6.8a2.3 2.3 0 0 0 .2-4.6 3.3 3.3 0 0 0-6.3-.5 2.6 2.6 0 0 0-.7 5.1z"/><path d="M5.6 12l-.5 2M9 12v1.4M8.3 12.5l1.4.8M9.7 12.5l-1.4.8"/>',
    snow: '<path d="M4.7 9.8h6.8a2.3 2.3 0 0 0 .2-4.6 3.3 3.3 0 0 0-6.3-.5 2.6 2.6 0 0 0-.7 5.1z"/><path d="M5.8 12.1v2M4.7 12.6l2.2 1M6.9 12.6l-2.2 1M10.2 12.1v2M9.1 12.6l2.2 1M11.3 12.6l-2.2 1"/>',
    thunder: '<path d="M4.7 9.5h6.8a2.3 2.3 0 0 0 .2-4.6 3.3 3.3 0 0 0-6.3-.5A2.6 2.6 0 0 0 4.7 9.5z"/><path d="M8.9 10.4 7 13.1h1.9L8 15.9"/>',
  };
  const svg = (inner) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = inner;
    return s;
  };
  const wxShape = (code, day) => {
    const w = WMO[code] || WMO[3];
    if (!day && w[0] === 'clear') return 'moon';
    if (!day && w[0] === 'partly') return 'partlyNight';
    return w[0];
  };
  const icon = (code, day) => svg(SHAPE[wxShape(code, day)] || SHAPE.cloud);
  const text = (code) => (WMO[code] || WMO[3])[1];
  const temp = (c, unit) => {
    const n = Number(c);
    if (!Number.isFinite(n)) return '';
    return Math.round(unit === 'f' ? (n * 9) / 5 + 32 : n) + '°' + (unit === 'f' ? 'F' : 'C');
  };
  // Every chip the UI made, so one state listener keeps them all right; disconnected ones are dropped.
  const chips = new Set();
  const chip = ({ h, api, cfg }) => {
    const el = h('div', { class: 'gs-weather', hidden: '', title: '' });
    let conf = (cfg && cfg()) || {};
    let key = '';
    let data = null;
    let last = 0;
    let seq = 0;
    const draw = () => {
      if (!conf || !conf.on) {
        el.hidden = true;
        return;
      }
      el.hidden = false;
      if (!data || !data.ok) {
        el.replaceChildren(h('span', { class: 'wx-load' }, data && data.error ? 'Weather not available' : 'Weather…'));
        el.title = data && data.error ? 'Weather: ' + data.error : '';
        return;
      }
      const label = text(data.code);
      const kids = [icon(data.code, data.day), h('b', null, temp(data.temp, conf.unit)), h('span', { class: 'wx-txt' }, label)];
      if (data.place) kids.push(h('span', { class: 'wx-place' }, data.place));
      el.replaceChildren(...kids);
      const more = data.feels != null ? ' · Feels ' + temp(data.feels, conf.unit) : '';
      const hi = data.high != null ? ' · High ' + temp(data.high, conf.unit) : '';
      const lo = data.low != null ? ' · Low ' + temp(data.low, conf.unit) : '';
      el.title = label + more + hi + lo + (data.place ? '\n' + data.place : '') + (data.stale ? '\nLast reading' : '');
    };
    const load = () => {
      if (!conf.on) return draw();
      const k = JSON.stringify([conf.place || '', conf.unit || 'c']);
      if (k === key && data && Date.now() - last < 10 * 60e3) return draw();
      key = k;
      last = Date.now();
      const n = ++seq;
      api
        .invoke('weather', { on: true, place: conf.place || '', unit: conf.unit || 'c' })
        .then((r) => {
          if (n !== seq) return;
          data = r || { ok: false };
          draw();
        })
        .catch((e) => {
          if (n !== seq) return;
          data = { ok: false, error: String((e && e.message) || e) };
          draw();
        });
      if (!data) draw();
    };
    const entry = {
      el,
      update(next) {
        if (!el.isConnected) return;
        if (JSON.stringify(next || {}) === JSON.stringify(conf || {})) return;
        conf = next || {};
        load();
      },
      tick() {
        if (!el.isConnected) return false;
        if (conf.on && Date.now() - last > 15 * 60e3) load();
        return true;
      },
    };
    chips.add(entry);
    load();
    return el;
  };
  // One listener for every chip: home is redrawn often, and a listener per chip would pile up in a long session.
  if (root.api && root.api.on) {
    root.api.on('state', (s) => {
      const wx = s && s.settings && s.settings.homeWeather;
      for (const c of chips) {
        if (!c.el.isConnected) chips.delete(c);
        else if (wx !== undefined) c.update(wx);
      }
    });
  }
  const beat = setInterval(() => {
    for (const c of chips) if (!c.tick()) chips.delete(c);
  }, 60e3);
  if (beat && beat.unref) beat.unref(); // Node (the invariant test) should not be kept awake by it
  const pub = { LANGS, FORMATS, title, parts, icon, text, temp, chip };
  root.KaniHomeWidgets = pub;
  // The invariant suite reads it in Node; the renderer has no module.
  if (typeof module !== 'undefined' && module.exports) module.exports = pub;
})(typeof globalThis !== 'undefined' ? globalThis : this);
