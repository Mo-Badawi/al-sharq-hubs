/* Firebase backend for Al Sharq Hubs (Firebase Auth + Cloud Firestore).
 * Exposes the same request(path, {method, body}) API as server.js and local-api.js, so app.js works unchanged.
 * Every rule that matters (roles, privacy, registration counts) is also enforced by firestore.rules. */
(function () {
  if (!window.FIREBASE_CONFIG) return;

  const POINTS_PER_EVENT = 10, POINTS_PER_ATTENDEE = 1;
  const ROLES = ['super_admin', 'admin', 'coordinator', 'user'];
  // SHA-256 of the owner's email. That account becomes super admin once its email is verified (see firestore.rules).
  const OWNER_HASH = '55a164b85dbf0adf69f306379b6b207d3dabafd56472d4517a25e70e55bb68b0';
  const POSTER_MAX = 990000, THUMB_MAX = 78000, AVATAR_MAX = 400000;

  let F, auth, db, currentUser = null, authReady, initPromise;

  // ---------- setup ----------
  function loadSdk() {
    if (window.FB) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/firebase.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load the app. Check your connection and refresh.'));
      document.head.appendChild(s);
    });
  }
  function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      await loadSdk();
      F = window.FB;
      const app = F.initializeApp(window.FIREBASE_CONFIG);
      auth = F.getAuth(app);
      const emu = window.FIREBASE_EMULATOR; // used by automated tests only
      let localCache;
      try { localCache = emu ? F.memoryLocalCache() : F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }); }
      catch { localCache = F.memoryLocalCache(); }
      db = F.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache });
      if (emu) {
        F.connectAuthEmulator(auth, `http://${emu.host}:${emu.auth}`, { disableWarnings: true });
        F.connectFirestoreEmulator(db, emu.host, emu.firestore);
      }
      authReady = new Promise(resolve => F.onAuthStateChanged(auth, u => {
        if ((u && u.uid) !== (currentUser && currentUser.uid)) resetCaches();
        currentUser = u; resolve();
      }));
      await authReady;
      // finishes a Google sign-in that fell back to a full-page redirect
      if (!currentUser) await F.getRedirectResult(auth).then(r => { if (r?.user) currentUser = r.user; }).catch(() => {});
    })();
    return initPromise;
  }

  // ---------- small helpers ----------
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const fail = (s, m) => { throw new HttpError(s, m); };
  const sqlNow = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  const sha256Hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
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
  const d = p => F.doc(db, p);
  const col = p => F.collection(db, p);
  const snapData = s => (s.exists() ? { id: s.id, ...s.data() } : null);
  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }
  function safeLink(v) {
    const s = str(v, 500);
    if (!s) return null;
    let u; try { u = new URL(s); } catch { fail(400, 'Please enter a valid link.'); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') fail(400, 'Links must start with http:// or https://');
    return u.toString();
  }
  function imageData(v) {
    if (v == null || v === '') return null;
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(v))) fail(400, 'Unsupported image format.');
    return String(v);
  }
  // Re-encode an image data URL so it fits a size limit (Firestore documents are limited to 1 MB).
  function fitImage(dataUrl, maxChars, maxSide) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        let side = Math.min(maxSide, Math.max(img.width, img.height)), q = 0.82;
        for (let i = 0; i < 10; i++) {
          const scale = side / Math.max(img.width, img.height);
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          g.drawImage(img, 0, 0, c.width, c.height);
          const out = c.toDataURL('image/jpeg', q);
          if (out.length <= maxChars) return resolve(out);
          if (q > 0.6) q -= 0.08; else side = Math.round(side * 0.8);
        }
        reject(new HttpError(400, 'Image is too large.'));
      };
      img.onerror = () => reject(new HttpError(400, 'This image could not be read.'));
      img.src = dataUrl;
    });
  }

  // Writes are grouped into batches (Firestore allows 500 operations per batch).
  function batcher() {
    // group(k): the next k operations must land in the same batch (the rules check them together).
    const batches = [F.writeBatch(db)]; let n = 0;
    const cur = () => { n++; return batches[batches.length - 1]; };
    return {
      group: k => { if (n + k > 450) { batches.push(F.writeBatch(db)); n = 0; } },
      set: (r, v) => cur().set(r, v), update: (r, v) => cur().update(r, v), delete: r => cur().delete(r),
      commit: async () => { for (const b of batches) await b.commit(); },
    };
  }

  // ---------- live collections (hubs and events are small, shared by most screens) ----------
  let hubs = null, events = null, inits = null, liveReady = null, unsub = [];
  let meCache = null, usersCache = null, usersAt = 0;
  const profileCache = new Map(), thumbCache = new Map();
  function resetCaches() {
    unsub.forEach(f => f()); unsub = []; hubs = events = inits = liveReady = null;
    meCache = usersCache = null; profileCache.clear();
  }
  function live() {
    if (liveReady) return liveReady;
    liveReady = new Promise((resolve, reject) => {
      let got = 0;
      const done = () => { if (++got === 3) resolve(); };
      const onErr = err => { liveReady = null; unsub.forEach(f => f()); unsub = []; reject(err); };
      let h1 = false, e1 = false, i1 = false;
      unsub.push(F.onSnapshot(col('hubs'), s => { hubs = new Map(s.docs.map(x => [x.id, { id: x.id, ...x.data() }])); if (!h1) { h1 = true; done(); } }, onErr));
      unsub.push(F.onSnapshot(col('events'), s => { events = new Map(s.docs.map(x => [x.id, { id: x.id, ...x.data() }])); if (!e1) { e1 = true; done(); } }, onErr));
      unsub.push(F.onSnapshot(col('initiatives'), s => { inits = new Map(s.docs.map(x => [x.id, { id: x.id, ...x.data() }])); if (!i1) { i1 = true; done(); } }, onErr));
    });
    return liveReady;
  }

  // ---------- current user ----------
  async function me(required = true) {
    if (!currentUser) { if (required) fail(401, 'Please sign in first.'); return null; }
    if (!meCache) {
      const s = await F.getDoc(d('users/' + currentUser.uid));
      meCache = s.exists() ? { id: s.id, ...s.data() } : null;
    }
    if (!meCache && required) fail(401, 'Please sign in first.');
    return meCache;
  }
  const isAdmin = u => !!u && (u.role === 'admin' || u.role === 'super_admin');
  const isSuper = u => !!u && u.role === 'super_admin';
  const isStaff = u => isAdmin(u) || u?.role === 'coordinator';
  const leads = (u, h) => !!u && !!h && (h.coordinator_id === u.id || (h.co_ids || []).includes(u.id));
  const canManage = (u, hubId) => !!u && (isAdmin(u) || leads(u, hubs.get(hubId)));
  // Initiative leads run their own initiative and its events.
  const leadsInit = (u, iid) => !!u && !!iid && !!inits?.get(iid)?.lead_ids?.includes(u.id);
  const canManageEvent = (u, e) => canManage(u, e.hub_id) || leadsInit(u, e.initiative_id);
  const needAdmin = u => (isAdmin(u) ? u : fail(403, 'Admins only.'));
  const needSuper = u => (isSuper(u) ? u : fail(403, 'Super admins only.'));

  async function profile(uid) {
    if (!uid) return null;
    if (!profileCache.has(uid)) profileCache.set(uid, F.getDoc(d('profiles/' + uid)).then(snapData).catch(() => null));
    return profileCache.get(uid);
  }
  // Name-and-email directory for finding people (coordinators cannot read full account records).
  let dirCache = null, dirAt = 0;
  async function directory(force = false) {
    if (force || !dirCache || Date.now() - dirAt > 60000) {
      const s = await F.getDocs(col('directory'));
      dirCache = s.docs.map(x => ({ id: x.id, name: x.data().name, email: x.data().email })); dirAt = Date.now();
    }
    return dirCache;
  }
  const dirEntry = u => ({ name: u.name, email: u.email });
  // Admins fill in directory entries missing for accounts created before the directory existed.
  async function backfillDirectory(users) {
    const have = new Set((await directory(true)).map(x => x.id));
    const missing = users.filter(x => !have.has(x.id));
    if (!missing.length) return;
    const B = batcher();
    missing.forEach(x => { B.group(1); B.set(d('directory/' + x.id), dirEntry(x)); });
    await B.commit().catch(() => {}); dirCache = null;
  }
  async function allUsers(force = false) {
    if (force || !usersCache || Date.now() - usersAt > 60000) {
      const s = await F.getDocs(col('users'));
      usersCache = s.docs.map(x => ({ id: x.id, ...x.data() })).filter(u => !u.disabled); usersAt = Date.now();
    }
    return usersCache;
  }
  const card = (u, avatarUrl = null) => u && { id: u.id || u.user_id, name: u.name, email: u.email, phone: u.phone || null, country: u.country || null, avatar_url: avatarUrl };
  // Role tags inside a hub ("Social media", "Session mentor"…): up to 8 per person, 30 characters each.
  function cleanTags(v) {
    const out = [];
    for (const x of Array.isArray(v) ? v : []) {
      const t = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (t && !out.some(o => o.toLowerCase() === t.toLowerCase())) out.push(t);
    }
    if (out.length > 8) fail(400, 'A person can have up to 8 roles.');
    return out;
  }
  const SETTINGS_ALLOWED = { lang: ['en', 'ar', 'tr'], theme: ['light', 'dark', 'system'], cb: ['off', 'rg', 'by'] };
  function cleanSettings(s) {
    if (!s || typeof s !== 'object') return null;
    const out = {};
    for (const [k, vals] of Object.entries(SETTINGS_ALLOWED)) if (vals.includes(s[k])) out[k] = s[k];
    for (const k of ['sound', 'motion']) if (typeof s[k] === 'boolean') out[k] = s[k];
    return out;
  }

  // ---------- events, posters and scores ----------
  const isPast = e => e.start_ms <= Date.now();
  function eventRow(e) {
    const h = hubs.get(e.hub_id) || {};
    const ini = e.initiative_id ? inits?.get(e.initiative_id) : null;
    return { ...e, poster_url: thumbCache.get(e.id) || null, hub_name: h.name || '', hub_name_ar: h.name_ar || null, country: h.country || '', city: h.city || null,
      initiative_id: ini ? ini.id : null, initiative_name: ini ? ini.name : null,
      registered_count: e.registered_count || 0, members_only: e.members_only ? 1 : 0 };
  }
  async function withThumbs(list) {
    const need = list.filter(e => e.has_poster && !thumbCache.has(e.id));
    await Promise.all(need.map(e => F.getDoc(d('thumbs/' + e.id)).then(s => thumbCache.set(e.id, s.exists() ? s.data().data : null)).catch(() => {})));
    return list.map(e => (e.has_poster ? { ...e, poster_url: thumbCache.get(e.id) || null } : e));
  }
  function hubScores() {
    const evs = [...events.values()];
    return [...hubs.values()].map(h => {
      const mine = evs.filter(e => e.hub_id === h.id), past = mine.filter(isPast);
      const attendees = past.reduce((n, e) => n + (e.checked_in_count || 0), 0); // people checked in at the door
      return { id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city, events_count: mine.length, past_events: past.length, attendees,
        members_count: h.members_count || 0, score: past.length * POINTS_PER_EVENT + attendees * POINTS_PER_ATTENDEE };
    }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).map((h, i) => ({ ...h, rank: i + 1 }));
  }
  function eventFields(b) {
    const title = str(b.title, 150), starts = str(b.starts_at, 40), ends = str(b.ends_at, 40);
    if (!title || !starts || isNaN(new Date(starts))) fail(400, 'Title and a valid start date/time are required.');
    if (ends && (isNaN(new Date(ends)) || new Date(ends) < new Date(starts))) fail(400, 'The end time must be after the start time.');
    const capacity = b.capacity ? Math.max(1, parseInt(b.capacity, 10) || 0) || null : null;
    return { title, description: str(b.description, 5000), category: str(b.category, 50), location: str(b.location, 200),
      starts_at: toSql(starts), ends_at: ends ? toSql(ends) : null, start_ms: new Date(starts).getTime(),
      capacity, members_only: !!b.members_only };
  }
  // An event may belong to one of its hub's initiatives.
  function eventInitiative(b, hubId) {
    const id = b.initiative_id ? String(b.initiative_id) : null;
    if (!id) return null;
    const ini = inits.get(id);
    if (!ini || ini.hub_id !== hubId) fail(400, 'Pick an initiative from this hub.');
    return id;
  }
  // ---------- initiatives ----------
  const LINK_KEYS = ['website', 'youtube', 'tiktok', 'x', 'facebook', 'linkedin', 'whatsapp', 'telegram'];
  const LOGO_MAX = 58000;
  function initLinks(raw) {
    const out = {};
    for (const k of LINK_KEYS) {
      let v = str(raw?.[k], 500);
      if (!v) continue;
      if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
      out[k] = safeLink(v);
    }
    return out;
  }
  async function initFields(b, cur = {}) {
    const name = str(b.name, 100);
    if (!name) fail(400, 'Initiative name is required.');
    let logo = cur.logo || null;
    if (b.logo !== undefined) { logo = imageData(b.logo); if (logo && logo.length > LOGO_MAX) logo = await fitImage(logo, LOGO_MAX, 320); }
    return { name, description: str(b.description, 3000), instagram: str(b.instagram, 100)?.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/$/, '') || null,
      links: initLinks(b.links), logo, order: Number.isInteger(cur.order) ? cur.order : 0 };
  }
  // Up to 5 leads per initiative; only registered accounts.
  async function initLeads(ids) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter(Boolean);
    if (list.length > 5) fail(400, 'An initiative can have up to 5 leads.');
    const people = await Promise.all(list.map(async id => {
      const s = await F.getDoc(d('directory/' + id));
      if (!s.exists()) fail(400, 'This person needs to create an account first.');
      return { id: s.id, name: s.data().name, email: s.data().email };
    }));
    return { lead_ids: people.map(x => x.id), leads: people };
  }
  function initRow(i) {
    const evs = [...events.values()].filter(e => e.initiative_id === i.id);
    return { id: i.id, hub_id: i.hub_id, name: i.name, description: i.description || null, instagram: i.instagram || null,
      links: i.links || {}, logo_url: i.logo || null, lead_ids: i.lead_ids || [], leads: i.leads || [], events_count: evs.length, upcoming: evs.filter(e => !isPast(e)).length,
      past_events: evs.filter(isPast).length, created_at: i.created_at };
  }
  const hubInits = hubId => [...inits.values()].filter(i => i.hub_id === hubId).map(initRow)
    .sort((a, b) => (inits.get(a.id).order || 0) - (inits.get(b.id).order || 0) || a.name.localeCompare(b.name));
  async function posterParts(raw) {
    const data = imageData(raw);
    if (!data) return null;
    return { poster: data.length > POSTER_MAX ? await fitImage(data, POSTER_MAX, 1400) : data, thumb: await fitImage(data, THUMB_MAX, 640) };
  }
  async function hubFields(b) {
    const name = str(b.name, 120), country = str(b.country, 80);
    if (!name || !country) fail(400, 'Hub name and country are required.');
    const coordinator_id = b.coordinator_id ? String(b.coordinator_id) : null;
    const coIds = [...new Set((Array.isArray(b.co_ids) ? b.co_ids : []).map(String))].filter(x => x && x !== coordinator_id);
    if (coIds.length > 10) fail(400, 'A hub can have up to 10 co-coordinators.');
    const lookup = async id => {
      const s = await F.getDoc(d('users/' + id));
      if (!s.exists() || s.data().disabled) fail(400, 'The selected coordinator does not exist.');
      return { id: s.id, ...s.data() };
    };
    const coordUser = coordinator_id ? await lookup(coordinator_id) : null;
    const coUsers = await Promise.all(coIds.map(lookup));
    const cardOf = x => ({ id: x.id, name: x.name, email: x.email, phone: x.phone || null });
    return {
      f: { name, name_ar: str(b.name_ar, 120), country, city: str(b.city, 80), description: str(b.description, 4000), instagram: str(b.instagram, 100),
        coordinator_id, coordinator: coordUser ? cardOf(coordUser) : null, co_ids: coIds, co: coUsers.map(cardOf) },
      team: [coordUser, ...coUsers].filter(Boolean),
    };
  }
  // Give the coordinator role to people assigned to a hub who were ordinary members.
  const promoteTeam = (B, team) => team.filter(x => x.role === 'user').forEach(x => B.update(d('users/' + x.id), { role: 'coordinator' }));

  // Cross-hub lookups use collection-group indexes (firestore.indexes.json). If those indexes are not
  // deployed yet, fall back to reading hub by hub / event by event so the app keeps working.
  const needsIndex = e => e && (e.code === 'failed-precondition' || /index/i.test(e.message || ''));
  const testNoIndex = () => { if (window.FIREBASE_EMULATOR?.noIndex) { const e = new Error('needs index'); e.code = 'failed-precondition'; throw e; } };
  async function docsOfUser(group, uid) {
    try {
      testNoIndex();
      return (await F.getDocs(F.query(F.collectionGroup(db, group), F.where('user_id', '==', uid)))).docs;
    } catch (e) {
      if (!needsIndex(e)) throw e;
      const refs = group === 'members' ? [...hubs.keys()].map(h => d(`hubs/${h}/members/${uid}`))
        : [...events.keys()].map(ev => d(`events/${ev}/registrations/${uid}`));
      return (await Promise.all(refs.map(r => F.getDoc(r).catch(() => null)))).filter(x => x && x.exists());
    }
  }
  // Firebase writes its account emails (verify, reset password) in the language set here: use the app's language.
  function emailLang() {
    try { auth.languageCode = JSON.parse(localStorage.getItem('alsharq-hubs-settings') || '{}').lang || 'en'; } catch { auth.languageCode = 'en'; }
  }
  async function pendingRequests() {
    try {
      testNoIndex();
      return (await F.getDocs(F.query(F.collectionGroup(db, 'members'), F.where('status', '==', 'pending')))).docs.map(x => x.data());
    } catch (e) {
      if (!needsIndex(e)) throw e;
      const lists = await Promise.all([...hubs.keys()].map(h => F.getDocs(F.query(col(`hubs/${h}/members`), F.where('status', '==', 'pending')))));
      return lists.flatMap(l => l.docs.map(x => x.data()));
    }
  }

  // Remove everything that belongs to an event.
  async function queueEventDelete(B, id) {
    const e = events.get(id) || {};
    const regs = await F.getDocs(col(`events/${id}/registrations`));
    regs.docs.forEach(r => { B.group(1); B.delete(r.ref); });
    B.group(4);
    if (e.has_attend_link) B.delete(d(`events/${id}/private/link`));
    if (e.has_poster) { B.delete(d('posters/' + id)); B.delete(d('thumbs/' + id)); }
    B.delete(d('events/' + id));
    thumbCache.delete(id);
  }
  // Remove a person's memberships and registrations, keeping the counters right.
  async function queueUserCleanup(B, uid) {
    const [mem, regs] = await Promise.all([docsOfUser('members', uid), docsOfUser('registrations', uid)]);
    for (const m of mem) {
      B.group(2); B.delete(m.ref);
      if (m.data().status === 'approved' && hubs.has(m.data().hub_id)) B.update(d('hubs/' + m.data().hub_id), { members_count: F.increment(-1) });
    }
    for (const r of regs) {
      if (!events.has(r.data().event_id)) continue;
      B.group(2); B.delete(r.ref);
      B.update(d('events/' + r.data().event_id), r.data().checked_in_at
        ? { registered_count: F.increment(-1), checked_in_count: F.increment(-1), ci_last: uid }
        : { registered_count: F.increment(-1) });
    }
  }

  const AUTH_ERRORS = {
    'auth/email-already-in-use': 'An account with this email already exists.',
    'auth/invalid-email': 'Name and a valid email are required.',
    'auth/weak-password': 'Password must be at least 8 characters.',
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/user-not-found': 'Wrong email or password.',
    'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again.',
    'auth/network-request-failed': 'Network error. Check your connection and try again.',
    'auth/requires-recent-login': 'Please sign out and sign in again, then retry.',
    'auth/unauthorized-domain': 'Google sign-in is not set up for this website yet.',
    'auth/operation-not-allowed': 'Google sign-in is not set up for this website yet.',
    'auth/account-exists-with-different-credential': 'This email already has an account. Sign in with your password.',
    'auth/popup-closed-by-user': 'Sign-in was cancelled.',
    'permission-denied': 'You do not have permission to do that.',
    'unavailable': 'Network error. Check your connection and try again.',
  };

  // ---------- routes: [method, pattern, handler(query, body, params, user), public?] ----------
  const ID = '([A-Za-z0-9_-]+)';
  const R = s => new RegExp('^' + s.replace(/:id/g, ID) + '$');
  const routes = [
    ['POST', R('/auth/signup'), async (_, b) => {
      const name = str(b.name, 100), email = str(b.email, 200)?.toLowerCase(), password = String(b.password || '');
      if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Name and a valid email are required.');
      if (password.length < 8) fail(400, 'Password must be at least 8 characters.');
      if (!str(b.country, 80)) fail(400, 'Please choose your country.');
      const cred = await F.createUserWithEmailAndPassword(auth, email, password);
      currentUser = cred.user;
      const country = str(b.country, 80);
      await F.setDoc(d('users/' + cred.user.uid), { name, email: cred.user.email, phone: str(b.phone, 40), country, city: null, bio: null,
        role: 'user', settings: cleanSettings(b.settings), created_at: sqlNow(), updated_at: sqlNow() });
      await F.setDoc(d('profiles/' + cred.user.uid), { name, avatar: null, country });
      await F.setDoc(d('directory/' + cred.user.uid), { name, email: cred.user.email });
      emailLang(); F.sendEmailVerification(cred.user).catch(() => {});
      meCache = null;
      return { ok: true };
    }, true],
    ['POST', R('/auth/google'), async (_, b) => {
      const provider = new F.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      let cred;
      try { cred = await F.signInWithPopup(auth, provider); }
      catch (e) {
        if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
          await F.signInWithRedirect(auth, provider); return { redirecting: true };
        }
        if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return { cancelled: true };
        throw e;
      }
      currentUser = cred.user; meCache = null;
      // first Google sign-in: create the account's profile
      if (!(await F.getDoc(d('users/' + cred.user.uid))).exists()) {
        const name = str(cred.user.displayName, 100) || (cred.user.email || 'Member').split('@')[0];
        await F.setDoc(d('users/' + cred.user.uid), { name, email: cred.user.email, phone: null, country: null, city: null, bio: null,
          role: 'user', settings: cleanSettings(b.settings), created_at: sqlNow(), updated_at: sqlNow() });
        await F.setDoc(d('profiles/' + cred.user.uid), { name, avatar: null, country: null });
        await F.setDoc(d('directory/' + cred.user.uid), { name, email: cred.user.email });
        return { ok: true, created: true };
      }
      return { ok: true };
    }, true],
    ['POST', R('/auth/login'), async (_, b) => {
      const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
      if (!email || !password) fail(400, 'Wrong email or password.');
      const cred = await F.signInWithEmailAndPassword(auth, email, password);
      currentUser = cred.user; meCache = null;
      return { ok: true };
    }, true],
    ['POST', R('/auth/logout'), async () => { await F.signOut(auth); currentUser = null; resetCaches(); return { ok: true }; }, true],
    ['POST', R('/auth/reset'), async (_, b) => {
      const email = String(b.email || '').trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Please enter a valid email.');
      emailLang();
      try { await F.sendPasswordResetEmail(auth, email); }
      catch (e) { if (e.code === 'auth/too-many-requests' || e.code === 'auth/network-request-failed') throw e; }
      return { ok: true }; // same answer whether or not the account exists
    }, true],
    ['POST', R('/auth/verify'), async () => { await me(); emailLang(); await F.sendEmailVerification(currentUser); return { ok: true }; }],

    ['GET', R('/me'), async () => {
      if (!currentUser) return { user: null };
      let u = await me(false);
      if (!u) { // account exists in Auth but its profile was never saved (e.g. interrupted sign-up)
        const name = str(currentUser.displayName, 100) || (currentUser.email || 'Member').split('@')[0];
        await F.setDoc(d('users/' + currentUser.uid), { name, email: currentUser.email, phone: null, country: null, city: null, bio: null,
          role: 'user', settings: null, created_at: sqlNow(), updated_at: sqlNow() });
        await F.setDoc(d('profiles/' + currentUser.uid), { name, avatar: null, country: null });
        await F.setDoc(d('directory/' + currentUser.uid), { name, email: currentUser.email });
        meCache = null; u = await me();
      }
      if (u.disabled) { await F.signOut(auth); currentUser = null; resetCaches(); fail(403, 'This account has been removed. Contact an admin if you think this is a mistake.'); }
      const owner = (await sha256(String(currentUser.email || '').toLowerCase())) === OWNER_HASH;
      if (owner && u.role !== 'super_admin') {
        if (!currentUser.emailVerified) await currentUser.reload().catch(() => {});
        if (currentUser.emailVerified) {
          await currentUser.getIdToken(true);
          await F.updateDoc(d('users/' + u.id), { role: 'super_admin' });
          meCache = null; u = await me();
        }
      }
      if (!localStorage.getItem('alsharq-dir-' + u.id)) {
        await F.setDoc(d('directory/' + u.id), dirEntry({ ...u, email: currentUser.email })).then(() => localStorage.setItem('alsharq-dir-' + u.id, '1')).catch(() => {});
      }
      await live();
      const [prof, mem, regs] = await Promise.all([
        profile(u.id),
        docsOfUser('members', u.id),
        docsOfUser('registrations', u.id),
      ]);
      const myEvents = regs.map(r => events.get(r.data().event_id)).filter(Boolean).map(eventRow)
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      return {
        user: { id: u.id, name: u.name, email: u.email, phone: u.phone || null, country: u.country || null, city: u.city || null, bio: u.bio || null,
          role: u.role, settings: u.settings || null, created_at: u.created_at, avatar_url: prof?.avatar || null,
          email_verified: !!currentUser.emailVerified, verify_for_admin: owner && !currentUser.emailVerified,
          providers: currentUser.providerData.map(x => x.providerId) },
        memberships: mem.map(m => ({ m: m.data(), h: hubs.get(m.data().hub_id) })).filter(x => x.h)
          .map(({ m, h }) => ({ status: m.status, id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city, tags: m.tags || [] })),
        coordinating: [...hubs.values()].filter(h => leads(u, h)).map(h => ({ id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city, tags: (h.lead_tags || {})[u.id] || [] })),
        leading: [...inits.values()].filter(i => (i.lead_ids || []).includes(u.id))
          .map(i => ({ id: i.id, name: i.name, logo_url: i.logo || null, hub_id: i.hub_id, hub_name: hubs.get(i.hub_id)?.name || '', hub_name_ar: hubs.get(i.hub_id)?.name_ar || null, country: hubs.get(i.hub_id)?.country || '' })),
        registrations: await withThumbs(myEvents),
      };
    }, true],
    ['PUT', R('/me'), async (q, b, p, u) => {
      const upd = {}, prof = await profile(u.id) || {};
      if (b.name !== undefined) { const n = str(b.name, 100); if (!n) fail(400, 'Name is required.'); upd.name = n; }
      if (b.country !== undefined && !str(b.country, 80)) fail(400, 'Please choose your country.');
      for (const k of ['phone', 'country', 'city']) if (b[k] !== undefined) upd[k] = str(b[k], k === 'phone' ? 40 : 80);
      if (b.bio !== undefined) upd.bio = str(b.bio, 600);
      if (b.settings !== undefined) upd.settings = cleanSettings(b.settings);
      let avatar = prof.avatar || null;
      if (b.avatar !== undefined) { avatar = imageData(b.avatar); if (avatar && avatar.length > AVATAR_MAX) avatar = await fitImage(avatar, AVATAR_MAX, 512); }
      if (Object.keys(upd).length) await F.updateDoc(d('users/' + u.id), { ...upd, updated_at: sqlNow() });
      const next = { ...u, ...upd };
      if (b.avatar !== undefined || upd.name || upd.country !== undefined) {
        await F.setDoc(d('profiles/' + u.id), { name: next.name, avatar, country: next.country || null });
        if (upd.name) await F.setDoc(d('directory/' + u.id), dirEntry(next));
        profileCache.delete(u.id);
      }
      // keep the contact card on hubs this person coordinates up to date
      if (upd.name || upd.phone !== undefined) {
        await live();
        for (const h of hubs.values()) if (h.coordinator_id === u.id)
          await F.updateDoc(d('hubs/' + h.id), { coordinator: { id: u.id, name: next.name, email: next.email, phone: next.phone || null } }).catch(() => {});
      }
      meCache = null;
      return { ok: true };
    }],
    ['PUT', R('/me/password'), async (q, b) => {
      if (String(b.next || '').length < 8) fail(400, 'Password must be at least 8 characters.');
      try { await F.reauthenticateWithCredential(currentUser, F.EmailAuthProvider.credential(currentUser.email, String(b.current || ''))); }
      catch (e) { if (e.code === 'auth/too-many-requests') throw e; fail(400, 'Your current password is not correct.'); }
      await F.updatePassword(currentUser, String(b.next));
      return { ok: true };
    }],
    ['DELETE', R('/me'), async (q, b, p, u) => {
      if (b.google) {
        try { await F.reauthenticateWithPopup(currentUser, new F.GoogleAuthProvider()); }
        catch (e) { if (e.code === 'auth/user-mismatch') fail(400, 'Please choose the same Google account you signed in with.'); throw e; }
      } else {
        try { await F.reauthenticateWithCredential(currentUser, F.EmailAuthProvider.credential(currentUser.email, String(b.password || ''))); }
        catch (e) { if (e.code === 'auth/too-many-requests') throw e; fail(400, 'Your current password is not correct.'); }
      }
      if (u.role === 'super_admin' && (await allUsers(true)).filter(x => x.role === 'super_admin').length <= 1)
        fail(400, 'You are the only super admin. Make someone else a super admin first.');
      await live();
      const B = batcher();
      await queueUserCleanup(B, u.id);
      B.group(3); B.delete(d('profiles/' + u.id)); B.delete(d('directory/' + u.id)); B.delete(d('users/' + u.id));
      await B.commit();
      await F.deleteUser(currentUser);
      currentUser = null; resetCaches();
      return { ok: true };
    }],
    ['GET', R('/users/search'), async (q, b, p, u) => {
      if (!isStaff(u)) fail(403, 'Not allowed.');
      const s = String(q.get('q') || '').trim().toLowerCase();
      if (s.length < 2) return [];
      return (await directory()).filter(x => String(x.name).toLowerCase().includes(s) || String(x.email).toLowerCase().includes(s))
        .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8).map(x => ({ id: x.id, name: x.name, email: x.email, avatar_url: null }));
    }],

    ['GET', R('/stats'), async () => {
      await live(); const evs = [...events.values()];
      return { hubs: hubs.size, countries: new Set([...hubs.values()].map(h => h.country)).size, upcoming: evs.filter(e => !isPast(e)).length, events: evs.length };
    }],
    ['GET', R('/countries'), async () => {
      await live(); const hs = [...hubs.values()], evs = [...events.values()];
      return [...new Set(hs.map(h => h.country))].sort().map(country => ({ country, hubs: hs.filter(h => h.country === country).length,
        upcoming: evs.filter(e => !isPast(e) && hubs.get(e.hub_id)?.country === country).length }));
    }],
    ['GET', R('/hubs'), async (q) => {
      await live();
      const scores = Object.fromEntries(hubScores().map(s => [s.id, s])), evs = [...events.values()];
      return [...hubs.values()].filter(h => !q.get('country') || h.country === q.get('country'))
        .sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))
        .map(h => ({ id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city, description: h.description, instagram: h.instagram,
          coordinator_name: h.coordinator?.name || null, score: scores[h.id].score, rank: scores[h.id].rank,
          events_count: scores[h.id].events_count, members_count: h.members_count || 0,
          upcoming: evs.filter(e => e.hub_id === h.id && !isPast(e)).length,
          initiatives: [...inits.values()].filter(i => i.hub_id === h.id).length }));
    }],
    ['GET', R('/hubs/:id'), async (q, b, [id], u) => {
      await live();
      const h = hubs.get(id) || fail(404, 'Hub not found.');
      const manage = canManage(u, id), score = hubScores().find(s => s.id === id);
      const [coordProf, coProfs, mine, members] = await Promise.all([
        profile(h.coordinator_id),
        Promise.all((h.co || []).map(c => profile(c.id))),
        F.getDoc(d(`hubs/${id}/members/${u.id}`)).then(snapData).catch(() => null),
        manage ? F.getDocs(col(`hubs/${id}/members`)).then(s => s.docs.map(x => x.data())) : null,
      ]);
      const evs = await withThumbs([...events.values()].filter(e => e.hub_id === id).map(eventRow)
        .sort((a, b) => b.starts_at.localeCompare(a.starts_at)));
      const leadTags = h.lead_tags || {};
      const hubTags = [...new Set([...Object.values(leadTags).flat(), ...(members || []).flatMap(m => m.tags || [])])];
      return { hub: { ...h }, coordinator: h.coordinator ? { ...h.coordinator, avatar_url: coordProf?.avatar || null, tags: leadTags[h.coordinator.id] || [] } : null,
        coCoordinators: (h.co || []).map((c, i) => ({ ...c, avatar_url: coProfs[i]?.avatar || null, tags: leadTags[c.id] || [] })), score, canManage: manage,
        myTags: [...(mine?.tags || []), ...(leadTags[u.id] || [])], hubTags,
        events: evs, myMembership: mine?.status || null, initiatives: hubInits(id),
        members: members ? members.map(m => ({ ...card(m), status: m.status, created_at: m.created_at, tags: m.tags || [] }))
          .sort((a, b) => b.status.localeCompare(a.status) || a.name.localeCompare(b.name)) : undefined,
        membersCount: h.members_count || 0 };
    }],
    ['GET', R('/events'), async (q) => {
      await live();
      const when = q.get('when') || 'upcoming';
      let list = [...events.values()].map(eventRow);
      if (q.get('country')) list = list.filter(e => e.country === q.get('country'));
      if (q.get('hub')) list = list.filter(e => e.hub_id === q.get('hub'));
      if (q.get('initiative')) list = list.filter(e => e.initiative_id === q.get('initiative'));
      if (when !== 'all') list = list.filter(e => (when === 'past') === isPast(e));
      return withThumbs(list.sort((a, b) => (when === 'past' ? -1 : 1) * a.starts_at.localeCompare(b.starts_at)).slice(0, 200));
    }],
    ['GET', R('/events/:id'), async (q, b, [id], u) => {
      await live();
      const e = events.get(id) || fail(404, 'Event not found.'), manage = canManageEvent(u, e);
      const regSnap = await F.getDoc(d(`events/${id}/registrations/${u.id}`)), registered = regSnap.exists();
      let ticket = null;
      if (registered) {
        const r = regSnap.data();
        ticket = { code: r.code || null, checked_in_at: r.checked_in_at || null };
        if (!r.code) { ticket.code = ticketCode(); await F.updateDoc(regSnap.ref, { code: ticket.code }).catch(() => { ticket.code = null; }); }
      }
      const ev = eventRow(e);
      const [link, poster, attendees, coordProf] = await Promise.all([
        (registered || manage) && e.has_attend_link ? F.getDoc(d(`events/${id}/private/link`)).then(s => s.data()?.attend_link || null).catch(() => null) : null,
        e.has_poster ? F.getDoc(d('posters/' + id)).then(s => s.data()?.data || null).catch(() => null) : null,
        manage ? F.getDocs(col(`events/${id}/registrations`)).then(s => s.docs.map(x => ({ ...card(x.data()), created_at: x.data().created_at, checked_in_at: x.data().checked_in_at || null }))
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) : undefined,
        profile(hubs.get(e.hub_id)?.coordinator_id),
      ]);
      ev.attend_link = link; ev.has_attend_link = !!e.has_attend_link; ev.poster_url = poster;
      const c = hubs.get(e.hub_id)?.coordinator;
      return { event: ev, registered, ticket, canManage: manage, attendees, coordinator: c ? { ...c, avatar_url: coordProf?.avatar || null } : null };
    }],
    ['GET', R('/leaderboard'), async () => { await live(); return { rules: { perEvent: POINTS_PER_EVENT, perAttendee: POINTS_PER_ATTENDEE }, hubs: hubScores() }; }],

    ['POST', R('/events/:id/register'), async (q, b, [id], u) => {
      await live();
      const evRef = d('events/' + id), regRef = d(`events/${id}/registrations/${u.id}`);
      const pre = events.get(id) || fail(404, 'Event not found.');
      const isMember = pre.members_only && !canManage(u, pre.hub_id)
        ? (await F.getDoc(d(`hubs/${pre.hub_id}/members/${u.id}`))).data()?.status === 'approved' : true;
      await F.runTransaction(db, async tx => {
        const es = await tx.get(evRef);
        if (!es.exists()) fail(404, 'Event not found.');
        const e = es.data();
        if (e.start_ms <= Date.now()) fail(400, 'This event has already happened.');
        if (!isMember) fail(403, 'This event is for hub members only. Request to join the hub first.');
        if ((await tx.get(regRef)).exists()) return;
        if (e.capacity && (e.registered_count || 0) >= e.capacity) fail(400, 'Sorry, this event is full.');
        tx.set(regRef, { user_id: u.id, event_id: id, hub_id: e.hub_id, name: u.name, email: u.email, phone: u.phone || null, country: u.country || null, created_at: sqlNow(), code: ticketCode() });
        tx.update(evRef, { registered_count: (e.registered_count || 0) + 1 });
      });
      return { ok: true };
    }],
    ['DELETE', R('/events/:id/register'), async (q, b, [id], u) => {
      const evRef = d('events/' + id), regRef = d(`events/${id}/registrations/${u.id}`);
      await F.runTransaction(db, async tx => {
        const [es, rs] = [await tx.get(evRef), await tx.get(regRef)];
        if (!rs.exists()) return;
        tx.delete(regRef);
        if (es.exists()) tx.update(evRef, rs.data().checked_in_at
          ? { registered_count: Math.max(0, (es.data().registered_count || 0) - 1), checked_in_count: Math.max(0, (es.data().checked_in_count || 0) - 1), ci_last: u.id }
          : { registered_count: Math.max(0, (es.data().registered_count || 0) - 1) });
      });
      return { ok: true };
    }],
    // ---------- push notifications (sent by the scheduled job in .github/workflows/notify.yml) ----------
    ['GET', R('/push/config'), async () => {
      const s = await F.getDoc(d('config/push_public')).catch(() => null);
      return { available: true, vapid_public: s?.data()?.vapid_public || null };
    }],
    ['POST', R('/push/subscribe'), async (q, b, _, u) => {
      const endpoint = str(b.endpoint, 1000), p256dh = str(b.p256dh, 200), auth = str(b.auth, 100);
      if (!endpoint || !/^https:\/\//.test(endpoint) || !p256dh || !auth) fail(400, 'This device could not be set up for notifications.');
      await F.setDoc(d('push_subs/' + await sha256Hex(endpoint)), { user_id: u.id, endpoint, p256dh, auth, created_at: sqlNow(), ua: str(b.ua, 200) || null });
      return { ok: true };
    }],
    ['DELETE', R('/push/subscribe'), async (q, b) => {
      const endpoint = str(b.endpoint, 1000);
      if (endpoint) await F.deleteDoc(d('push_subs/' + await sha256Hex(endpoint))).catch(() => {});
      return { ok: true };
    }],
    // ---------- check-in (the event's hub managers and initiative leads) ----------
    ['POST', R('/events/:id/checkin'), async (q, b, [id], u) => {
      await live();
      const e = events.get(id) || fail(404, 'Event not found.');
      if (!canManageEvent(u, e)) fail(403, 'Only the event’s organisers can check people in.');
      let snap;
      if (b.user_id) snap = await F.getDoc(d(`events/${id}/registrations/${b.user_id}`));
      else {
        const code = readTicket(b.code, id);
        snap = (await F.getDocs(F.query(col(`events/${id}/registrations`), F.where('code', '==', code)))).docs[0];
      }
      if (!snap?.exists()) fail(404, 'No registration matches this ticket.');
      const prof = await profile(snap.data().user_id), evRef = d('events/' + id);
      // a transaction, so two organisers scanning the same ticket count it once
      return F.runTransaction(db, async tx => {
        const [rs, es] = [await tx.get(snap.ref), await tx.get(evRef)];
        if (!rs.exists() || !es.exists()) fail(404, 'No registration matches this ticket.');
        const r = rs.data(), attendee = { ...card(r, prof?.avatar || null), checked_in_at: r.checked_in_at || null };
        if (r.checked_in_at) return { status: 'already', attendee };
        attendee.checked_in_at = sqlNow();
        tx.update(snap.ref, { checked_in_at: attendee.checked_in_at, checked_in_by: u.id });
        tx.update(evRef, { checked_in_count: (es.data().checked_in_count || 0) + 1, ci_last: r.user_id });
        return { status: 'checked_in', attendee };
      });
    }],
    ['DELETE', R('/events/:id/checkin/:id'), async (q, b, [id, uid], u) => {
      await live();
      const e = events.get(id) || fail(404, 'Event not found.');
      if (!canManageEvent(u, e)) fail(403, 'Only the event’s organisers can check people in.');
      const regRef = d(`events/${id}/registrations/${uid}`), evRef = d('events/' + id);
      await F.runTransaction(db, async tx => {
        const [rs, es] = [await tx.get(regRef), await tx.get(evRef)];
        if (!rs.exists() || !rs.data().checked_in_at || !es.exists()) return;
        tx.update(regRef, { checked_in_at: null, checked_in_by: null });
        tx.update(evRef, { checked_in_count: Math.max(0, (es.data().checked_in_count || 0) - 1), ci_last: uid });
      });
      return { ok: true };
    }],
    ['POST', R('/hubs/:id/join'), async (q, b, [id], u) => {
      await live(); hubs.get(id) || fail(404, 'Hub not found.');
      const ref = d(`hubs/${id}/members/${u.id}`);
      if (!(await F.getDoc(ref)).exists())
        await F.setDoc(ref, { user_id: u.id, hub_id: id, status: 'pending', name: u.name, email: u.email, phone: u.phone || null, country: u.country || null, created_at: sqlNow() });
      return { ok: true };
    }],
    ['DELETE', R('/hubs/:id/join'), async (q, b, [id], u) => {
      const ref = d(`hubs/${id}/members/${u.id}`), s = await F.getDoc(ref);
      if (!s.exists()) return { ok: true };
      const B = F.writeBatch(db); B.delete(ref);
      if (s.data().status === 'approved') B.update(d('hubs/' + id), { members_count: F.increment(-1) });
      await B.commit();
      return { ok: true };
    }],
    ['POST', R('/hubs/:id/events'), async (q, b, [hubId], u) => {
      await live(); hubs.get(hubId) || fail(404, 'Hub not found.');
      const iniId = eventInitiative(b, hubId);
      if (!canManage(u, hubId) && !leadsInit(u, iniId)) fail(403, 'Only this hub’s coordinator or an admin can add events.');
      const f = { ...eventFields(b), initiative_id: iniId }, link = safeLink(b.attend_link), poster = await posterParts(b.poster);
      const ref = F.doc(col('events'));
      const B = F.writeBatch(db);
      B.set(ref, { hub_id: hubId, ...f, has_attend_link: !!link, has_poster: !!poster, registered_count: 0, created_by: u.id, created_at: sqlNow(), updated_at: sqlNow() });
      if (link) B.set(d(`events/${ref.id}/private/link`), { hub_id: hubId, attend_link: link });
      if (poster) { B.set(d('posters/' + ref.id), { hub_id: hubId, data: poster.poster }); B.set(d('thumbs/' + ref.id), { hub_id: hubId, data: poster.thumb }); thumbCache.set(ref.id, poster.thumb); }
      await B.commit();
      return { id: ref.id };
    }],
    ['PUT', R('/events/:id'), async (q, b, [id], u) => {
      await live();
      const e = events.get(id) || fail(404, 'Event not found.');
      if (!canManageEvent(u, e)) fail(403, 'Not allowed.');
      const iniId = eventInitiative(b, e.hub_id);
      if (!canManage(u, e.hub_id) && !leadsInit(u, iniId)) fail(403, 'Pick an initiative you lead.');
      const f = { ...eventFields(b), initiative_id: iniId }, link = safeLink(b.attend_link);
      const B = F.writeBatch(db), upd = { ...f, has_attend_link: !!link, updated_at: sqlNow() };
      if (link) B.set(d(`events/${id}/private/link`), { hub_id: e.hub_id, attend_link: link }); else if (e.has_attend_link) B.delete(d(`events/${id}/private/link`));
      if (b.poster !== undefined) {
        const poster = await posterParts(b.poster);
        upd.has_poster = !!poster;
        if (poster) { B.set(d('posters/' + id), { hub_id: e.hub_id, data: poster.poster }); B.set(d('thumbs/' + id), { hub_id: e.hub_id, data: poster.thumb }); thumbCache.set(id, poster.thumb); }
        else if (e.has_poster) { B.delete(d('posters/' + id)); B.delete(d('thumbs/' + id)); thumbCache.delete(id); }
      }
      B.update(d('events/' + id), upd);
      await B.commit();
      return { ok: true };
    }],
    ['DELETE', R('/events/:id'), async (q, b, [id], u) => {
      await live();
      const e = events.get(id) || fail(404, 'Event not found.');
      if (!canManageEvent(u, e)) fail(403, 'Not allowed.');
      const B = batcher(); await queueEventDelete(B, id); await B.commit();
      return { ok: true };
    }],
    ['POST', R('/hubs/:id/members'), async (q, b, [hubId], u) => {
      await live(); hubs.get(hubId) || fail(404, 'Hub not found.');
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      const ts = await F.getDoc(d((isAdmin(u) ? 'users/' : 'directory/') + String(b.user_id || '_')));
      if (!ts.exists() || ts.data().disabled) fail(404, 'This person needs to create an account first.');
      const t = { id: ts.id, ...ts.data() }, ref = d(`hubs/${hubId}/members/${t.id}`), cur = await F.getDoc(ref);
      if (cur.exists() && cur.data().status === 'approved') return { ok: true };
      const B = F.writeBatch(db);
      if (cur.exists()) B.update(ref, { status: 'approved' });
      else B.set(ref, { user_id: t.id, hub_id: hubId, status: 'approved', name: t.name, email: t.email, phone: t.phone || null, country: t.country || null, created_at: sqlNow() });
      B.update(d('hubs/' + hubId), { members_count: F.increment(1) });
      await B.commit();
      return { ok: true };
    }],
    ['PUT', R('/hubs/:id/members/:id/tags'), async (q, b, [hubId, uid], u) => {
      await live();
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      const ref = d(`hubs/${hubId}/members/${uid}`);
      if (!(await F.getDoc(ref)).exists()) fail(404, 'Not a member of this hub.');
      await F.updateDoc(ref, { tags: cleanTags(b.tags) });
      return { ok: true };
    }],
    // Role tags for the hub's coordinator and co-coordinators (kept on the hub, shown on the hub page).
    ['PUT', R('/hubs/:id/leads/:id/tags'), async (q, b, [hubId, uid], u) => {
      await live();
      const h = hubs.get(hubId) || fail(404, 'Hub not found.');
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      if (h.coordinator_id !== uid && !(h.co_ids || []).includes(uid)) fail(400, 'Not a coordinator of this hub.');
      await F.updateDoc(d('hubs/' + hubId), { ['lead_tags.' + uid]: cleanTags(b.tags) });
      return { ok: true };
    }],
    ['PUT', R('/hubs/:id/members/:id'), async (q, b, [hubId, uid], u) => {
      await live();
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      const ref = d(`hubs/${hubId}/members/${uid}`), cur = await F.getDoc(ref);
      if (!cur.exists()) return { ok: true };
      const was = cur.data().status, B = F.writeBatch(db);
      if (b.status === 'approved') {
        if (was === 'approved') return { ok: true };
        B.update(ref, { status: 'approved' }); B.update(d('hubs/' + hubId), { members_count: F.increment(1) });
      } else {
        B.delete(ref);
        if (was === 'approved') B.update(d('hubs/' + hubId), { members_count: F.increment(-1) });
      }
      await B.commit();
      return { ok: true };
    }],

    ['GET', R('/requests/pending'), async (q, b, p, u) => {
      await live();
      const admin = ['admin', 'super_admin'].includes(u.role);
      const mine = [...hubs.values()].filter(h => admin || leads(u, h));
      if (!mine.length) return [];
      const list = admin ? await pendingRequests()
        : (await Promise.all(mine.map(h => F.getDocs(F.query(col(`hubs/${h.id}/members`), F.where('status', '==', 'pending'))).catch(() => null))))
          .flatMap(l => (l ? l.docs.map(x => x.data()) : []));
      const by = new Map();
      for (const m of list) if (hubs.has(m.hub_id)) by.set(m.hub_id, (by.get(m.hub_id) || 0) + 1);
      return [...by].map(([id, n]) => { const h = hubs.get(id); return { hub_id: id, hub_name: h.name, hub_name_ar: h.name_ar || null, country: h.country, n }; })
        .sort((a, b) => b.n - a.n || a.hub_name.localeCompare(b.hub_name));
    }],
    ['GET', R('/admin/overview'), async (q, b, p, u) => {
      needAdmin(u); await live();
      const scores = Object.fromEntries(hubScores().map(s => [s.id, s])), evs = [...events.values()];
      const [pending, users, regs] = await Promise.all([
        pendingRequests(),
        allUsers(true).then(async list => { await backfillDirectory(list).catch(() => {}); return list; }),
        F.getCountFromServer(F.collectionGroup(db, 'registrations')).then(r => r.data().count)
          .catch(() => [...events.values()].reduce((n, e) => n + (e.registered_count || 0), 0)),
      ]);
      return {
        hubs: [...hubs.values()].sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))
          .map(h => ({ ...h, coordinator_name: h.coordinator?.name || null, coordinator_email: h.coordinator?.email || null, ...scores[h.id] })),
        pending: pending.filter(m => hubs.has(m.hub_id))
          .map(m => ({ user_id: m.user_id, name: m.name, email: m.email, hub_id: m.hub_id, hub_name: hubs.get(m.hub_id).name, hub_name_ar: hubs.get(m.hub_id).name_ar || null, created_at: m.created_at })),
        totals: { users: users.length, admins: users.filter(isAdmin).length, members: [...hubs.values()].reduce((n, h) => n + (h.members_count || 0), 0), registrations: regs,
          events: evs.length, upcoming: evs.filter(e => !isPast(e)).length },
      };
    }],
    ['GET', R('/admin/users'), async (q, b, p, u) => {
      needSuper(u); await live();
      const all = (group, parents) => F.getDocs(F.collectionGroup(db, group)).then(s => s.docs).catch(async e => {
        if (!needsIndex(e)) throw e;
        return (await Promise.all(parents.map(p => F.getDocs(col(p))))).flatMap(s => s.docs);
      });
      const [users, mem, regs] = await Promise.all([allUsers(true),
        all('members', [...hubs.keys()].map(h => `hubs/${h}/members`)),
        all('registrations', [...events.keys()].map(e => `events/${e}/registrations`))]);
      const hubsOf = {}, regCount = {};
      mem.forEach(m => { const x = m.data(), h = hubs.get(x.hub_id); if (h) (hubsOf[x.user_id] ||= []).push(h.name + (x.status === 'pending' ? ' (pending)' : '')); });
      regs.forEach(r => { regCount[r.data().user_id] = (regCount[r.data().user_id] || 0) + 1; });
      return users.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map(x => ({ ...card(x), role: x.role, created_at: x.created_at, hubs: (hubsOf[x.id] || []).join(', ') || null, registrations: regCount[x.id] || 0 }));
    }],
    ['POST', R('/admin/hubs'), async (q, b, p, u) => {
      needAdmin(u);
      const { f, team } = await hubFields(b), ref = F.doc(col('hubs')), B = F.writeBatch(db);
      B.set(ref, { ...f, members_count: 0, created_by: u.id, created_at: sqlNow() });
      promoteTeam(B, team);
      await B.commit(); usersCache = null;
      return { id: ref.id };
    }],
    ['PUT', R('/admin/hubs/:id'), async (q, b, [id], u) => {
      needAdmin(u); await live(); hubs.get(id) || fail(404, 'Hub not found.');
      const { f, team } = await hubFields(b), B = F.writeBatch(db);
      B.update(d('hubs/' + id), f);
      promoteTeam(B, team);
      await B.commit(); usersCache = null;
      return { ok: true };
    }],
    // Coordinators edit their own hub's details (not its name, country or team).
    ['GET', R('/hubs/:id/initiatives'), async (q, b, [id], u) => {
      await live(); const all = canManage(u, id);
      return hubInits(id).map(i => ({ ...i, can_edit: all || leadsInit(u, i.id) }));
    }],
    ['GET', R('/initiatives/:id'), async (q, b, [id], u) => {
      await live();
      const i = inits.get(id) || fail(404, 'Initiative not found.'), h = hubs.get(i.hub_id) || {};
      const evs = await withThumbs([...events.values()].filter(e => e.initiative_id === id).map(eventRow)
        .sort((a, b) => b.starts_at.localeCompare(a.starts_at)));
      const leadProfs = await Promise.all((i.leads || []).map(x => profile(x.id)));
      const row = initRow(i);
      row.leads = row.leads.map((x, k) => ({ ...x, avatar_url: leadProfs[k]?.avatar || null }));
      return { initiative: row, hub: { id: h.id, name: h.name, name_ar: h.name_ar || null, country: h.country, city: h.city || null },
        canManage: canManage(u, i.hub_id), isLead: leadsInit(u, id), events: evs, siblings: hubInits(i.hub_id).filter(x => x.id !== id) };
    }],
    ['POST', R('/hubs/:id/initiatives'), async (q, b, [hubId], u) => {
      await live(); hubs.get(hubId) || fail(404, 'Hub not found.');
      if (!canManage(u, hubId)) fail(403, 'Not allowed.');
      if ([...inits.values()].filter(i => i.hub_id === hubId).length >= 30) fail(400, 'A hub can have up to 30 initiatives.');
      const f = { ...(await initFields(b)), ...(await initLeads(b.lead_ids)) };
      f.order = Math.max(0, ...[...inits.values()].filter(i => i.hub_id === hubId).map(i => i.order || 0)) + 1;
      const ref = F.doc(col('initiatives'));
      await F.setDoc(ref, { hub_id: hubId, ...f, created_by: u.id, created_at: sqlNow(), updated_at: sqlNow() });
      return { id: ref.id };
    }],
    ['PUT', R('/initiatives/:id'), async (q, b, [id], u) => {
      await live();
      const i = inits.get(id) || fail(404, 'Initiative not found.');
      const manager = canManage(u, i.hub_id);
      if (!manager && !leadsInit(u, id)) fail(403, 'Not allowed.');
      const f = await initFields(b, i);
      if (!manager) {
        // a lead edits the details only
        const { name, description, instagram, links, logo } = f;
        await F.updateDoc(d('initiatives/' + id), { name, description, instagram, links, logo, updated_at: sqlNow() });
        return { ok: true };
      }
      const team = b.lead_ids !== undefined ? await initLeads(b.lead_ids) : { lead_ids: i.lead_ids || [], leads: i.leads || [] };
      await F.setDoc(d('initiatives/' + id), { hub_id: i.hub_id, ...f, ...team, created_by: i.created_by || null, created_at: i.created_at || sqlNow(), updated_at: sqlNow() });
      return { ok: true };
    }],
    ['DELETE', R('/initiatives/:id'), async (q, b, [id], u) => {
      await live();
      const i = inits.get(id) || fail(404, 'Initiative not found.');
      if (!canManage(u, i.hub_id)) fail(403, 'Not allowed.');
      // its events stay, they just no longer belong to an initiative
      const B = batcher();
      [...events.values()].filter(e => e.initiative_id === id).forEach(e => { B.group(1); B.update(d('events/' + e.id), { initiative_id: null }); });
      B.group(1); B.delete(d('initiatives/' + id));
      await B.commit();
      return { ok: true };
    }],
    ['PUT', R('/hubs/:id'), async (q, b, [id], u) => {
      await live(); hubs.get(id) || fail(404, 'Hub not found.');
      if (!canManage(u, id)) fail(403, 'Not allowed.');
      await F.updateDoc(d('hubs/' + id), { city: str(b.city, 80), description: str(b.description, 4000), instagram: str(b.instagram, 100), updated_at: sqlNow() });
      return { ok: true };
    }],
    ['DELETE', R('/admin/hubs/:id'), async (q, b, [id], u) => {
      needAdmin(u); await live();
      const B = batcher();
      for (const e of [...events.values()].filter(x => x.hub_id === id)) await queueEventDelete(B, e.id);
      (await F.getDocs(col(`hubs/${id}/members`))).docs.forEach(m => { B.group(1); B.delete(m.ref); });
      [...inits.values()].filter(i => i.hub_id === id).forEach(i => { B.group(1); B.delete(d('initiatives/' + i.id)); });
      B.group(1); B.delete(d('hubs/' + id));
      await B.commit();
      return { ok: true };
    }],
    ['PUT', R('/admin/users/:id'), async (q, b, [id], u) => {
      needSuper(u);
      if (!ROLES.includes(b.role)) fail(400, 'Invalid role.');
      if (id === u.id) fail(400, 'You cannot change your own role.');
      await F.updateDoc(d('users/' + id), { role: b.role }); usersCache = null;
      return { ok: true };
    }],
    ['DELETE', R('/admin/users/:id'), async (q, b, [id], u) => {
      needSuper(u); await live();
      if (id === u.id) fail(400, 'You cannot delete yourself.');
      const ts = await F.getDoc(d('users/' + id));
      if (!ts.exists()) fail(404, 'Account not found.');
      if (ts.data().role === 'super_admin') fail(400, 'Remove super admin rights before deleting this account.');
      const B = batcher();
      await queueUserCleanup(B, id);
      for (const h of hubs.values()) {
        if (h.coordinator_id === id) { B.group(1); B.update(d('hubs/' + h.id), { coordinator_id: null, coordinator: null }); }
        if ((h.co_ids || []).includes(id)) {
          B.group(1);
          B.update(d('hubs/' + h.id), { co_ids: h.co_ids.filter(x => x !== id), co: (h.co || []).filter(c => c.id !== id) });
        }
      }
      B.group(3); B.delete(d('profiles/' + id)); B.delete(d('directory/' + id));
      B.update(d('users/' + id), { disabled: true, role: 'user' });
      await B.commit(); usersCache = null;
      return { ok: true };
    }],
  ];

  async function request(path, { method = 'GET', body } = {}) {
    await init();
    const [p, qs] = path.split('?');
    const query = new URLSearchParams(qs || '');
    for (const [m, re, fn, isPublic] of routes) {
      const match = m === method && p.match(re);
      if (!match) continue;
      try {
        const u = isPublic ? null : await me();
        const data = await fn(query, body || {}, match.slice(1), u);
        if (method !== 'GET') { meCache = null; }
        return data ?? {};
      } catch (err) {
        if (err instanceof HttpError) throw new Error(err.message);
        const code = err && err.code;
        if (code && AUTH_ERRORS[code]) throw new Error(AUTH_ERRORS[code]);
        console.error(err);
        throw new Error('Something went wrong.');
      }
    }
    throw new Error('Not found');
  }

  window.FirebaseAPI = { request, init };
})();
