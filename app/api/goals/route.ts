import { connection } from 'next/server';
import db from '@/lib/db';
import { listarMetas } from '@/lib/insights';

export async function GET() {
  await connection();
  return Response.json(listarMetas());
}

// POST { name, target, deadline: 'YYYY-MM-DD', saved? }
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const target = Number(b.target);
  if (typeof b.name !== 'string' || !b.name.trim() || !(target > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(b.deadline ?? '')) {
    return Response.json({ error: 'Informe nome, valor e prazo.' }, { status: 400 });
  }
  db.prepare('INSERT INTO goals (name, target, saved, deadline, created_at) VALUES (?,?,?,?,?)').run(
    b.name.trim(),
    target,
    Math.max(Number(b.saved) || 0, 0),
    b.deadline,
    new Date().toISOString(),
  );
  return Response.json({ ok: true });
}

// PUT { id, add? , saved?, name?, target?, deadline? } — add soma ao guardado
export async function PUT(req: Request) {
  const b = await req.json().catch(() => ({}));
  const id = Number(b.id);
  if (!id) return Response.json({ error: 'id' }, { status: 400 });
  if (b.add !== undefined) db.prepare('UPDATE goals SET saved = MAX(saved + ?, 0) WHERE id=?').run(Number(b.add) || 0, id);
  if (b.saved !== undefined) db.prepare('UPDATE goals SET saved = ? WHERE id=?').run(Math.max(Number(b.saved) || 0, 0), id);
  if (typeof b.name === 'string' && b.name.trim()) db.prepare('UPDATE goals SET name=? WHERE id=?').run(b.name.trim(), id);
  if (Number(b.target) > 0) db.prepare('UPDATE goals SET target=? WHERE id=?').run(Number(b.target), id);
  if (/^\d{4}-\d{2}-\d{2}$/.test(b.deadline ?? '')) db.prepare('UPDATE goals SET deadline=? WHERE id=?').run(b.deadline, id);
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const { id } = await req.json().catch(() => ({}));
  db.prepare('DELETE FROM goals WHERE id=?').run(Number(id));
  return Response.json({ ok: true });
}
