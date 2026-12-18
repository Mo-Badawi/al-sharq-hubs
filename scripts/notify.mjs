// Sends push notifications for new hub join requests.
// Run every few minutes by .github/workflows/notify.yml with GOOGLE_APPLICATION_CREDENTIALS pointing at a
// service-account key. The Firebase free plan has no server functions, so this scheduled job is the sender.
//
// Who is notified: the hub's coordinator and co-coordinators, and every admin and super admin,
// on each device where they turned notifications on (Settings > Notifications in the app).
//
// The Web Push keys (VAPID) are made on the first run and kept in Firestore:
//   config/push_private  { public_key, private_key }   no app user can read it (rules deny it)
//   config/push_public   { vapid_public }              signed-in users read it to subscribe
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import webpush from 'web-push';

const PROJECT = 'al-sharq-youth';
const SITE = 'https://mo-badawi.github.io/al-sharq-hubs/';
const MAX_AGE_HOURS = 72; // older requests are not announced (for example the first time this runs)
const DRY = process.argv.includes('--dry-run');
// RESEND=1 (a manual run with "resend" ticked) announces every pending request of the last 72 hours again.
const RESEND = process.env.RESEND === 'true' || process.env.RESEND === '1';

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore();

// ---------- keys ----------
const privRef = db.doc('config/push_private'), pubRef = db.doc('config/push_public');
let keys = (await privRef.get()).data();
if (!keys?.private_key) {
  const k = webpush.generateVAPIDKeys();
  keys = { public_key: k.publicKey, private_key: k.privateKey, created_at: new Date().toISOString() };
  await privRef.set(keys);
  console.log('Created the push keys.');
}
if ((await pubRef.get()).data()?.vapid_public !== keys.public_key) await pubRef.set({ vapid_public: keys.public_key });
webpush.setVapidDetails(SITE, keys.public_key, keys.private_key);

// ---------- hub names in Arabic, as the app shows them ----------
const sandbox = { window: {} };
vm.runInNewContext(readFileSync(new URL('../public/i18n.js', import.meta.url), 'utf8'), sandbox);
const AR_CITIES = sandbox.window.I18N.cities;
const EN = new Intl.DisplayNames(['en'], { type: 'region' }), AR = new Intl.DisplayNames(['ar'], { type: 'region' });
const CODE = {};
for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
  const c = String.fromCharCode(a, b);
  try { const n = EN.of(c); if (n && n !== c) CODE[n.toLowerCase()] = c; } catch { /* not a region */ }
}
Object.assign(CODE, { palestine: 'PS', turkey: 'TR', türkiye: 'TR' });
const arCountry = n => { const c = CODE[String(n || '').toLowerCase()]; return c === 'PS' ? 'فلسطين' : c ? AR.of(c) : null; };
function hubAr(h) {
  if (h.name_ar) return h.name_ar;
  const m = String(h.name || '').match(/^(.*?)[\s-]*\b(?:hub|merkezi?)$/i);
  if (!m) return h.name;
  const x = m[1].trim();
  return 'ديوان ' + (AR_CITIES[x.toLowerCase()] || arCountry(x) || x);
}

// ---------- the words ----------
const TEXT = {
  en: { one: 'New join request', many: n => `${n} new join requests`, body: (p, h) => `${p} asked to join ${h}.`, more: n => `and ${n} more`, hub: h => h.name },
  ar: { one: 'طلب انضمام جديد', many: n => (n === 2 ? 'طلبا انضمام جديدان' : `${n} طلبات انضمام جديدة`), body: (p, h) => `${p} طلب الانضمام إلى ${h}.`, more: n => `و${n} غيرها`, hub: hubAr },
  tr: { one: 'Yeni katılma isteği', many: n => `${n} yeni katılma isteği`, body: (p, h) => `${p}, ${h} merkezine katılmak istiyor.`, more: n => `ve ${n} kişi daha`, hub: h => h.name },
};
function message(lang, items, isAdmin) {
  const L = TEXT[lang] || TEXT.en;
  const title = items.length === 1 ? L.one : L.many(items.length);
  const lines = items.slice(0, 3).map(({ req, hub }) => L.body(req.name || req.email || '?', L.hub(hub)));
  if (items.length > 3) lines.push(L.more(items.length - 3));
  const hubs = new Set(items.map(i => i.hub.id));
  const url = isAdmin || hubs.size > 1 ? '#/admin?tab=requests' : `#/hub/${[...hubs][0]}?tab=requests`;
  return { title, body: lines.join('\n'), url, tag: 'join-requests', lang };
}

// ---------- new requests ----------
const toMs = s => Date.parse(String(s).replace(' ', 'T') + 'Z');
const pending = (await db.collectionGroup('members').where('status', '==', 'pending').get()).docs.map(x => x.data());
const done = new Map((await db.collection('notified').get()).docs.map(x => [x.id, x.data()]));
const fresh = [], stillPending = new Set(), w = db.batch();
let writes = 0;
for (const m of pending) {
  const id = `${m.hub_id}_${m.user_id}`;
  stillPending.add(id);
  if (!RESEND && done.get(id)?.created_at === m.created_at && !done.get(id)?.failed) continue; // already announced
  if (Date.now() - toMs(m.created_at) > MAX_AGE_HOURS * 3600e3) {         // too old to announce
    w.set(db.doc('notified/' + id), { created_at: m.created_at, skipped: true }); writes++;
    continue;
  }
  fresh.push({ id, req: m });
}
for (const id of done.keys()) if (!stillPending.has(id)) { w.delete(db.doc('notified/' + id)); writes++; } // approved or declined
console.log(`${pending.length} pending request(s), ${fresh.length} new. ${(await db.collection('push_subs').count().get()).data().count} device(s) signed up in total.`);

if (fresh.length) {
  // ---------- who hears about each request ----------
  const hubIds = [...new Set(fresh.map(f => f.req.hub_id))];
  const hubs = new Map((await db.getAll(...hubIds.map(h => db.doc('hubs/' + h)))).filter(s => s.exists).map(s => [s.id, { id: s.id, ...s.data() }]));
  const admins = (await db.collection('users').where('role', 'in', ['admin', 'super_admin']).get()).docs
    .filter(s => !s.data().disabled).map(s => s.id);
  const inbox = new Map(); // user id -> [{ req, hub }]
  for (const { req } of fresh) {
    const hub = hubs.get(req.hub_id); if (!hub) continue;
    const to = new Set([hub.coordinator_id, ...(hub.co_ids || []), ...admins].filter(Boolean));
    to.delete(req.user_id);
    for (const uid of to) (inbox.get(uid) || inbox.set(uid, []).get(uid)).push({ req, hub });
  }
  const uids = [...inbox.keys()];
  const users = new Map(uids.length ? (await db.getAll(...uids.map(u => db.doc('users/' + u)))).filter(s => s.exists).map(s => [s.id, s.data()]) : []);
  const subs = [];
  for (let i = 0; i < uids.length; i += 30) {
    subs.push(...(await db.collection('push_subs').where('user_id', 'in', uids.slice(i, i + 30)).get()).docs);
  }
  console.log(`${uids.length} person(s) to tell, ${subs.length} device(s) with notifications on.`);

  // ---------- send ----------
  let sent = 0, gone = 0, failed = 0;
  for (const s of subs) {
    const sub = s.data(), u = users.get(sub.user_id);
    if (!u || u.disabled) { if (!DRY) await s.ref.delete(); gone++; continue; }
    const payload = message(u.settings?.lang || 'en', inbox.get(sub.user_id), ['admin', 'super_admin'].includes(u.role));
    if (DRY) { console.log('would send', sub.user_id, JSON.stringify(payload)); continue; }
    const target = { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, body = JSON.stringify(payload);
    const host = (() => { try { return new URL(sub.endpoint).host; } catch { return '?'; } })();
    try {
      try { await webpush.sendNotification(target, body, { TTL: 24 * 3600, urgency: 'high' } /* no Topic header: Apple refuses it (BadWebPushTopic) */); }
      catch (e) {
        if (e.statusCode !== 400) throw e;
        // some push services refuse optional headers: try once more with the plain message
        console.log(`${host} refused the message (400 ${String(e.body || '').slice(0, 200)}), trying again without extra headers.`);
        await webpush.sendNotification(target, body, { TTL: 24 * 3600 });
      }
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { await s.ref.delete(); gone++; } // the device turned notifications off
      else { failed++; console.log(`Send failed for one device at ${host}: ${e.statusCode || ''} ${String(e.body || e.message || '').slice(0, 200)}`); }
    }
  }
  console.log(`Sent ${sent}, removed ${gone} old device(s), ${failed} failed.`);
  // if nothing could be delivered, try these requests again on the next run (until they are 72 hours old)
  const allFailed = failed > 0 && sent === 0;
  for (const f of fresh) { w.set(db.doc('notified/' + f.id), { created_at: f.req.created_at, at: new Date().toISOString(), ...(allFailed ? { failed: true } : {}) }); writes++; }
}
if (writes && !DRY) await w.commit();
