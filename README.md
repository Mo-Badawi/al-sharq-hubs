# Al Sharq Hubs

One place to explore every Al Sharq Youth hub, see all their activities, and register for events. No more following a dozen Instagram pages.

## What it does

| Who | Can do |
|---|---|
| **Guest** (not signed in) | Browse hubs by country, see every hub's events, the leaderboard and the **hub coordinator** |
| **User** (signed up) | All of the above, plus register for events and request to join a hub |
| **Coordinator** | Manage their own hub: add, edit or delete events, add members directly or approve join requests, see their hub's members and event registrations |
| **Admin** | Everything: all hubs, members, accounts, countries and registrations; create hubs; assign coordinators; change roles; delete accounts |

Member lists are private. Only admins and that hub's coordinator can see them. Everyone else sees only the coordinator.

**Activity score (leaderboard):** a hub gets **10 points for every event it has held**, plus **1 point for every person who attended** a past event. Upcoming events add points once they have happened, so nobody can climb the ranking by posting events that never take place. You can change both values at the top of `server.js`.

## Live demo

**https://mo-badawi.github.io/al-sharq-hubs/**

GitHub Pages can only host static files, so this version runs its backend in the browser (`public/local-api.js`) with sample data. Everything works, but each visitor's sign-ups, registrations and edits are saved **on their own device only**, so people don't see each other's data. The sign-in page has one-click **Try as admin / coordinator / member** buttons. For the real, shared app, run the Node server below on a host such as Render or Railway. The same frontend switches to it automatically.

## Run it

Requires **Node.js 22.5 or newer** (it uses Node's built-in SQLite, so there are no native packages to install).

```bash
npm install
npm start            # http://localhost:3000
```

On first start the app creates:
- an admin account: `admin@alsharq.org` / `ChangeMe123!` (set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to choose your own)
- **sample** demo hubs, coordinators, members and events (password `demo1234`), so you can try it out. To start empty, run with `SEED_DEMO=false`.

### Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `SESSION_SECRET` | **Set this in production**: a long random string used to sign login cookies |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The first admin account, created only when the database is empty |
| `SEED_DEMO` | `false` to skip the sample data |
| `DATA_DIR` | Where the SQLite database file is stored (default `./data`) |

To start from scratch, stop the server and delete the `data/` folder.

## Going live (real data)

1. Deploy with `SEED_DEMO=false`, a strong `ADMIN_PASSWORD` and a `SESSION_SECRET`.
2. Sign in as the admin, then go to **Admin → New hub** for each hub.
3. Ask each coordinator to create an account, then assign them to their hub (**Admin → Edit**). They get the coordinator role automatically and can start posting events.

Any Node host with a persistent disk works (Railway, Render, Fly.io or a VPS). Point `DATA_DIR` at the persistent volume.

## Structure

```
server.js     Express API: auth, hubs, events, registrations, scoring, admin
db.js         SQLite schema and password hashing
seed.js       First admin and sample data
public/       Frontend (plain HTML, CSS and JS; no build step)
  local-api.js  In-browser backend used on GitHub Pages
  img/        Al Sharq Youth logo and app icons
  flags/      Country flag SVGs from flag-icons (MIT, see flags/LICENSE)
```
