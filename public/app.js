/* Al Sharq Hubs — single-page frontend (no build step). */
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
let ME = null; // { user, memberships, coordinating, registrations }

// ---------- utils ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toDate = s => new Date(String(s).replace(' ', 'T') + 'Z');
const isPast = s => toDate(s) < new Date();
const fmtDate = s => toDate(s).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
// Country flags: SVG files in /flags (from the flag-icons project, MIT), named by ISO 3166 code.
const FLAG_CODES = 'ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cp cr cu cv cw cx cy cz de dg dj dk dm do dz ec ee eg eh er es et eu fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu ic id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pc pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um un us uy uz va vc ve vg vi vn vu wf ws xk xx ye yt za zm zw'.split(' ');
const COUNTRY_CODE = (() => {
  const map = {};
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  for (const code of FLAG_CODES) {
    try { const n = names.of(code.toUpperCase()); if (n && n.toUpperCase() !== code.toUpperCase()) map[n.toLowerCase()] = code; } catch {}
  }
  // Common alternative spellings
  Object.assign(map, { 'turkey': 'tr', 'türkiye': 'tr', 'turkiye': 'tr', 'uk': 'gb', 'england': 'gb', 'great britain': 'gb', 'britain': 'gb',
    'usa': 'us', 'united states of america': 'us', 'america': 'us', 'uae': 'ae', 'emirates': 'ae', 'ksa': 'sa', 'palestine': 'ps',
    'palestinian territories': 'ps', 'bosnia': 'ba', 'bosnia and herzegovina': 'ba', 'syria': 'sy', 'russia': 'ru', 'south korea': 'kr',
    'czech republic': 'cz', 'holland': 'nl', 'ivory coast': 'ci', 'côte d’ivoire': 'ci', 'congo': 'cg', 'macedonia': 'mk' });
  return map;
})();
const COUNTRY_NAMES = [...new Set(FLAG_CODES.map(c => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c.toUpperCase()); } catch { return null; } })
  .filter(n => n && n.length > 2))].sort();
const flagCode = c => COUNTRY_CODE[String(c || '').trim().toLowerCase()];
const flag = (c, cls = '') => {
  const code = flagCode(c);
  return code ? `<img class="flag-img ${cls}" src="flags/${code}.svg" alt="" loading="lazy" />` : '<span class="flag-img none">🌍</span>';
};

// Server mode (npm start) talks to the Node API. On static hosting such as GitHub Pages
// there is no server, so the in-browser backend in local-api.js is used instead.
let LOCAL_MODE = false;
async function detectMode() {
  try {
    const r = await fetch('api/stats', { credentials: 'same-origin' });
    LOCAL_MODE = !(r.ok && (r.headers.get('content-type') || '').includes('json'));
  } catch { LOCAL_MODE = true; }
}
async function api(path, opts = {}) {
  if (LOCAL_MODE) return window.LocalAPI.request(path, opts);
  const res = await fetch('api' + path, {
    method: opts.method || 'GET', headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2800);
}
function modal(title, html, onMount) {
  const m = $('#modal');
  m.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true"><div class="head"><h2>${esc(title)}</h2><button class="x" aria-label="Close">×</button></div>${html}</div>`;
  m.hidden = false;
  const close = () => { m.hidden = true; m.innerHTML = ''; };
  $('.x', m).onclick = close;
  m.onclick = e => { if (e.target === m) close(); };
  onMount?.($('.modal-box', m), close);
}
const formData = form => Object.fromEntries(new FormData(form).entries());
const isAdmin = () => ME?.user?.role === 'admin';
async function refreshMe() { ME = await api('/me'); renderNav(); }

// ---------- nav ----------
function renderNav() {
  const r = location.hash.split('/')[1] || '';
  const links = [['', 'Explore', '🧭'], ['events', 'Events', '📅'], ['leaderboard', 'Leaderboard', '🏆']];
  if (isAdmin()) links.push(['admin', 'Admin', '🛡️']);
  const userLinks = ME?.user
    ? `<a href="#/me" class="${r === 'me' ? 'active' : ''}">My space</a><button id="logoutBtn">Sign out</button>`
    : `<a href="#/login">Sign in</a><a href="#/signup" class="btn-light">Join</a>`;
  $('#nav').innerHTML = links.map(([h, l]) => `<a href="#/${h}" class="${r === h ? 'active' : ''}">${l}</a>`).join('') + userLinks;
  $('#tabbar').innerHTML = [...links, ME?.user ? ['me', 'Me', '👤'] : ['login', 'Sign in', '👤']]
    .map(([h, l, i]) => `<a href="#/${h}" class="${r === h ? 'active' : ''}"><span class="ic">${i}</span>${l}</a>`).join('');
  const lo = $('#logoutBtn');
  if (lo) lo.onclick = async () => { await api('/auth/logout', { method: 'POST' }); await refreshMe(); location.hash = '#/'; toast('Signed out'); };
}
$('#menuBtn').onclick = () => $('#nav').classList.toggle('open');

// ---------- shared components ----------
function hubCard(h) {
  return `<a class="card hub-card" href="#/hub/${h.id}">
    <div class="top"><div class="hub-flag">${flag(h.country)}</div>
      <div><h3 style="margin:0">${esc(h.name)}</h3><div class="muted small">${esc(h.city || '')}${h.city ? ', ' : ''}${esc(h.country)}</div></div></div>
    <p>${esc(h.description || '')}</p>
    <div class="meta"><span class="pill gold">🏆 #${h.rank ?? '–'} · ${h.score ?? 0} pts</span>
      <span class="pill">${h.upcoming || 0} upcoming</span><span class="pill grey">${h.events_count || 0} events</span></div>
  </a>`;
}
function eventCard(e, { showHub = true } = {}) {
  const d = toDate(e.starts_at), past = isPast(e.starts_at);
  const full = e.capacity && e.registered_count >= e.capacity;
  return `<a class="card event-card" href="#/event/${e.id}">
    <div class="datebox ${past ? 'past' : ''}"><div class="m">${d.toLocaleString(undefined, { month: 'short' })}</div><div class="d">${d.getDate()}</div></div>
    <div><h3>${esc(e.title)}</h3>
      <div class="muted small">${showHub ? `${flag(e.country)} ${esc(e.hub_name)} · ` : ''}${d.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</div>
      <div class="meta" style="margin-top:8px">${e.category ? `<span class="pill">${esc(e.category)}</span>` : ''}
        ${past ? '<span class="pill grey">Done</span>' : full ? '<span class="pill grey">Full</span>' : '<span class="pill ok">Open</span>'}
        ${e.members_only ? '<span class="pill gold">Members only</span>' : ''}
        <span class="small">${e.registered_count} going${e.capacity ? ` / ${e.capacity}` : ''}</span></div>
    </div></a>`;
}
const empty = msg => `<div class="empty">${msg}</div>`;

// ---------- pages ----------
const routes = {
  async ''() {
    const [stats, countries, events, hubs] = await Promise.all([api('/stats'), api('/countries'), api('/events'), api('/hubs')]);
    const top = [...hubs].sort((a, b) => a.rank - b.rank).slice(0, 3);
    app.innerHTML = `
    <section class="hero"><div class="hero-inner">
      <div>
        <h1>All Al Sharq Youth hubs.<br/>One place.</h1>
        <p>Discover hubs around the world, see what’s happening this week and register for activities — no more chasing Instagram pages.</p>
        <form class="searchbar" id="search"><input name="q" placeholder="Search a hub, city or country…" aria-label="Search" /><button class="btn">Search</button></form>
        <div class="stats">
          <div class="stat"><b>${stats.hubs}</b><span>Hubs</span></div>
          <div class="stat"><b>${stats.countries}</b><span>Countries</span></div>
          <div class="stat"><b>${stats.upcoming}</b><span>Upcoming events</span></div>
        </div>
      </div>
      <div class="lockup hero-logo"><img src="img/logo-youth-white.png" alt="Al Sharq Youth" /><span>HUBS</span></div>
    </div></section>

    <section class="section"><div class="section-head"><h2>Explore by country</h2></div>
      <div class="grid">${countries.map(c => `<a class="card country-card" href="#/country/${encodeURIComponent(c.country)}">
        <div class="flag">${flag(c.country, "lg")}</div><div><h3>${esc(c.country)}</h3>
        <div class="muted small">${c.hubs} hub${c.hubs === 1 ? '' : 's'} · ${c.upcoming} upcoming</div></div></a>`).join('') || empty('No hubs yet.')}</div>
    </section>

    <section class="section"><div class="section-head"><h2>Coming up next</h2><a href="#/events">See all events →</a></div>
      <div class="grid wide">${events.slice(0, 6).map(e => eventCard(e)).join('') || empty('No upcoming events right now.')}</div>
    </section>

    <section class="section"><div class="section-head"><h2>Most active hubs</h2><a href="#/leaderboard">Full leaderboard →</a></div>
      <div class="grid">${top.map(hubCard).join('')}</div>
    </section>`;
    $('#search').onsubmit = e => { e.preventDefault(); location.hash = '#/hubs?q=' + encodeURIComponent(formData(e.target).q || ''); };
  },

  async hubs(_, query) {
    const q = (query.get('q') || '').toLowerCase();
    const hubs = await api('/hubs');
    const list = hubs.filter(h => !q || [h.name, h.city, h.country, h.description].join(' ').toLowerCase().includes(q));
    app.innerHTML = `<div class="page-head"><div class="inner"><div class="crumbs"><a href="#/">Explore</a> /</div>
      <h1>${q ? `Results for “${esc(q)}”` : 'All hubs'}</h1><p>${list.length} hub${list.length === 1 ? '' : 's'}</p></div></div>
      <div class="grid">${list.map(hubCard).join('') || empty('No hubs match your search.')}</div>`;
  },

  async country(name) {
    const country = decodeURIComponent(name);
    const [hubs, events] = await Promise.all([api('/hubs?country=' + encodeURIComponent(country)), api('/events?country=' + encodeURIComponent(country))]);
    app.innerHTML = `<div class="page-head"><div class="inner"><div class="crumbs"><a href="#/">Explore</a> /</div>
      <h1 class="with-flag">${flag(country, "lg")} ${esc(country)}</h1><p>${hubs.length} hub${hubs.length === 1 ? '' : 's'} · ${events.length} upcoming event${events.length === 1 ? '' : 's'}</p></div></div>
      <section class="section"><h2>Hubs</h2><div class="grid">${hubs.map(hubCard).join('') || empty('No hubs in this country yet.')}</div></section>
      <section class="section"><h2>Upcoming in ${esc(country)}</h2><div class="grid wide">${events.map(e => eventCard(e)).join('') || empty('Nothing scheduled yet.')}</div></section>`;
  },

  async hub(id) {
    const d = await api('/hubs/' + id);
    const { hub, coordinator, score, events, canManage, myMembership, members } = d;
    const upcoming = events.filter(e => !isPast(e.starts_at)).reverse(), past = events.filter(e => isPast(e.starts_at));
    const pending = (members || []).filter(m => m.status === 'pending');
    const joinBtn = canManage ? `<span class="pill gold" style="background:#fff">${isAdmin() ? '🛡️ Admin' : '⭐ You coordinate this hub'}</span>` : !ME?.user ? `<a class="btn white" href="#/login?next=${encodeURIComponent(location.hash)}">Sign in to join</a>`
      : myMembership === 'approved' ? `<button class="btn white" id="leave">✓ Member</button>`
      : myMembership === 'pending' ? `<button class="btn white" id="leave">Request pending · cancel</button>`
      : `<button class="btn white" id="join">Request to join</button>`;
    app.innerHTML = `<div class="page-head"><div class="inner">
      <div class="crumbs"><a href="#/">Explore</a> / <a href="#/country/${encodeURIComponent(hub.country)}">${esc(hub.country)}</a> /</div>
      <div class="hub-head"><div class="hub-flag lg">${flag(hub.country)}</div>
        <div class="grow"><h1 style="margin:0">${esc(hub.name)}</h1><p>${esc(hub.city || '')}${hub.city ? ', ' : ''}${esc(hub.country)}</p></div>
        <div class="score-badge"><b>${score?.score ?? 0}</b><span>Points · Rank #${score?.rank ?? '–'}</span></div>
        <div>${joinBtn}</div></div></div></div>

    <div class="layout"><div>
      <div class="tabs" id="tabs">
        <button data-t="upcoming" class="active">Upcoming (${upcoming.length})</button>
        <button data-t="past">Past (${past.length})</button>
        ${canManage ? `<button data-t="members">Members (${(members || []).length - pending.length})</button>
          <button data-t="requests">Join requests (${pending.length})</button>` : ''}
      </div>
      ${canManage ? `<div class="row" style="margin-bottom:14px"><button class="btn" id="addEvent">＋ Add event</button><button class="btn outline" id="addMember">＋ Add member</button>
        ${isAdmin() ? `<button class="btn outline" id="editHub">Edit hub</button>` : ''}</div>` : ''}
      <div id="tabBody"></div>
    </div>
    <aside class="side">
      <div class="card"><h3>About</h3><p class="muted" style="margin:0">${esc(hub.description || 'No description yet.')}</p>
        ${hub.instagram ? `<p style="margin:10px 0 0"><a target="_blank" rel="noopener" href="https://instagram.com/${esc(hub.instagram.replace(/^@/, ''))}">📷 ${esc(hub.instagram)}</a></p>` : ''}</div>
      <div class="card"><h3>Hub coordinator</h3>${coordinator ? `<div class="person"><div class="avatar">${esc(initials(coordinator.name))}</div>
        <div><b>${esc(coordinator.name)}</b><div class="small"><a href="mailto:${esc(coordinator.email)}">${esc(coordinator.email)}</a></div>
        ${coordinator.phone ? `<div class="small muted">${esc(coordinator.phone)}</div>` : ''}</div></div>` : '<p class="muted">Not assigned yet.</p>'}</div>
      <div class="card"><h3>Activity score</h3>
        <div class="meta"><span class="pill">${score?.past_events ?? 0} events held</span><span class="pill">${score?.attendees ?? 0} attendees</span>
        <span class="pill grey">${d.membersCount} members</span></div>
        <p class="small muted" style="margin:10px 0 0">Hubs earn points for every event they hold and every person who attends. <a href="#/leaderboard">How scoring works</a></p></div>
    </aside></div>`;

    const body = $('#tabBody');
    const memberTable = list => list.length ? `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Since</th><th></th></tr></thead><tbody>
      ${list.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.email)}</td><td>${esc(m.phone || '')}</td><td>${esc(m.created_at.slice(0, 10))}</td>
      <td class="row" style="justify-content:flex-end">${m.status === 'pending' ? `<button class="btn sm" data-approve="${m.id}">Approve</button>` : ''}
      <button class="btn sm danger" data-remove="${m.id}">${m.status === 'pending' ? 'Decline' : 'Remove'}</button></td></tr>`).join('')}</tbody></table></div>` : empty('Nobody here yet.');
    const show = t => {
      $('#tabs').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.t === t));
      body.classList.remove('fade-in'); void body.offsetWidth; body.classList.add('fade-in');
      body.innerHTML = t === 'upcoming' ? `<div class="list">${upcoming.map(e => eventCard(e, { showHub: false })).join('') || empty('No upcoming events — check back soon.')}</div>`
        : t === 'past' ? `<div class="list">${past.map(e => eventCard(e, { showHub: false })).join('') || empty('No past events yet.')}</div>`
        : t === 'members' ? `<p class="notice">🔒 Private — only this hub’s coordinator and admins can see the member list.</p><br/>${memberTable(members.filter(m => m.status === 'approved'))}`
        : memberTable(pending);
      body.querySelectorAll('[data-approve],[data-remove]').forEach(b => b.onclick = async () => {
        const uid = b.dataset.approve || b.dataset.remove;
        if (b.dataset.remove && !confirm('Remove this person from the hub?')) return;
        await api(`/hubs/${hub.id}/members/${uid}`, { method: 'PUT', body: { status: b.dataset.approve ? 'approved' : 'removed' } });
        toast(b.dataset.approve ? 'Member approved' : 'Removed'); router();
      });
    };
    $('#tabs').onclick = e => e.target.dataset.t && show(e.target.dataset.t);
    show('upcoming');

    $('#join')?.addEventListener('click', async ev => { await api(`/hubs/${hub.id}/join`, { method: 'POST' }); confetti(ev.currentTarget); toast('Request sent to the coordinator'); refreshMe(); router(); });
    $('#leave')?.addEventListener('click', async () => {
      if (!confirm(myMembership === 'approved' ? 'Leave this hub?' : 'Cancel your join request?')) return;
      await api(`/hubs/${hub.id}/join`, { method: 'DELETE' }); refreshMe(); router();
    });
    $('#addEvent')?.addEventListener('click', () => eventForm(hub.id));
    $('#addMember')?.addEventListener('click', () => memberForm(hub));
    $('#editHub')?.addEventListener('click', () => hubForm(hub.id));
  },

  async events(_, query) {
    const when = query.get('when') || 'upcoming', country = query.get('country') || '';
    const [events, countries] = await Promise.all([api(`/events?when=${when}${country ? '&country=' + encodeURIComponent(country) : ''}`), api('/countries')]);
    app.innerHTML = `<div class="page-head"><div class="inner"><h1>Events</h1><p>Every activity from every hub, in one feed.</p></div></div>
      <div class="toolbar">
        <select class="input" id="fWhen"><option value="upcoming">Upcoming</option><option value="past">Past</option><option value="all">All</option></select>
        <select class="input" id="fCountry"><option value="">All countries</option>${countries.map(c => `<option>${esc(c.country)}</option>`).join('')}</select>
        <span class="muted small">${events.length} event${events.length === 1 ? '' : 's'}</span>
      </div>
      <div class="grid wide">${events.map(e => eventCard(e)).join('') || empty('No events match these filters.')}</div>`;
    $('#fWhen').value = when; $('#fCountry').value = country;
    const go = () => { location.hash = `#/events?when=${$('#fWhen').value}${$('#fCountry').value ? '&country=' + encodeURIComponent($('#fCountry').value) : ''}`; };
    $('#fWhen').onchange = go; $('#fCountry').onchange = go;
  },

  async event(id) {
    const { event: e, registered, canManage, attendees, coordinator } = await api('/events/' + id);
    const past = isPast(e.starts_at), full = e.capacity && e.registered_count >= e.capacity;
    const action = past ? `<button class="btn" disabled>This event has ended</button>`
      : !ME?.user ? `<a class="btn" href="#/signup?next=${encodeURIComponent(location.hash)}">Create an account to register</a>
          <p class="small muted">Already have one? <a href="#/login?next=${encodeURIComponent(location.hash)}">Sign in</a></p>`
      : registered ? `<div class="notice">✅ You’re registered. See you there!</div><br/><button class="btn danger" id="unreg">Cancel my registration</button>`
      : full ? `<button class="btn" disabled>Event is full</button>`
      : `<button class="btn" id="reg">Register for this event</button>`;
    app.innerHTML = `<div class="page-head"><div class="inner">
      <div class="crumbs"><a href="#/hub/${e.hub_id}">${flag(e.country)} ${esc(e.hub_name)}</a> /</div>
      <h1>${esc(e.title)}</h1><p>${fmtDate(e.starts_at)}</p></div></div>
    <div class="layout"><div class="card">
      <div class="meta" style="margin-bottom:12px">${e.category ? `<span class="pill">${esc(e.category)}</span>` : ''}
        ${e.members_only ? '<span class="pill gold">Hub members only</span>' : '<span class="pill ok">Open to everyone</span>'}</div>
      <p style="white-space:pre-wrap">${esc(e.description || '')}</p>
      <p>📍 ${esc(e.location || 'Location to be announced')}</p>
      <p>👥 ${e.registered_count} registered${e.capacity ? ` of ${e.capacity} spots` : ''}</p>
      ${canManage ? `<div class="row"><button class="btn outline" id="edit">Edit event</button><button class="btn danger" id="del">Delete</button></div>` : ''}
    </div>
    <aside class="side"><div class="card">${action}</div>
      ${coordinator ? `<div class="card"><h3>Questions?</h3><div class="person"><div class="avatar">${esc(initials(coordinator.name))}</div>
        <div><b>${esc(coordinator.name)}</b><div class="small muted">Hub coordinator</div><div class="small"><a href="mailto:${esc(coordinator.email)}">${esc(coordinator.email)}</a></div></div></div></div>` : ''}
    </aside></div>
    ${canManage ? `<section class="section"><h2>Registrations (${attendees.length})</h2>${attendees.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Registered</th></tr></thead><tbody>
      ${attendees.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.email)}</td><td>${esc(a.phone || '')}</td><td>${esc(a.created_at.slice(0, 16))}</td></tr>`).join('')}
      </tbody></table></div>` : empty('No registrations yet.')}</section>` : ''}`;
    $('#reg')?.addEventListener('click', async ev => { try { await api(`/events/${id}/register`, { method: 'POST' }); confetti(ev.currentTarget); toast('You’re registered 🎉'); router(); } catch (err) { toast(err.message); } });
    $('#unreg')?.addEventListener('click', async () => { await api(`/events/${id}/register`, { method: 'DELETE' }); toast('Registration cancelled'); router(); });
    $('#edit')?.addEventListener('click', () => eventForm(e.hub_id, e));
    $('#del')?.addEventListener('click', async () => {
      if (!confirm('Delete this event? Registrations will be removed too.')) return;
      await api('/events/' + id, { method: 'DELETE' }); toast('Event deleted'); location.hash = '#/hub/' + e.hub_id;
    });
  },

  async leaderboard() {
    const { rules, hubs } = await api('/leaderboard');
    const max = Math.max(1, ...hubs.map(h => h.score));
    const [a, b, c] = hubs, medal = ['🥇', '🥈', '🥉'];
    const pod = (h, i, cls) => h ? `<a class="card ${cls}" href="#/hub/${h.id}"><div class="medal">${medal[i]}</div><h3>${esc(h.name)}</h3>
      <div class="muted small">${flag(h.country)} ${esc(h.country)}</div><div class="pts">${h.score}</div><div class="small muted">points</div></a>` : '<div></div>';
    app.innerHTML = `<div class="page-head"><div class="inner"><h1>🏆 Most active hubs</h1>
      <p>Every event a hub has held earns <b>${rules.perEvent} points</b>, plus <b>${rules.perAttendee} point</b> for each person who attended a past event.</p></div></div>
      <div class="podium">${pod(b, 1, '')}${pod(a, 0, 'p1')}${pod(c, 2, '')}</div>
      <div class="table-wrap"><table><thead><tr><th>#</th><th>Hub</th><th>Events held</th><th>Attendees</th><th style="width:30%">Score</th></tr></thead><tbody>
      ${hubs.map(h => `<tr><td><b>${h.rank}</b></td><td><a href="#/hub/${h.id}">${esc(h.name)}</a><div class="small muted">${flag(h.country)} ${esc(h.country)}</div></td>
        <td>${h.past_events}</td><td>${h.attendees}</td>
        <td><div class="row" style="flex-wrap:nowrap"><div class="bar" style="flex:1"><i style="width:${(h.score / max) * 100}%"></i></div><b>${h.score}</b></div></td></tr>`).join('')}
      </tbody></table></div>`;
  },

  login(_, query) { authPage('login', query); },
  signup(_, query) { authPage('signup', query); },

  async me() {
    if (!ME?.user) { location.hash = '#/login?next=%23%2Fme'; return; }
    await refreshMe();
    const { user, memberships, coordinating, registrations } = ME;
    const upcoming = registrations.filter(e => !isPast(e.starts_at));
    app.innerHTML = `<div class="page-head"><div class="inner"><h1>Hi, ${esc(user.name.split(' ')[0])} 👋</h1>
      <p>${esc(user.email)} · <span style="text-transform:capitalize">${esc(user.role)}</span></p></div></div>
      ${coordinating.length ? `<section class="section"><h2>Hubs you coordinate</h2><div class="grid">${coordinating.map(h => `<a class="card" href="#/hub/${h.id}">
        <h3>${esc(h.name)}</h3><div class="muted small">${flag(h.country)} ${esc(h.country)} · Manage events & members →</div></a>`).join('')}</div></section>` : ''}
      <section class="section"><h2>My upcoming events</h2><div class="grid wide">${upcoming.map(e => eventCard(e)).join('') || empty('You haven’t registered for anything yet. <a href="#/events">Browse events →</a>')}</div></section>
      <section class="section"><h2>My hubs</h2><div class="grid">${memberships.map(h => `<a class="card" href="#/hub/${h.id}"><h3>${esc(h.name)}</h3>
        <div class="meta">${h.status === 'approved' ? '<span class="pill ok">Member</span>' : '<span class="pill grey">Pending approval</span>'}<span class="small">${flag(h.country)} ${esc(h.country)}</span></div></a>`).join('')
        || empty('You’re exploring as a guest. Find a hub near you and request to join. <a href="#/">Explore →</a>')}</div></section>`;
  },

  async admin() {
    if (!isAdmin()) { app.innerHTML = empty('Admins only.'); return; }
    const d = await api('/admin/overview');
    const tab = sessionStorage.adminTab || 'hubs';
    app.innerHTML = `<div class="page-head"><div class="inner"><h1>🛡️ Admin</h1><p>Full visibility over every hub, member and account.</p></div></div>
      <div class="kpis">
        <div class="card kpi"><b>${d.hubs.length}</b><span>Hubs</span></div>
        <div class="card kpi"><b>${new Set(d.hubs.map(h => h.country)).size}</b><span>Countries</span></div>
        <div class="card kpi"><b>${d.totals.users}</b><span>Accounts</span></div>
        <div class="card kpi"><b>${d.totals.members}</b><span>Hub members</span></div>
        <div class="card kpi"><b>${d.totals.events}</b><span>Events</span></div>
        <div class="card kpi"><b>${d.totals.registrations}</b><span>Registrations</span></div>
      </div>
      <div class="tabs" id="atabs"><button data-t="hubs">Hubs</button><button data-t="users">Accounts</button><button data-t="pending">Join requests (${d.pending.length})</button></div>
      <div id="abody"></div>`;
    const body = $('#abody');
    const render = t => {
      sessionStorage.adminTab = t;
      $('#atabs').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.t === t));
      if (t === 'hubs') {
        body.innerHTML = `<div class="toolbar"><button class="btn" id="newHub">＋ New hub</button></div>
          <div class="table-wrap"><table><thead><tr><th>Hub</th><th>Country</th><th>Coordinator</th><th>Members</th><th>Events</th><th>Score</th><th></th></tr></thead><tbody>
          ${d.hubs.map(h => `<tr><td><a href="#/hub/${h.id}"><b>${esc(h.name)}</b></a><div class="small muted">${esc(h.city || '')}</div></td>
            <td>${flag(h.country)} ${esc(h.country)}</td><td>${h.coordinator_name ? `${esc(h.coordinator_name)}<div class="small muted">${esc(h.coordinator_email)}</div>` : '<span class="muted">—</span>'}</td>
            <td>${h.members_count}</td><td>${h.events_count}</td><td><span class="pill gold">#${h.rank} · ${h.score}</span></td>
            <td class="row" style="flex-wrap:nowrap"><a class="btn sm outline" href="#/hub/${h.id}">Open</a><button class="btn sm outline" data-edit="${h.id}">Edit</button><button class="btn sm danger" data-del="${h.id}">Delete</button></td></tr>`).join('')}
          </tbody></table></div>`;
        $('#newHub').onclick = () => hubForm(null, d.users);
        body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => hubForm(Number(b.dataset.edit), d.users, d.hubs));
        body.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
          if (!confirm('Delete this hub with all its events and memberships? This cannot be undone.')) return;
          await api('/admin/hubs/' + b.dataset.del, { method: 'DELETE' }); toast('Hub deleted'); router();
        });
      } else if (t === 'users') {
        body.innerHTML = `<div class="toolbar"><input class="input" id="uq" placeholder="Search accounts…" /><span class="muted small" id="ucount"></span></div>
          <div class="table-wrap"><table><thead><tr><th>Name</th><th>Email / phone</th><th>Country</th><th>Hubs</th><th>Regs</th><th>Role</th><th></th></tr></thead><tbody id="ubody"></tbody></table></div>`;
        const draw = () => {
          const q = $('#uq').value.toLowerCase();
          const list = d.users.filter(u => !q || [u.name, u.email, u.country, u.hubs].join(' ').toLowerCase().includes(q));
          $('#ucount').textContent = `${list.length} account${list.length === 1 ? '' : 's'}`;
          $('#ubody').innerHTML = list.map(u => `<tr><td><b>${esc(u.name)}</b><div class="small muted">Joined ${esc(u.created_at.slice(0, 10))}</div></td>
            <td>${esc(u.email)}<div class="small muted">${esc(u.phone || '')}</div></td><td>${esc(u.country || '')}</td>
            <td class="small">${esc(u.hubs || '—')}</td><td>${u.registrations}</td>
            <td><select class="input" data-role="${u.id}" style="padding:6px 10px">${['user', 'coordinator', 'admin'].map(r => `<option ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
            <td>${u.id === ME.user.id ? '' : `<button class="btn sm danger" data-udel="${u.id}">Delete</button>`}</td></tr>`).join('');
          body.querySelectorAll('[data-role]').forEach(s => s.onchange = async () => {
            try { await api('/admin/users/' + s.dataset.role, { method: 'PUT', body: { role: s.value } }); toast('Role updated'); d.users.find(u => u.id == s.dataset.role).role = s.value; }
            catch (err) { toast(err.message); router(); }
          });
          body.querySelectorAll('[data-udel]').forEach(b => b.onclick = async () => {
            if (!confirm('Delete this account permanently?')) return;
            await api('/admin/users/' + b.dataset.udel, { method: 'DELETE' }); toast('Account deleted'); router();
          });
        };
        $('#uq').oninput = draw; draw();
      } else {
        body.innerHTML = d.pending.length ? `<div class="table-wrap"><table><thead><tr><th>Person</th><th>Hub</th><th>Requested</th><th></th></tr></thead><tbody>
          ${d.pending.map(p => `<tr><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.email)}</div></td><td><a href="#/hub/${p.hub_id}">${esc(p.hub_name)}</a></td>
          <td>${esc(p.created_at.slice(0, 10))}</td><td class="row"><button class="btn sm" data-ok="${p.hub_id}:${p.user_id}">Approve</button>
          <button class="btn sm danger" data-no="${p.hub_id}:${p.user_id}">Decline</button></td></tr>`).join('')}</tbody></table></div>` : empty('No pending requests 🎉');
        body.querySelectorAll('[data-ok],[data-no]').forEach(b => b.onclick = async () => {
          const [h, u] = (b.dataset.ok || b.dataset.no).split(':');
          await api(`/hubs/${h}/members/${u}`, { method: 'PUT', body: { status: b.dataset.ok ? 'approved' : 'removed' } }); toast('Done'); router();
        });
      }
    };
    $('#atabs').onclick = e => e.target.dataset.t && render(e.target.dataset.t);
    render(tab);
  },
};

// ---------- forms ----------
function authPage(mode, query) {
  const next = query.get('next') || '#/';
  const signup = mode === 'signup';
  app.innerHTML = `<div class="auth-wrap"><div class="logo-box"><div class="lockup"><img src="img/logo-youth-white.png" alt="Al Sharq Youth" /><span>HUBS</span></div></div>
    <div class="card"><h2>${signup ? 'Create your account' : 'Welcome back'}</h2>
    <p class="muted small">${signup ? 'Join as a guest to register for events and request to join a hub.' : 'Sign in to register for events and follow your hubs.'}</p>
    <form class="form" id="authForm">
      ${signup ? `<label>Full name<input name="name" required autocomplete="name" /></label>` : ''}
      <label>Email<input name="email" type="email" required autocomplete="email" /></label>
      ${signup ? `<div class="two"><label>Phone (optional)<input name="phone" autocomplete="tel" /></label><label>Country<input name="country" autocomplete="country-name" /></label></div>` : ''}
      <label>Password<input name="password" type="password" required minlength="6" autocomplete="${signup ? 'new-password' : 'current-password'}" /></label>
      <div class="error" id="authErr"></div>
      <button class="btn">${signup ? 'Create account' : 'Sign in'}</button>
      ${LOCAL_MODE && !signup ? `<div class="row" style="justify-content:center"><button type="button" class="btn outline sm" data-demo="admin">🛡️ Try as admin</button>
        <button type="button" class="btn outline sm" data-demo="coord">Try as coordinator</button><button type="button" class="btn outline sm" data-demo="member">Try as member</button></div>
      <p class="notice small" style="margin:0">Demo admin: <b>${LocalAPI.DEMO_ADMIN.email}</b> / <b>${LocalAPI.DEMO_ADMIN.password}</b><br/>
        Demo coordinator: <b>coordinator1@demo.alsharq.org</b> / <b>demo1234</b></p>` : ''}
      <p class="small muted" style="margin:0;text-align:center">${signup ? 'Already have an account?' : 'New here?'}
        <a href="#/${signup ? 'login' : 'signup'}?next=${encodeURIComponent(next)}">${signup ? 'Sign in' : 'Create an account'}</a></p>
    </form></div></div>`;
  const DEMO = { admin: [LocalAPI.DEMO_ADMIN.email, LocalAPI.DEMO_ADMIN.password],
    coord: ['coordinator1@demo.alsharq.org', 'demo1234'], member: ['member1_2@demo.alsharq.org', 'demo1234'] };
  app.querySelectorAll('[data-demo]').forEach(b => b.onclick = () => {
    const [em, pw] = DEMO[b.dataset.demo];
    $('[name=email]').value = em; $('[name=password]').value = pw;
    api('/auth/login', { method: 'POST', body: { email: em, password: pw } }).then(async () => {
      await refreshMe(); toast('Signed in as demo ' + ({ admin: 'admin', coord: 'coordinator', member: 'member' })[b.dataset.demo]);
      location.hash = next !== '#/' ? next : b.dataset.demo === 'admin' ? '#/admin' : b.dataset.demo === 'coord' ? '#/me' : '#/';
    }).catch(err => ($('#authErr').textContent = err.message));
  });
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    try { await api('/auth/' + mode, { method: 'POST', body: formData(e.target) }); await refreshMe(); toast(signup ? 'Welcome to Al Sharq Hubs!' : 'Signed in'); location.hash = next; }
    catch (err) { $('#authErr').textContent = err.message; }
  };
}

function eventForm(hubId, ev) {
  const local = ev ? (() => { const d = toDate(ev.starts_at); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); })() : '';
  modal(ev ? 'Edit event' : 'New event', `<form class="form" id="evf">
    <label>Title<input name="title" required value="${esc(ev?.title)}" /></label>
    <div class="two"><label>Date & time<input name="starts_at" type="datetime-local" required value="${local}" /></label>
      <label>Category<input name="category" list="cats" placeholder="Workshop, Panel…" value="${esc(ev?.category)}" /></label></div>
    <datalist id="cats">${['Workshop', 'Panel', 'Talk', 'Reading Club', 'Debate', 'Simulation', 'Volunteering', 'Networking', 'Social'].map(c => `<option>${c}</option>`).join('')}</datalist>
    <label>Location<input name="location" value="${esc(ev?.location)}" /></label>
    <label>Description<textarea name="description" rows="4">${esc(ev?.description)}</textarea></label>
    <div class="two"><label>Capacity (optional)<input name="capacity" type="number" min="1" value="${ev?.capacity ?? ''}" /></label>
      <label class="check" style="align-self:end"><input type="checkbox" name="members_only" ${ev?.members_only ? 'checked' : ''} /> Hub members only</label></div>
    <div class="error" id="evErr"></div><button class="btn">${ev ? 'Save changes' : 'Publish event'}</button></form>`, (box, close) => {
    $('#evf', box).onsubmit = async e => {
      e.preventDefault();
      const f = formData(e.target);
      f.starts_at = new Date(f.starts_at).toISOString(); f.members_only = !!f.members_only;
      try {
        if (ev) await api('/events/' + ev.id, { method: 'PUT', body: f }); else await api(`/hubs/${hubId}/events`, { method: 'POST', body: f });
        close(); toast(ev ? 'Event updated' : 'Event published'); router();
      } catch (err) { $('#evErr', box).textContent = err.message; }
    };
  });
}

function memberForm(hub) {
  modal(`Add member to ${hub.name}`, `<form class="form" id="mf">
    <p class="muted small" style="margin:0">If they already have an account, their email is enough. Otherwise an account is created for them with a temporary password.</p>
    <label>Email<input name="email" type="email" required /></label>
    <label>Full name<input name="name" placeholder="Needed for new accounts" /></label>
    <div class="two"><label>Phone<input name="phone" /></label><label>Country<input name="country" value="${esc(hub.country)}" /></label></div>
    <div class="error" id="mErr"></div><button class="btn">Add to hub</button></form>`, (box, close) => {
    $('#mf', box).onsubmit = async e => {
      e.preventDefault();
      const f = formData(e.target);
      try {
        const r = await api(`/hubs/${hub.id}/members`, { method: 'POST', body: f });
        close(); await router(); toast('Member added');
        if (r.created) modal('Account created', `<p>An account was created for <b>${esc(f.email)}</b>.</p>
          <p>Share this temporary password with them so they can sign in:</p>
          <p class="notice" style="font-size:1.3rem;text-align:center;letter-spacing:.1em"><b>${esc(r.tempPassword)}</b></p>`);
      } catch (err) { $('#mErr', box).textContent = err.message; }
    };
  });
}

async function hubForm(id, users, hubs) {
  if (!users) ({ users, hubs } = await api('/admin/overview'));
  const h = id ? (hubs || (await api('/admin/overview')).hubs).find(x => x.id === id) : {};
  modal(id ? 'Edit hub' : 'New hub', `<form class="form" id="hf">
    <label>Hub name<input name="name" required value="${esc(h.name)}" /></label>
    <div class="two"><label>Country<input name="country" required value="${esc(h.country)}" list="countryList" /></label>
      <label>City<input name="city" value="${esc(h.city)}" /></label></div>
    <datalist id="countryList">${COUNTRY_NAMES.map(c => `<option>${esc(c)}</option>`).join('')}</datalist>
    <label>Coordinator<select name="coordinator_id"><option value="">— Not assigned —</option>
      ${users.map(u => `<option value="${u.id}" ${u.id === h.coordinator_id ? 'selected' : ''}>${esc(u.name)} (${esc(u.email)})</option>`).join('')}</select>
      <span class="small muted" style="font-weight:400">The person needs an account first. They’ll be given the coordinator role automatically.</span></label>
    <label>Instagram handle<input name="instagram" placeholder="@hubname" value="${esc(h.instagram)}" /></label>
    <label>Description<textarea name="description" rows="4">${esc(h.description)}</textarea></label>
    <div class="error" id="hErr"></div><button class="btn">${id ? 'Save hub' : 'Create hub'}</button></form>`, (box, close) => {
    $('#hf', box).onsubmit = async e => {
      e.preventDefault();
      try {
        if (id) await api('/admin/hubs/' + id, { method: 'PUT', body: formData(e.target) });
        else await api('/admin/hubs', { method: 'POST', body: formData(e.target) });
        close(); toast(id ? 'Hub saved' : 'Hub created'); router();
      } catch (err) { $('#hErr', box).textContent = err.message; }
    };
  });
}

// ---------- router ----------
async function router() {
  const [pathPart, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, param] = pathPart.split('/');
  const query = new URLSearchParams(qs || '');
  $('#nav').classList.remove('open');
  renderNav();
  const page = routes[name] || routes[''];
  const routeKey = pathPart + '?' + (qs || '');
  const isNewPage = routeKey !== router.last;
  router.last = routeKey;
  if (isNewPage) app.innerHTML = '<div class="loading"><span class="spinner"></span></div>';
  try { await page(param, query); } catch (err) { app.innerHTML = empty(esc(err.message)); }
  // Entrance animations only when arriving on a page, not when it refreshes after an action.
  app.classList.toggle('animate', isNewPage);
  if (isNewPage) { animateIn(app); window.scrollTo(0, 0); }
}

// ---------- animations ----------
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function animateIn(root) {
  if (reduceMotion) return;
  // Stagger cards and rows within each group
  root.querySelectorAll('.grid, .list, .kpis, .podium, tbody').forEach(group =>
    [...group.children].forEach((el, i) => el.style.setProperty('--i', Math.min(i, 12))));
  // Count numbers up from zero
  root.querySelectorAll('.stat b, .kpi b, .score-badge b, .podium .pts').forEach(el => countUp(el));
}
function countUp(el) {
  const target = parseInt(el.textContent, 10);
  if (!target || target < 2) return;
  const start = performance.now(), dur = 900 + Math.min(target, 100) * 4;
  const tick = now => {
    const t = Math.min(1, (now - start) / dur), eased = 1 - Math.pow(1 - t, 3);
    el.textContent = Math.round(target * eased);
    if (t < 1) requestAnimationFrame(tick);
  };
  el.textContent = '0';
  requestAnimationFrame(tick);
}
function confetti(fromEl) {
  if (reduceMotion) return;
  const r = fromEl?.getBoundingClientRect() || { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  const colors = ['#8D1935', '#B7334F', '#C9A227', '#F4DDE2', '#4F0C1C'];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement('i');
    p.className = 'confetti';
    const angle = Math.random() * Math.PI * 2, dist = 80 + Math.random() * 140;
    p.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;background:${colors[i % colors.length]};
      --dx:${Math.cos(angle) * dist}px;--dy:${Math.sin(angle) * dist - 60}px;--rot:${Math.random() * 720 - 360}deg;animation-delay:${Math.random() * 80}ms`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 1300);
  }
}
window.addEventListener('hashchange', router);

(async () => {
  const splash = document.createElement('div');
  splash.className = 'splash'; splash.innerHTML = '<div class="lockup"><img src="img/logo-youth-white.png" alt="Al Sharq Youth" /><span>HUBS</span></div>';
  document.body.appendChild(splash);
  await detectMode();
  if (LOCAL_MODE) {
    const bar = document.createElement('div');
    bar.className = 'demo-bar';
    bar.innerHTML = 'Demo version: your sign-ups and registrations are saved on this device only. <button id="resetDemo">Reset demo</button>';
    document.body.insertBefore(bar, document.querySelector('main'));
    bar.querySelector('#resetDemo').onclick = () => { if (confirm('Reset all demo data on this device?')) { LocalAPI.reset(); location.hash = '#/'; location.reload(); } };
  }
  try { ME = await api('/me'); } catch { ME = { user: null }; }
  await router();
  setTimeout(() => { splash.style.opacity = 0; setTimeout(() => splash.remove(), 400); }, 500);
})();
