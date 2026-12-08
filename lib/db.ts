import { mkdirSync } from "node:fs";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient, type Client, type InValue, type Transaction } from "@libsql/client";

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

const globalForDatabase = globalThis as typeof globalThis & { eventPlannerDatabase?: Promise<Client> };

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

const demoAdminPassword = "Admin123!";
const demoMemberPassword = "User123!";

async function seedAccounts(db: Transaction, adminPassword: string, memberPassword: string, privateAccounts: boolean) {
  const accounts = [
    { name: "Gather Admin", email: "admin@gather.local", role: "admin", password: adminPassword, demoPassword: demoAdminPassword },
    { name: "Nina User", email: "user@gather.local", role: "user", password: memberPassword, demoPassword: demoMemberPassword },
  ];

  for (const account of accounts) {
    const { rows: [existing] } = await db.execute({
      sql: "SELECT id, password_hash FROM users WHERE email = ?",
      args: [account.email],
    });
    if (existing && (!privateAccounts || !verifyPassword(account.demoPassword, String(existing.password_hash)))) continue;

    await db.execute({
      sql: `INSERT INTO users (name, email, role, password_hash) VALUES (?, ?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash`,
      args: [account.name, account.email, account.role, hashPassword(account.password)],
    });
    if (existing) {
      await db.execute({ sql: "DELETE FROM sessions WHERE user_id = ?", args: [existing.id] });
    }
  }
}

function database() {
  globalForDatabase.eventPlannerDatabase ??= initializeDatabase().catch((error: unknown) => {
    delete globalForDatabase.eventPlannerDatabase;
    throw error;
  });
  return globalForDatabase.eventPlannerDatabase;
}

async function initializeDatabase() {
  const tursoUrl = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if ((tursoUrl || authToken || process.env.VERCEL === "1") && (!tursoUrl || !authToken)) {
    throw new Error("Set both TURSO_DATABASE_URL and TURSO_AUTH_TOKEN for the hosted database.");
  }
  const url = tursoUrl || process.env.LIBSQL_DATABASE_URL;
  const privateAccounts = process.env.NODE_ENV === "production" || Boolean(url);
  const adminPassword = privateAccounts ? process.env.GATHER_ADMIN_PASSWORD : demoAdminPassword;
  const memberPassword = privateAccounts ? process.env.GATHER_MEMBER_PASSWORD : demoMemberPassword;
  if (!adminPassword || !memberPassword || (privateAccounts &&
    (adminPassword.length < 16 || memberPassword.length < 16 || adminPassword === memberPassword))) {
    throw new Error("Set GATHER_ADMIN_PASSWORD and GATHER_MEMBER_PASSWORD to distinct passwords of at least 16 characters.");
  }

  // A runtime SQLite file is outside the files bundled for deployment.
  const filename = path.resolve(/* turbopackIgnore: true */ process.env.SQLITE_PATH || "data/events.db");
  if (!url) mkdirSync(path.dirname(filename), { recursive: true });

  const client = createClient({ url: url || pathToFileURL(filename).href, authToken });
  try {
    if (!url) {
      await client.executeMultiple("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    }

    const db = await client.transaction("write");
    try {
      await db.executeMultiple(`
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
      const { rows: eventColumns } = await db.execute("PRAGMA table_info(events)");
      if (!eventColumns.some((column) => column.name === "space_id")) {
        await db.execute("ALTER TABLE events ADD COLUMN space_id INTEGER REFERENCES spaces(id)");
      }
      if (!eventColumns.some((column) => column.name === "created_by")) {
        await db.execute("ALTER TABLE events ADD COLUMN created_by INTEGER REFERENCES users(id)");
      }
      await db.execute("CREATE INDEX IF NOT EXISTS events_space_id_idx ON events (space_id)");
      await seedAccounts(db, adminPassword, memberPassword, privateAccounts);
      await db.batch([
        ["General", "Company-wide gatherings and shared plans"],
        ["Workout", "Training sessions and active meetups"],
        ["Travel", "Trips, itineraries, and adventures"],
      ].map(([name, description]) => ({
        sql: `INSERT OR IGNORE INTO spaces (name, description, created_by)
          VALUES (?, ?, (SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1))`,
        args: [name, description],
      })));
      await db.batch([
        "UPDATE events SET space_id = (SELECT id FROM spaces WHERE name = 'General') WHERE space_id IS NULL",
        "UPDATE events SET created_by = (SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1) WHERE created_by IS NULL",
      ]);
      await db.commit();
    } finally {
      db.close();
    }
    return client;
  } catch (error) {
    client.close();
    throw error;
  }
}

async function query<T>(sql: string, ...args: InValue[]) {
  const { rows } = await execute(sql, ...args);
  return rows as unknown as T[];
}

async function execute(sql: string, ...args: InValue[]) {
  return (await database()).execute({ sql, args });
}

function userFromRow(row: unknown): AppUser | null {
  if (!row) return null;
  const value = row as { id: number; name: string; email: string; role: Role };
  return { id: value.id, name: value.name, email: value.email, role: value.role };
}

export async function authenticateUser(email: string, password: string) {
  const [row] = await query<AppUser & { password_hash: string }>(
    "SELECT id, name, email, role, password_hash FROM users WHERE lower(email) = lower(?)", email,
  );
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return userFromRow(row);
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await execute("DELETE FROM sessions WHERE expires_at <= ?", new Date().toISOString());
  await execute("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)", token, userId, expiresAt);
  return { token, expiresAt };
}

export async function userForSession(token: string | undefined) {
  if (!token) return null;
  return userFromRow((await query(`SELECT u.id, u.name, u.email, u.role FROM sessions s
     JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?`, token, new Date().toISOString()))[0]);
}

export async function removeSession(token: string | undefined) {
  if (token) await execute("DELETE FROM sessions WHERE token = ?", token);
}

export async function listSpaces(userId?: number): Promise<Space[]> {
  return (await query(`SELECT s.id, s.name, s.description, COUNT(e.id) AS event_count,
       CASE WHEN ? IS NULL THEN 0 ELSE EXISTS(SELECT 1 FROM space_members sm WHERE sm.space_id = s.id AND sm.user_id = ?) END AS joined
     FROM spaces s LEFT JOIN events e ON e.space_id = s.id
     GROUP BY s.id ORDER BY s.name`, userId ?? null, userId ?? null)).map((row) => {
    const value = row as { id: number; name: string; description: string | null; event_count: number; joined: number };
    return { id: value.id, name: value.name, description: value.description, eventCount: Number(value.event_count), joined: Boolean(value.joined) };
  });
}

export async function createSpace(name: string, description: string | null, userId: number) {
  const result = await execute("INSERT INTO spaces (name, description, created_by) VALUES (?, ?, ?)", name, description, userId);
  return (await listSpaces()).find((space) => space.id === Number(result.lastInsertRowid))!;
}

export async function updateSpace(id: number, name: string, description: string | null) {
  const result = await execute("UPDATE spaces SET name = ?, description = ? WHERE id = ?", name, description, id);
  return result.rowsAffected ? (await listSpaces()).find((space) => space.id === id) ?? null : null;
}

export async function deleteSpace(id: number): Promise<"deleted" | "not_found" | "in_use"> {
  const count = (await query("SELECT COUNT(*) AS count FROM events WHERE space_id = ?", id))[0] as { count: number };
  if (Number(count.count) > 0) return "in_use";
  return (await execute("DELETE FROM spaces WHERE id = ?", id)).rowsAffected ? "deleted" : "not_found";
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

export async function listEvents(userId: number) {
  const rows = await query<EventSqlRow>(`${eventSelect} WHERE datetime(e.starts_at) >= datetime('now', '-1 day') ORDER BY e.starts_at ASC`, userId, userId);
  return rows.map(mapEvent);
}

export async function getEvent(id: number, userId: number) {
  const [row] = await query<EventSqlRow>(`${eventSelect} WHERE e.id = ?`, userId, userId, id);
  return row ? mapEvent(row) : null;
}

export async function insertEvent(input: EventInput, userId: number) {
  const result = await execute("INSERT INTO events (title, description, location, starts_at, space_id, created_by) VALUES (?, ?, ?, ?, ?, ?)", input.title, input.description, input.location, input.startsAt, input.spaceId, userId);
  return (await getEvent(Number(result.lastInsertRowid), userId))!;
}

export async function updateEvent(id: number, input: EventInput, userId: number) {
  const result = await execute("UPDATE events SET title = ?, description = ?, location = ?, starts_at = ?, space_id = ? WHERE id = ?", input.title, input.description, input.location, input.startsAt, input.spaceId, id);
  return result.rowsAffected ? getEvent(id, userId) : null;
}

export async function deleteEvent(id: number) {
  return (await execute("DELETE FROM events WHERE id = ?", id)).rowsAffected === 1;
}

export async function listAttendees(eventId: number): Promise<Attendee[]> {
  return (await query(`SELECT u.id, u.name, u.email, COALESCE(r.status, 'pending') AS status
     FROM users u LEFT JOIN rsvps r ON r.user_id = u.id AND r.event_id = ?
     WHERE u.role = 'user' ORDER BY u.name`, eventId)) as Attendee[];
}

export async function setRsvp(eventId: number, userId: number, status: RsvpStatus) {
  const event = (await query("SELECT id FROM events WHERE id = ?", eventId))[0];
  if (!event) return false;
  await execute(`INSERT INTO rsvps (event_id, user_id, status, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(event_id, user_id) DO UPDATE SET status = excluded.status, updated_at = CURRENT_TIMESTAMP`, eventId, userId, status);
  return true;
}

export async function notifyUsers(event: EventRecord) {
  await execute(`INSERT INTO notifications (user_id, title, message, event_id)
     SELECT user_id, ?, ?, ? FROM space_members WHERE space_id = ?`, "New event in " + event.spaceName, `${event.title} · ${new Date(event.startsAt).toLocaleString("en")}`, event.id, event.spaceId);
}

export async function listNotifications(userId: number): Promise<AppNotification[]> {
  return (await query(`SELECT id, title, message, event_id, read_at, created_at
     FROM notifications n WHERE user_id = ? AND (
       event_id IS NULL OR EXISTS(
         SELECT 1 FROM events e JOIN space_members sm ON sm.space_id = e.space_id
         WHERE e.id = n.event_id AND sm.user_id = n.user_id
       )
     ) ORDER BY created_at DESC LIMIT 30`, userId)).map((row) => {
    const value = row as { id: number; title: string; message: string; event_id: number | null; read_at: string | null; created_at: string };
    return { id: value.id, title: value.title, message: value.message, eventId: value.event_id, read: value.read_at !== null, createdAt: value.created_at };
  });
}

export async function markNotificationsRead(userId: number, id?: number) {
  if (id) return (await execute("UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?", id, userId)).rowsAffected > 0;
  await execute("UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL", userId);
  return true;
}

export async function joinSpace(spaceId: number, userId: number) {
  const exists = (await query("SELECT id FROM spaces WHERE id = ?", spaceId))[0];
  if (!exists) return false;
  await execute("INSERT OR IGNORE INTO space_members (space_id, user_id) VALUES (?, ?)", spaceId, userId);
  return true;
}

export async function leaveSpace(spaceId: number, userId: number) {
  return (await execute("DELETE FROM space_members WHERE space_id = ? AND user_id = ?", spaceId, userId)).rowsAffected > 0;
}
