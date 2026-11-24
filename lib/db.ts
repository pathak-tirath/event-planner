import { mkdirSync } from "node:fs";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Role = "admin" | "user";
export type RsvpStatus = "accepted" | "declined";

export type AppUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
};

export type Space = {
  id: number;
  name: string;
  description: string | null;
  eventCount: number;
  joined: boolean;
};

export type EventInput = {
  title: string;
  description: string | null;
  location: string;
  startsAt: string;
  spaceId: number;
};

export type EventRecord = {
  id: number;
  title: string;
  description: string | null;
  location: string;
  startsAt: string;
  spaceId: number;
  spaceName: string;
  createdBy: number;
  creatorName: string;
  acceptedCount: number;
  declinedCount: number;
  pendingCount: number;
  myStatus: RsvpStatus | null;
  joinedSpace: boolean;
};

export type Attendee = {
  id: number;
  name: string;
  email: string;
  status: RsvpStatus | "pending";
};

export type AppNotification = {
  id: number;
  title: string;
  message: string;
  eventId: number | null;
  read: boolean;
  createdAt: string;
};

type EventSqlRow = {
  id: number;
  title: string;
  description: string | null;
  location: string;
  starts_at: string;
  space_id: number;
  space_name: string;
  created_by: number;
  creator_name: string;
  accepted_count: number;
  declined_count: number;
  pending_count: number;
  my_status: RsvpStatus | null;
  joined_space: number;
};

const globalForDatabase = globalThis as typeof globalThis & { eventPlannerSqlite?: DatabaseSync };

function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

function verifyPassword(password: string, stored: string) {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function database() {
  if (globalForDatabase.eventPlannerSqlite) return globalForDatabase.eventPlannerSqlite;

  const filename = process.env.SQLITE_PATH || path.join(process.cwd(), "data", "events.db");
  mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS spaces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL CHECK (length(title) <= 120),
      description TEXT CHECK (description IS NULL OR length(description) <= 500),
      location TEXT NOT NULL CHECK (length(location) <= 160),
      starts_at TEXT NOT NULL,
      space_id INTEGER REFERENCES spaces(id),
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS rsvps (
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('accepted', 'declined')),
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (event_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS space_members (
      space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (space_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS notifications_user_id_idx ON notifications (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS events_starts_at_idx ON events (starts_at);
  `);

  const eventColumns = db.prepare("PRAGMA table_info(events)").all() as Array<{ name: string }>;
  if (!eventColumns.some((column) => column.name === "space_id")) db.exec("ALTER TABLE events ADD COLUMN space_id INTEGER REFERENCES spaces(id)");
  if (!eventColumns.some((column) => column.name === "created_by")) db.exec("ALTER TABLE events ADD COLUMN created_by INTEGER REFERENCES users(id)");
  db.exec("CREATE INDEX IF NOT EXISTS events_space_id_idx ON events (space_id)");

  db.prepare("INSERT OR IGNORE INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')")
    .run("Gather Admin", "admin@gather.local", hashPassword("Admin123!"));
  db.prepare("INSERT OR IGNORE INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'user')")
    .run("Nina User", "user@gather.local", hashPassword("User123!"));

  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get() as { id: number };
  const insertSpace = db.prepare("INSERT OR IGNORE INTO spaces (name, description, created_by) VALUES (?, ?, ?)");
  insertSpace.run("General", "Company-wide gatherings and shared plans", admin.id);
  insertSpace.run("Workout", "Training sessions and active meetups", admin.id);
  insertSpace.run("Travel", "Trips, itineraries, and adventures", admin.id);
  const general = db.prepare("SELECT id FROM spaces WHERE name = 'General'").get() as { id: number };
  db.prepare("UPDATE events SET space_id = ? WHERE space_id IS NULL").run(general.id);
  db.prepare("UPDATE events SET created_by = ? WHERE created_by IS NULL").run(admin.id);

  globalForDatabase.eventPlannerSqlite = db;
  return db;
}

function userFromRow(row: unknown): AppUser | null {
  if (!row) return null;
  const value = row as { id: number; name: string; email: string; role: Role };
  return { id: value.id, name: value.name, email: value.email, role: value.role };
}

export function authenticateUser(email: string, password: string) {
  const row = database().prepare("SELECT id, name, email, role, password_hash FROM users WHERE lower(email) = lower(?)").get(email) as
    | { id: number; name: string; email: string; role: Role; password_hash: string }
    | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return userFromRow(row);
}

export function createSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const db = database();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());
  db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").run(token, userId, expiresAt);
  return { token, expiresAt };
}

export function userForSession(token: string | undefined) {
  if (!token) return null;
  return userFromRow(database().prepare(
    `SELECT u.id, u.name, u.email, u.role FROM sessions s
     JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?`,
  ).get(token, new Date().toISOString()));
}

export function removeSession(token: string | undefined) {
  if (token) database().prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

export function listSpaces(userId?: number): Space[] {
  return database().prepare(
    `SELECT s.id, s.name, s.description, COUNT(e.id) AS event_count,
       CASE WHEN ? IS NULL THEN 0 ELSE EXISTS(SELECT 1 FROM space_members sm WHERE sm.space_id = s.id AND sm.user_id = ?) END AS joined
     FROM spaces s LEFT JOIN events e ON e.space_id = s.id
     GROUP BY s.id ORDER BY s.name`,
  ).all(userId ?? null, userId ?? null).map((row) => {
    const value = row as { id: number; name: string; description: string | null; event_count: number; joined: number };
    return { id: value.id, name: value.name, description: value.description, eventCount: Number(value.event_count), joined: Boolean(value.joined) };
  });
}

export function createSpace(name: string, description: string | null, userId: number) {
  const result = database().prepare("INSERT INTO spaces (name, description, created_by) VALUES (?, ?, ?)").run(name, description, userId);
  return listSpaces().find((space) => space.id === Number(result.lastInsertRowid))!;
}

export function updateSpace(id: number, name: string, description: string | null) {
  const result = database().prepare("UPDATE spaces SET name = ?, description = ? WHERE id = ?").run(name, description, id);
  return result.changes ? listSpaces().find((space) => space.id === id) ?? null : null;
}

export function deleteSpace(id: number): "deleted" | "not_found" | "in_use" {
  const db = database();
  const count = db.prepare("SELECT COUNT(*) AS count FROM events WHERE space_id = ?").get(id) as { count: number };
  if (Number(count.count) > 0) return "in_use";
  return db.prepare("DELETE FROM spaces WHERE id = ?").run(id).changes ? "deleted" : "not_found";
}

function mapEvent(row: EventSqlRow): EventRecord {
  return {
    id: Number(row.id), title: row.title, description: row.description, location: row.location,
    startsAt: new Date(row.starts_at).toISOString(), spaceId: Number(row.space_id), spaceName: row.space_name,
    createdBy: Number(row.created_by), creatorName: row.creator_name,
    acceptedCount: Number(row.accepted_count), declinedCount: Number(row.declined_count),
    pendingCount: Number(row.pending_count), myStatus: row.my_status, joinedSpace: Boolean(row.joined_space),
  };
}

const eventSelect = `
  SELECT e.id, e.title, e.description, e.location, e.starts_at, e.space_id,
    s.name AS space_name, e.created_by, creator.name AS creator_name,
    (SELECT COUNT(*) FROM rsvps r WHERE r.event_id = e.id AND r.status = 'accepted') AS accepted_count,
    (SELECT COUNT(*) FROM rsvps r WHERE r.event_id = e.id AND r.status = 'declined') AS declined_count,
    MAX(0,
      (SELECT COUNT(*) FROM space_members members WHERE members.space_id = e.space_id) -
      (SELECT COUNT(*) FROM rsvps r JOIN space_members members ON members.user_id = r.user_id AND members.space_id = e.space_id WHERE r.event_id = e.id)
    ) AS pending_count,
    (SELECT status FROM rsvps mine WHERE mine.event_id = e.id AND mine.user_id = ?) AS my_status,
    EXISTS(SELECT 1 FROM space_members sm WHERE sm.space_id = e.space_id AND sm.user_id = ?) AS joined_space
  FROM events e JOIN spaces s ON s.id = e.space_id JOIN users creator ON creator.id = e.created_by`;

export function listEvents(userId: number) {
  return (database().prepare(`${eventSelect} WHERE datetime(e.starts_at) >= datetime('now', '-1 day') ORDER BY e.starts_at ASC`).all(userId, userId) as EventSqlRow[]).map(mapEvent);
}

export function getEvent(id: number, userId: number) {
  const row = database().prepare(`${eventSelect} WHERE e.id = ?`).get(userId, userId, id) as EventSqlRow | undefined;
  return row ? mapEvent(row) : null;
}

export function insertEvent(input: EventInput, userId: number) {
  const result = database().prepare(
    "INSERT INTO events (title, description, location, starts_at, space_id, created_by) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(input.title, input.description, input.location, input.startsAt, input.spaceId, userId);
  return getEvent(Number(result.lastInsertRowid), userId)!;
}

export function updateEvent(id: number, input: EventInput, userId: number) {
  const result = database().prepare(
    "UPDATE events SET title = ?, description = ?, location = ?, starts_at = ?, space_id = ? WHERE id = ?",
  ).run(input.title, input.description, input.location, input.startsAt, input.spaceId, id);
  return result.changes ? getEvent(id, userId) : null;
}

export function deleteEvent(id: number) {
  return database().prepare("DELETE FROM events WHERE id = ?").run(id).changes === 1;
}

export function listAttendees(eventId: number): Attendee[] {
  return database().prepare(
    `SELECT u.id, u.name, u.email, COALESCE(r.status, 'pending') AS status
     FROM users u LEFT JOIN rsvps r ON r.user_id = u.id AND r.event_id = ?
     WHERE u.role = 'user' ORDER BY u.name`,
  ).all(eventId) as Attendee[];
}

export function setRsvp(eventId: number, userId: number, status: RsvpStatus) {
  const db = database();
  const event = db.prepare("SELECT id FROM events WHERE id = ?").get(eventId);
  if (!event) return false;
  db.prepare(
    `INSERT INTO rsvps (event_id, user_id, status, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(event_id, user_id) DO UPDATE SET status = excluded.status, updated_at = CURRENT_TIMESTAMP`,
  ).run(eventId, userId, status);
  return true;
}

export function notifyUsers(event: EventRecord) {
  database().prepare(
    `INSERT INTO notifications (user_id, title, message, event_id)
     SELECT user_id, ?, ?, ? FROM space_members WHERE space_id = ?`,
  ).run("New event in " + event.spaceName, `${event.title} · ${new Date(event.startsAt).toLocaleString("en")}`, event.id, event.spaceId);
}

export function listNotifications(userId: number): AppNotification[] {
  return database().prepare(
    `SELECT id, title, message, event_id, read_at, created_at
     FROM notifications n WHERE user_id = ? AND (
       event_id IS NULL OR EXISTS(
         SELECT 1 FROM events e JOIN space_members sm ON sm.space_id = e.space_id
         WHERE e.id = n.event_id AND sm.user_id = n.user_id
       )
     ) ORDER BY created_at DESC LIMIT 30`,
  ).all(userId).map((row) => {
    const value = row as { id: number; title: string; message: string; event_id: number | null; read_at: string | null; created_at: string };
    return { id: value.id, title: value.title, message: value.message, eventId: value.event_id, read: value.read_at !== null, createdAt: value.created_at };
  });
}

export function markNotificationsRead(userId: number, id?: number) {
  if (id) return database().prepare("UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?").run(id, userId).changes > 0;
  database().prepare("UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL").run(userId);
  return true;
}

export function joinSpace(spaceId: number, userId: number) {
  const exists = database().prepare("SELECT id FROM spaces WHERE id = ?").get(spaceId);
  if (!exists) return false;
  database().prepare("INSERT OR IGNORE INTO space_members (space_id, user_id) VALUES (?, ?)").run(spaceId, userId);
  return true;
}

export function leaveSpace(spaceId: number, userId: number) {
  return database().prepare("DELETE FROM space_members WHERE space_id = ? AND user_id = ?").run(spaceId, userId).changes > 0;
}
