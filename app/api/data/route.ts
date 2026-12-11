import { connection } from 'next/server';
import db from '@/lib/db';

export async function GET() {
  await connection(); // força execução a cada requisição (não pré-renderizar)
  const accounts = db.prepare('SELECT * FROM accounts').all();
  const transactions = db
    .prepare(
      'SELECT t.*, a.name AS account FROM transactions t JOIN accounts a ON a.id=t.account_id ORDER BY date DESC',
    )
    .all();
  return Response.json({ accounts, transactions });
}
