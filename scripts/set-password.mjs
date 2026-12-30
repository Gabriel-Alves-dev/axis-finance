// Define/redefine a senha de acesso. Uso (na VPS):
//   docker exec axis-finance node scripts/set-password.mjs "sua nova senha"
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync } from 'node:crypto';

const pw = process.argv[2];
if (!pw || pw.length < 8) {
  console.error('Informe a nova senha (mínimo 8 caracteres) como argumento.');
  process.exit(1);
}
const db = new DatabaseSync(process.env.DB_PATH ?? 'finance.db');
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
const salt = randomBytes(16);
const value = `${salt.toString('hex')}:${scryptSync(pw, salt, 64).toString('hex')}`;
db.prepare(
  "INSERT INTO settings (key, value) VALUES ('password_hash', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
).run(value);
console.log('Senha atualizada.');
