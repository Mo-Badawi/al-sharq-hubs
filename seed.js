// Creates the first super admin account, and optional demo data so the app isn't empty.
// Demo data is SAMPLE content — replace it with your real hubs from the admin panel.
const { db, hashPassword } = require('./db');

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@alsharq.org').toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeMe123!';

function ensureSeed({ force = false } = {}) {
  const hasUsers = db.prepare('SELECT COUNT(*) c FROM users').get().c > 0;
  if (hasUsers && !force) return;

  if (!db.prepare('SELECT id FROM users WHERE email=?').get(ADMIN_EMAIL)) {
    db.prepare("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'super_admin')")
      .run(process.env.ADMIN_NAME || 'Super Admin', ADMIN_EMAIL, hashPassword(ADMIN_PASSWORD));
    console.log(`Super admin account created: ${ADMIN_EMAIL}`);
  }
  if (process.env.SEED_DEMO === 'false') return;
  if (db.prepare('SELECT COUNT(*) c FROM hubs').get().c > 0) return;

  const pw = hashPassword('demo1234');
  const addUser = (name, email, country, role = 'user') =>
    Number(db.prepare('INSERT INTO users (name,email,phone,country,password_hash,role) VALUES (?,?,?,?,?,?)')
      .run(name, email, '+000 0000 0000', country, pw, role).lastInsertRowid);

  addUser('Hub Admin', 'admin2@demo.alsharq.org', 'Qatar', 'admin');
  const hubs = [
    ['Doha Hub', 'Qatar', 'Doha', 'The founding hub — leadership circles, policy dialogues and community volunteering across Doha.', '@alsharq.doha', 'Coordinator Doha'],
    ['Istanbul Hub', 'Türkiye', 'Istanbul', 'Students and young professionals in Istanbul running reading clubs, workshops and city meetups.', '@alsharq.istanbul', 'Coordinator Istanbul'],
    ['Ankara Hub', 'Türkiye', 'Ankara', 'Ankara’s youth network focused on research, debate and public-policy simulations.', '@alsharq.ankara', 'Coordinator Ankara'],
    ['Amman Hub', 'Jordan', 'Amman', 'Community-driven hub hosting dialogue sessions, skills bootcamps and outreach programs.', '@alsharq.amman', 'Coordinator Amman'],
    ['Kuala Lumpur Hub', 'Malaysia', 'Kuala Lumpur', 'Connecting Arab and Southeast-Asian youth through cultural exchange and entrepreneurship.', '@alsharq.kl', 'Coordinator KL'],
    ['London Hub', 'United Kingdom', 'London', 'Diaspora youth in the UK — panels, career talks and networking evenings.', '@alsharq.london', 'Coordinator London'],
  ];
  const kinds = [
    ['Leadership Workshop', 'Workshop'], ['Book Club: Modern Arab Thought', 'Reading Club'], ['Policy Simulation', 'Simulation'],
    ['Community Volunteering Day', 'Volunteering'], ['Networking Evening', 'Networking'], ['Panel: Youth & the Future of the Region', 'Panel'],
    ['Debate Night', 'Debate'], ['Career Talk with Alumni', 'Talk'],
  ];
  const day = 864e5, now = Date.now();
  const links = ['https://meet.google.com/', 'https://zoom.us/', null];
  const iso = t => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

  hubs.forEach(([name, country, city, desc, ig, coordName], hi) => {
    const coordId = addUser(coordName, `coordinator${hi + 1}@demo.alsharq.org`, country, 'coordinator');
    const hubId = Number(db.prepare('INSERT INTO hubs (name,country,city,description,instagram,coordinator_id) VALUES (?,?,?,?,?,?)')
      .run(name, country, city, desc, ig, coordId).lastInsertRowid);

    const memberIds = [];
    for (let m = 0; m < 4 + (hi % 3) * 2; m++) {
      const uid = addUser(`Member ${hi + 1}-${m + 1}`, `member${hi + 1}_${m + 1}@demo.alsharq.org`, country);
      memberIds.push(uid);
      db.prepare('INSERT INTO memberships (user_id,hub_id,status) VALUES (?,?,?)').run(uid, hubId, m === 0 ? 'pending' : 'approved');
    }
    // Varying activity so the leaderboard has a spread.
    const nPast = [6, 4, 2, 5, 3, 1][hi], nFuture = [3, 2, 1, 2, 2, 1][hi];
    for (let e = 0; e < nPast + nFuture; e++) {
      const [title, cat] = kinds[(hi + e) % kinds.length];
      const t = e < nPast ? now - (e + 1) * 9 * day : now + (e - nPast + 1) * 6 * day + hi * day;
      const d = new Date(t); d.setUTCHours(15 + (e % 3), 0, 0, 0);
      const end = new Date(d.getTime() + 2 * 36e5);
      const evId = Number(db.prepare(`INSERT INTO events (hub_id,title,description,category,location,attend_link,starts_at,ends_at,capacity,members_only,created_by,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(hubId, title, `${title} organised by the ${name}. Open to everyone interested — come meet the community!`,
        cat, `${city} — venue shared after registration`, links[e % 3], iso(d), iso(end), e % 3 === 0 ? 30 : null, 0, coordId, iso(now)).lastInsertRowid);
      memberIds.slice(0, (e % memberIds.length) + 1).forEach(uid => {
        if (memberIds.indexOf(uid) > 0) db.prepare('INSERT OR IGNORE INTO registrations (event_id,user_id) VALUES (?,?)').run(evId, uid);
      });
    }
  });
  console.log('Demo data created (6 sample hubs). Demo accounts use password: demo1234');
}

module.exports = { ensureSeed };
if (require.main === module) ensureSeed({ force: true });
