import { COOKIE, SESSION_SECONDS, createSession } from '@/lib/session';
import { verifyPassword } from '@/lib/password';

// limite de tentativas por IP (em memória): 5 erros bloqueiam por 15 min
const falhas = new Map<string, { n: number; ate: number }>();

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
  const f = falhas.get(ip);
  if (f && f.n >= 5 && f.ate > Date.now()) {
    return Response.json({ error: 'Muitas tentativas. Tente de novo em alguns minutos.' }, { status: 429 });
  }

  const { password } = await req.json().catch(() => ({}));
  if (typeof password !== 'string' || !(await verifyPassword(password))) {
    falhas.set(ip, { n: (f && f.ate > Date.now() ? f.n : 0) + 1, ate: Date.now() + 15 * 60 * 1000 });
    return Response.json({ error: 'Senha incorreta.' }, { status: 401 });
  }

  falhas.delete(ip);
  const res = Response.json({ ok: true });
  res.headers.append(
    'Set-Cookie',
    `${COOKIE}=${await createSession()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${
      req.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : ''
    }`,
  );
  return res;
}
