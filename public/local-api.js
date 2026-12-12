/* In-browser backend for static hosting (GitHub Pages).
 * Mirrors the Node server's API (server.js) so app.js works unchanged.
 * Data is stored in this browser's localStorage: it is per-device, not shared.
 * When the app is served by `npm start`, this file is not used. */
(function () {
  const KEY = 'alsharq-hubs-db-v1', SESSION = 'alsharq-hubs-session';
  const POINTS_PER_EVENT = 10, POINTS_PER_ATTENDEE = 1;
  const DEMO_ADMIN = { email: 'admin@alsharq.org', password: 'ChangeMe123!' };

  const sqlNow = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  const toSql = d => new Date(d).toISOString().slice(0, 19).replace('T', ' ');
  const str = (v, max = 2000) => (v == null ? null : String(v).trim().slice(0, max) || null);

  async function hash(pw, salt) {
    salt = salt || Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pw));
    return salt + ':' + Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }
  const verify = async (pw, stored) => (await hash(pw, stored.split(':')[0])) === stored;

  // ---------- storage ----------
  let db = null;
  const save = () => localStorage.setItem(KEY, JSON.stringify(db));
  async function load() {
    if (db) return db;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
    if (!db || !db.users) { db = await seed(); save(); }
    return db;
  }
  const nextId = t => (db.seq[t] = (db.seq[t] || 0) + 1);

  async function seed() {
    db = { seq: {}, users: [], hubs: [], memberships: [], events: [], registrations: [] };
    const pw = await hash('demo1234');
    const addUser = (name, email, country, role = 'user', ph = pw) => {
      const u = { id: nextId('users'), name, email, phone: '+000 0000 0000', country, password_hash: ph, role, created_at: sqlNow() };
      db.users.push(u); return u.id;
    };
    addUser('Al Sharq Admin', DEMO_ADMIN.email, null, 'admin', await hash(DEMO_ADMIN.password));
    const hubs = [
      ['Doha Hub', 'Qatar', 'Doha', 'The founding hub — leadership circles, policy dialogues and community volunteering across Doha.', '@alsharq.doha', 'Coordinator Doha'],
      ['Istanbul Hub', 'Türkiye', 'Istanbul', 'Students and young professionals in Istanbul running reading clubs, workshops and city meetups.', '@alsharq.istanbul', 'Coordinator Istanbul'],
      ['Ankara Hub', 'Türkiye', 'Ankara', 'Ankara’s youth network focused on research, debate and public-policy simulations.', '@alsharq.ankara', 'Coordinator Ankara'],
      ['Amman Hub', 'Jordan', 'Amman', 'Community-driven hub hosting dialogue sessions, skills bootcamps and outreach programs.', '@alsharq.amman', 'Coordinator Amman'],
      ['Kuala Lumpur Hub', 'Malaysia', 'Kuala Lumpur', 'Connecting Arab and Southeast-Asian youth through cultural exchange and entrepreneurship.', '@alsharq.kl', 'Coordinator KL'],
      ['London Hub', 'United Kingdom', 'London', 'Diaspora youth in the UK — panels, career talks and networking evenings.', '@alsharq.london', 'Coordinator London'],
    ];
    const kinds = [['Leadership Workshop', 'Workshop'], ['Book Club: Modern Arab Thought', 'Reading Club'], ['Policy Simulation', 'Simulation'],
      ['Community Volunteering Day', 'Volunteering'], ['Networking Evening', 'Networking'], ['Panel: Youth & the Future of the Region', 'Panel'],
      ['Debate Night', 'Debate'], ['Career Talk with Alumni', 'Talk']];
    const day = 864e5, now = Date.now();
    hubs.forEach(([name, country, city, description, instagram, coordName], hi) => {
      const coordId = addUser(coordName, `coordinator${hi + 1}@demo.alsharq.org`, country, 'coordinator');
      const hubId = nextId('hubs');
      db.hubs.push({ id: hubId, name, country, city, description, instagram, coordinator_id: coordId, created_at: sqlNow() });
      const memberIds = [];
      for (let m = 0; m < 4 + (hi % 3) * 2; m++) {
        const uid = addUser(`Member ${hi + 1}-${m + 1}`, `member${hi + 1}_${m + 1}@demo.alsharq.org`, country);
        memberIds.push(uid);
        db.memberships.push({ user_id: uid, hub_id: hubId, status: m === 0 ? 'pending' : 'approved', created_at: sqlNow() });
      }
      const nPast = [6, 4, 2, 5, 3, 1][hi], nFuture = [3, 2, 1, 2, 2, 1][hi];
      for (let e = 0; e < nPast + nFuture; e++) {
        const [title, category] = kinds[(hi + e) % kinds.length];
        const d = new Date(e < nPast ? now - (e + 1) * 9 * day : now + (e - nPast + 1) * 6 * day + hi * day);
        d.setUTCHours(15 + (e % 3), 0, 0, 0);
        const evId = nextId('events');
        db.events.push({ id: evId, hub_id: hubId, title, category, description: `${title} organised by the ${name}. Open to everyone interested — come meet the community!`,
          location: `${city} — venue shared after registration`, starts_at: toSql(d), capacity: e % 3 === 0 ? 30 : null, members_only: 0, created_by: coordId, created_at: sqlNow() });
        memberIds.slice(1, (e % memberIds.length) + 1).forEach(uid => db.registrations.push({ event_id: evId, user_id: uid, created_at: sqlNow() }));
      }
    });
    return db;
  }

  // ---------- helpers mirroring server.js ----------
  const user = id => db.users.find(u => u.id === id);
  const hubById = id => db.hubs.find(h => h.id === id);
  const publicUser = u => u && ({ id: u.id, name: u.name, email: u.email, phone: u.phone, country: u.country, role: u.role });
  const me = () => { const id = Number(localStorage.getItem(SESSION)); return id ? publicUser(user(id)) || null : null; };
  const isPast = e => e.starts_at <= sqlNow();
  const canManage = (u, hubId) => !!u && (u.role === 'admin' || hubById(hubId)?.coordinator_id === u.id);
  const regCount = evId => db.registrations.filter(r => r.event_id === evId).length;
  const eventRow = e => { const h = hubById(e.hub_id); return { ...e, hub_name: h.name, country: h.country, city: h.city, registered_count: regCount(e.id) }; };
  function hubScores() {
    return db.hubs.map(h => {
      const evs = db.events.filter(e => e.hub_id === h.id), past = evs.filter(isPast);
      const pastIds = new Set(past.map(e => e.id));
      const attendees = db.registrations.filter(r => pastIds.has(r.event_id)).length;
      return { id: h.id, name: h.name, country: h.country, city: h.city, events_count: evs.length, past_events: past.length, attendees,
        members_count: db.memberships.filter(m => m.hub_id === h.id && m.status === 'approved').length,
        score: past.length * POINTS_PER_EVENT + attendees * POINTS_PER_ATTENDEE };
    }).sort((a, b) => b.score - a.score).map((h, i) => ({ ...h, rank: i + 1 }));
  }
  const upcomingFor = hubId => db.events.filter(e => e.hub_id === hubId && !isPast(e)).length;

  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const fail = (s, m) => { throw new HttpError(s, m); };
  const needAuth = u => u || fail(401, 'Please sign in first.');
  const needAdmin = u => (u?.role === 'admin' ? u : fail(403, 'Admins only.'));

  function eventFields(b) {
    const title = str(b.title, 150), starts = str(b.starts_at, 30);
    if (!title || !starts || isNaN(new Date(starts))) fail(400, 'Title and a valid date/time are required.');
    return { title, description: str(b.description, 4000), category: str(b.category, 50), location: str(b.location, 200),
      starts_at: toSql(starts), capacity: b.capacity ? Math.max(1, parseInt(b.capacity, 10) || 0) || null : null, members_only: b.members_only ? 1 : 0 };
  }
  function hubFields(b) {
    const name = str(b.name, 120), country = str(b.country, 80);
    if (!name || !country) fail(400, 'Hub name and country are required.');
    return { name, country, city: str(b.city, 80), description: str(b.description, 4000), instagram: str(b.instagram, 100),
      coordinator_id: b.coordinator_id ? Number(b.coordinator_id) : null };
  }
  const promote = uid => { const u = uid && user(uid); if (u && u.role === 'user') u.role = 'coordinator'; };

  // ---------- routes ----------
  const routes = [
    ['POST', /^\/auth\/signup$/, async (_, b) => {
      const name = str(b.name, 100), email = str(b.email, 200)?.toLowerCase(), password = String(b.password || '');
      if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Name and a valid email are required.');
      if (password.length < 6) fail(400, 'Password must be at least 6 characters.');
      if (db.users.some(u => u.email === email)) fail(409, 'An account with this email already exists.');
      const id = nextId('users');
      db.users.push({ id, name, email, phone: str(b.phone, 40), country: str(b.country, 80), password_hash: await hash(password), role: 'user', created_at: sqlNow() });
      localStorage.setItem(SESSION, id); return { ok: true };
    }],
    ['POST', /^\/auth\/login$/, async (_, b) => {
      const u = db.users.find(x => x.email === String(b.email || '').trim().toLowerCase());
      if (!u || !(await verify(String(b.password || ''), u.password_hash))) fail(401, 'Wrong email or password.');
      localStorage.setItem(SESSION, u.id); return { ok: true };
    }],
    ['POST', /^\/auth\/logout$/, () => { localStorage.removeItem(SESSION); return { ok: true }; }],
    ['GET', /^\/me$/, () => {
      const u = me(); if (!u) return { user: null };
      return { user: u,
        memberships: db.memberships.filter(m => m.user_id === u.id).map(m => { const h = hubById(m.hub_id); return { status: m.status, id: h.id, name: h.name, country: h.country }; }),
        coordinating: db.hubs.filter(h => h.coordinator_id === u.id).map(h => ({ id: h.id, name: h.name, country: h.country })),
        registrations: db.registrations.filter(r => r.user_id === u.id).map(r => eventRow(db.events.find(e => e.id === r.event_id)))
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at)) };
    }],
    ['GET', /^\/stats$/, () => ({ hubs: db.hubs.length, countries: new Set(db.hubs.map(h => h.country)).size,
      upcoming: db.events.filter(e => !isPast(e)).length, events: db.events.length })],
    ['GET', /^\/countries$/, () => [...new Set(db.hubs.map(h => h.country))].sort().map(country => ({ country,
      hubs: db.hubs.filter(h => h.country === country).length,
      upcoming: db.events.filter(e => !isPast(e) && hubById(e.hub_id).country === country).length }))],
    ['GET', /^\/hubs$/, (q) => {
      const scores = Object.fromEntries(hubScores().map(s => [s.id, s]));
      return db.hubs.filter(h => !q.get('country') || h.country === q.get('country'))
        .sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))
        .map(h => ({ id: h.id, name: h.name, country: h.country, city: h.city, description: h.description, instagram: h.instagram,
          coordinator_name: user(h.coordinator_id)?.name || null, score: scores[h.id].score, rank: scores[h.id].rank,
          events_count: scores[h.id].events_count, members_count: scores[h.id].members_count, upcoming: upcomingFor(h.id) }));
    }],
    ['GET', /^\/hubs\/(\d+)$/, (q, b, [id]) => {
      const h = hubById(id) || fail(404, 'Hub not found.'), u = me(), c = user(h.coordinator_id);
      const score = hubScores().find(s => s.id === id), manage = canManage(u, id);
      const { coordinator_id, ...hub } = h;
      return { hub, coordinator: c ? { id: c.id, name: c.name, email: c.email, phone: c.phone } : null, score, canManage: manage,
        events: db.events.filter(e => e.hub_id === id).map(eventRow).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
        myMembership: u ? db.memberships.find(m => m.user_id === u.id && m.hub_id === id)?.status || null : null,
        members: manage ? db.memberships.filter(m => m.hub_id === id).map(m => { const x = user(m.user_id);
          return { id: x.id, name: x.name, email: x.email, phone: x.phone, country: x.country, status: m.status, created_at: m.created_at }; })
          .sort((a, b) => b.status.localeCompare(a.status) || a.name.localeCompare(b.name)) : undefined,
        membersCount: score?.members_count || 0 };
    }],
    ['GET', /^\/events$/, (q) => {
      const when = q.get('when') || 'upcoming';
      let list = db.events.map(eventRow);
      if (q.get('country')) list = list.filter(e => e.country === q.get('country'));
      if (q.get('hub')) list = list.filter(e => e.hub_id === Number(q.get('hub')));
      if (when !== 'all') list = list.filter(e => (when === 'past') === isPast(e));
      list.sort((a, b) => (when === 'past' ? -1 : 1) * a.starts_at.localeCompare(b.starts_at));
      return list.slice(0, 200);
    }],
    ['GET', /^\/events\/(\d+)$/, (q, b, [id]) => {
      const e = db.events.find(x => x.id === id) || fail(404, 'Event not found.'), u = me(), manage = canManage(u, e.hub_id);
      const c = user(hubById(e.hub_id).coordinator_id);
      return { event: eventRow(e), registered: !!u && db.registrations.some(r => r.event_id === id && r.user_id === u.id), canManage: manage,
        attendees: manage ? db.registrations.filter(r => r.event_id === id).map(r => { const x = user(r.user_id);
          return { id: x.id, name: x.name, email: x.email, phone: x.phone, created_at: r.created_at }; }) : undefined,
        coordinator: c ? { name: c.name, email: c.email } : null };
    }],
    ['GET', /^\/leaderboard$/, () => ({ rules: { perEvent: POINTS_PER_EVENT, perAttendee: POINTS_PER_ATTENDEE }, hubs: hubScores() })],
    ['POST', /^\/events\/(\d+)\/register$/, (q, b, [id]) => {
      const u = needAuth(me()), e = db.events.find(x => x.id === id) || fail(404, 'Event not found.');
      if (isPast(e)) fail(400, 'This event has already happened.');
      if (e.members_only && !canManage(u, e.hub_id) && !db.memberships.some(m => m.user_id === u.id && m.hub_id === e.hub_id && m.status === 'approved'))
        fail(403, 'This event is for hub members only. Request to join the hub first.');
      if (e.capacity && regCount(id) >= e.capacity) fail(400, 'Sorry, this event is full.');
      if (!db.registrations.some(r => r.event_id === id && r.user_id === u.id)) db.registrations.push({ event_id: id, user_id: u.id, created_at: sqlNow() });
      return { ok: true };
    }],
    ['DELETE', /^\/events\/(\d+)\/register$/, (q, b, [id]) => {
      const u = needAuth(me()); db.registrations = db.registrations.filter(r => !(r.event_id === id && r.user_id === u.id)); return { ok: true };
    }],
    ['POST', /^\/hubs\/(\d+)\/join$/, (q, b, [id]) => {
      const u = needAuth(me()); hubById(id) || fail(404, 'Hub not found.');
      if (!db.memberships.some(m => m.user_id === u.id && m.hub_id === id)) db.memberships.push({ user_id: u.id, hub_id: id, status: 'pending', created_at: sqlNow() });
      return { ok: true };
    }],
    ['DELETE', /^\/hubs\/(\d+)\/join$/, (q, b, [id]) => {
      const u = needAuth(me()); db.memberships = db.memberships.filter(m => !(m.user_id === u.id && m.hub_id === id)); return { ok: true };
    }],
    ['POST', /^\/hubs\/(\d+)\/events$/, (q, b, [hubId]) => {
      const u = needAuth(me());
      if (!canManage(u, hubId)) fail(403, 'Only this hub’s coordinator or an admin can add events.');
      const id = nextId('events'); db.events.push({ id, hub_id: hubId, ...eventFields(b), created_by: u.id, created_at: sqlNow() }); return { id };
    }],
    ['PUT', /^\/events\/(\d+)$/, (q, b, [id]) => {
      const u = needAuth(me()), e = db.events.find(x => x.id === id) || fail(404, 'Event not found.');
      if (!canManage(u, e.hub_id)) fail(403, 'Not allowed.'); Object.assign(e, eventFields(b)); return { ok: true };
    }],
    ['DELETE', /^\/events\/(\d+)$/, (q, b, [id]) => {
      const u = needAuth(me()), e = db.events.find(x => x.id === id) || fail(404, 'Event not found.');
      if (!canManage(u, e.hub_id)) fail(403, 'Not allowed.');
      db.events = db.events.filter(x => x.id !== id); db.registrations = db.registrations.filter(r => r.event_id !== id); return { ok: true };
    }],
    ['POST', /^\/hubs\/(\d+)\/members$/, async (q, b, [hubId]) => {
      const u = needAuth(me()); hubById(hubId) || fail(404, 'Hub not found.');
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      const email = str(b.email, 200)?.toLowerCase(), name = str(b.name, 100);
      if (!email || !/^\S+@\S+\.\S+$/.test(email)) fail(400, 'A valid email is required.');
      let t = db.users.find(x => x.email === email), tempPassword = null;
      if (!t) {
        if (!name) fail(400, 'This email has no account yet: enter their name to create one.');
        tempPassword = Array.from(crypto.getRandomValues(new Uint8Array(5)), x => x.toString(16).padStart(2, '0')).join('');
        t = { id: nextId('users'), name, email, phone: str(b.phone, 40), country: str(b.country, 80), password_hash: await hash(tempPassword), role: 'user', created_at: sqlNow() };
        db.users.push(t);
      }
      const m = db.memberships.find(x => x.user_id === t.id && x.hub_id === hubId);
      if (m) m.status = 'approved'; else db.memberships.push({ user_id: t.id, hub_id: hubId, status: 'approved', created_at: sqlNow() });
      return { ok: true, created: !!tempPassword, tempPassword };
    }],
    ['PUT', /^\/hubs\/(\d+)\/members\/(\d+)$/, (q, b, [hubId, uid]) => {
      const u = needAuth(me()); if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      if (b.status === 'approved') { const m = db.memberships.find(x => x.hub_id === hubId && x.user_id === uid); if (m) m.status = 'approved'; }
      else db.memberships = db.memberships.filter(x => !(x.hub_id === hubId && x.user_id === uid));
      return { ok: true };
    }],
    ['GET', /^\/admin\/overview$/, () => {
      needAdmin(me());
      const scores = Object.fromEntries(hubScores().map(s => [s.id, s]));
      return {
        users: [...db.users].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).map(u => ({ ...publicUser(u), created_at: u.created_at,
          hubs: db.memberships.filter(m => m.user_id === u.id).map(m => hubById(m.hub_id).name + (m.status === 'pending' ? ' (pending)' : '')).join(', ') || null,
          registrations: db.registrations.filter(r => r.user_id === u.id).length })),
        hubs: [...db.hubs].sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))
          .map(h => ({ ...h, coordinator_name: user(h.coordinator_id)?.name || null, coordinator_email: user(h.coordinator_id)?.email || null, ...scores[h.id] })),
        pending: db.memberships.filter(m => m.status === 'pending').map(m => ({ user_id: m.user_id, name: user(m.user_id).name, email: user(m.user_id).email,
          hub_id: m.hub_id, hub_name: hubById(m.hub_id).name, created_at: m.created_at })),
        totals: { users: db.users.length, members: db.memberships.filter(m => m.status === 'approved').length,
          registrations: db.registrations.length, events: db.events.length },
      };
    }],
    ['POST', /^\/admin\/hubs$/, (q, b) => {
      needAdmin(me()); const f = hubFields(b), id = nextId('hubs');
      db.hubs.push({ id, ...f, created_at: sqlNow() }); promote(f.coordinator_id); return { id };
    }],
    ['PUT', /^\/admin\/hubs\/(\d+)$/, (q, b, [id]) => {
      needAdmin(me()); const f = hubFields(b), h = hubById(id) || fail(404, 'Hub not found.');
      Object.assign(h, f); promote(f.coordinator_id); return { ok: true };
    }],
    ['DELETE', /^\/admin\/hubs\/(\d+)$/, (q, b, [id]) => {
      needAdmin(me());
      const evIds = new Set(db.events.filter(e => e.hub_id === id).map(e => e.id));
      db.hubs = db.hubs.filter(h => h.id !== id); db.events = db.events.filter(e => e.hub_id !== id);
      db.registrations = db.registrations.filter(r => !evIds.has(r.event_id)); db.memberships = db.memberships.filter(m => m.hub_id !== id);
      return { ok: true };
    }],
    ['PUT', /^\/admin\/users\/(\d+)$/, (q, b, [id]) => {
      const u = needAdmin(me());
      if (!['admin', 'coordinator', 'user'].includes(b.role)) fail(400, 'Invalid role.');
      if (id === u.id && b.role !== 'admin') fail(400, 'You cannot remove your own admin role.');
      const t = user(id); if (t) t.role = b.role; return { ok: true };
    }],
    ['DELETE', /^\/admin\/users\/(\d+)$/, (q, b, [id]) => {
      const u = needAdmin(me()); if (id === u.id) fail(400, 'You cannot delete yourself.');
      db.users = db.users.filter(x => x.id !== id); db.memberships = db.memberships.filter(m => m.user_id !== id);
      db.registrations = db.registrations.filter(r => r.user_id !== id);
      db.hubs.forEach(h => { if (h.coordinator_id === id) h.coordinator_id = null; });
      return { ok: true };
    }],
  ];

  async function request(path, { method = 'GET', body } = {}) {
    await load();
    const [p, qs] = path.split('?');
    const query = new URLSearchParams(qs || '');
    for (const [m, re, fn] of routes) {
      const match = m === method && p.match(re);
      if (!match) continue;
      try {
        const data = await fn(query, body || {}, match.slice(1).map(Number));
        if (method !== 'GET') save();
        return JSON.parse(JSON.stringify(data ?? {}));
      } catch (err) {
        if (err instanceof HttpError) throw new Error(err.message);
        throw err;
      }
    }
    throw new Error('Not found');
  }

  function reset() { localStorage.removeItem(KEY); localStorage.removeItem(SESSION); db = null; }

  window.LocalAPI = { request, reset, DEMO_ADMIN };
})();
