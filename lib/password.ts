import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import db from './db';

const run = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((res, rej) => scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await run(pw, salt)).toString('hex')}`;
}

export async function verifyPassword(pw: string) {
  const row = db.prepare("SELECT value FROM settings WHERE key='password_hash'").get() as { value: string } | undefined;
  if (!row) return false;
  const [salt, hash] = row.value.split(':');
  const expected = Buffer.from(hash, 'hex');
  const got = await run(pw, Buffer.from(salt, 'hex'));
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export async function savePassword(pw: string) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('password_hash', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  ).run(await hashPassword(pw));
}
