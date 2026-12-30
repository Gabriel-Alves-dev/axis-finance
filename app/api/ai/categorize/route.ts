import db from '@/lib/db';
import { CATEGORIAS_VALIDAS, IaIndisponivel, perguntar } from '@/lib/ai';
import { chave, loadTxs } from '@/lib/insights';

// categorias genéricas do Pluggy que vale a pena revisar
const GENERICAS = new Set(['Shopping', 'Services', 'Digital services', 'Food and drinks', 'Leisure', 'Third party transfer - Debit Card']);
const PIX = /^PIX|TRANSF|TED|DOC/i;

export async function POST() {
  const regras = new Set((db.prepare('SELECT key FROM merchant_rules').all() as { key: string }[]).map((r) => r.key));
  // estabelecimento -> um exemplo de descrição (sem valores, sem PIX para pessoas)
  const alvos = new Map<string, string>();
  for (const t of loadTxs()) {
    if (t.amount >= 0 || !GENERICAS.has(t.category ?? '') || PIX.test(t.description)) continue;
    const k = chave(t.description);
    if (k.length >= 3 && !regras.has(k) && !alvos.has(k)) alvos.set(k, k);
  }
  const lote = Array.from(alvos.keys()).slice(0, 60);
  if (lote.length === 0) return Response.json({ revisados: 0, alterados: 0 });

  try {
    const txt = await perguntar(
      `Você classifica estabelecimentos de compras no Brasil. Responda SOMENTE um JSON {"mapa": {"ESTABELECIMENTO": "Categoria"}} usando exatamente uma destas categorias: ${CATEGORIAS_VALIDAS.join(', ')}. Se não souber, use "Shopping".`,
      JSON.stringify(lote),
      true,
    );
    const mapa = (JSON.parse(txt).mapa ?? {}) as Record<string, string>;
    const ins = db.prepare('INSERT INTO merchant_rules (key, category) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET category=excluded.category');
    let alterados = 0;
    for (const k of lote) {
      const c = mapa[k];
      if (c && CATEGORIAS_VALIDAS.includes(c)) {
        ins.run(k, c);
        alterados++;
      }
    }
    return Response.json({ revisados: lote.length, alterados });
  } catch (e) {
    if (e instanceof IaIndisponivel) return Response.json({ error: e.message }, { status: 503 });
    console.error('categorize', e);
    return Response.json({ error: 'Falha ao consultar a IA.' }, { status: 502 });
  }
}
