# Al Sharq Hubs

One place to explore every Al Sharq Youth hub, see all their activities, and register for events. No more following a dozen Instagram pages.

## What it does

| Who | Can do |
|---|---|
| **Member** | Signs in, browses hubs by country, sees each hub's upcoming events and its **coordinator**, registers for events, requests to join hubs, and edits their profile and settings |
| **Coordinator** | Manages their own hub: create, edit or delete events (with poster, description, start and end time, location, capacity and link to attend), add registered users as members, approve join requests, and export registrations as CSV |
| **Admin** | Creates hubs, assigns coordinators, adds members (people who already have an account) and creates events in any hub |
| **Super admin** | Everything an admin can do, plus sees **every account** and makes people admins (or removes admin rights) |

The app requires an account: opening the link takes people to the sign-in page first.

The link to attend an event is shown only to people who have registered for it, and to the hub's managers.

Member lists are private. Only admins and that hub's coordinator can see them. Everyone else sees only the coordinator.

**Activity score (leaderboard):** a hub gets **10 points for every event it has held**, plus **1 point for every person who attended** a past event. Upcoming events add points once they have happened, so nobody can climb the ranking by posting events that never take place. You can change both values at the top of `server.js`.

## Live demo

**https://mo-badawi.github.io/al-sharq-hubs/**

GitHub Pages can only host static files, so this version runs its backend in the browser (`public/local-api.js`) with sample data. Everything works, but each visitor's sign-ups, registrations and edits are saved **on their own device only**, so people don't see each other's data. The sign-in page has one-click demo buttons for **super admin, admin, coordinator and member**. For the real, shared app, run the Node server below on a host such as Render or Railway. The same frontend switches to it automatically.

## Settings

From the profile menu, **Settings** lets each person choose:

- **Language:** English, Arabic (right to left) or Turkish
- **Appearance:** light, dark or follow the system
- **Colour-blind mode:** red–green or blue–yellow safe colours, with icons and underlines so status never depends on colour alone
- **Sound effects** and **animations:** on or off

Settings are saved on the device and synced to the account.

## Run it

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

## Going live (real data)

1. Deploy with `NODE_ENV=production`, `SEED_DEMO=false`, your own `ADMIN_EMAIL`, a strong `ADMIN_PASSWORD` and a `SESSION_SECRET`.
2. Sign in as the super admin. Under **Admin → Accounts**, make your team admins.
3. Create each hub (**Admin → Hubs → New hub**). Coordinators create an account first, then get assigned to their hub, which gives them the coordinator role automatically.

Any Node host with a persistent disk works (Railway, Render, Fly.io or a VPS). Point `DATA_DIR` at the persistent volume.

## Structure

```
server.js     Express API: auth, hubs, events, registrations, scoring, admin
db.js         SQLite schema and password hashing
seed.js       First admin and sample data
public/       Frontend (plain HTML, CSS and JS; no build step)
  app.js      Single-page app (routing, screens, forms)
  i18n.js     Arabic and Turkish translations
  sound.js    Sound effects (Web Audio, no audio files)
  local-api.js  In-browser backend used on GitHub Pages
  img/        Al Sharq Youth logo and app icons
  flags/      Country flag SVGs from flag-icons (MIT, see flags/LICENSE)
```
