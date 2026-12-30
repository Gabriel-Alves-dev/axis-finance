import { connection } from 'next/server';
import db from '@/lib/db';
import { loadTxs } from '@/lib/insights';

export async function GET() {
  await connection(); // força execução a cada requisição (não pré-renderizar)
  const accounts = db.prepare('SELECT * FROM accounts').all() as { id: string; name: string }[];
  const nomes = new Map(accounts.map((a) => [a.id, a.name]));
  // loadTxs já aplica correções manuais e regras da IA
  const transactions = loadTxs().map((t) => ({ ...t, account: nomes.get(t.account_id) ?? '' }));
  return Response.json({ accounts, transactions });
}
