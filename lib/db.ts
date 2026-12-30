import { DatabaseSync } from 'node:sqlite';
import path from 'path';

const db = new DatabaseSync(process.env.DB_PATH ?? path.join(process.cwd(), 'finance.db'));
db.exec('PRAGMA busy_timeout = 10000'); // vários processos (build/rotas) abrem o banco ao mesmo tempo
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
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, target REAL NOT NULL,
  saved REAL NOT NULL DEFAULT 0, deadline TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tx_category (tx_id TEXT PRIMARY KEY, category TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS merchant_rules (key TEXT PRIMARY KEY, category TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_summaries (month TEXT PRIMARY KEY, text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
`);

export default db;
