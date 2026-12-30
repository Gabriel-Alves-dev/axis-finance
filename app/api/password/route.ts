import { savePassword, verifyPassword } from '@/lib/password';

// POST { current, next } — exige sessão (garantido pelo proxy)
export async function POST(req: Request) {
  const { current, next } = await req.json().catch(() => ({}));
  if (typeof next !== 'string' || next.length < 8) {
    return Response.json({ error: 'A nova senha precisa ter pelo menos 8 caracteres.' }, { status: 400 });
  }
  if (typeof current !== 'string' || !(await verifyPassword(current))) {
    return Response.json({ error: 'Senha atual incorreta.' }, { status: 401 });
  }
  await savePassword(next);
  return Response.json({ ok: true });
}
