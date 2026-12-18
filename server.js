const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { db, hashPassword, verifyPassword } = require('./db');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET || 'dev-secret-' + require('os').hostname();
const IS_PROD = process.env.NODE_ENV === 'production';
if (IS_PROD && !process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET must be set in production.');
  process.exit(1);
}

// Leaderboard rules
const POINTS_PER_EVENT = 10;      // every event a hub has held (future events count once they happen)
const POINTS_PER_ATTENDEE = 1;    // every registration to a past event

const ROLES = ['super_admin', 'admin', 'coordinator', 'user'];
const MAX_POSTER_BYTES = 1.5 * 1024 * 1024;
const MAX_AVATAR_BYTES = 300 * 1024;

const app = express();
app.disable('x-powered-by');
if (IS_PROD) app.set('trust proxy', 1);
app.use(express.json({ limit: '3mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: blob:", "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' https://fonts.gstatic.com",
    "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
  ].join('; '));
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { maxAge: IS_PROD ? '1h' : 0 }));

// ---------- helpers ----------
const one = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const str = (v, max = 2000) => (v == null ? null : String(v).trim().slice(0, max) || null);
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const toSql = d => new Date(d).toISOString().slice(0, 19).replace('T', ' ');

class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new ApiError(status, message); };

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
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') fail(400, 'Links must start with http:// or https://');
    return u.toString();
  } catch (e) { if (e instanceof ApiError) throw e; fail(400, 'Please enter a valid link.'); }
}
function sendDataUrl(res, dataUrl) {
  const m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(dataUrl || '');
  if (!m) return res.status(404).end();
  res.setHeader('Content-Type', m[1]);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.end(Buffer.from(m[2], 'base64'));
}

// ---------- sessions (signed cookie) ----------
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function unsign(token) {
  if (!token) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expect = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (mac.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  try { const data = JSON.parse(Buffer.from(body, 'base64url').toString()); return data.exp > Date.now() ? data : null; } catch { return null; }
}
function getCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}
const COOKIE_FLAGS = `HttpOnly; Path=/; SameSite=Lax${IS_PROD ? '; Secure' : ''}`;
function setSession(res, userId) {
  const token = sign({ uid: userId, exp: Date.now() + 1000 * 60 * 60 * 24 * 30 });
  res.setHeader('Set-Cookie', `sid=${token}; ${COOKIE_FLAGS}; Max-Age=${60 * 60 * 24 * 30}`);
}

app.use((req, _res, next) => {
  const s = unsign(getCookie(req, 'sid'));
  req.user = s ? one('SELECT id,name,email,role FROM users WHERE id=?', s.uid) || null : null;
  next();
});
// Basic CSRF defence: state-changing API calls must be JSON (cannot be sent cross-site by a plain form).
app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method) && !req.is('application/json')) return res.status(415).json({ error: 'Expected JSON.' });
  next();
});

const isAdmin = u => !!u && (u.role === 'admin' || u.role === 'super_admin');
const isSuper = u => !!u && u.role === 'super_admin';
const requireAuth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please sign in first.' }));
const requireAdmin = (req, res, next) => (isAdmin(req.user) ? next() : res.status(403).json({ error: 'Admins only.' }));
const requireSuper = (req, res, next) => (isSuper(req.user) ? next() : res.status(403).json({ error: 'Super admins only.' }));
const canManageHub = (user, hubId) => {
  if (!user) return false;
  if (isAdmin(user)) return true;
  const h = one('SELECT coordinator_id FROM hubs WHERE id=?', hubId);
  if (!h) return false;
  return h.coordinator_id === user.id || !!one('SELECT 1 AS x FROM hub_co WHERE hub_id=? AND user_id=?', hubId, user.id);
};
// Role tags (e.g. "Social media"): stored as JSON arrays; up to 8 per person per hub.
const parseTags = v => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
const parseMap = v => { try { const x = JSON.parse(v || '{}'); return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; } catch { return {}; } };
function cleanTags(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const v = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (v && !out.some(y => y.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  if (out.length > 8) fail(400, 'A person can have up to 8 roles.');
  return out;
}
const LEADS_SQL = '(h.coordinator_id=? OR EXISTS (SELECT 1 FROM hub_co c WHERE c.hub_id=h.id AND c.user_id=?))';
const coCoordinators = hubId => all(`SELECT u.id,u.name,u.email,u.phone, ${AVATAR_URL} AS avatar_url FROM hub_co c
  JOIN users u ON u.id=c.user_id WHERE c.hub_id=? ORDER BY u.name`, hubId);

const AVATAR_URL = `CASE WHEN u.avatar IS NOT NULL THEN 'api/users/' || u.id || '/avatar?v=' || strftime('%s', u.updated_at) END`;
const POSTER_URL = `CASE WHEN e.poster IS NOT NULL THEN 'api/events/' || e.id || '/poster?v=' || strftime('%s', e.updated_at) END`;
const EVENT_SELECT = `
  SELECT e.id, e.hub_id, e.title, e.description, e.category, e.location, e.attend_link, e.starts_at, e.ends_at,
    e.capacity, e.members_only, e.created_at, ${POSTER_URL} AS poster_url,
    h.name AS hub_name, h.name_ar AS hub_name_ar, h.country, h.city, e.initiative_id, i.name AS initiative_name,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id=e.id) AS registered_count
  FROM events e JOIN hubs h ON h.id=e.hub_id LEFT JOIN initiatives i ON i.id=e.initiative_id`;

// ---------- initiatives ----------
const LINK_KEYS = ['website', 'youtube', 'tiktok', 'x', 'facebook', 'linkedin', 'whatsapp', 'telegram'];
function initFields(b, cur = {}) {
  const name = str(b.name, 100);
  if (!name) fail(400, 'Initiative name is required.');
  const links = {};
  for (const k of LINK_KEYS) { let v = str(b.links?.[k], 500); if (!v) continue; if (!/^https?:\/\//i.test(v)) v = 'https://' + v; links[k] = safeLink(v); }
  return { name, description: str(b.description, 3000), instagram: str(b.instagram, 100), links: JSON.stringify(links),
    logo: b.logo === undefined ? cur.logo || null : imageData(b.logo, 200 * 1024) };
}
const leadsInit = (user, iid) => !!user && !!iid && !!one('SELECT 1 x FROM initiative_leads WHERE initiative_id=? AND user_id=?', iid, user.id);
const canManageEvent = (user, ev) => canManageHub(user, ev.hub_id) || leadsInit(user, ev.initiative_id);
function saveLeads(iid, ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))].filter(Boolean);
  if (list.length > 5) fail(400, 'An initiative can have up to 5 leads.');
  list.forEach(id => one('SELECT id FROM users WHERE id=?', id) || fail(400, 'This person needs to create an account first.'));
  run('DELETE FROM initiative_leads WHERE initiative_id=?', iid);
  list.forEach(id => run('INSERT INTO initiative_leads (initiative_id,user_id) VALUES (?,?)', iid, id));
}
const initRow = i => {
  const leads = all(`SELECT u.id,u.name,u.email, ${AVATAR_URL} AS avatar_url FROM initiative_leads l JOIN users u ON u.id=l.user_id WHERE l.initiative_id=? ORDER BY u.name`, i.id);
  const c = one(`SELECT COUNT(*) n, SUM(starts_at > datetime('now')) up FROM events WHERE initiative_id=?`, i.id);
  return { id: i.id, hub_id: i.hub_id, name: i.name, description: i.description, instagram: i.instagram, links: parseMap(i.links), logo_url: i.logo || null,
    lead_ids: leads.map(x => x.id), leads,
    events_count: c.n, upcoming: c.up || 0, past_events: c.n - (c.up || 0), created_at: i.created_at };
};
const hubInits = hubId => all('SELECT * FROM initiatives WHERE hub_id=? ORDER BY sort_order, name', hubId).map(initRow);
function eventInitiative(b, hubId) {
  const id = b.initiative_id ? Number(b.initiative_id) : null;
  if (!id) return null;
  if (!one('SELECT 1 x FROM initiatives WHERE id=? AND hub_id=?', id, hubId)) fail(400, 'Pick an initiative from this hub.');
  return id;
}

function hubScores() {
  return all(`
    SELECT h.id, h.name, h.name_ar, h.country, h.city,
      (SELECT COUNT(*) FROM events e WHERE e.hub_id=h.id) AS events_count,
      (SELECT COUNT(*) FROM events e WHERE e.hub_id=h.id AND e.starts_at <= datetime('now')) AS past_events,
      (SELECT COUNT(*) FROM registrations r JOIN events e ON e.id=r.event_id
         WHERE e.hub_id=h.id AND e.starts_at <= datetime('now') AND r.checked_in_at IS NOT NULL) AS attendees,
      (SELECT COUNT(*) FROM memberships m WHERE m.hub_id=h.id AND m.status='approved') AS members_count
    FROM hubs h`)
    .map(r => ({ ...r, score: r.past_events * POINTS_PER_EVENT + r.attendees * POINTS_PER_ATTENDEE }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map((h, i) => ({ ...h, rank: i + 1 }));
}

const SETTINGS_ALLOWED = { lang: ['en', 'ar', 'tr'], theme: ['light', 'dark', 'system'], cb: ['off', 'rg', 'by'] };
function cleanSettings(s) {
  if (!s || typeof s !== 'object') return null;
  const out = {};
  for (const [k, vals] of Object.entries(SETTINGS_ALLOWED)) if (vals.includes(s[k])) out[k] = s[k];
  for (const k of ['sound', 'motion']) if (typeof s[k] === 'boolean') out[k] = s[k];
  return JSON.stringify(out);
}

// Simple in-memory rate limit for sign-in / sign-up attempts.
const attempts = new Map();
function rateLimit(key, max = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now(), list = (attempts.get(key) || []).filter(t => now - t < windowMs);
  if (list.length >= max) fail(429, 'Too many attempts. Please wait a few minutes and try again.');
  list.push(now); attempts.set(key, list);
}

// ---------- auth ----------
app.post('/api/auth/signup', (req, res) => {
  rateLimit('signup:' + req.ip, 20);
  const name = str(req.body.name, 100), email = str(req.body.email, 200)?.toLowerCase();
  const password = String(req.body.password || '');
  if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Name and a valid email are required.');
  if (password.length < 8) fail(400, 'Password must be at least 8 characters.');
  if (!str(req.body.country, 80)) fail(400, 'Please choose your country.');
  if (one('SELECT id FROM users WHERE email=?', email)) fail(409, 'An account with this email already exists.');
  const r = run('INSERT INTO users (name,email,phone,country,password_hash,settings) VALUES (?,?,?,?,?,?)',
    name, email, str(req.body.phone, 40), str(req.body.country, 80), hashPassword(password), cleanSettings(req.body.settings));
  setSession(res, Number(r.lastInsertRowid));
  res.json({ ok: true });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  rateLimit('login:' + req.ip + ':' + email);
  const u = one('SELECT * FROM users WHERE email=?', email);
  if (!u || !verifyPassword(String(req.body.password || ''), u.password_hash)) fail(401, 'Wrong email or password.');
  attempts.delete('login:' + req.ip + ':' + email);
  setSession(res, u.id);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (_req, res) => {
  res.setHeader('Set-Cookie', `sid=; ${COOKIE_FLAGS}; Max-Age=0`);
  res.json({ ok: true });
});

// ---------- my account ----------
app.get('/api/me', (req, res) => {
  if (!req.user) return res.json({ user: null });
  const u = one(`SELECT u.id,u.name,u.email,u.phone,u.country,u.city,u.bio,u.role,u.settings,u.created_at, ${AVATAR_URL} AS avatar_url
    FROM users u WHERE u.id=?`, req.user.id);
  u.settings = u.settings ? JSON.parse(u.settings) : null;
  res.json({
    user: u,
    memberships: all(`SELECT m.status, m.tags, h.id, h.name, h.name_ar, h.country, h.city FROM memberships m JOIN hubs h ON h.id=m.hub_id WHERE m.user_id=? ORDER BY h.name`, u.id)
      .map(m => ({ ...m, tags: parseTags(m.tags) })),
    coordinating: all(`SELECT h.id,h.name,h.name_ar,h.country,h.city,h.lead_tags FROM hubs h WHERE ${LEADS_SQL} ORDER BY h.name`, u.id, u.id)
      .map(({ lead_tags, ...h }) => ({ ...h, tags: parseMap(lead_tags)[u.id] || [] })),
    leading: all(`SELECT i.id,i.name,i.logo AS logo_url,i.hub_id,h.name AS hub_name,h.name_ar AS hub_name_ar,h.country FROM initiative_leads l JOIN initiatives i ON i.id=l.initiative_id
      JOIN hubs h ON h.id=i.hub_id WHERE l.user_id=? ORDER BY i.name`, u.id),
    registrations: all(`${EVENT_SELECT} JOIN registrations r ON r.event_id=e.id WHERE r.user_id=? ORDER BY e.starts_at`, u.id),
  });
});

app.put('/api/me', requireAuth, (req, res) => {
  const b = req.body, cur = one('SELECT * FROM users WHERE id=?', req.user.id);
  const name = b.name !== undefined ? str(b.name, 100) : cur.name;
  if (!name) fail(400, 'Name is required.');
  if (b.country !== undefined && !str(b.country, 80)) fail(400, 'Please choose your country.');
  const avatar = b.avatar === undefined ? cur.avatar : imageData(b.avatar, MAX_AVATAR_BYTES);
  const settings = b.settings !== undefined ? cleanSettings(b.settings) : cur.settings;
  const pick = k => (b[k] !== undefined ? str(b[k], k === 'bio' ? 600 : 80) : cur[k]);
  run(`UPDATE users SET name=?,phone=?,country=?,city=?,bio=?,avatar=?,settings=?,updated_at=? WHERE id=?`,
    name, pick('phone'), pick('country'), pick('city'), pick('bio'), avatar, settings, nowSql(), req.user.id);
  res.json({ ok: true });
});

app.put('/api/me/password', requireAuth, (req, res) => {
  const u = one('SELECT password_hash FROM users WHERE id=?', req.user.id);
  if (!verifyPassword(String(req.body.current || ''), u.password_hash)) fail(400, 'Your current password is not correct.');
  const next = String(req.body.next || '');
  if (next.length < 8) fail(400, 'Password must be at least 8 characters.');
  run('UPDATE users SET password_hash=? WHERE id=?', hashPassword(next), req.user.id);
  res.json({ ok: true });
});

app.delete('/api/me', requireAuth, (req, res) => {
  const u = one('SELECT password_hash, role FROM users WHERE id=?', req.user.id);
  if (!verifyPassword(String(req.body.password || ''), u.password_hash)) fail(400, 'Your current password is not correct.');
  if (u.role === 'super_admin' && one("SELECT COUNT(*) c FROM users WHERE role='super_admin'").c <= 1)
    fail(400, 'You are the only super admin. Make someone else a super admin first.');
  run('DELETE FROM users WHERE id=?', req.user.id);
  res.setHeader('Set-Cookie', `sid=; ${COOKIE_FLAGS}; Max-Age=0`);
  res.json({ ok: true });
});

app.get('/api/users/:id/avatar', requireAuth, (req, res) => {
  sendDataUrl(res, one('SELECT avatar FROM users WHERE id=?', Number(req.params.id))?.avatar);
});

// Find registered people to add to a hub (admins and coordinators only).
// Search results show only name and email: phone numbers stay private to admins.
app.get('/api/users/search', requireAuth, (req, res) => {
  if (!isAdmin(req.user) && !one(`SELECT h.id FROM hubs h WHERE ${LEADS_SQL}`, req.user.id, req.user.id)) fail(403, 'Not allowed.');
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  const like = '%' + q.replace(/[\\%_]/g, m => '\\' + m) + '%';
  res.json(all(`SELECT u.id,u.name,u.email FROM users u
    WHERE u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' ORDER BY u.name LIMIT 8`, like, like));
});

// ---------- browsing (signed-in users) ----------
app.use('/api', (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please sign in first.' })));

app.get('/api/stats', (_req, res) => {
  res.json({
    hubs: one('SELECT COUNT(*) c FROM hubs').c,
    countries: one('SELECT COUNT(DISTINCT country) c FROM hubs').c,
    upcoming: one("SELECT COUNT(*) c FROM events WHERE starts_at > datetime('now')").c,
    events: one('SELECT COUNT(*) c FROM events').c,
  });
});

app.get('/api/countries', (_req, res) => {
  res.json(all(`SELECT h.country, COUNT(DISTINCT h.id) AS hubs,
      (SELECT COUNT(*) FROM events e JOIN hubs h2 ON h2.id=e.hub_id WHERE h2.country=h.country AND e.starts_at > datetime('now')) AS upcoming
    FROM hubs h GROUP BY h.country ORDER BY h.country`));
});

app.get('/api/hubs', (req, res) => {
  const scores = Object.fromEntries(hubScores().map(s => [s.id, s]));
  let rows = all(`SELECT h.id,h.name,h.name_ar,h.country,h.city,h.description,h.instagram, u.name AS coordinator_name,
      (SELECT COUNT(*) FROM events e WHERE e.hub_id=h.id AND e.starts_at > datetime('now')) AS upcoming,
      (SELECT COUNT(*) FROM initiatives i WHERE i.hub_id=h.id) AS initiatives
    FROM hubs h LEFT JOIN users u ON u.id=h.coordinator_id ORDER BY h.country,h.name`);
  if (req.query.country) rows = rows.filter(r => r.country === req.query.country);
  res.json(rows.map(r => ({ ...r, score: scores[r.id].score, rank: scores[r.id].rank,
    events_count: scores[r.id].events_count, members_count: scores[r.id].members_count })));
});

app.get('/api/hubs/:id', (req, res) => {
  const id = Number(req.params.id);
  const hub = one('SELECT id,name,name_ar,country,city,description,instagram,coordinator_id,lead_tags,created_at FROM hubs WHERE id=?', id);
  if (!hub) fail(404, 'Hub not found.');
  const leadTags = parseMap(hub.lead_tags); delete hub.lead_tags;
  const coordinator = hub.coordinator_id
    ? one(`SELECT u.id,u.name,u.email,u.phone, ${AVATAR_URL} AS avatar_url FROM users u WHERE u.id=?`, hub.coordinator_id) : null;
  const score = hubScores().find(s => s.id === id);
  const canManage = canManageHub(req.user, id);
  const myMembership = one('SELECT status FROM memberships WHERE user_id=? AND hub_id=?', req.user.id, id)?.status || null;
  // Member lists are private: only admins and this hub's coordinator can see them.
  const members = canManage
    ? all(`SELECT u.id,u.name,u.email,u.phone,u.country,m.status,m.tags,m.created_at, ${AVATAR_URL} AS avatar_url FROM memberships m
        JOIN users u ON u.id=m.user_id WHERE m.hub_id=? ORDER BY m.status DESC, u.name`, id).map(m => ({ ...m, tags: parseTags(m.tags) }))
    : undefined;
  if (coordinator) coordinator.tags = leadTags[coordinator.id] || [];
  const co = coCoordinators(id).map(c => ({ ...c, tags: leadTags[c.id] || [] }));
  const myTags = leadTags[req.user.id] || parseTags(one('SELECT tags FROM memberships WHERE user_id=? AND hub_id=?', req.user.id, id)?.tags);
  const hubTags = canManage ? [...new Set([...Object.values(leadTags).flat(), ...members.flatMap(m => m.tags)])] : [];
  res.json({ hub, coordinator, coCoordinators: co, myTags, hubTags, score, canManage, myMembership, members, membersCount: score?.members_count || 0,
    events: all(`${EVENT_SELECT} WHERE e.hub_id=? ORDER BY e.starts_at DESC`, id), initiatives: hubInits(id) });
});

app.get('/api/events', (req, res) => {
  const where = [], p = [];
  if (req.query.country) { where.push('h.country=?'); p.push(req.query.country); }
  if (req.query.hub) { where.push('h.id=?'); p.push(Number(req.query.hub)); }
  if (req.query.initiative) { where.push('e.initiative_id=?'); p.push(Number(req.query.initiative)); }
  if (req.query.when !== 'all') where.push(req.query.when === 'past' ? "e.starts_at <= datetime('now')" : "e.starts_at > datetime('now')");
  const order = req.query.when === 'past' ? 'DESC' : 'ASC';
  res.json(all(`${EVENT_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.starts_at ${order} LIMIT 200`, ...p));
});

app.get('/api/events/:id', (req, res) => {
  const ev = one(`${EVENT_SELECT} WHERE e.id=?`, Number(req.params.id));
  if (!ev) fail(404, 'Event not found.');
  const mine = one('SELECT code, checked_in_at FROM registrations WHERE event_id=? AND user_id=?', ev.id, req.user.id), registered = !!mine;
  if (mine && !mine.code) { mine.code = ticketCode(); run('UPDATE registrations SET code=? WHERE event_id=? AND user_id=?', mine.code, ev.id, req.user.id); }
  const ticket = mine ? { code: mine.code, checked_in_at: mine.checked_in_at || null } : null;
  const canManage = canManageEvent(req.user, ev);
  // The attend link is shared with people once they register (and with the hub's managers).
  if (!registered && !canManage) { ev.has_attend_link = !!ev.attend_link; ev.attend_link = null; }
  const attendees = canManage ? all(`SELECT u.id,u.name,u.email,u.phone,r.created_at,r.checked_in_at, ${AVATAR_URL} AS avatar_url FROM registrations r
     JOIN users u ON u.id=r.user_id WHERE r.event_id=? ORDER BY r.created_at`, ev.id) : undefined;
  const coordinator = one(`SELECT u.name,u.email, ${AVATAR_URL} AS avatar_url FROM hubs h JOIN users u ON u.id=h.coordinator_id WHERE h.id=?`, ev.hub_id) || null;
  res.json({ event: ev, registered, ticket, canManage, attendees, coordinator });
});

app.get('/api/events/:id/poster', (req, res) => {
  sendDataUrl(res, one('SELECT poster FROM events WHERE id=?', Number(req.params.id))?.poster);
});

// Push notifications are sent by the Firebase version (see .github/workflows/notify.yml).
app.get('/api/push/config', (_req, res) => res.json({ available: false }));
app.get('/api/leaderboard', (_req, res) => res.json({
  rules: { perEvent: POINTS_PER_EVENT, perAttendee: POINTS_PER_ATTENDEE }, hubs: hubScores(),
}));

// ---------- member actions ----------
app.post('/api/events/:id/register', (req, res) => {
  const ev = one(`${EVENT_SELECT} WHERE e.id=?`, Number(req.params.id));
  if (!ev) fail(404, 'Event not found.');
  if (new Date(ev.starts_at.replace(' ', 'T') + 'Z') < new Date()) fail(400, 'This event has already happened.');
  if (ev.members_only && !canManageHub(req.user, ev.hub_id) &&
      !one("SELECT 1 x FROM memberships WHERE user_id=? AND hub_id=? AND status='approved'", req.user.id, ev.hub_id))
    fail(403, 'This event is for hub members only. Request to join the hub first.');
  if (ev.capacity && ev.registered_count >= ev.capacity) fail(400, 'Sorry, this event is full.');
  run('INSERT OR IGNORE INTO registrations (event_id,user_id,code) VALUES (?,?,?)', ev.id, req.user.id, ticketCode());
  res.json({ ok: true });
});
// ---------- check-in (the event's hub managers and initiative leads) ----------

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
const CHECKIN_SELECT = `SELECT u.id,u.name,u.email,u.phone, ${AVATAR_URL} AS avatar_url, r.checked_in_at FROM registrations r JOIN users u ON u.id=r.user_id`;
function checkinEvent(req) {
  const ev = one(`${EVENT_SELECT} WHERE e.id=?`, Number(req.params.id));
  if (!ev) fail(404, 'Event not found.');
  if (!canManageEvent(req.user, ev)) fail(403, 'Only the event’s organisers can check people in.');
  return ev;
}
app.post('/api/events/:id/checkin', (req, res) => {
  const ev = checkinEvent(req), b = req.body || {};
  const attendee = b.user_id ? one(`${CHECKIN_SELECT} WHERE r.event_id=? AND r.user_id=?`, ev.id, Number(b.user_id))
    : one(`${CHECKIN_SELECT} WHERE r.event_id=? AND r.code=?`, ev.id, readTicket(b.code, ev.id));
  if (!attendee) fail(404, 'No registration matches this ticket.');
  if (attendee.checked_in_at) return res.json({ status: 'already', attendee });
  attendee.checked_in_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
  run('UPDATE registrations SET checked_in_at=?, checked_in_by=? WHERE event_id=? AND user_id=?', attendee.checked_in_at, req.user.id, ev.id, attendee.id);
  res.json({ status: 'checked_in', attendee });
});
app.delete('/api/events/:id/checkin/:uid', (req, res) => {
  const ev = checkinEvent(req);
  run('UPDATE registrations SET checked_in_at=NULL, checked_in_by=NULL WHERE event_id=? AND user_id=?', ev.id, Number(req.params.uid));
  res.json({ ok: true });
});
app.delete('/api/events/:id/register', (req, res) => {
  run('DELETE FROM registrations WHERE event_id=? AND user_id=?', Number(req.params.id), req.user.id);
  res.json({ ok: true });
});
app.post('/api/hubs/:id/join', (req, res) => {
  const id = Number(req.params.id);
  if (!one('SELECT id FROM hubs WHERE id=?', id)) fail(404, 'Hub not found.');
  run('INSERT OR IGNORE INTO memberships (user_id,hub_id) VALUES (?,?)', req.user.id, id);
  res.json({ ok: true });
});
app.delete('/api/hubs/:id/join', (req, res) => {
  run('DELETE FROM memberships WHERE user_id=? AND hub_id=?', req.user.id, Number(req.params.id));
  res.json({ ok: true });
});

// ---------- hub management (admins + that hub's coordinator) ----------
function eventFields(b, existingPoster) {
  const title = str(b.title, 150), starts = str(b.starts_at, 40), ends = str(b.ends_at, 40);
  if (!title || !starts || isNaN(new Date(starts))) fail(400, 'Title and a valid start date/time are required.');
  if (ends && (isNaN(new Date(ends)) || new Date(ends) < new Date(starts))) fail(400, 'The end time must be after the start time.');
  const poster = b.poster === undefined ? existingPoster ?? null : imageData(b.poster, MAX_POSTER_BYTES);
  return [title, str(b.description, 5000), str(b.category, 50), str(b.location, 200), safeLink(b.attend_link), poster,
    toSql(starts), ends ? toSql(ends) : null,
    b.capacity ? Math.max(1, parseInt(b.capacity, 10) || 0) || null : null, b.members_only ? 1 : 0];
}
const EVENT_COLS = 'title,description,category,location,attend_link,poster,starts_at,ends_at,capacity,members_only';

app.post('/api/hubs/:id/events', (req, res) => {
  const hubId = Number(req.params.id);
  if (!one('SELECT id FROM hubs WHERE id=?', hubId)) fail(404, 'Hub not found.');
  const ini = eventInitiative(req.body, hubId);
  if (!canManageHub(req.user, hubId) && !leadsInit(req.user, ini)) fail(403, 'Only this hub’s coordinator or an admin can add events.');
  const f = eventFields(req.body);
  const r = run(`INSERT INTO events (${EVENT_COLS},hub_id,created_by,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...f, hubId, req.user.id, nowSql());
  run('UPDATE events SET initiative_id=? WHERE id=?', ini, Number(r.lastInsertRowid));
  res.json({ id: Number(r.lastInsertRowid) });
});
app.put('/api/events/:id', (req, res) => {
  const ev = one('SELECT id,hub_id,poster,initiative_id FROM events WHERE id=?', Number(req.params.id));
  if (!ev) fail(404, 'Event not found.');
  if (!canManageEvent(req.user, ev)) fail(403, 'Not allowed.');
  const ini = eventInitiative(req.body, ev.hub_id);
  if (!canManageHub(req.user, ev.hub_id) && !leadsInit(req.user, ini)) fail(403, 'Pick an initiative you lead.');
  const f = eventFields(req.body, ev.poster);
  run(`UPDATE events SET ${EVENT_COLS.split(',').map(c => c + '=?').join(',')}, updated_at=?, initiative_id=? WHERE id=?`, ...f, nowSql(), ini, ev.id);
  res.json({ ok: true });
});
app.get('/api/hubs/:id/initiatives', (req, res) => res.json(hubInits(Number(req.params.id))));
app.get('/api/initiatives/:id', (req, res) => {
  const i = one('SELECT * FROM initiatives WHERE id=?', Number(req.params.id));
  if (!i) fail(404, 'Initiative not found.');
  const hub = one('SELECT id,name,name_ar,country,city FROM hubs WHERE id=?', i.hub_id);
  res.json({ initiative: initRow(i), hub, canManage: canManageHub(req.user, i.hub_id), isLead: leadsInit(req.user, i.id),
    events: all(`${EVENT_SELECT} WHERE e.initiative_id=? ORDER BY e.starts_at DESC`, i.id),
    siblings: hubInits(i.hub_id).filter(x => x.id !== i.id) });
});
app.post('/api/hubs/:id/initiatives', (req, res) => {
  const hubId = Number(req.params.id);
  if (!one('SELECT id FROM hubs WHERE id=?', hubId)) fail(404, 'Hub not found.');
  if (!canManageHub(req.user, hubId)) fail(403, 'Not allowed.');
  const c = one('SELECT COUNT(*) n, MAX(sort_order) m FROM initiatives WHERE hub_id=?', hubId);
  if (c.n >= 30) fail(400, 'A hub can have up to 30 initiatives.');
  const f = initFields(req.body);
  const r = run('INSERT INTO initiatives (hub_id,name,description,instagram,links,logo,sort_order,created_by) VALUES (?,?,?,?,?,?,?,?)',
    hubId, f.name, f.description, f.instagram, f.links, f.logo, (c.m || 0) + 1, req.user.id);
  saveLeads(Number(r.lastInsertRowid), req.body.lead_ids);
  res.json({ id: Number(r.lastInsertRowid) });
});
app.put('/api/initiatives/:id', (req, res) => {
  const i = one('SELECT * FROM initiatives WHERE id=?', Number(req.params.id));
  if (!i) fail(404, 'Initiative not found.');
  const manager = canManageHub(req.user, i.hub_id);
  if (!manager && !leadsInit(req.user, i.id)) fail(403, 'Not allowed.');
  const f = initFields(req.body, i);
  run('UPDATE initiatives SET name=?,description=?,instagram=?,links=?,logo=?,updated_at=? WHERE id=?', f.name, f.description, f.instagram, f.links, f.logo, nowSql(), i.id);
  if (manager && req.body.lead_ids !== undefined) saveLeads(i.id, req.body.lead_ids);
  res.json({ ok: true });
});
app.delete('/api/initiatives/:id', (req, res) => {
  const i = one('SELECT * FROM initiatives WHERE id=?', Number(req.params.id));
  if (!i) fail(404, 'Initiative not found.');
  if (!canManageHub(req.user, i.hub_id)) fail(403, 'Not allowed.');
  run('UPDATE events SET initiative_id=NULL WHERE initiative_id=?', i.id);
  run('DELETE FROM initiatives WHERE id=?', i.id);
  res.json({ ok: true });
});
app.delete('/api/events/:id', (req, res) => {
  const ev = one('SELECT id,hub_id,initiative_id FROM events WHERE id=?', Number(req.params.id));
  if (!ev) fail(404, 'Event not found.');
  if (!canManageEvent(req.user, ev)) fail(403, 'Not allowed.');
  run('DELETE FROM events WHERE id=?', ev.id);
  res.json({ ok: true });
});

// Add an existing registered user to a hub.
app.post('/api/hubs/:id/members', (req, res) => {
  const hubId = Number(req.params.id);
  if (!one('SELECT id FROM hubs WHERE id=?', hubId)) fail(404, 'Hub not found.');
  if (!canManageHub(req.user, hubId)) fail(403, 'Not allowed.');
  const u = one('SELECT id FROM users WHERE id=?', Number(req.body.user_id));
  if (!u) fail(404, 'This person needs to create an account first.');
  run(`INSERT INTO memberships (user_id,hub_id,status) VALUES (?,?,'approved')
       ON CONFLICT(user_id,hub_id) DO UPDATE SET status='approved'`, u.id, hubId);
  res.json({ ok: true });
});
app.put('/api/hubs/:id/members/:uid/tags', (req, res) => {
  const hubId = Number(req.params.id), uid = Number(req.params.uid);
  if (!canManageHub(req.user, hubId)) fail(403, 'Not allowed.');
  if (!one('SELECT 1 AS x FROM memberships WHERE hub_id=? AND user_id=?', hubId, uid)) fail(404, 'Not a member of this hub.');
  const tags = cleanTags(req.body.tags);
  run('UPDATE memberships SET tags=? WHERE hub_id=? AND user_id=?', JSON.stringify(tags), hubId, uid);
  res.json({ ok: true, tags });
});
app.put('/api/hubs/:id/leads/:uid/tags', (req, res) => {
  const hubId = Number(req.params.id), uid = Number(req.params.uid);
  if (!canManageHub(req.user, hubId)) fail(403, 'Not allowed.');
  const h = one('SELECT coordinator_id, lead_tags FROM hubs WHERE id=?', hubId) || fail(404, 'Hub not found.');
  if (h.coordinator_id !== uid && !one('SELECT 1 AS x FROM hub_co WHERE hub_id=? AND user_id=?', hubId, uid)) fail(400, 'Not a coordinator of this hub.');
  const map = parseMap(h.lead_tags); map[uid] = cleanTags(req.body.tags);
  run('UPDATE hubs SET lead_tags=? WHERE id=?', JSON.stringify(map), hubId);
  res.json({ ok: true, tags: map[uid] });
});
app.put('/api/hubs/:id/members/:uid', (req, res) => {
  const hubId = Number(req.params.id);
  if (!canManageHub(req.user, hubId)) fail(403, 'Not allowed.');
  if (req.body.status === 'approved')
    run("UPDATE memberships SET status='approved' WHERE hub_id=? AND user_id=?", hubId, Number(req.params.uid));
  else run('DELETE FROM memberships WHERE hub_id=? AND user_id=?', hubId, Number(req.params.uid));
  res.json({ ok: true });
});

// Join requests waiting in the hubs this person manages, counted per hub (for the home page).
app.get('/api/requests/pending', (req, res) => {
  const rows = all(`SELECT h.id AS hub_id, h.name AS hub_name, h.name_ar AS hub_name_ar, h.country, COUNT(*) AS n FROM memberships m
    JOIN hubs h ON h.id=m.hub_id WHERE m.status='pending' GROUP BY h.id ORDER BY n DESC, h.name`);
  res.json(rows.filter(r => canManageHub(req.user, r.hub_id)));
});

// ---------- admin ----------
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const scores = Object.fromEntries(hubScores().map(s => [s.id, s]));
  res.json({
    hubs: all(`SELECT h.*, u.name AS coordinator_name, u.email AS coordinator_email FROM hubs h
      LEFT JOIN users u ON u.id=h.coordinator_id ORDER BY h.country,h.name`).map(h => ({ ...h, co: coCoordinators(h.id), ...scores[h.id] })),
    pending: all(`SELECT u.id AS user_id,u.name,u.email,h.id AS hub_id,h.name AS hub_name,h.name_ar AS hub_name_ar,m.created_at FROM memberships m
      JOIN users u ON u.id=m.user_id JOIN hubs h ON h.id=m.hub_id WHERE m.status='pending' ORDER BY m.created_at`),
    totals: {
      users: one('SELECT COUNT(*) c FROM users').c,
      admins: one("SELECT COUNT(*) c FROM users WHERE role IN ('admin','super_admin')").c,
      members: one("SELECT COUNT(*) c FROM memberships WHERE status='approved'").c,
      registrations: one('SELECT COUNT(*) c FROM registrations').c,
      events: one('SELECT COUNT(*) c FROM events').c,
      upcoming: one("SELECT COUNT(*) c FROM events WHERE starts_at > datetime('now')").c,
    },
  });
});

// Full account list: super admins only.
app.get('/api/admin/users', requireSuper, (_req, res) => {
  res.json(all(`SELECT u.id,u.name,u.email,u.phone,u.country,u.role,u.created_at, ${AVATAR_URL} AS avatar_url,
      (SELECT GROUP_CONCAT(h.name || CASE m.status WHEN 'pending' THEN ' (pending)' ELSE '' END, ', ')
         FROM memberships m JOIN hubs h ON h.id=m.hub_id WHERE m.user_id=u.id) AS hubs,
      (SELECT COUNT(*) FROM registrations r WHERE r.user_id=u.id) AS registrations
    FROM users u ORDER BY u.created_at DESC, u.id DESC`));
});

function hubFields(b) {
  const name = str(b.name, 120), country = str(b.country, 80);
  if (!name || !country) fail(400, 'Hub name and country are required.');
  const coord = b.coordinator_id ? Number(b.coordinator_id) : null;
  if (coord && !one('SELECT id FROM users WHERE id=?', coord)) fail(400, 'The selected coordinator does not exist.');
  const co = [...new Set((Array.isArray(b.co_ids) ? b.co_ids : []).map(Number))].filter(x => x && x !== coord);
  if (co.length > 10) fail(400, 'A hub can have up to 10 co-coordinators.');
  if (co.some(x => !one('SELECT id FROM users WHERE id=?', x))) fail(400, 'The selected coordinator does not exist.');
  return { f: [name, country, str(b.city, 80), str(b.description, 4000), str(b.instagram, 100), coord, str(b.name_ar, 120)], co };
}
function promoteCoordinator(uid) {
  if (uid) run("UPDATE users SET role='coordinator' WHERE id=? AND role='user'", uid);
}
function saveTeam(hubId, coord, co) {
  run('DELETE FROM hub_co WHERE hub_id=?', hubId);
  for (const uid of co) run('INSERT INTO hub_co (hub_id,user_id) VALUES (?,?)', hubId, uid);
  [coord, ...co].forEach(promoteCoordinator);
}
app.post('/api/admin/hubs', requireAdmin, (req, res) => {
  const { f, co } = hubFields(req.body);
  const r = run('INSERT INTO hubs (name,country,city,description,instagram,coordinator_id,name_ar,created_by) VALUES (?,?,?,?,?,?,?,?)', ...f, req.user.id);
  saveTeam(Number(r.lastInsertRowid), f[5], co);
  res.json({ id: Number(r.lastInsertRowid) });
});
app.put('/api/admin/hubs/:id', requireAdmin, (req, res) => {
  const { f, co } = hubFields(req.body), id = Number(req.params.id);
  run('UPDATE hubs SET name=?,country=?,city=?,description=?,instagram=?,coordinator_id=?,name_ar=? WHERE id=?', ...f, id);
  saveTeam(id, f[5], co);
  res.json({ ok: true });
});
// Coordinators edit their own hub's details (not its name, country or team).
app.put('/api/hubs/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!one('SELECT id FROM hubs WHERE id=?', id)) fail(404, 'Hub not found.');
  if (!canManageHub(req.user, id)) fail(403, 'Not allowed.');
  const b = req.body;
  run('UPDATE hubs SET city=?,description=?,instagram=? WHERE id=?', str(b.city, 80), str(b.description, 4000), str(b.instagram, 100), id);
  res.json({ ok: true });
});
app.delete('/api/admin/hubs/:id', requireAdmin, (req, res) => {
  run('DELETE FROM hubs WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});

// Roles: only super admins can grant or remove admin rights.
app.put('/api/admin/users/:id', requireSuper, (req, res) => {
  const id = Number(req.params.id), role = req.body.role;
  if (!ROLES.includes(role)) fail(400, 'Invalid role.');
  if (id === req.user.id) fail(400, 'You cannot change your own role.');
  if (!one('SELECT id FROM users WHERE id=?', id)) fail(404, 'Account not found.');
  run('UPDATE users SET role=? WHERE id=?', role, id);
  res.json({ ok: true });
});
app.delete('/api/admin/users/:id', requireSuper, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) fail(400, 'You cannot delete yourself.');
  if (one('SELECT role FROM users WHERE id=?', id)?.role === 'super_admin') fail(400, 'Remove super admin rights before deleting this account.');
  run('DELETE FROM users WHERE id=?', id);
  res.json({ ok: true });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Errors: ApiError → its status; anything else → 500 without leaking details.
app.use((err, _req, res, _next) => {
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Image is too large.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong.' });
});

// First run: create the super admin account (and demo data unless SEED_DEMO=false).
require('./seed').ensureSeed();

app.listen(PORT, () => console.log(`Al Sharq Hubs running on http://localhost:${PORT}`));
