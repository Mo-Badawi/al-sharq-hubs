/* In-browser backend for static hosting (GitHub Pages).
 * Mirrors the Node server's API (server.js) so app.js works unchanged.
 * Data is stored in this browser's localStorage: it is per-device, not shared.
 * When the app is served by `npm start`, this file is not used. */
(function () {
  const KEY = 'alsharq-hubs-db-v2', SESSION = 'alsharq-hubs-session';
  const POINTS_PER_EVENT = 10, POINTS_PER_ATTENDEE = 1;
  const ROLES = ['super_admin', 'admin', 'coordinator', 'user'];
  const DEMO_ACCOUNTS = {
    super: ['admin@alsharq.org', 'ChangeMe123!'],
    admin: ['admin2@demo.alsharq.org', 'demo1234'],
    coord: ['coordinator1@demo.alsharq.org', 'demo1234'],
    member: ['member1_2@demo.alsharq.org', 'demo1234'],
  };

  const sqlNow = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  // Ticket codes: 8 characters without look-alikes (no 0/O, 1/I/L). The QR holds "ASH1:<event id>:<code>".
  const TICKET_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const ticketCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), x => TICKET_ABC[x % TICKET_ABC.length]).join('');
  function readTicket(raw, eventId) {
    const s = String(raw || '').trim(), m = s.match(/^ASH1:([^:]+):([A-Za-z0-9]+)$/);
    if (m && m[1] !== String(eventId)) fail(400, 'This ticket is for a different event.');
    const code = (m ? m[2] : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 8) fail(400, 'That is not a valid ticket code.');
    return code;
  }

  const toSql = d => new Date(d).toISOString().slice(0, 19).replace('T', ' ');
  const str = (v, max = 2000) => (v == null ? null : String(v).trim().slice(0, max) || null);
  const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');

  async function hash(pw, salt) {
    salt = salt || hex(12);
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pw));
    return salt + ':' + Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }
  const verify = async (pw, stored) => (await hash(pw, stored.split(':')[0])) === stored;

  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const fail = (s, m) => { throw new HttpError(s, m); };

  function imageData(v, maxBytes) {
    if (v == null || v === '') return null;
    const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(v));
    if (!m) fail(400, 'Unsupported image format.');
    if (m[2].length * 0.75 > maxBytes) fail(400, 'Image is too large.');
    return String(v);
  }
  function safeLink(v) {
    const s = str(v, 500);
    if (!s) return null;
    let u; try { u = new URL(s); } catch { fail(400, 'Please enter a valid link.'); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') fail(400, 'Links must start with http:// or https://');
    return u.toString();
  }

  // ---------- storage ----------
  let db = null;
  function cleanTags(list) {
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
      const v = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (v && !out.some(y => y.toLowerCase() === v.toLowerCase())) out.push(v);
    }
    if (out.length > 8) fail(400, 'A person can have up to 8 roles.');
    return out;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch { fail(507, 'This device’s demo storage is full. Use a smaller image or reset the demo.'); }
  }
  async function load() {
    if (db) return db;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
    if (!db || !db.users) { db = await seed(); save(); }
    db.initiatives ||= [];
    return db;
  }
  const nextId = t => (db.seq[t] = (db.seq[t] || 0) + 1);

  async function seed() {
    db = { seq: {}, users: [], hubs: [], memberships: [], events: [], registrations: [], initiatives: [] };
    const pw = await hash('demo1234');
    const addUser = (name, email, country, role = 'user', ph = pw) => {
      const u = { id: nextId('users'), name, email, phone: '+000 0000 0000', country, city: null, bio: null, avatar: null, settings: null,
        password_hash: ph, role, created_at: sqlNow() };
      db.users.push(u); return u.id;
    };
    addUser('Super Admin', DEMO_ACCOUNTS.super[0], null, 'super_admin', await hash(DEMO_ACCOUNTS.super[1]));
    addUser('Hub Admin', DEMO_ACCOUNTS.admin[0], 'Qatar', 'admin');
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
    const links = ['https://meet.google.com/', 'https://zoom.us/', null];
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
          location: `${city} — venue shared after registration`, attend_link: links[e % 3], poster: null,
          starts_at: toSql(d), ends_at: toSql(d.getTime() + 2 * 36e5), capacity: e % 3 === 0 ? 30 : null, members_only: 0,
          created_by: coordId, created_at: sqlNow() });
        memberIds.slice(1, (e % memberIds.length) + 1).forEach(uid => db.registrations.push({ event_id: evId, user_id: uid, created_at: sqlNow() }));
      }
      // a couple of example initiatives, each running some of the hub's events
      [['Youth Policy Circle', 'Monthly policy dialogues where young people write and present their own proposals.', 'policy'],
        ['Reading Together', 'A book club that reads and discusses modern Arab thought, one book a month.', 'reads']].forEach(([iname, idesc, tag], k) => {
        if (hi > 1) return;
        const iid = nextId('initiatives');
        db.initiatives.push({ id: iid, hub_id: hubId, name: iname, description: idesc, instagram: `${instagram.replace(/^@/, '')}.${tag}`,
          links: k === 0 ? { youtube: 'https://youtube.com/' } : {}, logo: null, order: k + 1, created_by: coordId, created_at: sqlNow() });
        db.events.filter(ev => ev.hub_id === hubId).forEach((ev, n) => { if (n % 2 === k) ev.initiative_id = iid; });
      });
    });
    return db;
  }

  // ---------- helpers mirroring server.js ----------
  const user = id => db.users.find(u => u.id === id);
  const hubById = id => db.hubs.find(h => h.id === id);
  const me = () => { const id = Number(localStorage.getItem(SESSION)); return id ? user(id) || null : null; };
  const isAdmin = u => !!u && (u.role === 'admin' || u.role === 'super_admin');
  const isSuper = u => !!u && u.role === 'super_admin';
  const isPast = e => e.starts_at <= sqlNow();
  const leads = (u, h) => !!u && !!h && (h.coordinator_id === u.id || (h.co_ids || []).includes(u.id));
  const canManage = (u, hubId) => !!u && (isAdmin(u) || leads(u, hubById(hubId)));
  const leadsInit = (u, iid) => !!u && !!iid && !!db.initiatives.find(i => i.id === iid)?.lead_ids?.includes(u.id);
  const canManageEvent = (u, e) => canManage(u, e.hub_id) || leadsInit(u, e.initiative_id);
  function initLeads(ids) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))].filter(Boolean);
    if (list.length > 5) fail(400, 'An initiative can have up to 5 leads.');
    list.forEach(id => user(id) || fail(400, 'This person needs to create an account first.'));
    return list;
  }
  const regCount = evId => db.registrations.filter(r => r.event_id === evId).length;
  const card = u => u && { id: u.id, name: u.name, email: u.email, phone: u.phone, country: u.country, avatar_url: u.avatar || null };
  const eventRow = e => {
    const h = hubById(e.hub_id), { poster, ...rest } = e;
    const ini = e.initiative_id ? db.initiatives.find(i => i.id === e.initiative_id) : null;
    return { ...rest, poster_url: poster || null, hub_name: h.name, hub_name_ar: h.name_ar || null, country: h.country, city: h.city, registered_count: regCount(e.id),
      initiative_id: ini ? ini.id : null, initiative_name: ini ? ini.name : null };
  };
  // ---------- initiatives ----------
  const LINK_KEYS = ['website', 'youtube', 'tiktok', 'x', 'facebook', 'linkedin', 'whatsapp', 'telegram'];
  function initFields(b, cur = {}) {
    const name = str(b.name, 100);
    if (!name) fail(400, 'Initiative name is required.');
    const links = {};
    for (const k of LINK_KEYS) { let v = str(b.links?.[k], 500); if (!v) continue; if (!/^https?:\/\//i.test(v)) v = 'https://' + v; links[k] = safeLink(v); }
    return { name, description: str(b.description, 3000), instagram: str(b.instagram, 100), links,
      logo: b.logo === undefined ? cur.logo || null : imageData(b.logo, 200 * 1024) };
  }
  const initRow = i => {
    const evs = db.events.filter(e => e.initiative_id === i.id);
    const leadIds = (i.lead_ids || []).filter(id => user(id));
    return { id: i.id, hub_id: i.hub_id, name: i.name, description: i.description, instagram: i.instagram, links: i.links || {}, logo_url: i.logo || null,
      lead_ids: leadIds, leads: leadIds.map(id => { const x = user(id); return { id: x.id, name: x.name, email: x.email, avatar_url: x.avatar || null }; }),
      events_count: evs.length, upcoming: evs.filter(e => !isPast(e)).length, past_events: evs.filter(isPast).length, created_at: i.created_at };
  };
  const hubInits = hubId => db.initiatives.filter(i => i.hub_id === hubId).sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name)).map(initRow);
  function eventInitiative(b, hubId) {
    const id = b.initiative_id ? Number(b.initiative_id) : null;
    if (!id) return null;
    const i = db.initiatives.find(x => x.id === id);
    if (!i || i.hub_id !== hubId) fail(400, 'Pick an initiative from this hub.');
    return id;
  }
  function hubScores() {
    return db.hubs.map(h => {
      const evs = db.events.filter(e => e.hub_id === h.id), past = evs.filter(isPast);
      const pastIds = new Set(past.map(e => e.id));
      const attendees = db.registrations.filter(r => pastIds.has(r.event_id) && r.checked_in_at).length; // people checked in at the door
      return { id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city, events_count: evs.length, past_events: past.length, attendees,
        members_count: db.memberships.filter(m => m.hub_id === h.id && m.status === 'approved').length,
        score: past.length * POINTS_PER_EVENT + attendees * POINTS_PER_ATTENDEE };
    }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).map((h, i) => ({ ...h, rank: i + 1 }));
  }
  const needAuth = u => u || fail(401, 'Please sign in first.');
  const needAdmin = u => (isAdmin(u) ? u : fail(403, 'Admins only.'));
  const needSuper = u => (isSuper(u) ? u : fail(403, 'Super admins only.'));

  const SETTINGS_ALLOWED = { lang: ['en', 'ar', 'tr'], theme: ['light', 'dark', 'system'], cb: ['off', 'rg', 'by'] };
  function cleanSettings(s) {
    if (!s || typeof s !== 'object') return null;
    const out = {};
    for (const [k, vals] of Object.entries(SETTINGS_ALLOWED)) if (vals.includes(s[k])) out[k] = s[k];
    for (const k of ['sound', 'motion']) if (typeof s[k] === 'boolean') out[k] = s[k];
    return out;
  }
  function eventFields(b, existingPoster) {
    const title = str(b.title, 150), starts = str(b.starts_at, 40), ends = str(b.ends_at, 40);
    if (!title || !starts || isNaN(new Date(starts))) fail(400, 'Title and a valid start date/time are required.');
    if (ends && (isNaN(new Date(ends)) || new Date(ends) < new Date(starts))) fail(400, 'The end time must be after the start time.');
    return { title, description: str(b.description, 5000), category: str(b.category, 50), location: str(b.location, 200),
      attend_link: safeLink(b.attend_link), poster: b.poster === undefined ? existingPoster ?? null : imageData(b.poster, 1.5 * 1024 * 1024),
      starts_at: toSql(starts), ends_at: ends ? toSql(ends) : null,
      capacity: b.capacity ? Math.max(1, parseInt(b.capacity, 10) || 0) || null : null, members_only: b.members_only ? 1 : 0 };
  }
  function hubFields(b) {
    const name = str(b.name, 120), country = str(b.country, 80);
    if (!name || !country) fail(400, 'Hub name and country are required.');
    const coordinator_id = b.coordinator_id ? Number(b.coordinator_id) : null;
    if (coordinator_id && !user(coordinator_id)) fail(400, 'The selected coordinator does not exist.');
    const co_ids = [...new Set((Array.isArray(b.co_ids) ? b.co_ids : []).map(Number))].filter(x => x && x !== coordinator_id);
    if (co_ids.length > 10) fail(400, 'A hub can have up to 10 co-coordinators.');
    if (co_ids.some(x => !user(x))) fail(400, 'The selected coordinator does not exist.');
    return { name, name_ar: str(b.name_ar, 120), country, city: str(b.city, 80), description: str(b.description, 4000), instagram: str(b.instagram, 100), coordinator_id, co_ids };
  }
  const promote = uid => { const u = uid && user(uid); if (u && u.role === 'user') u.role = 'coordinator'; };
  const promoteTeam = f => [f.coordinator_id, ...f.co_ids].forEach(promote);
  function deleteUser(id) {
    db.users = db.users.filter(x => x.id !== id); db.memberships = db.memberships.filter(m => m.user_id !== id);
    db.registrations = db.registrations.filter(r => r.user_id !== id);
    db.hubs.forEach(h => { if (h.coordinator_id === id) h.coordinator_id = null; h.co_ids = (h.co_ids || []).filter(x => x !== id); });
  }

  // ---------- routes: [method, pattern, handler(query, body, params, me), public?] ----------
  const routes = [
    ['POST', /^\/auth\/signup$/, async (_, b) => {
      const name = str(b.name, 100), email = str(b.email, 200)?.toLowerCase(), password = String(b.password || '');
      if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Name and a valid email are required.');
      if (password.length < 8) fail(400, 'Password must be at least 8 characters.');
      if (!str(b.country, 80)) fail(400, 'Please choose your country.');
      if (db.users.some(u => u.email === email)) fail(409, 'An account with this email already exists.');
      const id = nextId('users');
      db.users.push({ id, name, email, phone: str(b.phone, 40), country: str(b.country, 80), city: null, bio: null, avatar: null,
        settings: cleanSettings(b.settings), password_hash: await hash(password), role: 'user', created_at: sqlNow() });
      localStorage.setItem(SESSION, id); return { ok: true };
    }, true],
    ['POST', /^\/auth\/login$/, async (_, b) => {
      const u = db.users.find(x => x.email === String(b.email || '').trim().toLowerCase());
      if (!u || !(await verify(String(b.password || ''), u.password_hash))) fail(401, 'Wrong email or password.');
      localStorage.setItem(SESSION, u.id); return { ok: true };
    }, true],
    ['POST', /^\/auth\/logout$/, () => { localStorage.removeItem(SESSION); return { ok: true }; }, true],
    ['GET', /^\/me$/, (q, b, p, u) => {
      if (!u) return { user: null };
      return {
        user: { id: u.id, name: u.name, email: u.email, phone: u.phone, country: u.country, city: u.city, bio: u.bio, role: u.role,
          settings: u.settings, created_at: u.created_at, avatar_url: u.avatar || null },
        memberships: db.memberships.filter(m => m.user_id === u.id).map(m => { const h = hubById(m.hub_id); return { status: m.status, tags: m.tags || [], id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city }; }),
        coordinating: db.hubs.filter(h => leads(u, h)).map(h => ({ tags: (h.lead_tags || {})[u.id] || [], id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city })),
        leading: db.initiatives.filter(i => (i.lead_ids || []).includes(u.id)).map(i => ({ id: i.id, name: i.name, logo_url: i.logo || null, hub_id: i.hub_id,
          hub_name: hubById(i.hub_id)?.name || '', hub_name_ar: hubById(i.hub_id)?.name_ar || null, country: hubById(i.hub_id)?.country || '' })),
        registrations: db.registrations.filter(r => r.user_id === u.id).map(r => eventRow(db.events.find(e => e.id === r.event_id)))
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      };
    }, true],
    ['PUT', /^\/me$/, (q, b, p, u) => {
      if (b.name !== undefined) { const n = str(b.name, 100); if (!n) fail(400, 'Name is required.'); u.name = n; }
      if (b.country !== undefined && !str(b.country, 80)) fail(400, 'Please choose your country.');
      for (const k of ['phone', 'country', 'city']) if (b[k] !== undefined) u[k] = str(b[k], 80);
      if (b.bio !== undefined) u.bio = str(b.bio, 600);
      if (b.avatar !== undefined) u.avatar = imageData(b.avatar, 300 * 1024);
      if (b.settings !== undefined) u.settings = cleanSettings(b.settings);
      return { ok: true };
    }],
    ['PUT', /^\/me\/password$/, async (q, b, p, u) => {
      if (!(await verify(String(b.current || ''), u.password_hash))) fail(400, 'Your current password is not correct.');
      if (String(b.next || '').length < 8) fail(400, 'Password must be at least 8 characters.');
      u.password_hash = await hash(String(b.next)); return { ok: true };
    }],
    ['DELETE', /^\/me$/, async (q, b, p, u) => {
      if (!(await verify(String(b.password || ''), u.password_hash))) fail(400, 'Your current password is not correct.');
      if (u.role === 'super_admin' && db.users.filter(x => x.role === 'super_admin').length <= 1)
        fail(400, 'You are the only super admin. Make someone else a super admin first.');
      deleteUser(u.id); localStorage.removeItem(SESSION); return { ok: true };
    }],
    ['GET', /^\/users\/search$/, (q, b, p, u) => {
      if (!isAdmin(u) && !db.hubs.some(h => leads(u, h))) fail(403, 'Not allowed.');
      const s = String(q.get('q') || '').trim().toLowerCase();
      if (s.length < 2) return [];
      return db.users.filter(x => x.name.toLowerCase().includes(s) || x.email.includes(s))
        .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8).map(x => ({ id: x.id, name: x.name, email: x.email }));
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
        .map(h => ({ id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city, description: h.description, instagram: h.instagram,
          coordinator_name: user(h.coordinator_id)?.name || null, score: scores[h.id].score, rank: scores[h.id].rank,
          events_count: scores[h.id].events_count, members_count: scores[h.id].members_count,
          upcoming: db.events.filter(e => e.hub_id === h.id && !isPast(e)).length, initiatives: db.initiatives.filter(i => i.hub_id === h.id).length }));
    }],
    ['GET', /^\/hubs\/(\d+)$/, (q, b, [id], u) => {
      const h = hubById(id) || fail(404, 'Hub not found.'), c = user(h.coordinator_id);
      const score = hubScores().find(s => s.id === id), manage = canManage(u, id);
      const lt = h.lead_tags || {}, mine = db.memberships.find(m => m.user_id === u.id && m.hub_id === id);
      const hubTags = [...new Set([...Object.values(lt).flat(), ...db.memberships.filter(m => m.hub_id === id).flatMap(m => m.tags || [])])];
      return { hub: { ...h }, coordinator: c ? { ...card(c), tags: lt[c.id] || [] } : null,
        coCoordinators: (h.co_ids || []).map(user).filter(Boolean).map(x => ({ ...card(x), tags: lt[x.id] || [] })), score, canManage: manage,
        myTags: lt[u.id] || mine?.tags || [], hubTags: manage ? hubTags : [],
        events: db.events.filter(e => e.hub_id === id).map(eventRow).sort((a, b) => b.starts_at.localeCompare(a.starts_at)), initiatives: hubInits(id),
        myMembership: db.memberships.find(m => m.user_id === u.id && m.hub_id === id)?.status || null,
        members: manage ? db.memberships.filter(m => m.hub_id === id).map(m => ({ ...card(user(m.user_id)), status: m.status, tags: m.tags || [], created_at: m.created_at }))
          .sort((a, b) => b.status.localeCompare(a.status) || a.name.localeCompare(b.name)) : undefined,
        membersCount: score?.members_count || 0 };
    }],
    ['GET', /^\/events$/, (q) => {
      const when = q.get('when') || 'upcoming';
      let list = db.events.map(eventRow);
      if (q.get('country')) list = list.filter(e => e.country === q.get('country'));
      if (q.get('hub')) list = list.filter(e => e.hub_id === Number(q.get('hub')));
      if (q.get('initiative')) list = list.filter(e => e.initiative_id === Number(q.get('initiative')));
      if (when !== 'all') list = list.filter(e => (when === 'past') === isPast(e));
      return list.sort((a, b) => (when === 'past' ? -1 : 1) * a.starts_at.localeCompare(b.starts_at)).slice(0, 200);
    }],
    ['GET', /^\/events\/(\d+)$/, (q, b, [id], u) => {
      const e = db.events.find(x => x.id === id) || fail(404, 'Event not found.'), manage = canManageEvent(u, e);
      const mine = db.registrations.find(r => r.event_id === id && r.user_id === u.id), registered = !!mine;
      if (mine && !mine.code) { mine.code = ticketCode(); save(); }
      const ticket = mine ? { code: mine.code, checked_in_at: mine.checked_in_at || null } : null;
      const ev = eventRow(e);
      if (!registered && !manage) { ev.has_attend_link = !!ev.attend_link; ev.attend_link = null; }
      const c = user(hubById(e.hub_id).coordinator_id);
      return { event: ev, registered, ticket, canManage: manage,
        attendees: manage ? db.registrations.filter(r => r.event_id === id).map(r => ({ ...card(user(r.user_id)), created_at: r.created_at, checked_in_at: r.checked_in_at || null })) : undefined,
        coordinator: c ? card(c) : null };
    }],
    ['GET', /^\/push\/config$/, () => ({ available: false })],
    ['GET', /^\/leaderboard$/, () => ({ rules: { perEvent: POINTS_PER_EVENT, perAttendee: POINTS_PER_ATTENDEE }, hubs: hubScores() })],
    ['POST', /^\/events\/(\d+)\/register$/, (q, b, [id], u) => {
      const e = db.events.find(x => x.id === id) || fail(404, 'Event not found.');
      if (isPast(e)) fail(400, 'This event has already happened.');
      if (e.members_only && !canManage(u, e.hub_id) && !db.memberships.some(m => m.user_id === u.id && m.hub_id === e.hub_id && m.status === 'approved'))
        fail(403, 'This event is for hub members only. Request to join the hub first.');
      if (e.capacity && regCount(id) >= e.capacity) fail(400, 'Sorry, this event is full.');
      if (!db.registrations.some(r => r.event_id === id && r.user_id === u.id)) db.registrations.push({ event_id: id, user_id: u.id, created_at: sqlNow(), code: ticketCode() });
      return { ok: true };
    }],
    ['DELETE', /^\/events\/(\d+)\/register$/, (q, b, [id], u) => {
      db.registrations = db.registrations.filter(r => !(r.event_id === id && r.user_id === u.id)); return { ok: true };
    }],
    ['POST', /^\/events\/(\d+)\/checkin$/, (q, b, [id], u) => {
      const e = db.events.find(x => x.id === id) || fail(404, 'Event not found.');
      if (!canManageEvent(u, e)) fail(403, 'Only the event’s organisers can check people in.');
      const regs = db.registrations.filter(r => r.event_id === id);
      const r = b.user_id ? regs.find(x => x.user_id === Number(b.user_id)) : (code => regs.find(x => x.code === code))(readTicket(b.code, id));
      if (!r) fail(404, 'No registration matches this ticket.');
      const attendee = { ...card(user(r.user_id)), checked_in_at: r.checked_in_at || null };
      if (r.checked_in_at) return { status: 'already', attendee };
      r.checked_in_at = attendee.checked_in_at = sqlNow(); r.checked_in_by = u.id;
      return { status: 'checked_in', attendee };
    }],
    ['DELETE', /^\/events\/(\d+)\/checkin\/(\d+)$/, (q, b, [id, uid], u) => {
      const e = db.events.find(x => x.id === id) || fail(404, 'Event not found.');
      if (!canManageEvent(u, e)) fail(403, 'Only the event’s organisers can check people in.');
      const r = db.registrations.find(x => x.event_id === id && x.user_id === uid);
      if (r) { r.checked_in_at = null; r.checked_in_by = null; }
      return { ok: true };
    }],
    ['POST', /^\/hubs\/(\d+)\/join$/, (q, b, [id], u) => {
      hubById(id) || fail(404, 'Hub not found.');
      if (!db.memberships.some(m => m.user_id === u.id && m.hub_id === id)) db.memberships.push({ user_id: u.id, hub_id: id, status: 'pending', created_at: sqlNow() });
      return { ok: true };
    }],
    ['DELETE', /^\/hubs\/(\d+)\/join$/, (q, b, [id], u) => {
      db.memberships = db.memberships.filter(m => !(m.user_id === u.id && m.hub_id === id)); return { ok: true };
    }],
    ['POST', /^\/hubs\/(\d+)\/events$/, (q, b, [hubId], u) => {
      hubById(hubId) || fail(404, 'Hub not found.');
      const iniId = eventInitiative(b, hubId);
      if (!canManage(u, hubId) && !leadsInit(u, iniId)) fail(403, 'Only this hub’s coordinator or an admin can add events.');
      const id = nextId('events'); db.events.push({ id, hub_id: hubId, ...eventFields(b), initiative_id: iniId, created_by: u.id, created_at: sqlNow() }); return { id };
    }],
    ['PUT', /^\/events\/(\d+)$/, (q, b, [id], u) => {
      const e = db.events.find(x => x.id === id) || fail(404, 'Event not found.');
      if (!canManageEvent(u, e)) fail(403, 'Not allowed.');
      const iniId = eventInitiative(b, e.hub_id);
      if (!canManage(u, e.hub_id) && !leadsInit(u, iniId)) fail(403, 'Pick an initiative you lead.');
      Object.assign(e, eventFields(b, e.poster), { initiative_id: iniId }); return { ok: true };
    }],
    ['GET', /^\/hubs\/(\d+)\/initiatives$/, (q, b, [id]) => hubInits(id)],
    ['GET', /^\/initiatives\/(\d+)$/, (q, b, [id], u) => {
      const i = db.initiatives.find(x => x.id === id) || fail(404, 'Initiative not found.'), h = hubById(i.hub_id);
      return { initiative: initRow(i), hub: { id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city }, canManage: canManage(u, i.hub_id), isLead: leadsInit(u, id),
        events: db.events.filter(e => e.initiative_id === id).map(eventRow).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
        siblings: hubInits(i.hub_id).filter(x => x.id !== id) };
    }],
    ['POST', /^\/hubs\/(\d+)\/initiatives$/, (q, b, [hubId], u) => {
      hubById(hubId) || fail(404, 'Hub not found.');
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      const mine = db.initiatives.filter(i => i.hub_id === hubId);
      if (mine.length >= 30) fail(400, 'A hub can have up to 30 initiatives.');
      const id = nextId('initiatives');
      db.initiatives.push({ id, hub_id: hubId, ...initFields(b), lead_ids: initLeads(b.lead_ids), order: Math.max(0, ...mine.map(i => i.order || 0)) + 1, created_by: u.id, created_at: sqlNow() });
      return { id };
    }],
    ['PUT', /^\/initiatives\/(\d+)$/, (q, b, [id], u) => {
      const i = db.initiatives.find(x => x.id === id) || fail(404, 'Initiative not found.');
      const manager = canManage(u, i.hub_id);
      if (!manager && !leadsInit(u, id)) fail(403, 'Not allowed.');
      Object.assign(i, initFields(b, i));
      if (manager && b.lead_ids !== undefined) i.lead_ids = initLeads(b.lead_ids);
      return { ok: true };
    }],
    ['DELETE', /^\/initiatives\/(\d+)$/, (q, b, [id], u) => {
      const i = db.initiatives.find(x => x.id === id) || fail(404, 'Initiative not found.');
      if (!canManage(u, i.hub_id)) fail(403, 'Not allowed.');
      db.events.forEach(e => { if (e.initiative_id === id) e.initiative_id = null; });
      db.initiatives = db.initiatives.filter(x => x.id !== id); return { ok: true };
    }],
    ['DELETE', /^\/events\/(\d+)$/, (q, b, [id], u) => {
      const e = db.events.find(x => x.id === id) || fail(404, 'Event not found.');
      if (!canManageEvent(u, e)) fail(403, 'Not allowed.');
      db.events = db.events.filter(x => x.id !== id); db.registrations = db.registrations.filter(r => r.event_id !== id); return { ok: true };
    }],
    ['POST', /^\/hubs\/(\d+)\/members$/, (q, b, [hubId], u) => {
      hubById(hubId) || fail(404, 'Hub not found.');
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      const t = user(Number(b.user_id)) || fail(404, 'This person needs to create an account first.');
      const m = db.memberships.find(x => x.user_id === t.id && x.hub_id === hubId);
      if (m) m.status = 'approved'; else db.memberships.push({ user_id: t.id, hub_id: hubId, status: 'approved', created_at: sqlNow() });
      return { ok: true };
    }],
    ['PUT', /^\/hubs\/(\d+)\/members\/(\d+)\/tags$/, (q, b, [hubId, uid], u) => {
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      const m = db.memberships.find(x => x.hub_id === hubId && x.user_id === uid) || fail(404, 'Not a member of this hub.');
      m.tags = cleanTags(b.tags); return { ok: true, tags: m.tags };
    }],
    ['PUT', /^\/hubs\/(\d+)\/leads\/(\d+)\/tags$/, (q, b, [hubId, uid], u) => {
      const h = hubById(hubId) || fail(404, 'Hub not found.');
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      if (h.coordinator_id !== uid && !(h.co_ids || []).includes(uid)) fail(400, 'Not a coordinator of this hub.');
      h.lead_tags = { ...(h.lead_tags || {}), [uid]: cleanTags(b.tags) }; return { ok: true, tags: h.lead_tags[uid] };
    }],
    ['PUT', /^\/hubs\/(\d+)\/members\/(\d+)$/, (q, b, [hubId, uid], u) => {
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      if (b.status === 'approved') { const m = db.memberships.find(x => x.hub_id === hubId && x.user_id === uid); if (m) m.status = 'approved'; }
      else db.memberships = db.memberships.filter(x => !(x.hub_id === hubId && x.user_id === uid));
      return { ok: true };
    }],
    ['GET', /^\/requests\/pending$/, (q, b, p, u) => {
      const by = new Map();
      for (const m of db.memberships) if (m.status === 'pending' && canManage(u, m.hub_id)) by.set(m.hub_id, (by.get(m.hub_id) || 0) + 1);
      return [...by].map(([id, n]) => { const h = hubById(id); return { hub_id: id, hub_name: h.name, hub_name_ar: h.name_ar || null, country: h.country, n }; })
        .sort((a, b) => b.n - a.n || a.hub_name.localeCompare(b.hub_name));
    }],
    ['GET', /^\/admin\/overview$/, (q, b, p, u) => {
      needAdmin(u);
      const scores = Object.fromEntries(hubScores().map(s => [s.id, s]));
      return {
        hubs: [...db.hubs].sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))
          .map(h => ({ ...h, coordinator_name: user(h.coordinator_id)?.name || null, coordinator_email: user(h.coordinator_id)?.email || null,
            co: (h.co_ids || []).map(user).filter(Boolean).map(card), ...scores[h.id] })),
        pending: db.memberships.filter(m => m.status === 'pending').map(m => ({ user_id: m.user_id, name: user(m.user_id).name, email: user(m.user_id).email,
          hub_id: m.hub_id, hub_name: hubById(m.hub_id).name, hub_name_ar: hubById(m.hub_id).name_ar || null, created_at: m.created_at })),
        totals: { users: db.users.length, admins: db.users.filter(isAdmin).length, members: db.memberships.filter(m => m.status === 'approved').length,
          registrations: db.registrations.length, events: db.events.length, upcoming: db.events.filter(e => !isPast(e)).length },
      };
    }],
    ['GET', /^\/admin\/users$/, (q, b, p, u) => {
      needSuper(u);
      return [...db.users].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).map(x => ({ ...card(x), role: x.role, created_at: x.created_at,
        hubs: db.memberships.filter(m => m.user_id === x.id).map(m => hubById(m.hub_id).name + (m.status === 'pending' ? ' (pending)' : '')).join(', ') || null,
        registrations: db.registrations.filter(r => r.user_id === x.id).length }));
    }],
    ['POST', /^\/admin\/hubs$/, (q, b, p, u) => {
      needAdmin(u); const f = hubFields(b), id = nextId('hubs');
      db.hubs.push({ id, ...f, created_by: u.id, created_at: sqlNow() }); promoteTeam(f); return { id };
    }],
    ['PUT', /^\/admin\/hubs\/(\d+)$/, (q, b, [id], u) => {
      needAdmin(u); const f = hubFields(b), h = hubById(id) || fail(404, 'Hub not found.');
      Object.assign(h, f); promoteTeam(f); return { ok: true };
    }],
    ['PUT', /^\/hubs\/(\d+)$/, (q, b, [id], u) => {
      const h = hubById(id) || fail(404, 'Hub not found.');
      if (!canManage(u, id)) fail(403, 'Not allowed.');
      Object.assign(h, { city: str(b.city, 80), description: str(b.description, 4000), instagram: str(b.instagram, 100) }); return { ok: true };
    }],
    ['DELETE', /^\/admin\/hubs\/(\d+)$/, (q, b, [id], u) => {
      needAdmin(u);
      const evIds = new Set(db.events.filter(e => e.hub_id === id).map(e => e.id));
      db.hubs = db.hubs.filter(h => h.id !== id); db.events = db.events.filter(e => e.hub_id !== id);
      db.registrations = db.registrations.filter(r => !evIds.has(r.event_id)); db.memberships = db.memberships.filter(m => m.hub_id !== id);
      db.initiatives = db.initiatives.filter(i => i.hub_id !== id);
      return { ok: true };
    }],
    ['PUT', /^\/admin\/users\/(\d+)$/, (q, b, [id], u) => {
      needSuper(u);
      if (!ROLES.includes(b.role)) fail(400, 'Invalid role.');
      if (id === u.id) fail(400, 'You cannot change your own role.');
      const t = user(id) || fail(404, 'Account not found.'); t.role = b.role; return { ok: true };
    }],
    ['DELETE', /^\/admin\/users\/(\d+)$/, (q, b, [id], u) => {
      needSuper(u); if (id === u.id) fail(400, 'You cannot delete yourself.');
      if (user(id)?.role === 'super_admin') fail(400, 'Remove super admin rights before deleting this account.');
      deleteUser(id); return { ok: true };
    }],
  ];

  async function request(path, { method = 'GET', body } = {}) {
    await load();
    const [p, qs] = path.split('?');
    const query = new URLSearchParams(qs || '');
    for (const [m, re, fn, isPublic] of routes) {
      const match = m === method && p.match(re);
      if (!match) continue;
      const u = me();
      if (!isPublic && !u) throw new Error('Please sign in first.');
      const snapshot = method !== 'GET' ? JSON.stringify(db) : null;
      try {
        const data = await fn(query, body || {}, match.slice(1).map(Number), u);
        if (method !== 'GET') save();
        return JSON.parse(JSON.stringify(data ?? {}));
      } catch (err) {
        if (snapshot) db = JSON.parse(snapshot); // roll back partial changes
        if (err instanceof HttpError) throw new Error(err.message);
        throw err;
      }
    }
    throw new Error('Not found');
  }

  function reset() { localStorage.removeItem(KEY); localStorage.removeItem(SESSION); db = null; }

  window.LocalAPI = { request, reset, DEMO_ACCOUNTS };
})();
