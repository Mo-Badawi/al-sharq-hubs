/* Al Sharq Hubs: single-page frontend (no build step). */
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
let ME = { user: null };

// =====================================================================
// Settings: language, theme, colour-blind mode, sound, motion
// =====================================================================
const SETTINGS_KEY = 'alsharq-hubs-settings';
const browserLang = (navigator.language || 'en').slice(0, 2);
const DEFAULT_SETTINGS = { lang: ['ar', 'tr'].includes(browserLang) ? browserLang : 'en', theme: 'system', cb: 'off', sound: true, motion: true };
let SETTINGS = { ...DEFAULT_SETTINGS, ...safeJSON(localStorage.getItem(SETTINGS_KEY)) };
function safeJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
function applySettings() {
  const root = document.documentElement;
  root.lang = SETTINGS.lang;
  root.dir = SETTINGS.lang === 'ar' ? 'rtl' : 'ltr';
  root.dataset.theme = SETTINGS.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : SETTINGS.theme;
  root.dataset.cb = SETTINGS.cb;
  root.dataset.motion = SETTINGS.motion && !reducedQuery.matches ? 'on' : 'off';
  $('meta[name=theme-color]')?.setAttribute('content', root.dataset.theme === 'dark' ? '#4F0C1C' : '#8D1935');
  window.Sound?.setEnabled(SETTINGS.sound);
  // static parts of index.html
  const skip = $('a.skip'); if (skip) skip.textContent = t('Skip to content');
  $('#tabbar')?.setAttribute('aria-label', t('Main'));
}
darkQuery.addEventListener('change', () => SETTINGS.theme === 'system' && applySettings());
async function updateSettings(patch) {
  const langChanged = patch.lang && patch.lang !== SETTINGS.lang;
  SETTINGS = { ...SETTINGS, ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(SETTINGS));
  applySettings();
  if (ME.user) api('/me', { method: 'PUT', body: { settings: SETTINGS } }).catch(() => {});
  if (langChanged) { renderShell(); await router({ keepScroll: true, quiet: true }); }
}
const motionOn = () => document.documentElement.dataset.motion === 'on';
applySettings();

// =====================================================================
// i18n
// =====================================================================
function t(key, vars) {
  let s = (SETTINGS.lang !== 'en' && window.I18N?.[SETTINGS.lang]?.[key]) || key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return s;
}
const count = (n, one, many) => t(n === 1 ? one : many, { n });
const LOCALE = () => ({ ar: 'ar-u-nu-latn', tr: 'tr-TR', en: 'en-GB' })[SETTINGS.lang];
const ROLE_LABEL = r => t({ super_admin: 'Super admin', admin: 'Admin', coordinator: 'Coordinator', user: 'Member' }[r] || r);

// =====================================================================
// Utilities
// =====================================================================
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toDate = s => new Date(String(s).replace(' ', 'T') + 'Z');
const isPast = s => toDate(s) < new Date();
const fmt = (s, o) => toDate(s).toLocaleString(LOCALE(), o);
const fmtDay = s => fmt(s, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtTime = s => fmt(s, { hour: '2-digit', minute: '2-digit' });
const fmtShort = s => fmt(s, { day: 'numeric', month: 'short', year: 'numeric' });
const initials = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const formData = form => Object.fromEntries(new FormData(form).entries());
const isAdmin = () => ['admin', 'super_admin'].includes(ME.user?.role);
const isSuper = () => ME.user?.role === 'super_admin';
const toLocalInput = s => { const d = toDate(s); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };

// ---------- icons (stroke icons, 24×24) ----------
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  calplus: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 13v6M9 16h6"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M1 21a8 8 0 0 1 16 0M17 4a4 4 0 0 1 0 8M23 21a8 8 0 0 0-5-7.4"/>',
  settings: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
  pin: '<path d="M12 22s7-7.5 7-13a7 7 0 0 0-14 0c0 5.5 7 13 7 13z"/><circle cx="12" cy="9" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  chevron: '<path d="M9 18l6-6-6-6"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  sparkle: '<path d="M12 3l1.9 5.8L20 10.7l-6.1 1.9L12 18.5l-1.9-5.9L4 10.7l6.1-1.9z"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  instagram: '<rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6"/>',
  youtube: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>',
  tiktok: '<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.4 2.6 2.2 4.4 5 4.6"/>',
  xlogo: '<path d="M4 4l16 16M20 4 4 20"/>',
  facebook: '<path d="M15 3h-2.5A3.5 3.5 0 0 0 9 6.5V10H6.5v3.5H9V21h3.5v-7.5H15l.5-3.5h-3V7a1 1 0 0 1 1-1H15z"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10.5V16M8 7.5v.01M12 16v-5.5M12 13a2.5 2.5 0 0 1 5 0v3"/>',
  whatsapp: '<path d="M4 20l1.3-4A8 8 0 1 1 8.2 19z"/><path d="M9.5 9c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-2-2l.8-1-1-2z"/>',
  telegram: '<path d="M21 4 3 11l6 2 2 6 3-4 5 4z"/><path d="m9 13 8-6"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  rocket: '<path d="M5 15c-1.5 1.5-2 4.5-2 6 1.5 0 4.5-.5 6-2"/><path d="M9 15 6 12c1.5-4.5 5.5-9 13-9 0 7.5-4.5 11.5-9 13z"/><circle cx="14.5" cy="9.5" r="1.5"/>',
  star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
};
const ic = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// ---------- countries & flags (SVGs from flag-icons, MIT) ----------
const FLAG_CODES = 'ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws xk ye yt za zm zw'.split(' ');
const EN_REGION = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRY_CODE = (() => {
  const map = {};
  for (const code of FLAG_CODES) { try { const n = EN_REGION.of(code.toUpperCase()); if (n) map[n.toLowerCase()] = code; } catch { /* unknown */ } }
  Object.assign(map, { turkey: 'tr', 'türkiye': 'tr', turkiye: 'tr', uk: 'gb', england: 'gb', 'great britain': 'gb', britain: 'gb',
    usa: 'us', 'united states of america': 'us', america: 'us', uae: 'ae', emirates: 'ae', ksa: 'sa', palestine: 'ps',
    'palestinian territories': 'ps', bosnia: 'ba', 'bosnia and herzegovina': 'ba', syria: 'sy', russia: 'ru', 'south korea': 'kr',
    'czech republic': 'cz', holland: 'nl', 'ivory coast': 'ci', macedonia: 'mk', kosovo: 'xk' });
  return map;
})();
const flagCode = c => COUNTRY_CODE[String(c || '').trim().toLowerCase()];
// Names we show instead of the browser's default (e.g. "Palestinian Territories").
const NAME_OVERRIDES = { ps: { en: 'Palestine', ar: 'فلسطين', tr: 'Filistin' } };
const regionName = code => NAME_OVERRIDES[code]?.en || EN_REGION.of(code.toUpperCase());
const COUNTRY_LIST = [...new Set(FLAG_CODES.map(c => { try { return regionName(c); } catch { return null; } }))]
  .filter(n => n && n.length > 2).sort();
function countryName(c, lang = SETTINGS.lang) {
  const code = flagCode(c);
  if (code && NAME_OVERRIDES[code]) return NAME_OVERRIDES[code][lang] || NAME_OVERRIDES[code].en;
  if (!code || lang === 'en') return c || '';
  try { return new Intl.DisplayNames([lang], { type: 'region' }).of(code.toUpperCase()) || c; } catch { return c; }
}
// Hub names are stored in English ("Palestine Hub"). In Arabic a hub is a ديوان,
// so "Palestine Hub" reads as "ديوان فلسطين" and "Cairo Hub" as "ديوان القاهرة".
const AR_CITIES = window.I18N?.cities || {}; // Arabic names of cities, in i18n.js
// Arabic names an admin typed, by English name (for lists that only carry the English name)
const HUB_AR = new Map();
function hubName(name, country, nameAr) {
  name = String(name || '').trim();
  if (nameAr) HUB_AR.set(name, nameAr);
  if (SETTINGS.lang !== 'ar' || !name) return name;
  return nameAr || HUB_AR.get(name) || autoHubAr(name, country);
}
function autoHubAr(name, country) {
  const m = name.match(/^(.*?)[\s-]*\b(?:hub|merkezi?)$/i) || name.match(/^(?:hub|merkez)\s+(.+)$/i);
  if (!m) return name;
  const x = m[1].trim(), key = x.toLowerCase();
  if (!x) return 'ديوان';
  if (AR_CITIES[key]) return 'ديوان ' + AR_CITIES[key];
  const code = flagCode(x);
  if (code) return 'ديوان ' + countryName(x, 'ar');
  if (country && [regionName(flagCode(country) || 'zz'), country].some(n => String(n || '').toLowerCase() === key)) return 'ديوان ' + countryName(country, 'ar');
  return 'ديوان ' + x;
}
const flag = (c, cls = '') => {
  const code = flagCode(c);
  return code ? `<img class="flag-img ${cls}" src="flags/${code}.svg" alt="" loading="lazy" />` : `<span class="flag-img none ${cls}">${ic('globe')}</span>`;
};
const cityName = c => (SETTINGS.lang === 'ar' && AR_CITIES[String(c || '').trim().toLowerCase()]) || c;
const place = (city, country) => esc([cityName(city), countryName(country)].filter(Boolean).join(SETTINGS.lang === 'ar' ? '، ' : ', '));

// ---------- API: Node server, Firebase, or the in-browser demo backend ----------
let LOCAL_MODE = false, FIREBASE_MODE = false;
async function detectMode() {
  let server = false;
  try {
    const r = await fetch('api/me', { credentials: 'same-origin' });
    server = r.ok && (r.headers.get('content-type') || '').includes('json');
  } catch { server = false; }
  if (server) return;
  if (window.FirebaseAPI) { FIREBASE_MODE = true; await window.FirebaseAPI.init().catch(() => {}); }
  else LOCAL_MODE = true;
}
async function api(path, opts = {}) {
  if (FIREBASE_MODE || LOCAL_MODE) {
    const backend = FIREBASE_MODE ? window.FirebaseAPI : window.LocalAPI;
    try { return await backend.request(path, opts); } catch (err) { throw new Error(t(err.message)); }
  }
  const method = opts.method || 'GET';
  const res = await fetch('api' + path, {
    method, credentials: 'same-origin',
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(opts.body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/auth/login' && ME.user) { ME = { user: null }; renderShell(); router(); }
  if (!res.ok) throw new Error(t(data.error || 'Something went wrong.'));
  return data;
}

// ---------- feedback: toasts, dialogs ----------
function toast(msg, type = 'ok') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `${ic(type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check')}<span>${esc(msg)}</span>`;
  box.appendChild(el);
  Sound.play(type === 'error' ? 'error' : type === 'info' ? 'tap' : 'success');
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 3200);
}
function modal(title, html, onMount, { wide = false, onClose = null } = {}) {
  const m = $('#modal');
  const lastFocus = document.activeElement;
  m.innerHTML = `<div class="modal-box ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
    <div class="modal-head"><h2 id="modalTitle">${esc(title)}</h2><button class="icon-btn x" aria-label="${esc(t('Close'))}">${ic('x')}</button></div>
    <div class="modal-body">${html}</div></div>`;
  m.hidden = false;
  document.body.classList.add('modal-open');
  Sound.play('open');
  const close = () => {
    if (m.hidden) return;
    m.hidden = true; m.innerHTML = ''; document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', close); onClose?.(); lastFocus?.focus?.(); Sound.play('close');
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  if (onClose) window.addEventListener('hashchange', close);
  $('.x', m).onclick = close;
  m.onclick = e => { if (e.target === m) close(); };
  const box = $('.modal-box', m);
  onMount?.(box, close);
  setTimeout(() => (box.querySelector('input:not([type=hidden]),select,textarea,button.btn') || box).focus(), 30);
  return close;
}
function confirmDialog(message, { confirmText = t('Confirm'), danger = false, title = t('Are you sure?') } = {}) {
  return new Promise(resolve => {
    let answered = false;
    const close = modal(title, `<p class="muted">${esc(message)}</p>
      <div class="row end"><button class="btn ghost" data-a="no">${esc(t('Cancel'))}</button>
      <button class="btn ${danger ? 'danger-solid' : ''}" data-a="yes">${esc(confirmText)}</button></div>`, box => {
      box.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { answered = true; resolve(b.dataset.a === 'yes'); close(); });
    });
    const m = $('#modal'), obs = new MutationObserver(() => { if (m.hidden) { obs.disconnect(); if (!answered) resolve(false); } });
    obs.observe(m, { attributes: true, attributeFilter: ['hidden'] });
  });
}
async function withBusy(btn, fn) {
  if (btn) { btn.disabled = true; btn.classList.add('busy'); }
  try { return await fn(); } finally { if (btn) { btn.disabled = false; btn.classList.remove('busy'); } }
}
// A button action that runs once at a time and explains what went wrong if it fails.
const act = (btn, fn) => withBusy(btn, async () => { try { await fn(); } catch (err) { toast(err.message, 'error'); } });

// ---------- images: resize client-side before upload ----------
function readImage(file, { max = 1200, quality = 0.82, square = false } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error(t('Please choose an image file.')));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      let sx = 0, sy = 0, sw = img.width, sh = img.height;
      if (square) { const s = Math.min(sw, sh); sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s; }
      const scale = Math.min(1, max / Math.max(sw, sh));
      const c = document.createElement('canvas');
      c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(t('This image could not be read.'))); };
    img.src = url;
  });
}

// ---------- small components ----------
const avatar = (u, size = '') => u?.avatar_url
  ? `<img class="av ${size}" src="${esc(u.avatar_url)}" alt="" loading="lazy" />`
  : `<span class="av ${size}" aria-hidden="true">${esc(initials(u?.name))}</span>`;
const roleBadge = role => role && role !== 'user' ? `<span class="role-badge r-${role}">${role === 'coordinator' ? ic('star') : ic('shield')}${esc(ROLE_LABEL(role))}</span>` : '';
const empty = (msg, icon = 'sparkle', action = '') => `<div class="empty">${ic(icon)}<p>${msg}</p>${action}</div>`;
// Role tags people hold inside a hub. Presets are translated; custom roles show as typed.
const MEMBER_FILTER = {};
const ROLE_PRESETS = ['Social media', 'Session mentor', 'Video editor', 'Graphic designer', 'Photographer', 'Content writer',
  'Event organizer', 'Logistics', 'Public relations', 'Treasurer'];
const roleTags = (tags, cls = '') => (tags && tags.length
  ? `<span class="role-tags ${cls}">${tags.map(x => `<span class="tag">${ic('tag')}${esc(t(x))}</span>`).join('')}</span>` : '');
function tagEditor(name, current, suggestions, onSave) {
  let picked = [...(current || [])];
  const options = () => [...new Set([...ROLE_PRESETS, ...(suggestions || []), ...picked])];
  modal(t('Roles for {name}', { name }), `<div class="form">
    <p class="muted small">${esc(t('Pick one or more roles, or add your own. Leave empty for a normal member.'))}</p>
    <div class="tag-pick" id="tagPick"></div>
    <form class="row nowrap" id="tagAdd"><input class="input" name="tag" maxlength="30" placeholder="${esc(t('Add a custom role…'))}" autocomplete="off" />
      <button class="btn outline">${ic('plus')}${esc(t('Add'))}</button></form>
    <div class="error" id="tagErr"></div>
    <div class="row end"><button type="button" class="btn" id="tagSave">${esc(t('Save roles'))}</button></div></div>`, (box, close) => {
    const draw = () => {
      $('#tagPick', box).innerHTML = options().map(x => `<button type="button" class="chip tag-chip ${picked.includes(x) ? 'on' : ''}" aria-pressed="${picked.includes(x)}" data-tag="${esc(x)}">
        ${picked.includes(x) ? ic('check') : ic('tag')}${esc(t(x))}</button>`).join('');
      $$('[data-tag]', box).forEach(b => b.onclick = () => {
        const x = b.dataset.tag;
        if (picked.includes(x)) picked = picked.filter(y => y !== x);
        else if (picked.length >= 8) { $('#tagErr', box).textContent = t('A person can have up to 8 roles.'); return; }
        else picked.push(x);
        $('#tagErr', box).textContent = ''; Sound.play('toggle'); draw();
      });
    };
    $('#tagAdd', box).onsubmit = ev => {
      ev.preventDefault();
      const x = String(formData(ev.target).tag || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!x) return;
      if (!picked.some(y => y.toLowerCase() === x.toLowerCase())) {
        if (picked.length >= 8) { $('#tagErr', box).textContent = t('A person can have up to 8 roles.'); return; }
        picked.push(x);
      }
      ev.target.reset(); draw();
    };
    $('#tagSave', box).onclick = ev => withBusy(ev.currentTarget, async () => {
      try { await onSave(picked); close(); toast(t('Roles saved')); }
      catch (err) { $('#tagErr', box).textContent = err.message; Sound.play('error'); }
    });
    draw();
  });
}
const pill = (text, cls = '', icon = '') => `<span class="pill ${cls}">${icon ? ic(icon) : ''}${esc(text)}</span>`;

function hubCard(h) {
  return `<a class="card hub-card" href="#/hub/${h.id}">
    <div class="hub-card-top"><div class="hub-flag">${flag(h.country)}</div>
      <div class="grow"><h3>${esc(hubName(h.name, h.country, h.name_ar))}</h3><div class="muted small">${place(h.city, h.country)}</div></div>
      <span class="rank-chip" title="${esc(t('Rank'))}">#${h.rank ?? '–'}</span></div>
    <p class="clamp-2" dir="auto">${esc(h.description || '')}</p>
    <div class="meta">${pill(t('{n} pts', { n: h.score ?? 0 }), 'gold', 'trophy')}${h.initiatives ? pill(count(h.initiatives, '{n} initiative', '{n} initiatives'), 'grey', 'rocket') : ''}
      ${h.upcoming !== undefined ? pill(count(h.upcoming, '{n} upcoming', '{n} upcoming'), h.upcoming ? 'accent' : 'grey', 'calendar') : ''}</div>
  </a>`;
}
// "today", "tomorrow", "in 3 days" in the app's language, or "Happening now" while an event runs.
function whenLabel(e) {
  const start = toDate(e.starts_at).getTime(), end = e.ends_at ? toDate(e.ends_at).getTime() : start + 3 * 3600e3, now = Date.now();
  if (now >= start && now <= end) return { text: t('Happening now'), live: true };
  if (now > end) return null;
  const rtf = new Intl.RelativeTimeFormat(LOCALE(), { numeric: 'auto' });
  const hours = (start - now) / 3600e3;
  const day = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const days = Math.round((day(start) - day(now)) / 864e5);
  let text;
  if (hours < 1) text = rtf.format(Math.max(1, Math.round(hours * 60)), 'minute');
  else if (days === 0) text = rtf.format(Math.round(hours), 'hour');
  else if (days <= 13) text = rtf.format(days, 'day');
  else return null;
  return { text: text.charAt(0).toLocaleUpperCase(LOCALE()) + text.slice(1), soon: days <= 1 };
}
const whenPill = e => { const w = whenLabel(e); return w ? `<span class="pill when ${w.live ? 'live' : w.soon ? 'soon' : ''}">${w.live ? '<i class="live-dot"></i>' : ic('clock')}${esc(w.text)}</span>` : ''; };
async function shareLink(title, url = location.href) {
  try {
    if (navigator.share) await navigator.share({ title, url });
    else { await navigator.clipboard.writeText(url); toast(t('Link copied')); }
  } catch { /* cancelled */ }
}
function greeting(name) {
  const h = new Date().getHours();
  return t(h < 5 ? 'Good evening, {name}' : h < 12 ? 'Good morning, {name}' : h < 18 ? 'Good afternoon, {name}' : 'Good evening, {name}', { name });
}
function eventStatus(e) {
  const past = isPast(e.starts_at), full = e.capacity && e.registered_count >= e.capacity;
  return past ? pill(t('Ended'), 'grey') : full ? pill(t('Full'), 'warn', 'x') : pill(t('Open'), 'ok', 'check');
}
function posterThumb(e, cls = '') {
  return e.poster_url
    ? `<div class="poster ${cls}"><img src="${esc(e.poster_url)}" alt="" loading="lazy" /></div>`
    : `<div class="poster placeholder ${cls}"><div class="ph-flag">${flag(e.country)}</div><span>${esc(e.category ? t(e.category) : t('Event'))}</span></div>`;
}
function eventCard(e, { showHub = true } = {}) {
  const d = toDate(e.starts_at), past = isPast(e.starts_at);
  return `<a class="card event-card ${past ? 'is-past' : ''}" href="#/event/${e.id}">
    ${posterThumb(e)}
    <div class="event-body">
      <div class="datebox"><span class="m">${esc(d.toLocaleString(LOCALE(), { month: 'short' }))}</span><span class="d">${d.toLocaleString(LOCALE(), { day: 'numeric' })}</span></div>
      <div class="grow">
        <h3 class="clamp-2">${esc(e.title)}</h3>
        <div class="muted small">${showHub ? `${flag(e.country)} ${esc(hubName(e.hub_name, e.country, e.hub_name_ar))} · ` : ''}<bdi class="nowrap">${esc(fmt(e.starts_at, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(fmtTime(e.starts_at))}</bdi></div>
        ${e.initiative_name ? `<div class="init-line small">${ic('rocket')}<span>${esc(e.initiative_name)}</span></div>` : ''}
        <div class="meta">${past ? eventStatus(e) : whenPill(e) || eventStatus(e)}${e.members_only ? pill(t('Members only'), 'gold', 'lock') : ''}
          <span class="small muted">${ic('users')} ${e.registered_count}${e.capacity ? ` / ${e.capacity}` : ''}</span></div>
      </div>
    </div></a>`;
}

// ---------- initiatives ----------
// Social and web links an initiative can show, in display order.
const INIT_LINKS = [['website', 'Website', 'globe'], ['youtube', 'YouTube', 'youtube'], ['tiktok', 'TikTok', 'tiktok'], ['x', 'X', 'xlogo'],
  ['facebook', 'Facebook', 'facebook'], ['linkedin', 'LinkedIn', 'linkedin'], ['whatsapp', 'WhatsApp', 'whatsapp'], ['telegram', 'Telegram', 'telegram']];
// Hub managers (admins, coordinator, co-coordinators) vs initiative leads.
const isHubManager = hubId => isAdmin() || (ME.coordinating || []).some(h => String(h.id) === String(hubId));
const leadsIt = i => !!ME.user && (i.lead_ids || []).map(String).includes(String(ME.user.id));
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return String(u || ''); } };
const safeHref = v => (/^https?:\/\//i.test(String(v || '')) ? v : null);
const igHref = h => 'https://instagram.com/' + encodeURIComponent(String(h).replace(/^@/, ''));
const initLogo = (i, size = '') => i.logo_url
  ? `<img class="init-logo ${size}" src="${esc(i.logo_url)}" alt="" loading="lazy" />`
  : `<span class="init-logo ${size} blank" aria-hidden="true">${esc(initials(i.name))}</span>`;
// Round icon buttons for an initiative's Instagram and other links.
function initLinkBtns(i, cls = '') {
  const items = [];
  if (i.instagram) items.push([igHref(i.instagram), 'Instagram', 'instagram', '@' + String(i.instagram).replace(/^@/, '')]);
  for (const [k, label, icon] of INIT_LINKS) { const h = safeHref(i.links?.[k]); if (h) items.push([h, t(label), icon]); }
  return items.length ? `<div class="social ${cls}">${items.map(([h, label, icon, text]) =>
    `<a class="social-btn ${text ? 'wide' : ''}" href="${esc(h)}" target="_blank" rel="noopener noreferrer" title="${esc(label)}" aria-label="${esc(label)}">${ic(icon)}${text ? `<span dir="ltr">${esc(text)}</span>` : ''}</a>`).join('')}</div>` : '';
}
function initCard(i) {
  return `<a class="card init-card" href="#/initiative/${i.id}">
    <div class="init-card-top">${initLogo(i)}<div class="grow"><h3 class="clamp-2">${esc(i.name)}</h3>
      <div class="muted small">${i.instagram ? `${ic('instagram')} <bdi dir="ltr">@${esc(String(i.instagram).replace(/^@/, ''))}</bdi>` : esc(count(i.events_count, '{n} event', '{n} events'))}</div></div></div>
    ${i.description ? `<p class="muted small clamp-2" dir="auto">${esc(i.description)}</p>` : ''}
    <div class="meta">${leadsIt(i) ? pill(t('You lead'), 'gold', 'star') : ''}${i.upcoming ? pill(count(i.upcoming, '{n} upcoming', '{n} upcoming'), 'accent', 'calendar') : ''}${pill(count(i.events_count, '{n} event', '{n} events'), 'grey', 'sparkle')}</div></a>`;
}
function initForm(hubId, ini) {
  ini = ini || {};
  let logo = ini.logo_url || null, logoChanged = false;
  const manager = isHubManager(hubId);
  let team = [...(ini.leads || [])];
  const links = ini.links || {};
  const hasMore = INIT_LINKS.some(([k]) => links[k]);
  modal(ini.id ? t('Edit initiative') : t('New initiative'), `<form class="form" id="inf">
    <div class="logo-pick">
      <button type="button" class="logo-drop" id="logoDrop" aria-label="${esc(t('Upload logo'))}"><span id="logoPrev"></span><span class="cam">${ic('camera')}</span></button>
      <div class="grow"><b>${esc(t('Logo'))}</b> <span class="opt">${esc(t('optional'))}</span>
        <div class="small muted">${esc(t('A square image works best.'))}</div>
        <button type="button" class="btn ghost sm" id="rmLogo" hidden>${ic('trash')}${esc(t('Remove'))}</button></div>
      <input type="file" accept="image/*" id="logoInput" hidden />
    </div>
    <label>${esc(t('Initiative name'))}<input name="name" required maxlength="100" value="${esc(ini.name)}" placeholder="${esc(t('For example: Jerusalem in our eyes'))}" /></label>
    <label><span>${esc(t('Description'))} <span class="opt">${esc(t('optional'))}</span></span><textarea name="description" rows="4" maxlength="3000" placeholder="${esc(t('What is this initiative about?'))}">${esc(ini.description)}</textarea></label>
    <label><span>${esc(t('Instagram'))} <span class="opt">${esc(t('optional'))}</span></span><input name="instagram" value="${esc(ini.instagram)}" placeholder="@account" autocomplete="off" /></label>
    ${manager ? `<div class="field"><span class="label">${esc(t('Initiative leads'))} <span class="opt">${esc(t('optional'))}</span></span>
      <span class="hint">${esc(t('Leads can edit this initiative and run its events. They cannot manage the rest of the hub.'))}</span>
      <div id="leadBox" class="stack-sm"></div><div id="leadPicker"></div></div>` : ''}
    <details class="more-links" ${hasMore ? 'open' : ''}><summary>${ic('link')}${esc(t('More links'))}</summary>
      <div class="two">${INIT_LINKS.map(([k, label, icon]) => `<label class="with-ic">${ic(icon)}<span class="sr-only">${esc(t(label))}</span>
        <input name="link_${k}" value="${esc(links[k])}" placeholder="${esc(t(label))}" inputmode="url" autocomplete="off" /></label>`).join('')}</div></details>
    <div class="error" id="inErr"></div>
    <div class="row end"><button class="btn" id="inSave">${esc(ini.id ? t('Save changes') : t('Create initiative'))}</button></div></form>`, (box, close) => {
    const input = $('#logoInput', box);
    const draw = () => { $('#logoPrev', box).innerHTML = logo ? `<img src="${esc(logo)}" alt="" />` : ic('image'); $('#rmLogo', box).hidden = !logo; };
    $('#logoDrop', box).onclick = () => input.click();
    input.onchange = async () => {
      if (!input.files[0]) return;
      try { logo = await readImage(input.files[0], { max: 320, quality: 0.85, square: true }); logoChanged = true; draw(); }
      catch (err) { toast(err.message, 'error'); }
    };
    $('#rmLogo', box).onclick = () => { logo = null; logoChanged = true; draw(); };
    draw();
    const drawTeam = () => {
      const lb = $('#leadBox', box); if (!lb) return;
      lb.innerHTML = team.map(c => `<div class="person-row card picked">${avatar(c, 'sm')}<div class="grow"><b>${esc(c.name)}</b>
        <div class="small muted">${esc(c.email || '')}</div></div><button type="button" class="icon-btn" data-rmlead="${esc(c.id)}" aria-label="${esc(t('Remove'))}">${ic('x')}</button></div>`).join('');
      $$('[data-rmlead]', box).forEach(b => b.onclick = () => { team = team.filter(x => String(x.id) !== b.dataset.rmlead); drawTeam(); });
      $('#leadPicker', box).hidden = team.length >= 5;
    };
    if (manager) {
      userPicker($('#leadPicker', box), { placeholder: t('Add a lead by name or email…'), onPick: x => {
        if (!team.some(y => String(y.id) === String(x.id)) && team.length < 5) team.push(x);
        drawTeam();
      } });
      drawTeam();
    }
    $('#inf', box).onsubmit = e => { e.preventDefault(); withBusy(e.submitter, async () => {
      const f = formData(e.target), body = { name: f.name, description: f.description, instagram: f.instagram, links: {} };
      for (const [k] of INIT_LINKS) body.links[k] = f['link_' + k] || '';
      if (logoChanged) body.logo = logo || '';
      if (manager) body.lead_ids = team.map(x => x.id);
      try {
        if (ini.id) { await api('/initiatives/' + ini.id, { method: 'PUT', body }); close(); toast(t('Initiative saved')); router({ quiet: true, keepScroll: true }); }
        else { const r = await api(`/hubs/${hubId}/initiatives`, { method: 'POST', body }); close(); Sound.play('celebrate'); toast(t('Initiative created')); location.hash = '#/initiative/' + r.id; }
      } catch (err) { $('#inErr', box).textContent = err.message; Sound.play('error'); }
    }); };
  });
}

// =====================================================================
// Shell: header, navigation, demo bar
// =====================================================================
// ---------- Back button ----------
// Each history entry made inside the app gets a number, so the back button knows whether the previous
// page is ours. Opened straight from a link, it goes up a level instead (an event to its hub, else home).
const NAV = { idx: null, replacing: false, up: null };
function replaceHash(h) { NAV.replacing = true; location.replace(h); }
function trackHistory() {
  let idx = history.state?.idx;
  if (idx == null) {
    idx = NAV.idx == null ? 0 : NAV.replacing ? NAV.idx : NAV.idx + 1;
    try { history.replaceState({ ...(history.state || {}), idx }, ''); } catch { /* ignore */ }
  }
  NAV.idx = idx; NAV.replacing = false;
}
const NO_BACK = ['', 'login', 'signup', 'welcome'];
function goBack() {
  Sound.play('nav');
  if (NAV.idx > 0) history.back();
  else replaceHash(NAV.up || '#/');
}

function renderShell() {
  const r = currentRoute().name;
  const signedIn = !!ME.user && !!ME.user.country; // an account with no country only sees the welcome step
  const links = signedIn ? [['', 'Hubs', 'grid'], ['events', 'Events', 'calendar'], ['leaderboard', 'Leaderboard', 'trophy']] : [];
  if (signedIn && isAdmin()) links.push(['admin', 'Admin', 'shield']);
  const active = h => (r === h || (h === '' && r === 'hub') || (h === 'events' && r === 'event')) ? 'active' : '';
  const showBack = !!ME.user && !NO_BACK.includes(r);
  $('#header').innerHTML = `<div class="topbar-inner ${showBack ? 'has-back' : ''}">
    ${showBack ? `<button type="button" class="icon-btn light back-btn" id="backBtn" aria-label="${esc(t('Back'))}" title="${esc(t('Back'))}">${ic('back', 'flip')}</button>` : ''}
    <a href="#/" class="brand" aria-label="${esc(t('Al Sharq Hubs home'))}">
      <img src="img/logo-youth-white.png" alt="Al Sharq Youth" /><span class="brand-text">${esc(t('Hubs'))}</span></a>
    <nav class="nav" aria-label="${esc(t('Main'))}">${links.map(([h, l, i]) => `<a href="#/${h}" class="${active(h)}">${ic(i)}<span>${esc(t(l))}</span></a>`).join('')}</nav>
    <div class="top-actions">
      <a href="#/settings" class="icon-btn light ${r === 'settings' ? 'active' : ''}" aria-label="${esc(t('Settings'))}" title="${esc(t('Settings'))}">${ic('settings')}</a>
      ${ME.user ? `<div class="menu-wrap"><button class="avatar-btn" id="userMenuBtn" aria-haspopup="true" aria-expanded="false" aria-label="${esc(t('Account menu'))}">${avatar(ME.user, 'sm')}</button>
        <div class="dropdown" id="userMenu" hidden>
          <div class="dd-head">${avatar(ME.user)}<div><b>${esc(ME.user.name)}</b><div class="small muted">${esc(ME.user.email)}</div>${roleBadge(ME.user.role)}</div></div>
          <a href="#/profile">${ic('user')}${esc(t('My profile'))}</a>
          <a href="#/settings">${ic('settings')}${esc(t('Settings'))}</a>
          ${isAdmin() ? `<a href="#/admin">${ic('shield')}${esc(t('Admin'))}</a>` : ''}
          <button id="logoutBtn">${ic('logout')}${esc(t('Sign out'))}</button>
        </div></div>` : ''}
    </div></div>`;
  $('#tabbar').innerHTML = signedIn ? [...links.slice(0, 3), ['profile', 'Profile', 'user']]
    .map(([h, l, i]) => `<a href="#/${h}" class="${active(h) || (h === 'profile' && r === 'profile' ? 'active' : '')}">${ic(i)}<span>${esc(t(l))}</span></a>`).join('') : '';
  $('#tabbar').hidden = !signedIn;
  document.body.classList.toggle('signed-out', !signedIn);

  $('#backBtn')?.addEventListener('click', goBack);
  const btn = $('#userMenuBtn'), menu = $('#userMenu');
  if (btn) {
    btn.onclick = e => { e.stopPropagation(); const open = menu.hidden; menu.hidden = !open; btn.setAttribute('aria-expanded', open); Sound.play(open ? 'open' : 'close'); };
    menu.onclick = e => { if (e.target.closest('a,button')) menu.hidden = true; };
  }
  $('#logoutBtn')?.addEventListener('click', signOut);
  renderDemoBar();
}
document.addEventListener('click', () => { const m = $('#userMenu'); if (m && !m.hidden) { m.hidden = true; $('#userMenuBtn')?.setAttribute('aria-expanded', 'false'); } });

function renderDemoBar() {
  const bar = $('#demoBar');
  if (!LOCAL_MODE) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = `${ic('info')}<span>${esc(t('Demo version: data is saved on this device only.'))}</span>
    <button id="resetDemo">${esc(t('Reset demo'))}</button>`;
  $('#resetDemo').onclick = async () => {
    if (await confirmDialog(t('This deletes all demo data on this device and restores the sample hubs.'), { confirmText: t('Reset demo'), danger: true })) {
      LocalAPI.reset(); location.hash = '#/login'; location.reload();
    }
  };
}

// =====================================================================
// Pages
// =====================================================================
const routes = {};

// ---------- sign in / sign up ----------
function authLayout(inner) {
  return `<div class="auth">
    <section class="auth-brand">
      <div class="auth-brand-inner">
        <img class="auth-logo" src="img/logo-youth-white.png" alt="Al Sharq Youth" />
        <h1>${esc(t('All Al Sharq Youth hubs. One place.'))}</h1>
        <p>${esc(t('Discover hubs around the world, see what’s happening and register for activities.'))}</p>
        <ul class="auth-points">
          <li>${ic('globe')}${esc(t('Explore hubs in every country'))}</li>
          <li>${ic('calendar')}${esc(t('Register for events in one tap'))}</li>
          <li>${ic('trophy')}${esc(t('Follow the most active hubs'))}</li>
        </ul>
      </div>
    </section>
    <section class="auth-form">
      <div class="auth-top"><div class="lang-switch" role="group" aria-label="${esc(t('Language'))}">
        ${[['en', 'English'], ['ar', 'العربية'], ['tr', 'Türkçe']].map(([c, l]) => `<button type="button" data-lang="${c}" class="${SETTINGS.lang === c ? 'active' : ''}">${l}</button>`).join('')}
      </div><a href="#/settings" class="icon-btn" aria-label="${esc(t('Settings'))}" title="${esc(t('Settings'))}">${ic('settings')}</a></div>
      <div class="auth-card">${inner}</div>
    </section></div>`;
}
function bindLangSwitch() {
  $$('[data-lang]').forEach(b => b.onclick = () => { Sound.play('toggle'); updateSettings({ lang: b.dataset.lang }); });
}
const GOOGLE_LOGO = `<svg class="g-logo" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
function bindGoogle(next) {
  $('#googleBtn')?.addEventListener('click', ev => withBusy(ev.currentTarget, async () => {
    try {
      const r = await api('/auth/google', { method: 'POST', body: { settings: SETTINGS } });
      if (r.cancelled || r.redirecting) return;
      await loadMe(true);
      if (r.created) { Sound.play('celebrate'); confetti(ev.currentTarget); toast(t('Welcome to Al Sharq Hubs!')); }
      else toast(t('Welcome, {name}!', { name: ME.user.name.split(' ')[0] }));
      location.hash = next;
    } catch (err) { $('#authErr').textContent = err.message; Sound.play('error'); }
  }));
}
routes.login = (_, query) => {
  const next = query.get('next') || '#/';
  app.innerHTML = authLayout(`
    <h2>${esc(t('Welcome back'))}</h2>
    <p class="muted">${esc(t('Sign in to explore hubs and register for events.'))}</p>
    ${FIREBASE_MODE ? `<button type="button" class="btn google block" id="googleBtn">${GOOGLE_LOGO}${esc(t('Continue with Google'))}</button>
      <div class="divider"><span>${esc(t('or'))}</span></div>` : ''}
    <form class="form" id="authForm" novalidate>
      <label>${esc(t('Email'))}<input name="email" type="email" required autocomplete="email" /></label>
      <label>${esc(t('Password'))}<input name="password" type="password" required autocomplete="current-password" /></label>
      <div class="error" id="authErr" role="alert"></div>
      <button class="btn block">${esc(t('Sign in'))}</button>
    </form>
    ${LOCAL_MODE ? `<div class="demo-logins"><div class="divider"><span>${esc(t('Try the demo as'))}</span></div>
      <div class="demo-grid">
        <button type="button" class="btn outline sm" data-demo="super">${ic('shield')}${esc(t('Super admin'))}</button>
        <button type="button" class="btn outline sm" data-demo="admin">${ic('shield')}${esc(t('Admin'))}</button>
        <button type="button" class="btn outline sm" data-demo="coord">${ic('star')}${esc(t('Coordinator'))}</button>
        <button type="button" class="btn outline sm" data-demo="member">${ic('user')}${esc(t('Member'))}</button>
      </div></div>` : ''}
    ${FIREBASE_MODE ? `<p class="small center"><a href="#" id="forgot">${esc(t('Forgot your password?'))}</a></p>` : ''}
    <p class="small muted center">${esc(t('New here?'))} <a href="#/signup?next=${encodeURIComponent(next)}">${esc(t('Create an account'))}</a></p>`);
  bindLangSwitch(); bindGoogle(next);
  const signIn = async (email, password, btn) => withBusy(btn, async () => {
    try {
      await api('/auth/login', { method: 'POST', body: { email, password } });
      await loadMe(true);
      toast(t('Welcome, {name}!', { name: ME.user.name.split(' ')[0] }));
      location.hash = next;
    } catch (err) { $('#authErr').textContent = err.message; Sound.play('error'); }
  });
  $('#authForm').onsubmit = e => {
    e.preventDefault();
    const f = formData(e.target);
    if (!f.email || !f.password) { $('#authErr').textContent = t('Enter your email and password.'); Sound.play('error'); return; }
    signIn(f.email, f.password, e.submitter);
  };
  $$('[data-demo]').forEach(b => b.onclick = () => { const [em, pw] = LocalAPI.DEMO_ACCOUNTS[b.dataset.demo]; signIn(em, pw, b); });
  $('#forgot')?.addEventListener('click', ev => {
    ev.preventDefault();
    modal(t('Reset your password'), `<form class="form" id="rpf"><p class="muted">${esc(t('Enter your email and we’ll send you a link to choose a new password.'))}</p>
      <label>${esc(t('Email'))}<input name="email" type="email" required autocomplete="email" value="${esc($('#authForm [name=email]').value)}" /></label>
      <div class="error" id="rpErr"></div><button class="btn block">${esc(t('Send reset link'))}</button></form>`, (box, close) => {
      $('#rpf', box).onsubmit = e2 => { e2.preventDefault(); withBusy(e2.submitter, async () => {
        try { await api('/auth/reset', { method: 'POST', body: formData(e2.target) }); close(); toast(t('If an account exists for this email, a reset link is on its way.'), 'info'); }
        catch (err) { $('#rpErr', box).textContent = err.message; Sound.play('error'); }
      }); };
    });
  });
};
async function signOut() {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  ME = { user: null }; renderShell(); location.hash = '#/login'; toast(t('You have signed out.'), 'info');
}
// Country is required: flag the picker, explain, and open it.
function needCountry(form, errSel = '#authErr') {
  const combo = $('.combo', form);
  combo.classList.add('invalid');
  $(errSel).textContent = t('Please choose your country.'); Sound.play('error');
  $('input[type=hidden]', combo).addEventListener('change', () => { combo.classList.remove('invalid'); $(errSel).textContent = ''; }, { once: true });
  comboOpen(combo);
}
// One-time step for accounts that have no country yet (for example a first Google sign-in).
routes.welcome = async (_, query) => {
  const next = query.get('next') || '#/';
  if (!ME.user) { replaceHash('#/login'); return; }
  if (ME.user.country) { replaceHash(next); return; }
  app.innerHTML = authLayout(`
    <h2>${esc(t('Welcome, {name}!', { name: (ME.user.name || '').split(' ')[0] }))}</h2>
    <p class="muted">${esc(t('One last step: tell us which country you are from.'))}</p>
    <form class="form" id="wf" novalidate>
      <label>${esc(t('Country'))}${countrySelect('country', '', { allowEmpty: false })}</label>
      <label><span>${esc(t('Phone'))} <span class="opt">${esc(t('optional'))}</span></span><input name="phone" type="tel" autocomplete="tel" value="${esc(ME.user.phone || '')}" /></label>
      <div class="error" id="authErr" role="alert"></div>
      <button class="btn block">${esc(t('Continue'))}</button>
    </form>
    <p class="small muted center"><a href="#" id="wfOut">${esc(t('Sign out'))}</a></p>`);
  bindLangSwitch();
  $('#wfOut').onclick = ev => { ev.preventDefault(); signOut(); };
  $('#wf').onsubmit = e => {
    e.preventDefault();
    const f = formData(e.target);
    if (!f.country) { needCountry(e.target); return; }
    withBusy(e.submitter, async () => {
      try {
        await api('/me', { method: 'PUT', body: { country: f.country, ...(f.phone ? { phone: f.phone } : {}) } });
        await loadMe(); toast(t('Profile saved')); replaceHash(next);
      } catch (err) { $('#authErr').textContent = err.message; Sound.play('error'); }
    });
  };
};
routes.signup = (_, query) => {
  const next = query.get('next') || '#/';
  app.innerHTML = authLayout(`
    <h2>${esc(t('Create your account'))}</h2>
    <p class="muted">${esc(t('Join to register for events and become a member of a hub.'))}</p>
    ${FIREBASE_MODE ? `<button type="button" class="btn google block" id="googleBtn">${GOOGLE_LOGO}${esc(t('Continue with Google'))}</button>
      <div class="divider"><span>${esc(t('or'))}</span></div>` : ''}
    <form class="form" id="authForm" novalidate>
      <label>${esc(t('Full name'))}<input name="name" required autocomplete="name" /></label>
      <label>${esc(t('Email'))}<input name="email" type="email" required autocomplete="email" /></label>
      <div class="two">
        <label>${esc(t('Country'))}${countrySelect('country', '', { allowEmpty: false })}</label>
        <label><span>${esc(t('Phone'))} <span class="opt">${esc(t('optional'))}</span></span><input name="phone" type="tel" autocomplete="tel" /></label>
      </div>
      <label>${esc(t('Password'))}<input name="password" type="password" required minlength="8" autocomplete="new-password" />
        <span class="hint">${esc(t('At least 8 characters.'))}</span></label>
      <div class="error" id="authErr" role="alert"></div>
      <button class="btn block">${esc(t('Create account'))}</button>
    </form>
    <p class="small muted center">${esc(t('Already have an account?'))} <a href="#/login?next=${encodeURIComponent(next)}">${esc(t('Sign in'))}</a></p>`);
  bindLangSwitch(); bindGoogle(next);
  $('#authForm').onsubmit = e => {
    e.preventDefault();
    const f = formData(e.target);
    if (!f.country) { needCountry(e.target); return; }
    withBusy(e.submitter, async () => {
      try {
        await api('/auth/signup', { method: 'POST', body: { ...f, settings: SETTINGS } });
        await loadMe(true);
        Sound.play('celebrate'); confetti(e.submitter);
        toast(t('Welcome to Al Sharq Hubs!'));
        if (FIREBASE_MODE) setTimeout(() => toast(t('We sent you an email to verify your address.'), 'info'), 1200);
        location.hash = next;
      } catch (err) { $('#authErr').textContent = err.message; Sound.play('error'); }
    });
  };
};
// Searchable country picker. Keeps a hidden <input name=...> so forms read it like a normal field.
function countrySelect(name, value, { allowEmpty = true } = {}) {
  const label = value ? countryName(value) : t('Select a country');
  return `<div class="combo" data-combo data-empty="${allowEmpty ? 1 : 0}">
    <input type="hidden" name="${esc(name)}" value="${esc(value || '')}" />
    <button type="button" class="input combo-btn" aria-haspopup="listbox" aria-expanded="false">
      <span class="combo-val">${value ? flag(value, 'sm') : ic('globe')}<span class="${value ? '' : 'muted'}">${esc(label)}</span></span>${ic('chevron', 'down')}</button>
    <div class="combo-pop" hidden>
      <div class="search-input">${ic('search')}<input class="input combo-search" type="search" placeholder="${esc(t('Search a country…'))}" autocomplete="off" aria-label="${esc(t('Search a country…'))}" /></div>
      <ul class="combo-list" role="listbox"></ul>
    </div></div>`;
}
const fold = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[ıİ]/g, 'i');
function comboOptions(q) {
  const f = fold(q.trim());
  return COUNTRY_LIST.map(c => ({ value: c, label: countryName(c) }))
    .filter(o => !f || fold(o.label).includes(f) || fold(o.value).includes(f) || fold(flagCode(o.value)) === f)
    .sort((a, b) => {
      if (f) { const sa = fold(a.label).startsWith(f), sb = fold(b.label).startsWith(f); if (sa !== sb) return sa ? -1 : 1; }
      return a.label.localeCompare(b.label, LOCALE());
    });
}
function comboOpen(combo) {
  document.querySelectorAll('.combo.open').forEach(c => c !== combo && comboClose(c));
  const pop = $('.combo-pop', combo), search = $('.combo-search', combo);
  combo.classList.add('open'); pop.hidden = false; $('.combo-btn', combo).setAttribute('aria-expanded', 'true');
  search.value = ''; comboRender(combo); search.focus();
}
function comboClose(combo, focusBtn = false) {
  combo.classList.remove('open'); $('.combo-pop', combo).hidden = true; $('.combo-btn', combo).setAttribute('aria-expanded', 'false');
  if (focusBtn) $('.combo-btn', combo).focus();
}
function comboRender(combo) {
  const q = $('.combo-search', combo).value, cur = $('input[type=hidden]', combo).value;
  const opts = comboOptions(q).slice(0, 300);
  const clear = combo.dataset.empty === '1' && !q && cur ? `<li role="option" class="combo-opt clear" data-v="">${ic('x')}<span>${esc(t('No country'))}</span></li>` : '';
  $('.combo-list', combo).innerHTML = clear + (opts.map((o, i) => `<li role="option" class="combo-opt ${i === 0 && q ? 'active' : ''}" aria-selected="${o.value === cur}" data-v="${esc(o.value)}">
    ${flag(o.value, 'sm')}<span>${esc(o.label)}</span>${o.value === cur ? ic('check') : ''}</li>`).join('')
    || `<li class="combo-none">${esc(t('No country found.'))}</li>`);
}
function comboPick(combo, v) {
  $('input[type=hidden]', combo).value = v;
  $('.combo-val', combo).innerHTML = v ? `${flag(v, 'sm')}<span>${esc(countryName(v))}</span>` : `${ic('globe')}<span class="muted">${esc(t('Select a country'))}</span>`;
  $('input[type=hidden]', combo).dispatchEvent(new Event('change', { bubbles: true }));
  Sound.play('tap'); comboClose(combo, true);
}
document.addEventListener('click', e => {
  const btn = e.target.closest('.combo-btn'), opt = e.target.closest('.combo-opt'), combo = e.target.closest('.combo');
  if (btn) { const c = btn.closest('.combo'); c.classList.contains('open') ? comboClose(c) : comboOpen(c); return; }
  if (opt) { comboPick(opt.closest('.combo'), opt.dataset.v); return; }
  if (!combo) document.querySelectorAll('.combo.open').forEach(c => comboClose(c));
});
document.addEventListener('input', e => { if (e.target.classList.contains('combo-search')) comboRender(e.target.closest('.combo')); });
document.addEventListener('keydown', e => {
  const combo = e.target.closest?.('.combo');
  if (!combo) return;
  if (e.target.classList.contains('combo-btn') && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') && !combo.classList.contains('open')) {
    e.preventDefault(); comboOpen(combo); return;
  }
  if (!combo.classList.contains('open')) return;
  const items = $$('.combo-opt', combo), i = items.findIndex(x => x.classList.contains('active'));
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); comboClose(combo, true); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = items.length ? (e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1)) : -1;
    items.forEach((x, k) => x.classList.toggle('active', k === n)); items[n]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault(); const pick = items[i >= 0 ? i : 0]; if (pick) comboPick(combo, pick.dataset.v);
  } else if (e.key === 'Tab') comboClose(combo);
}, true);

// ---------- home: hubs ----------
routes[''] = async (_, query) => {
  const country = query.get('country') || '', q = (query.get('q') || '').trim();
  const [stats, countries, hubs, events, waiting] = await Promise.all([api('/stats'), api('/countries'), api('/hubs'), api('/events'),
    canApprove() ? api('/requests/pending').catch(() => []) : []]);
  const matches = v => { const f = fold(v.trim()); return hubs.filter(h => (!country || h.country === country) &&
    (!f || fold([h.name, hubName(h.name, h.country, h.name_ar), h.city, cityName(h.city), h.country, countryName(h.country), h.description].join(' ')).includes(f))); };
  const list = matches(q);
  // what needs this person: join requests to answer, or a first hub to join
  const waitingTotal = waiting.reduce((n, w) => n + w.n, 0);
  const attention = waitingTotal ? `<section class="section attention-wrap">${isAdmin() || waiting.length === 1
      ? `<a class="card attention" href="${isAdmin() && waiting.length > 1 ? '#/admin?tab=requests' : `#/hub/${esc(waiting[0].hub_id)}?tab=requests`}">
        <span class="att-ic">${ic('bell')}<b>${waitingTotal}</b></span><span class="grow"><b>${esc(count(waitingTotal, '{n} join request is waiting', '{n} join requests are waiting'))}</b>
        <span class="small muted">${esc(waiting.map(w => hubName(w.hub_name, w.country, w.hub_name_ar)).join(SETTINGS.lang === 'ar' ? '، ' : ', '))}</span></span>${ic('chevron', 'flip')}</a>`
      : waiting.map(w => `<a class="card attention" href="#/hub/${esc(w.hub_id)}?tab=requests"><span class="att-ic">${ic('bell')}<b>${w.n}</b></span>
        <span class="grow"><b>${esc(count(w.n, '{n} join request is waiting', '{n} join requests are waiting'))}</b><span class="small muted">${esc(hubName(w.hub_name, w.country, w.hub_name_ar))}</span></span>${ic('chevron', 'flip')}</a>`).join('')}</section>` : '';
  const newcomer = !isAdmin() && !(ME.memberships || []).length && !(ME.coordinating || []).length && !(ME.leading || []).length;
  const homeHub = newcomer && hubs.some(h => h.country === ME.user.country) ? ME.user.country : '';
  const getStarted = newcomer && !country && !q ? `<section class="section"><div class="card start-card">
      <span class="start-ic">${ic('sparkle')}</span><div class="grow"><h3>${esc(t('Find your hub'))}</h3>
      <p class="muted small">${esc(t('Join the hub near you to hear about its activities first and register for members-only events.'))}</p></div>
      <a class="btn sm" href="${homeHub ? '#/?country=' + encodeURIComponent(homeHub) : '#hubsSection'}" ${homeHub ? '' : 'data-jump="hubsSection"'}>${homeHub ? flag(homeHub, 'sm') : ic('search')}${esc(homeHub ? t('Hubs in {country}', { country: countryName(homeHub) }) : t('Browse hubs'))}</a></div></section>` : '';
  const mine = (ME.registrations || []).filter(e => !isPast(e.starts_at));
  const first = ME.user.name.split(' ')[0];
  app.innerHTML = `
  <section class="hero">
    <div class="hero-inner">
      <div>
        <p class="eyebrow">${esc(greeting(first))}</p>
        <h1>${esc(t('All Al Sharq Youth hubs. One place.'))}</h1>
        <form class="searchbar" id="search" role="search">${ic('search')}
          <input name="q" type="search" value="${esc(q)}" placeholder="${esc(t('Search a hub, city or country…'))}" aria-label="${esc(t('Search'))}" autocomplete="off" enterkeyhint="search" />
          <button class="btn" aria-label="${esc(t('Search'))}">${ic('search', 'only-sm')}<span class="hide-xs">${esc(t('Search'))}</span></button></form>
      </div>
      <div class="stats">
        <div class="stat"><b>${stats.hubs}</b><span>${esc(t('Hubs'))}</span></div>
        <div class="stat"><b>${stats.countries}</b><span>${esc(t('Countries'))}</span></div>
        <div class="stat"><b>${stats.upcoming}</b><span>${esc(t('Upcoming events'))}</span></div>
      </div>
    </div>
  </section>

  ${attention}${getStarted}
  ${mine.length ? `<section class="section"><div class="section-head"><h2>${esc(t('Your next events'))}</h2><a href="#/profile">${esc(t('See all'))} ${ic('chevron', 'flip')}</a></div>
    <div class="scroller">${mine.slice(0, 6).map(e => eventCard(e)).join('')}</div></section>` : ''}

  <section class="section" id="hubsSection">
    <div class="section-head"><h2>${esc(t('Hubs'))}</h2><span class="muted small" id="hubCount">${esc(count(list.length, '{n} hub', '{n} hubs'))}</span></div>
    <div class="chips" role="tablist" aria-label="${esc(t('Filter by country'))}">
      <a href="#/${q ? '?q=' + encodeURIComponent(q) : ''}" class="chip ${!country ? 'active' : ''}">${ic('globe')}${esc(t('All countries'))}</a>
      ${countries.map(c => `<a href="#/?country=${encodeURIComponent(c.country)}${q ? '&q=' + encodeURIComponent(q) : ''}" class="chip ${country === c.country ? 'active' : ''}">
        ${flag(c.country)}${esc(countryName(c.country))}<span class="chip-count">${c.hubs}</span></a>`).join('')}
    </div>
    <div class="grid" id="hubGrid">${list.map(hubCard).join('') || empty(esc(t('No hubs match your search.')), 'search')}</div>
  </section>

  <section class="section"><div class="section-head"><h2>${esc(t('Coming up'))}</h2><a href="#/events">${esc(t('All events'))} ${ic('chevron', 'flip')}</a></div>
    <div class="grid events">${events.filter(e => !country || e.country === country).slice(0, 6).map(e => eventCard(e)).join('') || empty(esc(t('No upcoming events right now.')), 'calendar')}</div>
  </section>`;
  // results update while typing; the address keeps the search so Back and sharing still work
  const hashFor = v => { const p = new URLSearchParams(); if (v) p.set('q', v); if (country) p.set('country', country); return '#/' + (p.toString() ? '?' + p : ''); };
  let typing;
  const drawHubs = v => {
    const l = matches(v);
    $('#hubGrid').innerHTML = l.map(hubCard).join('') || empty(esc(t('No hubs match your search.')), 'search', `<button type="button" class="btn sm outline" id="clearSearch">${esc(t('Clear search'))}</button>`);
    $('#hubCount').textContent = count(l.length, '{n} hub', '{n} hubs');
    $('#clearSearch')?.addEventListener('click', () => { $('#search [name=q]').value = ''; drawHubs(''); $('#search [name=q]').focus(); });
    $$('.chips a.chip').forEach(a => { const u = new URLSearchParams((a.getAttribute('href').split('?')[1]) || ''); if (v) u.set('q', v); else u.delete('q'); a.setAttribute('href', '#/' + (u.toString() ? '?' + u : '')); });
    const h = hashFor(v.trim());
    if (location.hash !== h) { history.replaceState(history.state, '', h); router.last = currentRoute().key; }
  };
  $('#search [name=q]').addEventListener('input', ev => { clearTimeout(typing); typing = setTimeout(() => drawHubs(ev.target.value), 160); });
  $('#search').onsubmit = e => {
    e.preventDefault(); clearTimeout(typing); drawHubs(formData(e.target).q);
    e.target.q.blur(); $('#hubsSection').scrollIntoView({ behavior: motionOn() ? 'smooth' : 'auto', block: 'start' });
  };
  $$('[data-jump]').forEach(a => a.onclick = ev => { ev.preventDefault(); $('#' + a.dataset.jump).scrollIntoView({ behavior: motionOn() ? 'smooth' : 'auto' }); });
};
routes.country = name => { replaceHash('#/?country=' + name); };
routes.hubs = (_, query) => { replaceHash('#/' + (query.toString() ? '?' + query : '')); };

// ---------- hub ----------
routes.hub = async (id, query) => {
  const d = await api('/hubs/' + id);
  const { hub, coordinator, score, events, canManage, myMembership, members } = d;
  const initiatives = d.initiatives || [];
  const coCoordinators = d.coCoordinators || [], hubTags = d.hubTags || [], myTags = d.myTags || [];
  const upcoming = events.filter(e => !isPast(e.starts_at)).reverse(), past = events.filter(e => isPast(e.starts_at));
  const approved = (members || []).filter(m => m.status === 'approved'), pending = (members || []).filter(m => m.status === 'pending');
  const action = canManage
    ? `<span class="manage-badge">${ic(isAdmin() ? 'shield' : 'star')}${esc(isAdmin() ? t('You manage this hub (admin)') : t('You coordinate this hub'))}</span>`
    : myMembership === 'approved' ? `<button class="btn white" id="leave">${ic('check')}${esc(t('Member'))}</button>`
    : myMembership === 'pending' ? `<button class="btn white ghosty" id="leave">${ic('clock')}${esc(t('Request pending'))}</button>`
    : `<button class="btn white" id="join">${ic('plus')}${esc(t('Request to join'))}</button>`;
  app.innerHTML = `
  <div class="page-head hub-head-wrap">
    <div class="inner">
      <nav class="crumbs"><a href="#/">${esc(t('Hubs'))}</a>${ic('chevron', 'flip')}<a href="#/?country=${encodeURIComponent(hub.country)}">${esc(countryName(hub.country))}</a></nav>
      <div class="hub-head">
        <div class="hub-flag lg">${flag(hub.country)}</div>
        <div class="grow"><h1>${esc(hubName(hub.name, hub.country, hub.name_ar))}</h1><p>${ic('pin')} ${place(hub.city, hub.country)}</p></div>
        <div class="hub-side"><a class="score-chip" href="#/leaderboard" title="${esc(t('Leaderboard'))}">
          <span class="score-ic">${ic('trophy')}</span>
          <span class="score-txt"><b>${score?.score ?? 0}</b><small>${esc(t('Points'))}</small></span>
          <span class="score-rank">#${score?.rank ?? '–'}</span></a>
          <div class="hub-actions">${action}<button class="btn white ghosty icon-only" id="shareHub" aria-label="${esc(t('Share'))}" title="${esc(t('Share'))}">${ic('share')}</button></div></div>
      </div>
    </div>
  </div>
  <div class="layout">
    <div>
      ${initiatives.length || canManage ? `<section class="inits">
        <div class="section-head"><h2>${ic('rocket')}${esc(t('Initiatives'))} <span class="tab-count">${initiatives.length}</span></h2>
          ${canManage ? `<button class="btn sm outline" id="addInit">${ic('plus')}${esc(t('New initiative'))}</button>` : ''}</div>
        ${initiatives.length ? `<div class="scroller init-row">${initiatives.map(initCard).join('')}</div>`
          : `<p class="muted small">${esc(t('Add the ongoing projects this hub runs, each with its own page and links.'))}</p>`}
      </section>` : ''}
      <div class="tabs" role="tablist" id="tabs">
        <button role="tab" data-t="upcoming">${esc(t('Upcoming'))} <span class="tab-count">${upcoming.length}</span></button>
        <button role="tab" data-t="past">${esc(t('Past'))} <span class="tab-count">${past.length}</span></button>
        ${canManage ? `<button role="tab" data-t="members">${esc(t('Members'))} <span class="tab-count">${approved.length}</span></button>
          <button role="tab" data-t="requests">${esc(t('Requests'))} <span class="tab-count ${pending.length ? 'hot' : ''}">${pending.length}</span></button>` : ''}
      </div>
      ${canManage ? `<div class="row toolbar hub-tools">
        <button class="btn" id="addEvent">${ic('calplus')}${esc(t('New event'))}</button>
        <button class="btn outline" id="addMember">${ic('users')}${esc(t('Add member'))}</button>
        <button class="btn ghost" id="editHub">${ic('edit')}${esc(t('Edit hub'))}</button></div>` : ''}
      <div id="tabBody"></div>
    </div>
    <aside class="side">
      <div class="card"><h3>${esc(t('About'))}</h3><p class="muted pre" dir="auto">${esc(hub.description || t('No description yet.'))}</p>
        ${hub.instagram ? `<a class="link-row" target="_blank" rel="noopener noreferrer" href="https://instagram.com/${encodeURIComponent(hub.instagram.replace(/^@/, ''))}">${ic('instagram')}<bdi dir="ltr">${esc(hub.instagram)}</bdi></a>` : ''}</div>
      <div class="card"><h3>${esc(t('Hub coordinator'))}</h3>${coordinator ? `<div class="person">${avatar(coordinator)}
        <div class="grow"><b>${esc(coordinator.name)}</b>${canManage ? `<button class="icon-btn sm" data-ltags="${esc(coordinator.id)}" aria-label="${esc(t('Roles'))}" title="${esc(t('Roles'))}">${ic('tag')}</button>` : ''}
          ${roleTags(coordinator.tags)}
          <a class="link-row small" href="mailto:${esc(coordinator.email)}">${ic('mail')}${esc(coordinator.email)}</a>
          ${coordinator.phone ? `<a class="link-row small" href="tel:${esc(coordinator.phone)}">${ic('phone')}${esc(coordinator.phone)}</a>` : ''}</div></div>`
        : `<p class="muted">${esc(t('Not assigned yet.'))}</p>`}
        ${coCoordinators.length ? `<h4 class="sub-label">${esc(t('Co-coordinators'))}</h4>${coCoordinators.map(c => `<div class="person sm">${avatar(c, 'sm')}
          <div class="grow"><b>${esc(c.name)}</b>${canManage ? `<button class="icon-btn sm" data-ltags="${esc(c.id)}" aria-label="${esc(t('Roles'))}" title="${esc(t('Roles'))}">${ic('tag')}</button>` : ''}
          ${roleTags(c.tags)}<a class="link-row small" href="mailto:${esc(c.email)}">${ic('mail')}${esc(c.email)}</a></div></div>`).join('')}` : ''}</div>
      ${myTags.length && !canManage ? `<div class="card"><h3>${esc(t('Your roles'))}</h3>${roleTags(myTags)}</div>` : ''}
      <div class="card"><h3>${esc(t('Activity'))}</h3>
        <div class="kv"><span>${esc(t('Events held'))}</span><b>${score?.past_events ?? 0}</b></div>
        <div class="kv"><span>${esc(t('Attendees'))}</span><b>${score?.attendees ?? 0}</b></div>
        <div class="kv"><span>${esc(t('Members'))}</span><b>${d.membersCount}</b></div>
        <a class="small" href="#/leaderboard">${esc(t('How scoring works'))}</a></div>
    </aside>
  </div>`;

  const body = $('#tabBody');
  const memberRows = (list, isPending) => list.length ? `<div class="list">${list.map(m => `<div class="card person-row">
      ${avatar(m)}<div class="grow"><b>${esc(m.name)}</b><div class="small muted">${esc(m.email)}${m.phone ? ' · ' + esc(m.phone) : ''}</div>${roleTags(m.tags)}</div>
      <div class="row-actions"><span class="small muted hide-sm">${esc(fmtShort(m.created_at))}</span>
      ${isPending ? '' : `<button class="btn sm outline" data-tags="${m.id}">${ic('tag')}${esc(t('Roles'))}</button>`}
      ${isPending ? `<button class="btn sm" data-approve="${m.id}">${ic('check')}${esc(t('Approve'))}</button>` : ''}
      <button class="btn sm danger" data-remove="${m.id}" data-name="${esc(m.name)}">${esc(isPending ? t('Decline') : t('Remove'))}</button></div></div>`).join('')}</div>`
    : empty(esc(isPending ? t('No pending requests.') : t('No members yet.')), 'users');
  const show = tab => {
    $$('#tabs button').forEach(b => { b.classList.toggle('active', b.dataset.t === tab); b.setAttribute('aria-selected', b.dataset.t === tab); });
    fitTabs(app);
    body.classList.remove('fade-in'); void body.offsetWidth; body.classList.add('fade-in');
    body.innerHTML = tab === 'upcoming' ? `<div class="grid events">${upcoming.map(e => eventCard(e, { showHub: false })).join('') || empty(esc(t('No upcoming events — check back soon.')), 'calendar')}</div>`
      : tab === 'past' ? `<div class="grid events">${past.map(e => eventCard(e, { showHub: false })).join('') || empty(esc(t('No past events yet.')), 'calendar')}</div>`
      : tab === 'members' ? `<p class="notice">${ic('lock')}${esc(t('Private: only this hub’s coordinator and admins can see the member list.'))}</p>
        ${approved.length ? memberFilterBar() : ''}<div id="memList"></div>`
      : memberRows(pending, true);
    if (tab === 'members') bindMemberFilter(tab);
    bindMemberActions(tab);
  };
  // Members tab: filter by role (or "no role") and search by name or email. The filter is kept per hub while you browse.
  const mf = MEMBER_FILTER[hub.id] ||= { role: '', q: '' };
  const leads = [coordinator, ...coCoordinators].filter(Boolean);
  const roleCounts = () => {
    const c = new Map();
    for (const p of [...approved, ...leads]) for (const x of p.tags || []) c.set(x, (c.get(x) || 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1] || t(a[0]).localeCompare(t(b[0]), LOCALE()));
  };
  const memberFilterBar = () => {
    const roles = roleCounts(), none = approved.filter(m => !(m.tags || []).length).length;
    if (mf.role && mf.role !== '-' && !roles.some(([x]) => x === mf.role)) mf.role = '';
    const chip = (v, label, n, icon) => `<button type="button" class="chip ${mf.role === v ? 'active' : ''}" data-rf="${esc(v)}" aria-pressed="${mf.role === v}">
      ${icon ? ic(icon) : ''}${esc(label)}<span class="chip-count">${n}</span></button>`;
    return `<div class="member-tools">
      <div class="search-input">${ic('search')}<input class="input" type="search" id="memQ" value="${esc(mf.q)}" placeholder="${esc(t('Search members…'))}" aria-label="${esc(t('Search members…'))}" autocomplete="off" /></div>
      ${roles.length ? `<div class="chips" role="group" aria-label="${esc(t('Filter by role'))}">
        ${chip('', t('All roles'), approved.length, 'users')}${roles.map(([x, n]) => chip(x, t(x), n, 'tag')).join('')}${none ? chip('-', t('No role'), none) : ''}</div>` : ''}
    </div>`;
  };
  const drawMembers = tab => {
    const f = fold(mf.q.trim());
    const hit = p => !f || fold(p.name).includes(f) || fold(p.email).includes(f);
    const byRole = p => !mf.role || (mf.role === '-' ? !(p.tags || []).length : (p.tags || []).includes(mf.role));
    const list = approved.filter(p => hit(p) && byRole(p));
    // when a role is picked, also show coordinators who hold it (they are not always members)
    const ids = new Set(approved.map(m => String(m.id)));
    const leadHits = mf.role && mf.role !== '-' ? leads.filter(p => !ids.has(String(p.id)) && hit(p) && byRole(p)) : [];
    const box = $('#memList');
    box.innerHTML = (leadHits.length ? `<div class="list lead-hits">${leadHits.map(p => `<div class="card person-row">${avatar(p)}
        <div class="grow"><b>${esc(p.name)}</b> <span class="role-badge r-coordinator">${ic('star')}${esc(t('Coordinator'))}</span>
        <div class="small muted">${esc(p.email)}</div>${roleTags(p.tags)}</div></div>`).join('')}</div>` : '')
      + (list.length || leadHits.length ? (list.length ? memberRows(list, false) : '')
        : approved.length ? empty(esc(t('No members match this filter.')), 'search') : memberRows([], false));
    bindMemberActions(tab);
  };
  const bindMemberFilter = tab => {
    drawMembers(tab);
    $$('[data-rf]', body).forEach(b => b.onclick = () => {
      mf.role = mf.role === b.dataset.rf ? '' : b.dataset.rf; Sound.play('tap');
      $$('[data-rf]', body).forEach(x => { const on = x.dataset.rf === mf.role; x.classList.toggle('active', on); x.setAttribute('aria-pressed', on); });
      drawMembers(tab);
    });
    $('#memQ')?.addEventListener('input', ev => { mf.q = ev.target.value; drawMembers(tab); });
  };
  const bindMemberActions = tab => {
    body.querySelectorAll('[data-tags]').forEach(b => b.onclick = () => {
      const m = approved.find(x => String(x.id) === b.dataset.tags);
      tagEditor(m.name, m.tags, hubTags, async tags => { await api(`/hubs/${hub.id}/members/${m.id}/tags`, { method: 'PUT', body: { tags } }); router({ quiet: true, tab }); });
    });
    body.querySelectorAll('[data-approve],[data-remove]').forEach(b => b.onclick = async () => {
      const uid = b.dataset.approve || b.dataset.remove;
      if (b.dataset.remove && !(await confirmDialog(t('Remove {name} from this hub?', { name: b.dataset.name }), { confirmText: t('Remove'), danger: true }))) return;
      await act(b, async () => {
        await api(`/hubs/${hub.id}/members/${uid}`, { method: 'PUT', body: { status: b.dataset.approve ? 'approved' : 'removed' } });
        if (b.dataset.approve) Sound.play('celebrate');
        toast(b.dataset.approve ? t('Member approved') : t('Removed'));
        router({ quiet: true, tab });
      });
    });
  };
  $('#tabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { Sound.play('tap'); show(b.dataset.t); } };
  const wantTab = router.tab || query?.get('tab');
  show(wantTab && $(`#tabs [data-t=${wantTab}]`) ? wantTab : 'upcoming');

  $('#join')?.addEventListener('click', ev => act(ev.currentTarget, async () => {
    await api(`/hubs/${hub.id}/join`, { method: 'POST' }); confetti(ev.currentTarget); Sound.play('celebrate'); navigator.vibrate?.(30);
    toast(t('Request sent to the coordinator')); await loadMe(); router({ quiet: true });
  }));
  $('#leave')?.addEventListener('click', async ev => {
    const btn = ev.currentTarget;
    if (!(await confirmDialog(myMembership === 'approved' ? t('Leave this hub?') : t('Cancel your join request?'), { danger: true, confirmText: t('Yes') }))) return;
    await act(btn, async () => { await api(`/hubs/${hub.id}/join`, { method: 'DELETE' }); toast(myMembership === 'approved' ? t('You left the hub.') : t('Request cancelled'), 'info'); await loadMe(); router({ quiet: true }); });
  });
  $('#shareHub').onclick = () => shareLink(hubName(hub.name, hub.country, hub.name_ar), location.href.split('?')[0]);
  $('#addEvent')?.addEventListener('click', () => eventForm(hub.id, null, { initiatives }));
  $('#addInit')?.addEventListener('click', () => initForm(hub.id));
  $('#addMember')?.addEventListener('click', () => memberForm(hub));
  $$('[data-ltags]').forEach(b => b.onclick = () => {
    const lead = [coordinator, ...coCoordinators].find(x => x && String(x.id) === b.dataset.ltags);
    tagEditor(lead.name, lead.tags, hubTags, async tags => { await api(`/hubs/${hub.id}/leads/${lead.id}/tags`, { method: 'PUT', body: { tags } }); router({ quiet: true, keepScroll: true }); });
  });
  $('#editHub')?.addEventListener('click', () => (isAdmin() ? hubForm({ ...hub, co: coCoordinators }) : hubDetailsForm(hub)));
};

// ---------- events ----------
routes.events = async (_, query) => {
  const when = query.get('when') || 'upcoming', country = query.get('country') || '';
  const [events, countries] = await Promise.all([api(`/events?when=${when}${country ? '&country=' + encodeURIComponent(country) : ''}`), api('/countries')]);
  app.innerHTML = `<div class="page-head"><div class="inner"><h1>${esc(t('Events'))}</h1><p>${esc(t('Every activity from every hub, in one place.'))}</p></div></div>
    <div class="toolbar row">
      <div class="seg" role="group">${[['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']].map(([v, l]) =>
        `<button data-when="${v}" class="${when === v ? 'active' : ''}">${esc(t(l))}</button>`).join('')}</div>
      <select class="input" id="fCountry" aria-label="${esc(t('Country'))}"><option value="">${esc(t('All countries'))}</option>
        ${countries.map(c => `<option value="${esc(c.country)}" ${c.country === country ? 'selected' : ''}>${esc(countryName(c.country))}</option>`).join('')}</select>
      <span class="muted small">${esc(count(events.length, '{n} event', '{n} events'))}</span>
    </div>
    <div class="grid events">${events.map(e => eventCard(e)).join('') || empty(esc(t('No events match these filters.')), 'calendar')}</div>`;
  const go = w => { location.hash = `#/events?when=${w}${$('#fCountry').value ? '&country=' + encodeURIComponent($('#fCountry').value) : ''}`; };
  $$('[data-when]').forEach(b => b.onclick = () => go(b.dataset.when));
  $('#fCountry').onchange = () => go(when);
};

routes.event = async id => {
  const { event: e, registered, ticket, canManage, attendees, coordinator } = await api('/events/' + id);
  NAV.up = '#/hub/' + e.hub_id;
  const past = isPast(e.starts_at), full = e.capacity && e.registered_count >= e.capacity;
  const spots = e.capacity ? Math.max(0, e.capacity - e.registered_count) : null;
  // the ticket stays on screen until the event is over (its end, or 12 hours after the start)
  const over = Date.now() > (e.ends_at ? toDate(e.ends_at).getTime() : toDate(e.starts_at).getTime() + 12 * 3600e3);
  const checkedIn = ticket?.checked_in_at
    ? `<div class="notice ok">${ic('check')}<span>${esc(t('You’re checked in. Welcome!'))} <bdi class="muted">${esc(fmtTime(ticket.checked_in_at))}</bdi></span></div>` : '';
  const ticketBtn = ticket?.code && !ticket.checked_in_at && !over
    ? `<button class="btn block" id="ticketBtn">${ic('qr')}${esc(t('Show my ticket'))}</button>` : '';
  const action = past ? `${checkedIn}${ticketBtn}<button class="btn block ${ticketBtn ? 'ghost' : ''}" disabled>${esc(t(over ? 'This event has ended' : 'Registration is closed'))}</button>`
    : registered ? `<div class="notice ok">${ic('check')}${esc(t('You’re registered. See you there!'))}</div>${checkedIn}${ticketBtn}
        ${e.attend_link ? `<a class="btn block" href="${esc(e.attend_link)}" target="_blank" rel="noopener noreferrer">${ic('external')}${esc(t('Open the link to attend'))}</a>` : ''}
        <button class="btn block outline" id="ics">${ic('calplus')}${esc(t('Add to calendar'))}</button>
        ${ticket?.checked_in_at ? '' : `<button class="btn block ghost danger-text" id="unreg">${esc(t('Cancel my registration'))}</button>`}`
    : full ? `<button class="btn block" disabled>${esc(t('This event is full'))}</button>`
    : `<button class="btn block lg" id="reg">${ic('check')}${esc(t('Register'))}</button>
       ${e.has_attend_link ? `<p class="small muted center">${ic('lock')} ${esc(t('The link to attend is shared after you register.'))}</p>` : ''}`;
  app.innerHTML = `
  <div class="event-hero ${e.poster_url ? 'has-poster' : ''}">
    ${e.poster_url ? `<div class="event-hero-bg" style="background-image:url('${esc(e.poster_url)}')"></div>` : ''}
    <div class="inner">
      <nav class="crumbs"><a href="#/hub/${e.hub_id}">${flag(e.country)} ${esc(hubName(e.hub_name, e.country, e.hub_name_ar))}</a>${ic('chevron', 'flip')}<span>${esc(t('Event'))}</span></nav>
      <div class="event-hero-grid">
        ${e.poster_url ? `<button class="poster-full" id="posterBtn" aria-label="${esc(t('View poster'))}"><img src="${esc(e.poster_url)}" alt="${esc(t('Event poster'))}" /></button>` : ''}
        <div>
          <div class="meta">${e.initiative_name ? `<a class="pill on-dark" href="#/initiative/${esc(e.initiative_id)}">${ic('rocket')}${esc(e.initiative_name)}</a>` : ''}${e.category ? pill(t(e.category), 'on-dark') : ''}${eventStatus(e)}${e.members_only ? pill(t('Members only'), 'gold', 'lock') : ''}</div>
          <h1>${esc(e.title)}</h1>
          <p class="hero-sub">${ic('calendar')} ${esc(fmtDay(e.starts_at))} ${past ? '' : whenPill(e)}</p>
          <p class="hero-sub">${ic('clock')} <bdi>${esc(fmtTime(e.starts_at))}</bdi>${e.ends_at ? ' – <bdi>' + esc(fmtTime(e.ends_at)) + '</bdi>' : ''}</p>
        </div>
      </div>
    </div>
  </div>
  <div class="layout event-layout">
    <div class="card">
      <h3>${esc(t('About this event'))}</h3>
      <p class="pre" dir="auto">${esc(e.description || t('No description yet.'))}</p>
      <div class="facts">
        <div class="fact">${ic('pin')}<div><span>${esc(t('Location'))}</span><b>${esc(e.location || t('To be announced'))}</b></div></div>
        <div class="fact">${ic('users')}<div><span>${esc(t('Registered'))}</span><b>${e.registered_count}${e.capacity ? ` / ${e.capacity}` : ''}</b>
          ${spots !== null && !past ? `<small>${esc(count(spots, '{n} spot left', '{n} spots left'))}</small>` : ''}</div></div>
        <div class="fact">${ic('link')}<div><span>${esc(t('Link to attend'))}</span><b>${e.attend_link
          ? `<a href="${esc(e.attend_link)}" target="_blank" rel="noopener noreferrer">${esc(hostOf(e.attend_link))}</a>`
          : esc(e.has_attend_link ? t('Shared after you register') : t('None'))}</b></div></div>
      </div>
      ${e.capacity ? `<div class="bar cap"><i style="width:${Math.min(100, (e.registered_count / e.capacity) * 100)}%"></i></div>` : ''}
      ${canManage ? `<div class="row toolbar"><button class="btn outline" id="edit">${ic('edit')}${esc(t('Edit event'))}</button>
        <button class="btn danger" id="del">${ic('trash')}${esc(t('Delete'))}</button></div>` : ''}
    </div>
    <aside class="side">
      <div class="card action-card">${action}<button class="btn block ghost" id="share">${ic('share')}${esc(t('Share'))}</button></div>
      ${coordinator ? `<div class="card questions-card"><h3>${esc(t('Questions?'))}</h3><div class="person">${avatar(coordinator)}
        <div><b>${esc(coordinator.name)}</b><div class="small muted">${esc(t('Hub coordinator'))}</div>
        <a class="link-row small" href="mailto:${esc(coordinator.email)}">${ic('mail')}${esc(coordinator.email)}</a></div></div></div>` : ''}
    </aside>
  </div>
  ${canManage ? `<section class="section" id="regs"><div class="section-head"><h2>${esc(t('Registrations'))} <span class="tab-count">${attendees.length}</span></h2>
      ${attendees.length ? `<div class="row"><button class="btn sm" id="scanBtn">${ic('scan')}${esc(t('Scan tickets'))}</button>
        <button class="btn ghost sm" id="csv">${ic('download')}${esc(t('Export CSV'))}</button></div>` : ''}</div>
    ${attendees.length ? `<div class="checkin-bar"><span class="pill ok" id="ciCount"></span>
        <div class="search-input">${ic('search')}<input class="input" type="search" id="regSearch" placeholder="${esc(t('Find a person…'))}" aria-label="${esc(t('Find a person…'))}" autocomplete="off" /></div></div>
      <div class="list" id="regList"></div>`
      : empty(esc(t('No registrations yet.')), 'users')}</section>` : ''}`;
  if (canManage && attendees.length) bindCheckinList(id, attendees);
  $('#ticketBtn')?.addEventListener('click', () => showTicket(e, ticket));
  $('#scanBtn')?.addEventListener('click', () => scanTickets(e, attendees));

  $('#reg')?.addEventListener('click', ev => withBusy(ev.currentTarget, async () => {
    try {
      await api(`/events/${id}/register`, { method: 'POST' });
      confetti(ev.currentTarget); Sound.play('celebrate'); toast(t('You’re registered!'));
      await loadMe(); router({ quiet: true });
    } catch (err) { toast(err.message, 'error'); }
  }));
  $('#unreg')?.addEventListener('click', async ev => {
    const btn = ev.currentTarget;
    if (!(await confirmDialog(t('Cancel your registration for this event?'), { danger: true, confirmText: t('Cancel registration') }))) return;
    await act(btn, async () => { await api(`/events/${id}/register`, { method: 'DELETE' }); toast(t('Registration cancelled'), 'info'); await loadMe(); router({ quiet: true }); });
  });
  $('#ics')?.addEventListener('click', () => calendarChoice(e));
  $('#share').onclick = () => shareLink(e.title);
  $('#posterBtn')?.addEventListener('click', () => modal(e.title, `<img class="poster-view" src="${esc(e.poster_url)}" alt="${esc(t('Event poster'))}" />`, null, { wide: true }));
  $('#edit')?.addEventListener('click', () => eventForm(e.hub_id, e));
  $('#del')?.addEventListener('click', async ev => {
    const btn = ev.currentTarget;
    if (!(await confirmDialog(t('Delete this event? Registrations will be removed too.'), { danger: true, confirmText: t('Delete') }))) return;
    await act(btn, async () => { await api('/events/' + id, { method: 'DELETE' }); toast(t('Event deleted')); replaceHash('#/hub/' + e.hub_id); });
  });
  $('#csv')?.addEventListener('click', () => {
    const rows = [['Name', 'Email', 'Phone', 'Registered at', 'Checked in at'], ...attendees.map(a => [a.name, a.email, a.phone || '', a.created_at, a.checked_in_at || ''])];
    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    downloadFile(csv, `${e.title.replace(/[^\w\- ]+/g, '').trim() || 'event'} - registrations.csv`, 'text/csv');
  });
};
// ---------- QR tickets and check-in ----------
const loadScript = src => (loadScript.cache ||= {})[src] ||= new Promise((ok, no) => {
  const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = () => { delete loadScript.cache[src]; no(new Error(t('Could not load the scanner. Check your connection.'))); };
  document.head.appendChild(el);
});
const ticketText = (e, code) => `ASH1:${e.id}:${code}`;
const prettyCode = c => String(c || '').replace(/^(.{4})(.{4})$/, '$1-$2');
async function showTicket(e, ticket) {
  await loadScript('vendor/qrcode.min.js');
  const q = window.qrcode(0, 'M'); q.addData(ticketText(e, ticket.code)); q.make();
  modal(t('My ticket'), `<div class="ticket">
      <div class="ticket-qr" role="img" aria-label="${esc(t('Ticket QR code'))}">${q.createSvgTag({ cellSize: 8, margin: 2, scalable: true })}</div>
      <b class="ticket-code" dir="ltr">${esc(prettyCode(ticket.code))}</b>
      <div class="ticket-who">${avatar(ME.user, 'sm')}<div><b>${esc(ME.user.name)}</b><div class="small muted">${esc(e.title)}</div></div></div>
      <p class="small muted center">${esc(fmtDay(e.starts_at))} · <bdi>${esc(fmtTime(e.starts_at))}</bdi></p>
      <p class="hint center">${ic('info')} ${esc(t('Show this at the door to check in. Turn your screen brightness up if it does not scan.'))}</p>
    </div>`);
}
// The organisers' list: check people in by hand, undo, search.
function bindCheckinList(eventId, attendees) {
  let q = '';
  const draw = () => {
    const n = attendees.filter(a => a.checked_in_at).length;
    $('#ciCount').innerHTML = `${ic('check')}${esc(t('Checked in: {n} of {total}', { n, total: attendees.length }))}`;
    const f = fold(q), list = attendees.filter(a => !f || fold(a.name).includes(f) || fold(a.email).includes(f));
    $('#regList').innerHTML = list.length ? list.map(a => `<div class="card person-row ${a.checked_in_at ? 'is-in' : ''}">${avatar(a)}<div class="grow"><b>${esc(a.name)}</b>
      <div class="small muted">${esc(a.email)}${a.phone ? ' · ' + esc(a.phone) : ''}</div></div>
      <div class="row-actions">${a.checked_in_at
        ? `<span class="pill ok">${ic('check')}${esc(t('Checked in'))} <bdi>${esc(fmtTime(a.checked_in_at))}</bdi></span>
           <button class="icon-btn sm" data-uncheck="${esc(a.id)}" aria-label="${esc(t('Undo check-in'))}" title="${esc(t('Undo check-in'))}">${ic('undo')}</button>`
        : `<button class="btn sm outline" data-checkin="${esc(a.id)}">${ic('check')}${esc(t('Check in'))}</button>`}</div></div>`).join('')
      : `<p class="muted center">${esc(t('No one matches your search.'))}</p>`;
    $$('[data-checkin]').forEach(b => b.onclick = () => withBusy(b, async () => {
      try {
        const r = await api(`/events/${eventId}/checkin`, { method: 'POST', body: { user_id: b.dataset.checkin } });
        const a = attendees.find(x => String(x.id) === b.dataset.checkin); if (a) a.checked_in_at = r.attendee.checked_in_at;
        Sound.play('success'); draw();
      } catch (err) { toast(err.message, 'error'); }
    }));
    $$('[data-uncheck]').forEach(b => b.onclick = async () => {
      const a = attendees.find(x => String(x.id) === b.dataset.uncheck);
      if (!(await confirmDialog(t('Undo the check-in for {name}?', { name: a?.name || '' }), { confirmText: t('Undo check-in') }))) return;
      try { await api(`/events/${eventId}/checkin/${b.dataset.uncheck}`, { method: 'DELETE' }); if (a) a.checked_in_at = null; draw(); }
      catch (err) { toast(err.message, 'error'); }
    });
  };
  $('#regSearch').oninput = ev => { q = ev.target.value; draw(); };
  bindCheckinList.redraw = draw;
  draw();
}
// The door scanner: camera (BarcodeDetector where the browser has it, else jsQR) plus a typed-code fallback.
function scanTickets(e, attendees) {
  let stream = null, stopped = false, busy = false, last = { text: '', at: 0 }, timer = null;
  const stop = () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach(tr => tr.stop()); bindCheckinList.redraw?.(); };
  modal(t('Scan tickets'), `<div class="scanner">
      <div class="scan-view"><video id="scanVideo" playsinline muted></video><div class="scan-frame" aria-hidden="true"></div>
        <div class="scan-msg" id="scanMsg">${esc(t('Starting the camera…'))}</div></div>
      <div class="scan-result" id="scanResult" aria-live="polite"></div>
      <form class="scan-code" id="codeForm"><input name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false" dir="ltr"
          placeholder="${esc(t('Or type the code, e.g. K7P2-9XQM'))}" aria-label="${esc(t('Ticket code'))}" />
        <button class="btn">${esc(t('Check in'))}</button></form>
      <p class="small muted center" id="scanCount"></p></div>`, async box => {
    const video = $('#scanVideo', box), msg = $('#scanMsg', box), res = $('#scanResult', box);
    const countNow = () => { $('#scanCount', box).textContent = t('Checked in: {n} of {total}', { n: attendees.filter(a => a.checked_in_at).length, total: attendees.length }); };
    countNow();
    const show = (kind, html) => { res.className = 'scan-result ' + kind; res.innerHTML = html; };
    // A ticket held in front of the camera is read once; it can be read again after it has been out of view for 3 seconds.
    const handle = async (text, fromCamera = false) => {
      if (busy || stopped) return;
      if (fromCamera && text === last.text) { last.at = Date.now(); return; }
      busy = true; if (fromCamera) last = { text, at: Date.now() };
      try {
        const r = await api(`/events/${e.id}/checkin`, { method: 'POST', body: { code: text } });
        const a = attendees.find(x => String(x.id) === String(r.attendee.id)); if (a) a.checked_in_at = r.attendee.checked_in_at;
        const who = `${avatar(r.attendee)}<div class="grow"><b>${esc(r.attendee.name)}</b><div class="small">${esc(r.attendee.email || '')}</div></div>`;
        if (r.status === 'already') { show('warn', `${who}<span class="pill warn">${ic('alert')}${esc(t('Already checked in'))} <bdi>${esc(fmtTime(r.attendee.checked_in_at))}</bdi></span>`); Sound.play('error'); navigator.vibrate?.([60, 60, 60]); }
        else { show('ok', `${who}<span class="pill ok">${ic('check')}${esc(t('Checked in'))}</span>`); Sound.play('success'); navigator.vibrate?.(80); }
        countNow();
      } catch (err) { show('bad', `${ic('x')}<b class="grow">${esc(err.message)}</b>`); Sound.play('error'); navigator.vibrate?.([120, 60, 120]); }
      finally { busy = false; }
    };
    $('#codeForm', box).onsubmit = ev => { ev.preventDefault(); const f = ev.target.code; handle(f.value); f.value = ''; f.focus(); };
    // camera
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (stopped) { stream.getTracks().forEach(tr => tr.stop()); return; }
      video.srcObject = stream; await video.play(); msg.hidden = true;
    } catch {
      msg.textContent = t('The camera is not available. Allow camera access, or type the ticket code below.');
      box.querySelector('.scan-view').classList.add('off'); return;
    }
    let detect;
    if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats?.().catch(() => []) || []).includes('qr_code')) {
      const bd = new window.BarcodeDetector({ formats: ['qr_code'] });
      detect = async () => (await bd.detect(video))[0]?.rawValue;
    } else {
      try { await loadScript('vendor/jsqr.min.js'); } catch (err) { msg.hidden = false; msg.textContent = err.message; return; }
      const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
      detect = async () => {
        const w = video.videoWidth, h = video.videoHeight; if (!w) return null;
        const k = Math.min(1, 640 / Math.max(w, h)); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        cx.drawImage(video, 0, 0, cv.width, cv.height);
        return window.jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' })?.data;
      };
    }
    const tick = async () => {
      if (stopped) return;
      try {
        const text = await detect();
        if (text) await handle(text, true);
        else if (last.text && Date.now() - last.at > 3000) last = { text: '', at: 0 };
      } catch { /* frame not ready */ }
      timer = setTimeout(tick, 180);
    };
    tick();
  }, { wide: true, onClose: stop });
}
function downloadFile(content, filename, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function calendarChoice(e) {
  const stamp = s => toDate(s).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = e.ends_at || new Date(toDate(e.starts_at).getTime() + 2 * 36e5).toISOString().slice(0, 19).replace('T', ' ');
  const g = 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${stamp(e.starts_at)}/${stamp(end)}`,
    details: (e.description || '') + (e.attend_link ? '\n' + e.attend_link : '') + '\n' + location.href, location: e.location || e.attend_link || '' });
  modal(t('Add to calendar'), `<div class="cal-choices">
      <a class="card cal-opt" href="${esc(g)}" target="_blank" rel="noopener noreferrer"><span class="cal-ic g">${ic('calendar')}</span><span class="grow"><b>Google Calendar</b><span class="small muted">${esc(t('Opens in a new tab'))}</span></span>${ic('external')}</a>
      <button type="button" class="card cal-opt" id="icsDl"><span class="cal-ic">${ic('download')}</span><span class="grow"><b>${esc(t('Apple, Outlook and others'))}</b><span class="small muted">${esc(t('Downloads a calendar file'))}</span></span>${ic('chevron', 'flip')}</button></div>`, (box, close) => {
    $('#icsDl', box).onclick = () => { downloadICS(e); close(); toast(t('Calendar file downloaded')); };
    $$('a.cal-opt', box).forEach(a => a.addEventListener('click', () => setTimeout(close, 50)));
  });
}
function downloadICS(e) {
  const stamp = s => toDate(s).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = e.ends_at || new Date(toDate(e.starts_at).getTime() + 2 * 36e5).toISOString().slice(0, 19).replace('T', ' ');
  const escI = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Al Sharq Hubs//EN', 'BEGIN:VEVENT',
    `UID:event-${e.id}@alsharq-hubs`, `DTSTAMP:${stamp(new Date().toISOString().slice(0, 19).replace('T', ' '))}`,
    `DTSTART:${stamp(e.starts_at)}`, `DTEND:${stamp(end)}`, `SUMMARY:${escI(e.title)}`,
    `DESCRIPTION:${escI((e.description || '') + (e.attend_link ? '\n' + e.attend_link : ''))}`,
    `LOCATION:${escI(e.location || e.attend_link || '')}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  downloadFile(ics, 'event.ics', 'text/calendar');
}

// ---------- leaderboard ----------
routes.leaderboard = async () => {
  const { rules, hubs } = await api('/leaderboard');
  const max = Math.max(1, ...hubs.map(h => h.score));
  const myIds = new Set([...(ME.memberships || []).filter(m => m.status === 'approved'), ...(ME.coordinating || [])].map(h => String(h.id)));
  const mineTag = h => myIds.has(String(h.id)) ? `<span class="pill gold mine-pill">${ic('star')}${esc(t('Your hub'))}</span>` : '';
  const [a, b, c] = hubs;
  const pod = (h, place, cls) => h ? `<a class="card pod ${cls}" href="#/hub/${h.id}"><div class="pod-place">${place}</div>
    <div class="hub-flag">${flag(h.country)}</div><h3>${esc(hubName(h.name, h.country, h.name_ar))}</h3><div class="muted small">${esc(countryName(h.country))}</div>${mineTag(h)}
    <div class="pts">${h.score}</div><div class="small muted">${esc(t('points'))}</div></a>` : '<div></div>';
  app.innerHTML = `<div class="page-head"><div class="inner"><h1>${esc(t('Most active hubs'))}</h1>
    <p>${esc(t('Each event a hub has held earns {a} points, plus {b} point for every person checked in at the event.', { a: rules.perEvent, b: rules.perAttendee }))}</p></div></div>
    <div class="podium">${pod(b, 2, 'p2')}${pod(a, 1, 'p1')}${pod(c, 3, 'p3')}</div>
    <div class="table-wrap"><table><thead><tr><th>#</th><th>${esc(t('Hub'))}</th><th class="hide-sm">${esc(t('Events held'))}</th><th class="hide-sm">${esc(t('Attendees'))}</th><th class="w-40">${esc(t('Score'))}</th></tr></thead><tbody>
    ${hubs.map(h => `<tr class="${myIds.has(String(h.id)) ? 'mine' : ''}"><td><b>${h.rank}</b></td><td><a class="hub-link" href="#/hub/${h.id}">${flag(h.country)}<span><b>${esc(hubName(h.name, h.country, h.name_ar))}</b><small class="muted">${esc(countryName(h.country))}${myIds.has(String(h.id)) ? ` · ${esc(t('Your hub'))}` : ''}</small></span></a></td>
      <td class="hide-sm">${h.past_events}</td><td class="hide-sm">${h.attendees}</td>
      <td><div class="score-cell"><div class="bar"><i style="width:${(h.score / max) * 100}%"></i></div><b>${h.score}</b></div></td></tr>`).join('')}
    </tbody></table></div>`;
};

// ---------- initiative ----------
routes.initiative = async id => {
  const { initiative: i, hub, canManage, events, siblings } = await api('/initiatives/' + id);
  NAV.up = '#/hub/' + hub.id;
  const isLead = leadsIt(i), canEdit = canManage || isLead, leadsList = i.leads || [];
  const upcoming = events.filter(e => !isPast(e.starts_at)).reverse(), past = events.filter(e => isPast(e.starts_at));
  app.innerHTML = `
  <div class="page-head init-head"><div class="inner">
    <nav class="crumbs"><a href="#/hub/${esc(hub.id)}">${flag(hub.country)} ${esc(hubName(hub.name, hub.country, hub.name_ar))}</a>${ic('chevron', 'flip')}<span>${esc(t('Initiative'))}</span></nav>
    <div class="hub-head">
      ${initLogo(i, 'lg')}
      <div class="grow"><h1>${esc(i.name)}</h1><p>${ic('pin')} ${esc(hubName(hub.name, hub.country, hub.name_ar))} · ${place(hub.city, hub.country)}</p></div>
      ${canEdit ? `<div class="hub-side">${isLead && !canManage ? `<span class="pill on-dark">${ic('star')}${esc(t('You lead this initiative'))}</span>` : ''}
        <button class="btn white" id="editInit">${ic('edit')}${esc(t('Edit'))}</button>
        ${canManage ? `<button class="btn white ghosty" id="delInit" aria-label="${esc(t('Delete'))}">${ic('trash')}</button>` : ''}</div>` : ''}
    </div>
    ${initLinkBtns(i, 'on-dark')}
  </div></div>
  <div class="layout">
    <div>
      ${canEdit ? `<div class="row toolbar"><button class="btn" id="addEvent">${ic('calplus')}${esc(t('New event'))}</button></div>` : ''}
      <div class="section-head"><h2>${esc(t('Upcoming'))} <span class="tab-count">${upcoming.length}</span></h2></div>
      <div class="grid events">${upcoming.map(e => eventCard(e, { showHub: false })).join('') || empty(esc(t('No upcoming events — check back soon.')), 'calendar')}</div>
      ${past.length ? `<div class="section-head"><h2>${esc(t('Past'))} <span class="tab-count">${past.length}</span></h2></div>
        <div class="grid events">${past.map(e => eventCard(e, { showHub: false })).join('')}</div>` : ''}
    </div>
    <aside class="side">
      <div class="card"><h3>${esc(t('About'))}</h3><p class="muted pre" dir="auto">${esc(i.description || t('No description yet.'))}</p></div>
      ${leadsList.length || canManage ? `<div class="card"><h3>${esc(t('Initiative leads'))}</h3>
        ${leadsList.length ? `<div class="stack-sm">${leadsList.map(x => `<div class="person sm">${avatar(x, 'sm')}<div class="grow"><b>${esc(x.name)}</b>
          <a class="link-row small" href="mailto:${esc(x.email)}">${ic('mail')}${esc(x.email)}</a></div></div>`).join('')}</div>`
          : `<p class="muted small">${esc(t('No leads yet. Add them from Edit.'))}</p>`}</div>` : ''}
      <div class="card"><h3>${esc(t('Activity'))}</h3>
        <div class="kv"><span>${esc(t('Events held'))}</span><b>${i.past_events}</b></div>
        <div class="kv"><span>${esc(t('Upcoming events'))}</span><b>${i.upcoming}</b></div></div>
      ${siblings.length ? `<div class="card"><h3>${esc(t('More from {hub}', { hub: hubName(hub.name, hub.country, hub.name_ar) }))}</h3><div class="stack-sm">
        ${siblings.map(x => `<a class="person sm link-card" href="#/initiative/${esc(x.id)}">${initLogo(x, 'sm')}<div class="grow"><b>${esc(x.name)}</b>
          <div class="small muted">${esc(count(x.events_count, '{n} event', '{n} events'))}</div></div></a>`).join('')}</div></div>` : ''}
      <a class="btn ghost block" href="#/hub/${esc(hub.id)}">${ic('back', 'flip')}${esc(t('Back to {hub}', { hub: hubName(hub.name, hub.country, hub.name_ar) }))}</a>
    </aside>
  </div>`;
  $('#editInit')?.addEventListener('click', () => initForm(hub.id, i));
  $('#addEvent')?.addEventListener('click', () => eventForm(hub.id, null, { initiativeId: i.id }));
  $('#delInit')?.addEventListener('click', async ev => {
    const btn = ev.currentTarget;
    if (!(await confirmDialog(t('Delete the initiative “{name}”? Its events stay in the hub.', { name: i.name }), { danger: true, confirmText: t('Delete') }))) return;
    await act(btn, async () => { await api('/initiatives/' + i.id, { method: 'DELETE' }); toast(t('Initiative deleted')); replaceHash('#/hub/' + hub.id); });
  });
};

// ---------- profile ----------
routes.profile = async () => {
  await loadMe();
  const { user: u, memberships, coordinating, registrations } = ME;
  const upcoming = registrations.filter(e => !isPast(e.starts_at)), past = registrations.filter(e => isPast(e.starts_at));
  // hubs I lead come first, then the ones I belong to
  const leadIds = new Set(coordinating.map(h => String(h.id)));
  const myHubs = [...coordinating.map(h => ({ ...h, lead: true })), ...memberships.filter(h => !leadIds.has(String(h.id)))];
  app.innerHTML = `
  <div class="page-head profile-head"><div class="inner">
    <div class="hub-head">
      <label class="avatar-edit" title="${esc(t('Change photo'))}">${avatar(u, 'xl')}<span class="cam">${ic('camera')}</span>
        <input type="file" accept="image/*" id="avatarInput" hidden /></label>
      <div class="grow"><h1>${esc(u.name)}</h1><p>${esc(u.email)}</p><div class="row">${roleBadge(u.role) || `<span class="role-badge">${ic('user')}${esc(t('Member'))}</span>`}
        <span class="small on-dark-muted">${esc(t('Joined {date}', { date: fmtShort(u.created_at) }))}</span></div></div>
      <a class="btn white" href="#/settings">${ic('settings')}${esc(t('Settings'))}</a>
    </div></div></div>

  <div class="layout">
    <div>
      <div class="tabs" id="ptabs">
        <button data-t="events" class="active">${esc(t('My events'))} <span class="tab-count">${upcoming.length}</span></button>
        <button data-t="hubs">${esc(t('My hubs'))} <span class="tab-count">${myHubs.length}</span></button>
        <button data-t="edit">${esc(t('Edit profile'))}</button>
        <button data-t="security">${esc(t('Security'))}</button>
      </div>
      <div id="pbody"></div>
    </div>
    <aside class="side">
      <div class="card"><h3>${esc(t('About me'))}</h3><p class="muted pre">${esc(u.bio || t('Add a short bio from Edit profile.'))}</p>
        ${u.country ? `<div class="link-row">${flag(u.country)} ${place(u.city, u.country)}</div>` : ''}
        ${u.phone ? `<div class="link-row">${ic('phone')}${esc(u.phone)}</div>` : ''}</div>
      ${coordinating.length ? `<div class="card"><h3>${esc(t('Hubs you coordinate'))}</h3>${coordinating.map(h => `<a class="link-row" href="#/hub/${h.id}">${flag(h.country)}${esc(hubName(h.name, h.country, h.name_ar))}</a>`).join('')}</div>` : ''}
      ${(ME.leading || []).length ? `<div class="card"><h3>${esc(t('Initiatives you lead'))}</h3><div class="stack-sm">${ME.leading.map(x => `<a class="person sm link-card" href="#/initiative/${esc(x.id)}">
        ${initLogo(x, 'sm')}<div class="grow"><b>${esc(x.name)}</b><div class="small muted">${flag(x.country)} ${esc(hubName(x.hub_name, x.country, x.hub_name_ar))}</div></div></a>`).join('')}</div></div>` : ''}
    </aside>
  </div>`;
  const body = $('#pbody');
  const show = tab => {
    $$('#ptabs button').forEach(b => b.classList.toggle('active', b.dataset.t === tab));
    fitTabs(app);
    body.classList.remove('fade-in'); void body.offsetWidth; body.classList.add('fade-in');
    if (tab === 'events') body.innerHTML = `<h3 class="sub">${esc(t('Upcoming'))}</h3><div class="grid events">${upcoming.map(e => eventCard(e)).join('') ||
        empty(esc(t('You haven’t registered for anything yet.')), 'calendar', `<a class="btn sm" href="#/events">${esc(t('Browse events'))}</a>`)}</div>
      ${past.length ? `<h3 class="sub">${esc(t('Past'))}</h3><div class="grid events">${past.map(e => eventCard(e)).join('')}</div>` : ''}`;
    if (tab === 'hubs') body.innerHTML = `<div class="grid">${myHubs.map(h => `<a class="card hub-card" href="#/hub/${h.id}"><div class="hub-card-top">
        <div class="hub-flag">${flag(h.country)}</div><div class="grow"><h3>${esc(hubName(h.name, h.country, h.name_ar))}</h3><div class="muted small">${place(h.city, h.country)}</div></div></div>
        <div class="meta">${h.lead ? pill(t('Coordinator'), 'gold', 'star') : h.status === 'approved' ? pill(t('Member'), 'ok', 'check') : pill(t('Pending approval'), 'grey', 'clock')}${roleTags(h.tags)}</div></a>`).join('') ||
        empty(esc(t('You’re not a member of a hub yet.')), 'users', `<a class="btn sm" href="#/">${esc(t('Explore hubs'))}</a>`)}</div>`;
    if (tab === 'edit') {
      body.innerHTML = `<form class="card form" id="pf">
        <label>${esc(t('Full name'))}<input name="name" required value="${esc(u.name)}" /></label>
        <div class="two"><label>${esc(t('Country'))}${countrySelect('country', u.country || '', { allowEmpty: false })}</label>
          <label>${esc(t('City'))}<input name="city" value="${esc(u.city || '')}" /></label></div>
        <label>${esc(t('Phone'))}<input name="phone" type="tel" value="${esc(u.phone || '')}" /></label>
        <label>${esc(t('Bio'))}<textarea name="bio" rows="4" maxlength="600" placeholder="${esc(t('Tell people a little about yourself'))}">${esc(u.bio || '')}</textarea></label>
        <label>${esc(t('Email'))}<input value="${esc(u.email)}" disabled /><span class="hint">${esc(t('Contact an admin to change your email.'))}</span></label>
        <div class="error" id="pErr"></div>
        <div class="row end">${u.avatar_url ? `<button type="button" class="btn ghost" id="rmAvatar">${esc(t('Remove photo'))}</button>` : ''}<button class="btn">${esc(t('Save changes'))}</button></div></form>`;
      $('#pf').onsubmit = ev => { ev.preventDefault(); withBusy(ev.submitter, async () => {
        try { await api('/me', { method: 'PUT', body: formData(ev.target) }); await loadMe(); toast(t('Profile saved')); renderShell(); router({ quiet: true, tab: 'edit' }); }
        catch (err) { $('#pErr').textContent = err.message; Sound.play('error'); }
      }); };
      $('#rmAvatar')?.addEventListener('click', ev => act(ev.currentTarget, async () => { await api('/me', { method: 'PUT', body: { avatar: '' } }); await loadMe(); renderShell(); toast(t('Photo removed'), 'info'); router({ quiet: true, tab: 'edit' }); }));
    }
    if (tab === 'security') {
      const googleOnly = FIREBASE_MODE && !(u.providers || []).includes('password');
      body.innerHTML = `${FIREBASE_MODE ? `<div class="card verify-card"><h3>${esc(t('Email'))}</h3>
          <p class="row">${esc(u.email)} ${u.email_verified ? pill(t('Verified'), 'ok', 'check') : pill(t('Not verified'), 'grey', 'clock')}</p>
          ${u.email_verified ? '' : `<p class="muted small">${esc(t('Open the link we emailed you, then sign in again.'))}</p>
          <div class="row end"><button type="button" class="btn outline sm" id="resendVerify">${ic('mail')}${esc(t('Resend verification email'))}</button></div>`}</div>` : ''}
        ${googleOnly ? `<div class="card"><h3>${esc(t('Sign-in method'))}</h3><p class="row">${GOOGLE_LOGO}${esc(t('You sign in with your Google account.'))}</p></div>` : `<form class="card form" id="pwf"><h3>${esc(t('Change password'))}</h3>
        <label>${esc(t('Current password'))}<input name="current" type="password" required autocomplete="current-password" /></label>
        <label>${esc(t('New password'))}<input name="next" type="password" required minlength="8" autocomplete="new-password" /><span class="hint">${esc(t('At least 8 characters.'))}</span></label>
        <div class="error" id="pwErr"></div><div class="row end"><button class="btn">${esc(t('Update password'))}</button></div></form>`}
        <div class="card danger-zone"><h3>${esc(t('Delete account'))}</h3><p class="muted">${esc(t('This permanently deletes your account, memberships and registrations.'))}</p>
          <div class="row end"><button class="btn danger" id="delMe">${ic('trash')}${esc(t('Delete my account'))}</button></div></div>`;
      $('#resendVerify')?.addEventListener('click', ev => withBusy(ev.currentTarget, async () => {
        try { await api('/auth/verify', { method: 'POST' }); toast(t('Verification email sent.'), 'info'); }
        catch (err) { toast(err.message, 'error'); }
      }));
      if ($('#pwf')) $('#pwf').onsubmit = ev => { ev.preventDefault(); withBusy(ev.submitter, async () => {
        try { await api('/me/password', { method: 'PUT', body: formData(ev.target) }); ev.target.reset(); toast(t('Password updated')); }
        catch (err) { $('#pwErr').textContent = err.message; Sound.play('error'); }
      }); };
      $('#delMe').onclick = () => modal(t('Delete account'), `<form class="form" id="dmf"><p class="muted">${esc(googleOnly ? t('Confirm with your Google account. This cannot be undone.') : t('Enter your password to confirm. This cannot be undone.'))}</p>
        ${googleOnly ? '' : `<label>${esc(t('Password'))}<input name="password" type="password" required /></label>`}<div class="error" id="dmErr"></div>
        <button class="btn danger-solid">${esc(t('Delete my account'))}</button></form>`, (box, close) => {
        $('#dmf', box).onsubmit = ev => { ev.preventDefault(); withBusy(ev.submitter, async () => {
          try { await api('/me', { method: 'DELETE', body: googleOnly ? { google: true } : formData(ev.target) }); close(); ME = { user: null }; renderShell(); location.hash = '#/login'; toast(t('Your account was deleted.'), 'info'); }
          catch (err) { $('#dmErr', box).textContent = err.message; Sound.play('error'); } }); };
      });
    }
  };
  $('#ptabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { Sound.play('tap'); show(b.dataset.t); } };
  show(router.tab || 'events');
  $('#avatarInput').onchange = async ev => {
    const file = ev.target.files[0]; if (!file) return;
    try {
      const data = await readImage(file, { max: 320, quality: 0.85, square: true });
      await api('/me', { method: 'PUT', body: { avatar: data } });
      await loadMe(); renderShell(); toast(t('Photo updated')); router({ quiet: true });
    } catch (err) { toast(err.message, 'error'); }
  };
};

// ---------- settings ----------
routes.settings = () => {
  const opt = (group, value, label, icon, desc = '') => `<button type="button" class="opt-card ${SETTINGS[group] === value ? 'active' : ''}" data-set="${group}" data-val="${value}" aria-pressed="${SETTINGS[group] === value}">
    ${icon ? `<span class="opt-ic">${icon}</span>` : ''}<span class="opt-label">${label}</span>${desc ? `<span class="opt-desc">${esc(desc)}</span>` : ''}</button>`;
  const toggle = (key, label, desc, icon) => `<div class="setting-row"><span class="opt-ic">${ic(icon)}</span><div class="grow"><b>${esc(label)}</b><div class="small muted">${esc(desc)}</div></div>
    <button type="button" class="switch ${SETTINGS[key] ? 'on' : ''}" role="switch" aria-checked="${!!SETTINGS[key]}" data-toggle="${key}" aria-label="${esc(label)}"><span></span></button></div>`;
  app.innerHTML = `<div class="page-head"><div class="inner">
    ${ME.user ? '' : `<nav class="crumbs"><a href="#/login">${ic('back', 'flip')}${esc(t('Back to sign in'))}</a></nav>`}
    <h1>${esc(t('Settings'))}</h1><p>${esc(t('Make Al Sharq Hubs work the way you like.'))}</p></div></div>
  <div class="settings">
    ${ME.user && canApprove() ? `<section class="card" id="pushCard"><h3>${ic('bell')}${esc(t('Notifications'))}</h3>
      <p class="muted small">${esc(t('Get a notification on this device when someone asks to join a hub you manage. It can take a few minutes to arrive.'))}</p>
      <div id="pushBody"></div></section>` : ''}
    <section class="card"><h3>${ic('globe')}${esc(t('Language'))}</h3>
      <div class="opt-grid">${opt('lang', 'en', 'English', '<b class="lang-glyph">En</b>')}${opt('lang', 'ar', 'العربية', '<b class="lang-glyph">ع</b>')}${opt('lang', 'tr', 'Türkçe', '<b class="lang-glyph">Tr</b>')}</div></section>
    <section class="card"><h3>${ic('sun')}${esc(t('Appearance'))}</h3>
      <div class="opt-grid">${opt('theme', 'light', esc(t('Light')), ic('sun'))}${opt('theme', 'dark', esc(t('Dark')), ic('moon'))}${opt('theme', 'system', esc(t('System')), ic('monitor'), t('Follows your device'))}</div></section>
    <section class="card"><h3>${ic('eye')}${esc(t('Colour-blind mode'))}</h3>
      <p class="small muted">${esc(t('Uses colours that are easier to tell apart, and adds icons and underlines so nothing relies on colour alone.'))}</p>
      <div class="opt-grid">${opt('cb', 'off', esc(t('Off')), ic('x'))}${opt('cb', 'rg', esc(t('Red–green')), '<span class="swatches"><i style="background:#0072B2"></i><i style="background:#E69F00"></i></span>', t('Protanopia / deuteranopia'))}
        ${opt('cb', 'by', esc(t('Blue–yellow')), '<span class="swatches"><i style="background:#D81B60"></i><i style="background:#00897B"></i></span>', t('Tritanopia'))}</div>
      <div class="cb-preview">${pill(t('Open'), 'ok', 'check')}${pill(t('Full'), 'warn', 'x')}${pill(t('Members only'), 'gold', 'lock')}<span class="link-sample">${esc(t('Example link'))}</span></div></section>
    <section class="card">
      ${toggle('sound', t('Sound effects'), t('Gentle sounds for taps, success and errors.'), 'volume')}
      ${toggle('motion', t('Animations'), t('Turn off to reduce motion across the app.'), 'sparkle')}
    </section>
    ${ME.user ? `<section class="card"><h3>${ic('user')}${esc(t('Account'))}</h3><div class="row">
      <a class="btn outline" href="#/profile">${ic('edit')}${esc(t('Edit profile'))}</a><button class="btn ghost" id="setLogout">${ic('logout')}${esc(t('Sign out'))}</button></div></section>` : ''}
  </div>`;
  $$('[data-set]').forEach(b => b.onclick = async () => {
    Sound.play('toggle');
    await updateSettings({ [b.dataset.set]: b.dataset.val });
    if (b.dataset.set !== 'lang') { $$(`[data-set=${b.dataset.set}]`).forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', x === b); }); }
  });
  $$('[data-toggle]').forEach(b => b.onclick = () => {
    const key = b.dataset.toggle, v = !SETTINGS[key];
    updateSettings({ [key]: v });
    b.classList.toggle('on', v); b.setAttribute('aria-checked', v);
    if (key === 'sound' && v) Sound.play('success'); else Sound.play('toggle');
  });
  $('#setLogout')?.addEventListener('click', () => $('#logoutBtn')?.click());
  if ($('#pushCard')) drawPush();
};

// ---------- push notifications (join requests) ----------
// People who can approve join requests: admins and the coordinators of at least one hub.
const canApprove = () => isAdmin() || (ME.coordinating || []).length > 0;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64urlBytes = s => { const b = atob((s + '==='.slice((s.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function currentPushSub() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
async function enablePush() {
  const cfg = await api('/push/config');
  if (!cfg.available) throw new Error(t('Notifications work in the online version of the app.'));
  if (!cfg.vapid_public) throw new Error(t('Notifications are still being set up. Please try again in a few minutes.'));
  if (await Notification.requestPermission() !== 'granted') throw new Error(t('Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.'));
  const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
  const key = b64urlBytes(cfg.vapid_public);
  let sub = await reg.pushManager.getSubscription();
  const sameKey = s => { const k = s?.options?.applicationServerKey; return !k || new Uint8Array(k).join() === key.join(); };
  if (sub && !sameKey(sub)) { await sub.unsubscribe(); sub = null; }
  if (!sub) {
    try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }
    catch { throw new Error(t('This device could not be set up for notifications. Private or incognito windows cannot get them.')); }
  }
  const j = sub.toJSON();
  await api('/push/subscribe', { method: 'POST', body: { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent.slice(0, 200) } });
  return reg;
}
async function disablePush() {
  const sub = await currentPushSub();
  if (sub) { await api('/push/subscribe', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
}
async function drawPush() {
  const box = $('#pushBody'); if (!box) return;
  if (!pushSupported()) {
    box.innerHTML = `<div class="notice">${ic('info')}<span>${esc(isIOS() && !isStandalone()
      ? t('On iPhone and iPad, first add this app to your Home Screen: tap Share, then Add to Home Screen. Open it from there and turn notifications on here.')
      : t('This browser cannot show notifications. Try Chrome, Edge, Firefox or Safari.'))}</span></div>`;
    return;
  }
  const sub = await currentPushSub().catch(() => null), on = !!sub && Notification.permission === 'granted';
  box.innerHTML = on
    ? `<div class="notice ok">${ic('check')}<span>${esc(t('Notifications are on for this device.'))}</span></div>
       <div class="row"><button class="btn outline" id="pushTest">${ic('bell')}${esc(t('Show a test notification'))}</button>
       <button class="btn ghost danger-text" id="pushOff">${esc(t('Turn off on this device'))}</button></div>`
    : `${Notification.permission === 'denied' ? `<div class="notice">${ic('alert')}<span>${esc(t('Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.'))}</span></div>` : ''}
       <button class="btn" id="pushOn">${ic('bell')}${esc(t('Turn on notifications'))}</button>`;
  $('#pushOn')?.addEventListener('click', ev => withBusy(ev.currentTarget, async () => {
    try { await enablePush(); Sound.play('success'); toast(t('Notifications are on for this device.')); drawPush(); }
    catch (err) { toast(err.message, 'error'); drawPush(); }
  }));
  $('#pushOff')?.addEventListener('click', ev => withBusy(ev.currentTarget, async () => { await disablePush(); toast(t('Notifications turned off for this device.'), 'info'); drawPush(); }));
  $('#pushTest')?.addEventListener('click', async () => {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(t('New join request'), { body: t('This is how a join request will look.'), icon: 'img/icon-180.png', badge: 'img/favicon.png', tag: 'test', lang: SETTINGS.lang, dir: SETTINGS.lang === 'ar' ? 'rtl' : 'auto', data: { url: '#/admin?tab=requests' } });
  });
}

// ---------- admin ----------
routes.admin = async (_, query) => {
  if (!isAdmin()) { app.innerHTML = empty(esc(t('Admins only.')), 'lock'); return; }
  const tab = query.get('tab') || 'overview';
  const d = await api('/admin/overview');
  const tabs = [['overview', 'Overview'], ['hubs', 'Hubs'], ['requests', 'Join requests']];
  if (isSuper()) tabs.push(['accounts', 'Accounts']);
  app.innerHTML = `<div class="page-head"><div class="inner"><h1>${esc(t('Admin'))}</h1>
    <p>${esc(isSuper() ? t('Super admin: full access to hubs, accounts and roles.') : t('Create hubs, add members and manage events.'))}</p></div></div>
    <div class="tabs" id="atabs">${tabs.map(([k, l]) => `<a href="#/admin?tab=${k}" class="${tab === k ? 'active' : ''}">${esc(t(l))}${k === 'requests' && d.pending.length ? ` <span class="tab-count hot">${d.pending.length}</span>` : ''}</a>`).join('')}</div>
    <div id="abody"></div>`;
  const body = $('#abody');

  if (tab === 'overview') {
    const T = d.totals;
    body.innerHTML = `<div class="kpis">
      ${[['grid', d.hubs.length, 'Hubs'], ['globe', new Set(d.hubs.map(h => h.country)).size, 'Countries'], ['users', T.users, 'Accounts'],
        ['star', T.members, 'Hub members'], ['calendar', T.upcoming, 'Upcoming events'], ['check', T.registrations, 'Registrations']]
        .map(([i, v, l]) => `<div class="card kpi">${ic(i)}<b>${v}</b><span>${esc(t(l))}</span></div>`).join('')}</div>
      <div class="row toolbar"><button class="btn" id="newHub">${ic('plus')}${esc(t('New hub'))}</button>
        ${isSuper() ? `<a class="btn outline" href="#/admin?tab=accounts">${ic('shield')}${esc(t('Manage admins'))}</a>` : ''}</div>
      <div class="section-head"><h2>${esc(t('Top hubs'))}</h2></div>
      <div class="grid">${[...d.hubs].sort((a, b) => a.rank - b.rank).slice(0, 4).map(h => hubCard({ ...h, upcoming: undefined })).join('')}</div>`;
    $('#newHub').onclick = () => hubForm(null);
  }

  if (tab === 'hubs') {
    body.innerHTML = `<div class="row toolbar"><button class="btn" id="newHub">${ic('plus')}${esc(t('New hub'))}</button>
      <div class="search-input">${ic('search')}<input class="input" id="hq" placeholder="${esc(t('Search hubs…'))}" /></div></div>
      <div class="table-wrap"><table><thead><tr><th>${esc(t('Hub'))}</th><th>${esc(t('Coordinator'))}</th><th>${esc(t('Members'))}</th><th>${esc(t('Events'))}</th><th>${esc(t('Score'))}</th><th></th></tr></thead>
      <tbody id="hbody"></tbody></table></div>`;
    const draw = () => {
      const q = $('#hq').value.toLowerCase();
      $('#hbody').innerHTML = d.hubs.filter(h => !q || [h.name, hubName(h.name, h.country, h.name_ar), h.city, h.country, countryName(h.country)].join(' ').toLowerCase().includes(q)).map(h => `<tr>
        <td><a class="hub-link" href="#/hub/${h.id}">${flag(h.country)}<span><b>${esc(hubName(h.name, h.country, h.name_ar))}</b><small class="muted">${place(h.city, h.country)}</small></span></a></td>
        <td>${h.coordinator_name ? `${esc(h.coordinator_name)}<div class="small muted">${esc(h.coordinator_email)}</div>` : `<span class="muted">${esc(t('Not assigned'))}</span>`}</td>
        <td>${h.members_count}</td><td>${h.events_count}</td><td>${pill('#' + h.rank + ' · ' + h.score, 'gold')}</td>
        <td><div class="row nowrap end"><button class="icon-btn" data-edit="${h.id}" aria-label="${esc(t('Edit'))}" title="${esc(t('Edit'))}">${ic('edit')}</button>
          <button class="icon-btn danger-text" data-del="${h.id}" data-name="${esc(hubName(h.name, h.country, h.name_ar))}" aria-label="${esc(t('Delete'))}" title="${esc(t('Delete'))}">${ic('trash')}</button></div></td></tr>`).join('')
        || `<tr><td colspan="6">${empty(esc(t('No hubs match your search.')), 'search')}</td></tr>`;
      body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => hubForm(d.hubs.find(h => String(h.id) === b.dataset.edit)));
      body.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
        if (!(await confirmDialog(t('Delete {name} with all its events and memberships? This cannot be undone.', { name: b.dataset.name }), { danger: true, confirmText: t('Delete hub') }))) return;
        await act(b, async () => { await api('/admin/hubs/' + b.dataset.del, { method: 'DELETE' }); toast(t('Hub deleted')); router({ quiet: true }); });
      });
    };
    $('#hq').oninput = draw; draw();
    $('#newHub').onclick = () => hubForm(null);
  }

  if (tab === 'requests') {
    body.innerHTML = `<a class="notice link-notice" href="#/settings">${ic('bell')}<span>${esc(t('Get a notification on your phone when a new request comes in.'))}</span>${ic('chevron', 'flip')}</a>` + (d.pending.length ? `<div class="list">${d.pending.map(p => `<div class="card person-row">
      ${avatar(p)}<div class="grow"><b>${esc(p.name)}</b><div class="small muted">${esc(p.email)}</div></div>
      <a class="small" href="#/hub/${p.hub_id}">${esc(hubName(p.hub_name, null, p.hub_name_ar))}</a><span class="small muted hide-sm">${esc(fmtShort(p.created_at))}</span>
      <button class="btn sm" data-ok="${p.hub_id}:${p.user_id}">${ic('check')}${esc(t('Approve'))}</button>
      <button class="btn sm danger" data-no="${p.hub_id}:${p.user_id}">${esc(t('Decline'))}</button></div>`).join('')}</div>` : empty(esc(t('No pending requests.')), 'check'));
    body.querySelectorAll('[data-ok],[data-no]').forEach(b => b.onclick = () => act(b, async () => {
      const [h, u] = (b.dataset.ok || b.dataset.no).split(':');
      await api(`/hubs/${h}/members/${u}`, { method: 'PUT', body: { status: b.dataset.ok ? 'approved' : 'removed' } });
      if (b.dataset.ok) Sound.play('celebrate');
      toast(b.dataset.ok ? t('Member approved') : t('Request declined')); router({ quiet: true });
    }));
  }

  if (tab === 'accounts' && isSuper()) {
    const users = await api('/admin/users');
    const roleFilter = query.get('role') || '';
    body.innerHTML = `<div class="row toolbar">
      <div class="search-input">${ic('search')}<input class="input" id="uq" placeholder="${esc(t('Search by name, email or country…'))}" /></div>
      <div class="seg">${[['', 'All'], ['super_admin', 'Super admins'], ['admin', 'Admins'], ['coordinator', 'Coordinators'], ['user', 'Members']].map(([v, l]) =>
        `<a href="#/admin?tab=accounts${v ? '&role=' + v : ''}" class="${roleFilter === v ? 'active' : ''}">${esc(t(l))}</a>`).join('')}</div>
      <span class="muted small" id="ucount"></span></div>
      <p class="notice">${ic('info')}${esc(t('Admins can create hubs, add members and manage events. Only super admins can manage accounts and roles.'))}</p>
      <div class="table-wrap"><table class="stack-table"><thead><tr><th>${esc(t('Person'))}</th><th class="hide-sm">${esc(t('Country'))}</th><th class="hide-sm">${esc(t('Hubs'))}</th><th>${esc(t('Role'))}</th><th></th></tr></thead><tbody id="ubody"></tbody></table></div>`;
    const draw = () => {
      const q = $('#uq').value.toLowerCase();
      const list = users.filter(u => (!roleFilter || u.role === roleFilter) && (!q || [u.name, u.email, u.country, countryName(u.country)].join(' ').toLowerCase().includes(q)));
      $('#ucount').textContent = count(list.length, '{n} account', '{n} accounts');
      $('#ubody').innerHTML = list.map(u => `<tr><td><div class="person">${avatar(u, 'sm')}<div><b>${esc(u.name)}</b><div class="small muted">${esc(u.email)}</div></div></div></td>
        <td class="hide-sm">${u.country ? `${flag(u.country)} ${esc(countryName(u.country))}` : '<span class="muted">—</span>'}</td>
        <td class="small hide-sm">${esc(u.hubs ? String(u.hubs).split(/,\s*/).map(n => { const pend = / \(pending\)$/.test(n); return hubName(n.replace(/ \(pending\)$/, '')) + (pend ? ` (${t('Pending')})` : ''); }).join(SETTINGS.lang === 'ar' ? '، ' : ', ') : '—')}</td>
        <td>${u.id === ME.user.id ? roleBadge(u.role) : `<select class="input role-select" data-role="${u.id}" aria-label="${esc(t('Role'))}">
          ${['user', 'coordinator', 'admin', 'super_admin'].map(r => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${esc(ROLE_LABEL(r))}</option>`).join('')}</select>`}</td>
        <td>${u.id === ME.user.id || u.role === 'super_admin' ? '' : `<button class="icon-btn danger-text" data-udel="${u.id}" data-name="${esc(u.name)}" aria-label="${esc(t('Delete'))}">${ic('trash')}</button>`}</td></tr>`).join('')
        || `<tr><td colspan="5">${empty(esc(t('No accounts match.')), 'search')}</td></tr>`;
      body.querySelectorAll('[data-role]').forEach(s => s.onchange = async () => {
        const u = users.find(x => String(x.id) === s.dataset.role), prev = u.role, next = s.value;
        const big = ['admin', 'super_admin'].includes(next) || ['admin', 'super_admin'].includes(prev);
        if (big && !(await confirmDialog(t('Change {name}’s role from {a} to {b}?', { name: u.name, a: ROLE_LABEL(prev), b: ROLE_LABEL(next) }), { confirmText: t('Change role') }))) { s.value = prev; return; }
        try { await api('/admin/users/' + u.id, { method: 'PUT', body: { role: next } }); u.role = next; toast(t('Role updated')); draw(); }
        catch (err) { toast(err.message, 'error'); s.value = prev; }
      });
      body.querySelectorAll('[data-udel]').forEach(b => b.onclick = async () => {
        if (!(await confirmDialog(t('Permanently delete {name}’s account?', { name: b.dataset.name }), { danger: true, confirmText: t('Delete account') }))) return;
        await act(b, async () => { await api('/admin/users/' + b.dataset.udel, { method: 'DELETE' }); toast(t('Account deleted')); router({ quiet: true }); });
      });
    };
    $('#uq').oninput = draw; draw();
  }
};

// =====================================================================
// Forms
// =====================================================================
function userPicker(container, { onPick, placeholder }) {
  container.innerHTML = `<div class="picker"><div class="search-input">${ic('search')}<input class="input" placeholder="${esc(placeholder)}" autocomplete="off" /></div>
    <div class="picker-results" hidden></div></div>`;
  const input = $('input', container), res = $('.picker-results', container);
  let timer;
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim();
      if (q.length < 2) { res.hidden = true; return; }
      const list = await api('/users/search?q=' + encodeURIComponent(q)).catch(() => []);
      res.hidden = false;
      res.innerHTML = list.length ? list.map(u => `<button type="button" class="picker-item" data-id="${u.id}">${avatar(u, 'sm')}<span><b>${esc(u.name)}</b><small class="muted">${esc(u.email)}</small></span></button>`).join('')
        : `<div class="picker-empty">${esc(t('No registered account found. They need to sign up first.'))}</div>`;
      res.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { res.hidden = true; input.value = ''; onPick(list.find(u => String(u.id) === b.dataset.id)); });
    }, 200);
  };
}

function memberForm(hub) {
  modal(t('Add member to {hub}', { hub: hubName(hub.name, hub.country, hub.name_ar) }), `
    <p class="muted small">${esc(t('Search for people who already have an account. New people need to sign up first.'))}</p>
    <div id="pickerBox"></div><div id="picked"></div>`, (box, close) => {
    userPicker($('#pickerBox', box), {
      placeholder: t('Search by name or email…'),
      onPick: u => {
        $('#picked', box).innerHTML = `<div class="card person-row picked">${avatar(u)}<div class="grow"><b>${esc(u.name)}</b><div class="small muted">${esc(u.email)}</div></div>
          <button class="btn" id="confirmAdd">${ic('plus')}${esc(t('Add'))}</button></div>`;
        $('#confirmAdd', box).onclick = ev => withBusy(ev.currentTarget, async () => {
          try { await api(`/hubs/${hub.id}/members`, { method: 'POST', body: { user_id: u.id } }); close(); toast(t('{name} added to the hub', { name: u.name })); router({ quiet: true, tab: 'members' }); }
          catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

function hubForm(h) {
  h = h || {};
  let coordinator = h.coordinator_id ? { id: h.coordinator_id, name: h.coordinator_name || h.coordinator?.name, email: h.coordinator_email || h.coordinator?.email } : null;
  let team = (h.co || []).map(c => ({ id: c.id, name: c.name, email: c.email }));
  modal(h.id ? t('Edit hub') : t('New hub'), `<form class="form" id="hf">
    <label>${esc(t('Hub name'))}<input name="name" required value="${esc(h.name)}" placeholder="${esc(t('e.g. Cairo Hub'))}" /></label>
    <label><span>${esc(t('Arabic name'))} <span class="opt">${esc(t('optional'))}</span></span>
      <input name="name_ar" maxlength="120" dir="rtl" lang="ar" value="${esc(h.name_ar)}" placeholder="${esc(t('e.g. ديوان القاهرة'))}" />
      <span class="hint" id="arHint"></span></label>
    <div class="two"><label>${esc(t('Country'))}${countrySelect('country', h.country || '', { allowEmpty: false })}</label>
      <label>${esc(t('City'))}<input name="city" value="${esc(h.city)}" /></label></div>
    <div class="field"><span class="label">${esc(t('Coordinator'))}</span><div id="coordBox"></div><div id="coordPicker"></div>
      <span class="hint">${esc(t('Must already have an account. They get the coordinator role automatically.'))}</span></div>
    <div class="field"><span class="label">${esc(t('Co-coordinators'))} <span class="opt">${esc(t('optional'))}</span></span><div id="coBox" class="stack-sm"></div><div id="coPicker"></div>
      <span class="hint">${esc(t('They manage this hub just like the coordinator.'))}</span></div>
    <label>${esc(t('Instagram'))}<input name="instagram" placeholder="@hubname" value="${esc(h.instagram)}" /></label>
    <label>${esc(t('Description'))}<textarea name="description" rows="4">${esc(h.description)}</textarea></label>
    <div class="error" id="hErr"></div>
    <div class="row end"><button class="btn">${esc(h.id ? t('Save hub') : t('Create hub'))}</button></div></form>`, (box, close) => {
    const drawCoord = () => {
      $('#coordBox', box).innerHTML = coordinator ? `<div class="person-row card picked">${avatar(coordinator, 'sm')}<div class="grow"><b>${esc(coordinator.name)}</b>
        <div class="small muted">${esc(coordinator.email || '')}</div></div><button type="button" class="icon-btn" id="clearCoord" aria-label="${esc(t('Remove'))}">${ic('x')}</button></div>` : '';
      $('#coordPicker', box).hidden = !!coordinator;
      $('#clearCoord', box)?.addEventListener('click', () => { coordinator = null; drawCoord(); });
    };
    userPicker($('#coordPicker', box), { placeholder: t('Search by name or email…'), onPick: u => { coordinator = u; team = team.filter(x => x.id !== u.id); drawCoord(); drawTeam(); } });
    const drawTeam = () => {
      $('#coBox', box).innerHTML = team.map(c => `<div class="person-row card picked">${avatar(c, 'sm')}<div class="grow"><b>${esc(c.name)}</b>
        <div class="small muted">${esc(c.email || '')}</div></div><button type="button" class="icon-btn" data-rmco="${esc(c.id)}" aria-label="${esc(t('Remove'))}">${ic('x')}</button></div>`).join('');
      $$('[data-rmco]', box).forEach(b => b.onclick = () => { team = team.filter(x => String(x.id) !== b.dataset.rmco); drawTeam(); });
    };
    userPicker($('#coPicker', box), { placeholder: t('Add a co-coordinator…'), onPick: u => {
      if (String(u.id) !== String(coordinator?.id) && !team.some(x => String(x.id) === String(u.id))) team.push(u);
      drawTeam();
    } });
    drawCoord(); drawTeam();
    // show the Arabic name the app would make on its own if this field stays empty
    const arHint = () => {
      const f = $('#hf', box), auto = autoHubAr(f.name.value.trim(), f.country?.value || '');
      $('#arHint', box).textContent = f.name.value.trim() ? t('Shown when the app is in Arabic. Leave it empty to use: {name}', { name: auto }) : t('Shown when the app is in Arabic.');
    };
    $('#hf [name=name]', box).addEventListener('input', arHint); $('#hf', box).addEventListener('change', arHint); box.addEventListener('click', () => setTimeout(arHint)); arHint();
    $('#hf', box).onsubmit = ev => { ev.preventDefault(); withBusy(ev.submitter, async () => {
      const body = { ...formData(ev.target), coordinator_id: coordinator?.id || null, co_ids: team.map(x => x.id) };
      try {
        if (h.id) await api('/admin/hubs/' + h.id, { method: 'PUT', body });
        else { const r = await api('/admin/hubs', { method: 'POST', body }); close(); Sound.play('celebrate'); toast(t('Hub created')); location.hash = '#/hub/' + r.id; return; }
        close(); toast(t('Hub saved')); router({ quiet: true });
      } catch (err) { $('#hErr', box).textContent = err.message; Sound.play('error'); }
    }); };
  });
}

// Coordinators edit the details of their own hub (admins use hubForm for everything).
function hubDetailsForm(h) {
  modal(t('Edit hub'), `<form class="form" id="hdf">
    <p class="muted small">${esc(t('Only admins can change the hub name, country and team.'))}</p>
    <label>${esc(t('City'))}<input name="city" value="${esc(h.city)}" /></label>
    <label>${esc(t('Instagram'))}<input name="instagram" placeholder="@hubname" value="${esc(h.instagram)}" /></label>
    <label>${esc(t('Description'))}<textarea name="description" rows="5">${esc(h.description)}</textarea></label>
    <div class="error" id="hdErr"></div>
    <div class="row end"><button class="btn">${esc(t('Save hub'))}</button></div></form>`, (box, close) => {
    $('#hdf', box).onsubmit = ev => { ev.preventDefault(); withBusy(ev.submitter, async () => {
      try { await api('/hubs/' + h.id, { method: 'PUT', body: formData(ev.target) }); close(); toast(t('Hub saved')); router({ quiet: true }); }
      catch (err) { $('#hdErr', box).textContent = err.message; Sound.play('error'); }
    }); };
  });
}

const CATEGORIES = ['Workshop', 'Panel', 'Talk', 'Reading Club', 'Debate', 'Simulation', 'Volunteering', 'Networking', 'Social', 'Training', 'Trip', 'Sports'];
async function eventForm(hubId, ev, opts = {}) {
  ev = ev || {};
  const manager = isHubManager(hubId);
  const allInits = opts.initiatives || await api(`/hubs/${hubId}/initiatives`).catch(() => []);
  // a lead (not a hub manager) can only put events in initiatives they lead
  const initiatives = manager ? allInits : allInits.filter(leadsIt);
  const initSel = ev.initiative_id || opts.initiativeId || (manager ? '' : initiatives[0]?.id || '');
  let poster = ev.poster_url || null, posterChanged = false;
  modal(ev.id ? t('Edit event') : t('New event'), `<form class="form" id="evf">
    <div class="poster-drop" id="posterDrop" tabindex="0" role="button" aria-label="${esc(t('Upload poster'))}">
      <div class="poster-preview" id="posterPreview"></div>
      <div class="poster-cta">${ic('image')}<b>${esc(t('Upload poster'))}</b><span class="small muted">${esc(t('JPG or PNG. Drag & drop or click.'))}</span></div>
      <input type="file" accept="image/*" id="posterInput" hidden />
    </div>
    <button type="button" class="btn ghost sm" id="rmPoster" hidden>${ic('trash')}${esc(t('Remove poster'))}</button>
    <label>${esc(t('Title'))}<input name="title" required value="${esc(ev.title)}" /></label>
    ${initiatives.length ? `<label><span>${esc(t('Initiative'))}${manager ? ` <span class="opt">${esc(t('optional'))}</span>` : ''}</span><select name="initiative_id">
      ${manager ? `<option value="">${esc(t('No initiative'))}</option>` : ''}${initiatives.map(i => `<option value="${esc(i.id)}" ${String(initSel) === String(i.id) ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>` : ''}
    <div class="two">
      <label>${esc(t('Starts'))}<input name="starts_at" type="datetime-local" required value="${ev.starts_at ? toLocalInput(ev.starts_at) : ''}" /></label>
      <label><span>${esc(t('Ends'))} <span class="opt">${esc(t('optional'))}</span></span><input name="ends_at" type="datetime-local" value="${ev.ends_at ? toLocalInput(ev.ends_at) : ''}" /></label>
    </div>
    <div class="two">
      <label>${esc(t('Category'))}<select name="category"><option value="">—</option>${CATEGORIES.map(c => `<option value="${c}" ${ev.category === c ? 'selected' : ''}>${esc(t(c))}</option>`).join('')}
        ${ev.category && !CATEGORIES.includes(ev.category) ? `<option selected>${esc(ev.category)}</option>` : ''}</select></label>
      <label><span>${esc(t('Capacity'))} <span class="opt">${esc(t('optional'))}</span></span><input name="capacity" type="number" min="1" value="${ev.capacity ?? ''}" /></label>
    </div>
    <label>${esc(t('Location'))}<input name="location" value="${esc(ev.location)}" placeholder="${esc(t('Venue name and address'))}" /></label>
    <label><span>${esc(t('Link to attend'))} <span class="opt">${esc(t('optional'))}</span></span><input name="attend_link" type="url" value="${esc(ev.attend_link)}" placeholder="https://" />
      <span class="hint">${esc(t('Zoom, Google Meet or a registration form. Shown to people after they register.'))}</span></label>
    <label>${esc(t('Description'))}<textarea name="description" rows="5">${esc(ev.description)}</textarea></label>
    <label class="check"><input type="checkbox" name="members_only" ${ev.members_only ? 'checked' : ''} /> ${esc(t('Only hub members can register'))}</label>
    <div class="error" id="evErr"></div>
    <div class="row end"><button class="btn">${esc(ev.id ? t('Save changes') : t('Publish event'))}</button></div></form>`, (box, close) => {
    const drop = $('#posterDrop', box), input = $('#posterInput', box);
    const draw = () => {
      $('#posterPreview', box).innerHTML = poster ? `<img src="${esc(poster)}" alt="" />` : '';
      drop.classList.toggle('has', !!poster); $('#rmPoster', box).hidden = !poster;
    };
    const take = async file => {
      try {
        poster = await readImage(file, LOCAL_MODE ? { max: 900, quality: 0.72 } : { max: 1400, quality: 0.82 });
        posterChanged = true; draw();
      } catch (err) { toast(err.message, 'error'); }
    };
    drop.onclick = () => input.click();
    drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
    input.onchange = () => input.files[0] && take(input.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && take(e.dataTransfer.files[0]); };
    $('#rmPoster', box).onclick = () => { poster = null; posterChanged = true; draw(); };
    draw();
    $('#evf', box).onsubmit = e => { e.preventDefault(); withBusy(e.submitter, async () => {
      const f = formData(e.target);
      f.starts_at = f.starts_at ? new Date(f.starts_at).toISOString() : '';
      f.ends_at = f.ends_at ? new Date(f.ends_at).toISOString() : '';
      f.members_only = !!f.members_only;
      if (posterChanged) f.poster = poster || '';
      try {
        if (ev.id) { await api('/events/' + ev.id, { method: 'PUT', body: f }); close(); toast(t('Event updated')); router({ quiet: true }); }
        else { const r = await api(`/hubs/${hubId}/events`, { method: 'POST', body: f }); close(); Sound.play('celebrate'); toast(t('Event published')); location.hash = '#/event/' + r.id; }
      } catch (err) { $('#evErr', box).textContent = err.message; Sound.play('error'); }
    }); };
  }, { wide: true });
}

// =====================================================================
// Router
// =====================================================================
// Placeholder shapes shown while a page loads, so the screen does not jump.
function skeleton(name) {
  if (['login', 'signup', 'welcome', 'settings'].includes(name)) return '<div class="loading"><span class="spinner"></span></div>';
  const card = '<div class="sk-card"><i class="sk sk-img"></i><i class="sk sk-line w70"></i><i class="sk sk-line w40"></i></div>';
  return `<div class="skeleton" aria-busy="true" aria-label="${esc(t('Loading…'))}"><div class="sk-head"><i class="sk sk-line w30 light"></i><i class="sk sk-title light"></i><i class="sk sk-line w50 light"></i></div>
    <div class="sk-grid">${card.repeat(3)}</div></div>`;
}
// Tab rows that do not fit scroll sideways: keep the chosen tab in view and fade the edge that has more.
function fitTabs(root = document) {
  $$('.tabs', root).forEach(tb => {
    const edge = () => {
      const max = tb.scrollWidth - tb.clientWidth, x = Math.abs(tb.scrollLeft);
      tb.classList.toggle('more-end', max > 4 && x < max - 4); tb.classList.toggle('more-start', max > 4 && x > 4);
    };
    if (!tb.dataset.fit) { tb.dataset.fit = 1; tb.addEventListener('scroll', edge, { passive: true }); }
    const a = $('.active', tb);
    if (a && tb.scrollWidth > tb.clientWidth) { const r = a.getBoundingClientRect(), b = tb.getBoundingClientRect(); if (r.left < b.left + 20 || r.right > b.right - 20) tb.scrollLeft += r.left - (b.left + b.width / 2 - r.width / 2); }
    edge();
  });
}
addEventListener('resize', () => fitTabs());
function currentRoute() {
  const [pathPart, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, param] = pathPart.split('/');
  return { name: name || '', param, query: new URLSearchParams(qs || ''), key: pathPart + '?' + (qs || '') };
}
const PUBLIC_ROUTES = ['login', 'signup', 'settings'];
async function router(opts = {}) {
  if (opts instanceof Event) opts = {};
  const { name, param, query, key } = currentRoute();
  if (!ME.user && !PUBLIC_ROUTES.includes(name)) {
    replaceHash('#/login' + (name ? '?next=' + encodeURIComponent(location.hash) : '')); return;
  }
  if (ME.user && (name === 'login' || name === 'signup')) { replaceHash(query.get('next') || '#/'); return; }
  if (ME.user && !ME.user.country && name !== 'welcome' && name !== 'settings') {
    replaceHash('#/welcome' + (name ? '?next=' + encodeURIComponent(location.hash) : '')); return;
  }
  trackHistory();
  const isNewPage = key !== router.last;
  if (isNewPage) NAV.up = null;
  router.last = key;
  router.tab = opts.tab || null;
  renderShell();
  const page = routes[name] || routes[''];
  if (isNewPage && !opts.quiet) app.innerHTML = skeleton(name);
  try { await page(param, query); }
  catch (err) { app.innerHTML = empty(esc(err.message), 'alert', `<a class="btn sm" href="#/">${esc(t('Go home'))}</a>`); }
  app.classList.toggle('animate', isNewPage && !opts.quiet);
  fitTabs(app);
  if (isNewPage && !opts.quiet) { animateIn(app); if (!opts.keepScroll) window.scrollTo(0, 0); $('#app').focus({ preventScroll: true }); }
  document.title = (name && name !== '' ? t({ hub: 'Hub', event: 'Event', events: 'Events', leaderboard: 'Leaderboard', profile: 'My profile',
    settings: 'Settings', admin: 'Admin', login: 'Sign in', signup: 'Create account', welcome: 'Welcome', initiative: 'Initiative' }[name] || 'Hubs') + ' · ' : '') + t('Al Sharq Hubs');
}
window.addEventListener('hashchange', () => { Sound.play('nav'); router(); });
window.addEventListener('offline', () => toast(t('You are offline. Some things may not load until you reconnect.'), 'error'));
window.addEventListener('online', () => toast(t('Back online.'), 'info'));
async function loadMe(applyServerSettings = false) {
  ME = await api('/me').catch(err => { if (FIREBASE_MODE) toast(err.message, 'error'); return { user: null }; });
  if (FIREBASE_MODE && ME.user?.verify_for_admin && !loadMe.nagged) { loadMe.nagged = true; toast(t('Verify your email to activate super admin access.'), 'info'); }
  if (applyServerSettings && ME.user?.settings) {
    SETTINGS = { ...SETTINGS, ...ME.user.settings };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(SETTINGS)); applySettings();
  }
  return ME;
}

// ---------- animations ----------
function animateIn(root) {
  if (!motionOn()) return;
  root.querySelectorAll('.grid, .list, .kpis, .podium, tbody, .chips, .scroller, .opt-grid, .settings').forEach(group =>
    [...group.children].forEach((el, i) => el.style.setProperty('--i', Math.min(i, 12))));
  root.querySelectorAll('.stat b, .kpi b, .score-chip b, .pod .pts').forEach(countUp);
}
function countUp(el) {
  const target = parseInt(el.textContent, 10);
  if (!target || target < 2) return;
  const start = performance.now(), dur = 800 + Math.min(target, 100) * 4;
  const tick = now => {
    const p = Math.min(1, (now - start) / dur);
    el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(tick);
  };
  el.textContent = '0'; requestAnimationFrame(tick);
}
function confetti(fromEl) {
  if (!motionOn()) return;
  const r = fromEl?.getBoundingClientRect?.() || { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  const colors = ['#8D1935', '#B7334F', '#C9A227', '#F4DDE2', '#4F0C1C'];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement('i');
    p.className = 'confetti';
    const angle = Math.random() * Math.PI * 2, dist = 80 + Math.random() * 140;
    p.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;background:${colors[i % colors.length]};--dx:${Math.cos(angle) * dist}px;--dy:${Math.sin(angle) * dist - 60}px;--rot:${Math.random() * 720 - 360}deg;animation-delay:${Math.random() * 80}ms`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 1300);
  }
}
// Tap sound on buttons and links
document.addEventListener('pointerdown', e => { if (e.target.closest('.btn, .chip, .opt-card, .seg > *, .tabs > *')) Sound.play('tap'); });

// =====================================================================
// Boot
// =====================================================================
(async () => {
  const splash = document.createElement('div');
  splash.className = 'splash';
  splash.innerHTML = '<div class="lockup"><img src="img/logo-youth-white.png" alt="Al Sharq Youth" /><span>HUBS</span></div>';
  document.body.appendChild(splash);
  await detectMode();
  await loadMe(true);
  await router();
  setTimeout(() => { splash.classList.add('out'); setTimeout(() => splash.remove(), 450); }, motionOn() ? 650 : 0);
})();
