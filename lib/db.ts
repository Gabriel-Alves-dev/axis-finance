import { DatabaseSync } from 'node:sqlite';
import path from 'path';

const db = new DatabaseSync(process.env.DB_PATH ?? path.join(process.cwd(), 'finance.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, connector TEXT, status TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, item_id TEXT, name TEXT, type TEXT, balance REAL, currency TEXT
);
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY, account_id TEXT, date TEXT, description TEXT,
  amount REAL, type TEXT, category TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS budgets (category TEXT PRIMARY KEY, monthly_limit REAL NOT NULL);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
`);

export default db;
