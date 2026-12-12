const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { db, hashPassword, verifyPassword } = require('./db');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET || 'change-me-in-production-' + require('os').hostname();
const POINTS_PER_EVENT = 10;      // every event a hub has held (future events count once they happen)
const POINTS_PER_ATTENDEE = 1;    // every registration to a past event

const app = express();
app.use(express.json({ limit: '200kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- helpers ----------
const one = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const str = (v, max = 2000) => (v == null ? null : String(v).trim().slice(0, max) || null);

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
  const data = JSON.parse(Buffer.from(body, 'base64url').toString());
  return data.exp > Date.now() ? data : null;
}
function getCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function setSession(res, userId) {
  const token = sign({ uid: userId, exp: Date.now() + 1000 * 60 * 60 * 24 * 30 });
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`);
}

app.use((req, _res, next) => {
  const s = unsign(getCookie(req, 'sid'));
  req.user = s ? one('SELECT id,name,email,phone,country,role FROM users WHERE id=?', s.uid) || null : null;
  next();
});

const requireAuth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please sign in first.' }));
const requireAdmin = (req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only.' }));
const canManageHub = (user, hubId) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const h = one('SELECT coordinator_id FROM hubs WHERE id=?', hubId);
  return !!h && h.coordinator_id === user.id;
};

const SCORE_SQL = `
  SELECT h.id, h.name, h.country, h.city,
    (SELECT COUNT(*) FROM events e WHERE e.hub_id=h.id) AS events_count,
    (SELECT COUNT(*) FROM events e WHERE e.hub_id=h.id AND e.starts_at <= datetime('now')) AS past_events,
    (SELECT COUNT(*) FROM registrations r JOIN events e ON e.id=r.event_id
       WHERE e.hub_id=h.id AND e.starts_at <= datetime('now')) AS attendees,
    (SELECT COUNT(*) FROM memberships m WHERE m.hub_id=h.id AND m.status='approved') AS members_count
  FROM hubs h`;
function withScore(r) {
  return { ...r, score: r.past_events * POINTS_PER_EVENT + r.attendees * POINTS_PER_ATTENDEE };
}
function hubScores() {
  return all(SCORE_SQL).map(withScore).sort((a, b) => b.score - a.score)
    .map((h, i) => ({ ...h, rank: i + 1 }));
}

const EVENT_SELECT = `
  SELECT e.*, h.name AS hub_name, h.country, h.city,
    (SELECT COUNT(*) FROM registrations r WHERE r.event_id=e.id) AS registered_count
  FROM events e JOIN hubs h ON h.id=e.hub_id`;

// ---------- auth ----------
app.post('/api/auth/signup', (req, res) => {
  const name = str(req.body.name, 100), email = str(req.body.email, 200)?.toLowerCase();
  const password = String(req.body.password || '');
  if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Name and a valid email are required.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (one('SELECT id FROM users WHERE email=?', email)) return res.status(409).json({ error: 'An account with this email already exists.' });
  const r = run('INSERT INTO users (name,email,phone,country,password_hash) VALUES (?,?,?,?,?)',
    name, email, str(req.body.phone, 40), str(req.body.country, 80), hashPassword(password));
  setSession(res, Number(r.lastInsertRowid));
  res.json({ ok: true });
});

app.post('/api/auth/login', (req, res) => {
  const u = one('SELECT * FROM users WHERE email=?', String(req.body.email || '').trim().toLowerCase());
  if (!u || !verifyPassword(String(req.body.password || ''), u.password_hash))
    return res.status(401).json({ error: 'Wrong email or password.' });
  setSession(res, u.id);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (_req, res) => {
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  if (!req.user) return res.json({ user: null });
  const memberships = all(`SELECT m.status, h.id, h.name, h.country FROM memberships m JOIN hubs h ON h.id=m.hub_id WHERE m.user_id=?`, req.user.id);
  const coordinating = all('SELECT id,name,country FROM hubs WHERE coordinator_id=?', req.user.id);
  const registrations = all(`${EVENT_SELECT} JOIN registrations r ON r.event_id=e.id WHERE r.user_id=? ORDER BY e.starts_at`, req.user.id);
  res.json({ user: req.user, memberships, coordinating, registrations });
});

// ---------- public browsing ----------
app.get('/api/stats', (_req, res) => {
  res.json({
    hubs: one('SELECT COUNT(*) c FROM hubs').c,
    countries: one('SELECT COUNT(DISTINCT country) c FROM hubs').c,
    upcoming: one("SELECT COUNT(*) c FROM events WHERE starts_at > datetime('now')").c,
    events: one('SELECT COUNT(*) c FROM events').c,
  });
});

app.get('/api/countries', (_req, res) => {
  res.json(all(`SELECT h.country,
      COUNT(DISTINCT h.id) AS hubs,
      (SELECT COUNT(*) FROM events e JOIN hubs h2 ON h2.id=e.hub_id WHERE h2.country=h.country AND e.starts_at > datetime('now')) AS upcoming
    FROM hubs h GROUP BY h.country ORDER BY h.country`));
});

app.get('/api/hubs', (req, res) => {
  const scores = Object.fromEntries(hubScores().map(s => [s.id, s]));
  let rows = all(`SELECT h.id,h.name,h.country,h.city,h.description,h.instagram,
      u.name AS coordinator_name FROM hubs h LEFT JOIN users u ON u.id=h.coordinator_id ORDER BY h.country,h.name`);
  if (req.query.country) rows = rows.filter(r => r.country === req.query.country);
  res.json(rows.map(r => ({ ...r, ...pick(scores[r.id], ['score', 'rank', 'events_count', 'members_count']),
    upcoming: one("SELECT COUNT(*) c FROM events WHERE hub_id=? AND starts_at > datetime('now')", r.id).c })));
});
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o?.[k]]));

app.get('/api/hubs/:id', (req, res) => {
  const id = Number(req.params.id);
  const hub = one('SELECT * FROM hubs WHERE id=?', id);
  if (!hub) return res.status(404).json({ error: 'Hub not found.' });
  const coordinator = hub.coordinator_id
    ? one('SELECT id,name,email,phone FROM users WHERE id=?', hub.coordinator_id) : null;
  const score = hubScores().find(s => s.id === id);
  const events = all(`${EVENT_SELECT} WHERE e.hub_id=? ORDER BY e.starts_at DESC`, id);
  const canManage = canManageHub(req.user, id);
  const myMembership = req.user ? one('SELECT status FROM memberships WHERE user_id=? AND hub_id=?', req.user.id, id) : null;
  // Members list is private: only admins and this hub's coordinator can see it.
  const members = canManage
    ? all(`SELECT u.id,u.name,u.email,u.phone,u.country,m.status,m.created_at FROM memberships m
        JOIN users u ON u.id=m.user_id WHERE m.hub_id=? ORDER BY m.status DESC, u.name`, id)
    : undefined;
  delete hub.coordinator_id;
  res.json({ hub, coordinator, score, events, canManage, myMembership: myMembership?.status || null, members, membersCount: score?.members_count || 0 });
});

app.get('/api/events', (req, res) => {
  const where = [], p = [];
  if (req.query.country) { where.push('h.country=?'); p.push(req.query.country); }
  if (req.query.hub) { where.push('h.id=?'); p.push(Number(req.query.hub)); }
  if (req.query.when !== 'all') where.push(req.query.when === 'past' ? "e.starts_at <= datetime('now')" : "e.starts_at > datetime('now')");
  const order = req.query.when === 'past' ? 'DESC' : 'ASC';
  res.json(all(`${EVENT_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.starts_at ${order} LIMIT 200`, ...p));
});

app.get('/api/events/:id', (req, res) => {
  const ev = one(`${EVENT_SELECT} WHERE e.id=?`, Number(req.params.id));
  if (!ev) return res.status(404).json({ error: 'Event not found.' });
  const registered = req.user ? !!one('SELECT 1 x FROM registrations WHERE event_id=? AND user_id=?', ev.id, req.user.id) : false;
  const canManage = canManageHub(req.user, ev.hub_id);
  const attendees = canManage ? all(`SELECT u.id,u.name,u.email,u.phone,r.created_at FROM registrations r
     JOIN users u ON u.id=r.user_id WHERE r.event_id=? ORDER BY r.created_at`, ev.id) : undefined;
  const coordinator = one('SELECT u.name,u.email FROM hubs h JOIN users u ON u.id=h.coordinator_id WHERE h.id=?', ev.hub_id) || null;
  res.json({ event: ev, registered, canManage, attendees, coordinator });
});

app.get('/api/leaderboard', (_req, res) => res.json({
  rules: { perEvent: POINTS_PER_EVENT, perAttendee: POINTS_PER_ATTENDEE }, hubs: hubScores(),
}));

// ---------- user actions ----------
app.post('/api/events/:id/register', requireAuth, (req, res) => {
  const ev = one(`${EVENT_SELECT} WHERE e.id=?`, Number(req.params.id));
  if (!ev) return res.status(404).json({ error: 'Event not found.' });
  if (new Date(ev.starts_at + 'Z') < new Date()) return res.status(400).json({ error: 'This event has already happened.' });
  if (ev.members_only && !canManageHub(req.user, ev.hub_id) &&
      !one("SELECT 1 x FROM memberships WHERE user_id=? AND hub_id=? AND status='approved'", req.user.id, ev.hub_id))
    return res.status(403).json({ error: 'This event is for hub members only. Request to join the hub first.' });
  if (ev.capacity && ev.registered_count >= ev.capacity) return res.status(400).json({ error: 'Sorry, this event is full.' });
  run('INSERT OR IGNORE INTO registrations (event_id,user_id) VALUES (?,?)', ev.id, req.user.id);
  res.json({ ok: true });
});
app.delete('/api/events/:id/register', requireAuth, (req, res) => {
  run('DELETE FROM registrations WHERE event_id=? AND user_id=?', Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

app.post('/api/hubs/:id/join', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!one('SELECT id FROM hubs WHERE id=?', id)) return res.status(404).json({ error: 'Hub not found.' });
  run('INSERT OR IGNORE INTO memberships (user_id,hub_id) VALUES (?,?)', req.user.id, id);
  res.json({ ok: true });
});
app.delete('/api/hubs/:id/join', requireAuth, (req, res) => {
  run('DELETE FROM memberships WHERE user_id=? AND hub_id=?', req.user.id, Number(req.params.id));
  res.json({ ok: true });
});

// ---------- coordinator / admin: hub management ----------
function eventFields(b) {
  const title = str(b.title, 150), starts_at = str(b.starts_at, 30);
  if (!title || !starts_at || isNaN(new Date(starts_at))) return null;
  return [title, str(b.description, 4000), str(b.category, 50), str(b.location, 200),
    new Date(starts_at).toISOString().slice(0, 19).replace('T', ' '),
    b.capacity ? Math.max(1, parseInt(b.capacity, 10) || 0) || null : null, b.members_only ? 1 : 0];
}
app.post('/api/hubs/:id/events', requireAuth, (req, res) => {
  const hubId = Number(req.params.id);
  if (!canManageHub(req.user, hubId)) return res.status(403).json({ error: 'Only this hub’s coordinator or an admin can add events.' });
  const f = eventFields(req.body);
  if (!f) return res.status(400).json({ error: 'Title and a valid date/time are required.' });
  const r = run(`INSERT INTO events (title,description,category,location,starts_at,capacity,members_only,hub_id,created_by)
    VALUES (?,?,?,?,?,?,?,?,?)`, ...f, hubId, req.user.id);
  res.json({ id: Number(r.lastInsertRowid) });
});
app.put('/api/events/:id', requireAuth, (req, res) => {
  const ev = one('SELECT * FROM events WHERE id=?', Number(req.params.id));
  if (!ev) return res.status(404).json({ error: 'Event not found.' });
  if (!canManageHub(req.user, ev.hub_id)) return res.status(403).json({ error: 'Not allowed.' });
  const f = eventFields(req.body);
  if (!f) return res.status(400).json({ error: 'Title and a valid date/time are required.' });
  run(`UPDATE events SET title=?,description=?,category=?,location=?,starts_at=?,capacity=?,members_only=? WHERE id=?`, ...f, ev.id);
  res.json({ ok: true });
});
app.delete('/api/events/:id', requireAuth, (req, res) => {
  const ev = one('SELECT * FROM events WHERE id=?', Number(req.params.id));
  if (!ev) return res.status(404).json({ error: 'Event not found.' });
  if (!canManageHub(req.user, ev.hub_id)) return res.status(403).json({ error: 'Not allowed.' });
  run('DELETE FROM events WHERE id=?', ev.id);
  res.json({ ok: true });
});
// Coordinators/admins can add someone straight to their hub. If the email has no account yet,
// one is created with a temporary password that the admin passes on.
app.post('/api/hubs/:id/members', requireAuth, (req, res) => {
  const hubId = Number(req.params.id);
  if (!one('SELECT id FROM hubs WHERE id=?', hubId)) return res.status(404).json({ error: 'Hub not found.' });
  if (!canManageHub(req.user, hubId)) return res.status(403).json({ error: 'Not allowed.' });
  const email = str(req.body.email, 200)?.toLowerCase(), name = str(req.body.name, 100);
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'A valid email is required.' });
  let u = one('SELECT id FROM users WHERE email=?', email), tempPassword = null;
  if (!u) {
    if (!name) return res.status(400).json({ error: 'This email has no account yet: enter their name to create one.' });
    tempPassword = crypto.randomBytes(5).toString('hex');
    const r = run('INSERT INTO users (name,email,phone,country,password_hash) VALUES (?,?,?,?,?)',
      name, email, str(req.body.phone, 40), str(req.body.country, 80), hashPassword(tempPassword));
    u = { id: Number(r.lastInsertRowid) };
  }
  run(`INSERT INTO memberships (user_id,hub_id,status) VALUES (?,?,'approved')
       ON CONFLICT(user_id,hub_id) DO UPDATE SET status='approved'`, u.id, hubId);
  res.json({ ok: true, created: !!tempPassword, tempPassword });
});
app.put('/api/hubs/:id/members/:uid', requireAuth, (req, res) => {
  const hubId = Number(req.params.id);
  if (!canManageHub(req.user, hubId)) return res.status(403).json({ error: 'Not allowed.' });
  if (req.body.status === 'approved')
    run("UPDATE memberships SET status='approved' WHERE hub_id=? AND user_id=?", hubId, Number(req.params.uid));
  else run('DELETE FROM memberships WHERE hub_id=? AND user_id=?', hubId, Number(req.params.uid));
  res.json({ ok: true });
});

// ---------- admin ----------
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const scores = Object.fromEntries(hubScores().map(s => [s.id, s]));
  res.json({
    users: all(`SELECT u.id,u.name,u.email,u.phone,u.country,u.role,u.created_at,
        (SELECT GROUP_CONCAT(h.name || CASE m.status WHEN 'pending' THEN ' (pending)' ELSE '' END, ', ')
           FROM memberships m JOIN hubs h ON h.id=m.hub_id WHERE m.user_id=u.id) AS hubs,
        (SELECT COUNT(*) FROM registrations r WHERE r.user_id=u.id) AS registrations
      FROM users u ORDER BY u.created_at DESC`),
    hubs: all(`SELECT h.*, u.name AS coordinator_name, u.email AS coordinator_email FROM hubs h
      LEFT JOIN users u ON u.id=h.coordinator_id ORDER BY h.country,h.name`)
      .map(h => ({ ...h, ...scores[h.id] })),
    pending: all(`SELECT u.id AS user_id,u.name,u.email,h.id AS hub_id,h.name AS hub_name,m.created_at FROM memberships m
      JOIN users u ON u.id=m.user_id JOIN hubs h ON h.id=m.hub_id WHERE m.status='pending' ORDER BY m.created_at`),
    totals: {
      users: one('SELECT COUNT(*) c FROM users').c,
      members: one("SELECT COUNT(*) c FROM memberships WHERE status='approved'").c,
      registrations: one('SELECT COUNT(*) c FROM registrations').c,
      events: one('SELECT COUNT(*) c FROM events').c,
    },
  });
});

function hubFields(b) {
  const name = str(b.name, 120), country = str(b.country, 80);
  if (!name || !country) return null;
  const coord = b.coordinator_id ? Number(b.coordinator_id) : null;
  return [name, country, str(b.city, 80), str(b.description, 4000), str(b.instagram, 100), coord];
}
function promoteCoordinator(uid) {
  if (uid) run("UPDATE users SET role='coordinator' WHERE id=? AND role='user'", uid);
}
app.post('/api/admin/hubs', requireAdmin, (req, res) => {
  const f = hubFields(req.body);
  if (!f) return res.status(400).json({ error: 'Hub name and country are required.' });
  const r = run('INSERT INTO hubs (name,country,city,description,instagram,coordinator_id) VALUES (?,?,?,?,?,?)', ...f);
  promoteCoordinator(f[5]);
  res.json({ id: Number(r.lastInsertRowid) });
});
app.put('/api/admin/hubs/:id', requireAdmin, (req, res) => {
  const f = hubFields(req.body);
  if (!f) return res.status(400).json({ error: 'Hub name and country are required.' });
  run('UPDATE hubs SET name=?,country=?,city=?,description=?,instagram=?,coordinator_id=? WHERE id=?', ...f, Number(req.params.id));
  promoteCoordinator(f[5]);
  res.json({ ok: true });
});
app.delete('/api/admin/hubs/:id', requireAdmin, (req, res) => {
  run('DELETE FROM hubs WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});
app.put('/api/admin/users/:id', requireAdmin, (req, res) => {
  const role = req.body.role;
  if (!['admin', 'coordinator', 'user'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
  if (Number(req.params.id) === req.user.id && role !== 'admin') return res.status(400).json({ error: 'You cannot remove your own admin role.' });
  run('UPDATE users SET role=? WHERE id=?', role, Number(req.params.id));
  res.json({ ok: true });
});
app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'You cannot delete yourself.' });
  run('DELETE FROM users WHERE id=?', Number(req.params.id));
  res.json({ ok: true });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// First run: create the admin account (and demo data unless SEED_DEMO=false).
require('./seed').ensureSeed();

app.listen(PORT, () => console.log(`Al Sharq Hubs running on http://localhost:${PORT}`));
