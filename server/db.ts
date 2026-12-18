import Database from 'better-sqlite3';
import { DB_PATH, ensureDirectories } from './config.js';
import type { SettingsRow } from './types.js';

ensureDirectories();

export const db = new Database(DB_PATH);

// Enable WAL mode and foreign key constraints for durability & concurrency
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

export function initDatabase(): void {
  db.exec(`
    -- 1. Shop & System Settings (single row, id = 1)
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name TEXT NOT NULL DEFAULT 'Print Shop',
      subdomain_url TEXT NOT NULL DEFAULT '',
      accepting_qr_orders INTEGER NOT NULL DEFAULT 1,
      require_wall_pin INTEGER NOT NULL DEFAULT 0,
      wall_pin TEXT NOT NULL DEFAULT '1234',
      default_printer TEXT DEFAULT NULL,
      libreoffice_path TEXT NOT NULL DEFAULT 'soffice',
      tunnel_name TEXT NOT NULL DEFAULT '',
      tunnel_config_path TEXT NOT NULL DEFAULT ''
    );

    -- 2. Master Layouts (Base .docx files)
    CREATE TABLE IF NOT EXISTS master_layouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      detected_fields_json TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 3. Saved Presets (Created from Master Layouts)
    CREATE TABLE IF NOT EXISTS presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      layout_id INTEGER NOT NULL REFERENCES master_layouts(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      price_per_page REAL NOT NULL DEFAULT 0,
      fixed_values_json TEXT NOT NULL,
      open_fields_json TEXT NOT NULL,
      is_online INTEGER NOT NULL DEFAULT 0,
      printer_name TEXT DEFAULT NULL,
      page_range TEXT NOT NULL DEFAULT '1',
      copies INTEGER NOT NULL DEFAULT 1,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 4. Orders / Tokens (Groups 1 or more Print Jobs)
    CREATE TABLE IF NOT EXISTS tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_code TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL CHECK (source IN ('qr', 'manual', 'excel')),
      approval_status TEXT NOT NULL CHECK (approval_status IN ('pending', 'approved', 'rejected')),
      payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid', 'paid', 'pay_later')),
      total_amount REAL NOT NULL DEFAULT 0,
      client_ip TEXT DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 5. Individual Print Jobs
    CREATE TABLE IF NOT EXISTS print_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_id INTEGER NOT NULL REFERENCES tokens(id) ON DELETE CASCADE,
      preset_id INTEGER NOT NULL REFERENCES presets(id) ON DELETE RESTRICT,
      student_values_json TEXT NOT NULL,
      resolved_values_json TEXT NOT NULL,
      primary_identifier TEXT DEFAULT NULL,
      print_status TEXT NOT NULL CHECK (print_status IN ('awaiting_approval', 'queued', 'converting', 'printing', 'printed', 'failed', 'cancelled')),
      priority INTEGER NOT NULL DEFAULT 0,
      error_message TEXT DEFAULT NULL,
      printed_at DATETIME DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_status_priority
      ON print_jobs(print_status, priority DESC, id ASC);

    CREATE INDEX IF NOT EXISTS idx_jobs_duplicate_check
      ON print_jobs(preset_id, primary_identifier, created_at);

    -- Daily token sequence tracker so token codes stay unique across restarts
    CREATE TABLE IF NOT EXISTS token_counters (
      day_key TEXT PRIMARY KEY,
      last_seq INTEGER NOT NULL DEFAULT 0
    );

    -- Seed single settings row
    INSERT OR IGNORE INTO settings (id) VALUES (1);
  `);

  // Safe migration for existing DBs missing new optional columns
  const cols = db.prepare(`PRAGMA table_info(settings)`).all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));
  if (!colNames.has('tunnel_name')) {
    db.exec(`ALTER TABLE settings ADD COLUMN tunnel_name TEXT NOT NULL DEFAULT ''`);
  }
  if (!colNames.has('tunnel_config_path')) {
    db.exec(`ALTER TABLE settings ADD COLUMN tunnel_config_path TEXT NOT NULL DEFAULT ''`);
  }
}

export function getSettings(): SettingsRow {
  return db.prepare(`SELECT * FROM settings WHERE id = 1`).get() as SettingsRow;
}

/**
 * Generates a daily sequential token code like "T-001", "T-002".
 * Uses SQLite transaction to avoid collisions even under rapid submissions.
 */
const nextTokenTx = db.transaction((prefix: string): string => {
  const now = new Date();
  const dayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const row = db.prepare(`SELECT last_seq FROM token_counters WHERE day_key = ?`).get(dayKey) as
    | { last_seq: number }
    | undefined;
  const nextSeq = (row?.last_seq ?? 0) + 1;

  if (row) {
    db.prepare(`UPDATE token_counters SET last_seq = ? WHERE day_key = ?`).run(nextSeq, dayKey);
  } else {
    db.prepare(`INSERT INTO token_counters (day_key, last_seq) VALUES (?, ?)`).run(dayKey, nextSeq);
  }

  let candidate = `${prefix}-${String(nextSeq).padStart(3, '0')}`;
  // Safety check in case a token with the same code exists from a previous day
  const existing = db.prepare(`SELECT 1 FROM tokens WHERE token_code = ?`).get(candidate);
  if (existing) {
    const stamp = String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
    candidate = `${prefix}-${stamp}-${String(nextSeq).padStart(3, '0')}`;
  }
  return candidate;
});

export function generateTokenCode(prefix = 'T'): string {
  return nextTokenTx(prefix);
}
