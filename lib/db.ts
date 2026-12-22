import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import path from "node:path";
import * as schema from "@/db/schema";

// TRAINER_DB_PATH points tests and demos at another database, so they never touch your real one.
const sqlite = new Database(process.env.TRAINER_DB_PATH || path.join(process.cwd(), "trainer.db"));
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON"); // deleting a call also deletes its cost records
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS presets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    offer TEXT NOT NULL,
    price TEXT NOT NULL DEFAULT '',
    ideal_customer TEXT NOT NULL DEFAULT '',
    call_goal TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    preset_id TEXT NOT NULL,
    profile TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    persona TEXT,
    conversation_id TEXT,
    status TEXT NOT NULL DEFAULT 'setup',
    report TEXT,
    created_at INTEGER NOT NULL
  );
  -- What each call cost, one row per paid request. (An older llm_usage table from another branch may exist; it is not used.)
  CREATE TABLE IF NOT EXISTS call_costs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    part TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT,
    external_id TEXT UNIQUE,
    usage TEXT,
    cost_usd REAL,
    estimate INTEGER NOT NULL,
    pending INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS call_costs_session ON call_costs (session_id);
`);

// Columns added after the first release.
try {
  sqlite.exec('ALTER TABLE sessions ADD COLUMN self_review TEXT');
} catch {
  // column already exists
}

export const db = drizzle(sqlite, { schema });
