// Database layer: Node's built-in SQLite (Node 22.5+), no native dependencies.
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'alsharq-hubs.db'));

db.exec(`
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- role: super_admin | admin | coordinator | user (validated in server.js)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT,
  country TEXT,
  city TEXT,
  bio TEXT,
  avatar TEXT,
  settings TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS hubs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  city TEXT,
  description TEXT,
  instagram TEXT,
  coordinator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS memberships (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hub_id INTEGER NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, hub_id)
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hub_id INTEGER NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  location TEXT,
  attend_link TEXT,
  poster TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  capacity INTEGER,
  members_only INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- initiatives: a hub's ongoing projects, each with its own links
CREATE TABLE IF NOT EXISTS initiatives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hub_id INTEGER NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  instagram TEXT,
  links TEXT,
  logo TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- initiative leads: people who run one initiative and its events
CREATE TABLE IF NOT EXISTS initiative_leads (
  initiative_id INTEGER NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (initiative_id, user_id)
);

-- co-coordinators: people who manage a hub alongside its coordinator
CREATE TABLE IF NOT EXISTS hub_co (
  hub_id INTEGER NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (hub_id, user_id)
);

CREATE TABLE IF NOT EXISTS registrations (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_events_hub ON events(hub_id);
CREATE INDEX IF NOT EXISTS idx_events_start ON events(starts_at);
CREATE INDEX IF NOT EXISTS idx_memberships_hub ON memberships(hub_id);
CREATE INDEX IF NOT EXISTS idx_registrations_user ON registrations(user_id);
`);

// Add columns introduced after the first version, for databases created earlier.
function ensureColumns(table, cols) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
  for (const [name, def] of cols) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}
ensureColumns('users', [['city', 'TEXT'], ['bio', 'TEXT'], ['avatar', 'TEXT'], ['settings', 'TEXT'], ['updated_at', "TEXT NOT NULL DEFAULT '1970-01-01 00:00:00'"]]);
ensureColumns('hubs', [['created_by', 'INTEGER'], ['lead_tags', 'TEXT'], ['name_ar', 'TEXT']]);
ensureColumns('memberships', [['tags', 'TEXT']]);
ensureColumns('registrations', [['code', 'TEXT'], ['checked_in_at', 'TEXT'], ['checked_in_by', 'INTEGER']]);
ensureColumns('events', [['initiative_id', 'INTEGER REFERENCES initiatives(id) ON DELETE SET NULL']]);
ensureColumns('events', [['attend_link', 'TEXT'], ['poster', 'TEXT'], ['ends_at', 'TEXT'], ['updated_at', "TEXT NOT NULL DEFAULT '1970-01-01 00:00:00'"]]);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

module.exports = { db, hashPassword, verifyPassword };
