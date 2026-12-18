# Al Sharq Hubs

One place to explore every Al Sharq Youth hub, see all their activities, and register for events. No more following a dozen Instagram pages.

## What it does

| Who | Can do |
|---|---|
| **Member** | Signs in, browses hubs by country, sees each hub's upcoming events and its **coordinator**, registers for events, requests to join hubs, and edits their profile and settings |
| **Coordinator** | Manages their own hub: create, edit or delete events (with poster, description, start and end time, location, capacity and link to attend), add registered users as members, approve join requests, edit the hub's city, Instagram and description, and export registrations as CSV |
| **Co-coordinator** | Same powers as the coordinator over that hub. Admins add up to 10 per hub |
| **Admin** | Creates hubs, assigns coordinators and co-coordinators, adds members (people who already have an account) and creates events in any hub |
| **Super admin** | Everything an admin can do, plus sees **every account** and makes people admins (or removes admin rights) |

The app requires an account: opening the link takes people to the sign-in page first.

The link to attend an event is shown only to people who have registered for it, and to the hub's managers.

Member lists are private. Only admins and that hub's coordinator can see them. Everyone else sees only the coordinator.

**Initiatives:** each hub can run ongoing initiatives (for example *Pal History* or *Our Story*). An initiative has its own page with a logo, description, Instagram and other links (website, YouTube, TikTok, X, Facebook, LinkedIn, WhatsApp, Telegram), and lists its events. When creating an event, coordinators can pick which initiative it belongs to. The hub's coordinators and admins manage initiatives; everyone signed in can see them. Each initiative can have up to 5 **initiative leads**, picked by the hub's coordinators: a lead can edit that initiative's details and create, edit and delete its events (and see who registered), but cannot manage the hub's members, other events, or who the leads are.

**QR check-in:** everyone who registers for an event gets a ticket: a QR code with a short backup code (like `K7P2-9XQM`), under **Show my ticket** on the event page. At the door, the event's organisers (the hub's coordinators, admins and the initiative's leads) press **Scan tickets** and point their phone camera at each ticket. The scanner shows who it is and whether they were already checked in, and it also accepts the code typed by hand. Organisers can also check people in, or undo it, straight from the registrations list, which shows how many have arrived and can be searched. Members see "You're checked in" on the event page, and the CSV export includes the check-in time. A ticket only works for its own event.

**Push notifications:** admins and coordinators can turn on notifications under **Settings > Notifications**, on each phone or computer they want them on. They then get a notification when someone asks to join a hub they manage (admins hear about every hub), in their own language; tapping it opens the requests. On iPhone and iPad, add the app to the Home Screen first (Share > Add to Home Screen) and open it from there. The Firebase free plan has no server functions, so `.github/workflows/notify.yml` checks for new requests every 5 minutes and sends the notifications with `scripts/notify.mjs` (GitHub may start these runs a few minutes late). On its first run it creates the push keys and keeps them in Firestore, where no app user can read the private one. GitHub pauses scheduled workflows in a repository with no commits for 60 days; re-enable it under Actions if that happens.

**Roles inside a hub:** coordinators can give members (and themselves) one or more role tags, such as *Social media* or *Session mentor*, and filter the member list by role.

**Activity score (leaderboard):** a hub gets **10 points for every event it has held**, plus **1 point for every person checked in** at a past event (see QR check-in). Registering alone earns no points. Upcoming events add points once they have happened, so nobody can climb the ranking by posting events that never take place. You can change both values at the top of `server.js`.

## Live app

**https://mo-badawi.github.io/al-sharq-hubs/**

The site is hosted on GitHub Pages, and its data lives in **Firebase** (project `al-sharq-youth`, free Spark plan):

- **Firebase Authentication** handles accounts: email and password, password reset and email verification.
- **Cloud Firestore** stores hubs, events, memberships, registrations, posters and profile photos.
- **`firestore.rules`** enforces the roles and privacy rules on Google's side, so they hold even if someone bypasses the website.

The first super admin is the account whose email matches the SHA-256 hash in `firestore.rules`. It is promoted automatically once that email is verified. The address itself is not stored in the code.

### Deploying

- **Website:** every push to `main` publishes the `public/` folder to GitHub Pages (`.github/workflows/pages.yml`).
- **Security rules and indexes:** pushes that change `firestore.rules` or `firestore.indexes.json` deploy them to Firebase (`.github/workflows/firebase.yml`). This needs the `FIREBASE_SERVICE_ACCOUNT` repository secret.
- **Firebase SDK:** it is bundled into `public/vendor/firebase.js`. Rebuild it with `npm run build:firebase` after updating the `firebase` package.

### Free plan limits

The Spark plan allows 50,000 document reads and 20,000 writes per day, which is plenty for a youth network. Each visit reads the hubs and events once, then only changes. If the app ever outgrows that, switching the project to the Blaze plan costs cents per month at this size.

## Settings

From the profile menu, **Settings** lets each person choose:

- **Language:** English, Arabic (right to left) or Turkish. In Arabic a hub is a **ديوان** (hubs: **دواوين**), and hub names follow: "Palestine Hub" shows as "ديوان فلسطين", "Doha Hub" as "ديوان الدوحة". Name a hub "<country or city> Hub" in English and the Arabic name is made for you; admins can also type their own **Arabic name** in the hub form, which then wins.
- **Appearance:** light, dark or follow the system
- **Colour-blind mode:** red–green or blue–yellow safe colours, with icons and underlines so status never depends on colour alone
- **Sound effects** and **animations:** on or off

Settings are saved on the device and synced to the account.

## Run it with your own server (optional)

The app also includes a self-contained Node server with SQLite, for hosting without Firebase. When the page is served by this server, it uses the server instead of Firebase.

Requires **Node.js 22.5 or newer** (it uses Node's built-in SQLite, so there are no native packages to install).

```bash
npm install
npm start            # http://localhost:3000
```

On first start the app creates:
- the **super admin** account: `admin@alsharq.org` / `ChangeMe123!` (set `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `ADMIN_NAME` to choose your own)
- **sample** demo hubs, coordinators, members and events (password `demo1234`), so you can try it out. To start empty, run with `SEED_DEMO=false`.

### Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `NODE_ENV` | Set to `production` when live (secure cookies; requires `SESSION_SECRET`) |
| `SESSION_SECRET` | **Required in production**: a long random string used to sign login cookies |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | The super admin account, created only when the database is empty |
| `SEED_DEMO` | `false` to skip the sample data |
| `DATA_DIR` | Where the SQLite database file is stored (default `./data`) |

To start from scratch, stop the server and delete the `data/` folder.

## Going live on your own server

1. Deploy with `NODE_ENV=production`, `SEED_DEMO=false`, your own `ADMIN_EMAIL`, a strong `ADMIN_PASSWORD` and a `SESSION_SECRET`.
2. Sign in as the super admin. Under **Admin → Accounts**, make your team admins.
3. Create each hub (**Admin → Hubs → New hub**). Coordinators create an account first, then get assigned to their hub, which gives them the coordinator role automatically.

Any Node host with a persistent disk works (Railway, Render, Fly.io or a VPS). Point `DATA_DIR` at the persistent volume.

## Structure

```
server.js     Express API: auth, hubs, events, registrations, scoring, admin
db.js         SQLite schema and password hashing
seed.js       First admin and sample data
firestore.rules         Firebase security rules (roles, privacy, counters)
scripts/notify.mjs      Push notification sender (run by .github/workflows/notify.yml)
firestore.indexes.json  Firestore indexes
public/       Frontend (plain HTML, CSS and JS)
  app.js      Single-page app (routing, screens, forms)
  sw.js       Service worker that shows push notifications
  firebase-api.js     Backend on Firebase Auth + Firestore
  firebase-config.js  Firebase project settings (public by design)
  vendor/     Bundled Firebase SDK (Apache-2.0), QR code maker (qrcode-generator, MIT) and QR reader (jsQR, Apache-2.0)
  i18n.js     Arabic and Turkish translations
  sound.js    Sound effects (Web Audio, no audio files)
  local-api.js  Offline demo backend (used only when no Firebase config is present)
  img/        Al Sharq Youth logo and app icons
  flags/      Country flag SVGs from flag-icons (MIT, see flags/LICENSE)
```
