import { connection } from 'next/server';
import db from '@/lib/db';

export async function GET() {
  await connection();
  const rows = db.prepare('SELECT category, monthly_limit FROM budgets').all() as {
    category: string;
    monthly_limit: number;
  }[];
  return Response.json(Object.fromEntries(rows.map((r) => [r.category, r.monthly_limit])));
}

// POST { category, limit }; limit <= 0 remove o orçamento
export async function POST(req: Request) {
  const { category, limit } = await req.json();
  if (typeof category !== 'string' || !category) return Response.json({ error: 'category' }, { status: 400 });
  if (!(Number(limit) > 0)) {
    db.prepare('DELETE FROM budgets WHERE category=?').run(category);
  } else {
    db.prepare(
      'INSERT INTO budgets (category, monthly_limit) VALUES (?,?) ON CONFLICT(category) DO UPDATE SET monthly_limit=excluded.monthly_limit',
    ).run(category, Number(limit));
  }
  return Response.json({ ok: true });
}
