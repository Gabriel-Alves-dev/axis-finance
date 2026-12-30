import { connection } from 'next/server';
import db from '@/lib/db';
import { IaIndisponivel, perguntar } from '@/lib/ai';
import { INTERNA, agora, detectarFixos, listarMetas, loadTxs } from '@/lib/insights';

const anterior = (m: string) => {
  const y = Number(m.slice(0, 4));
  const n = Number(m.slice(5, 7));
  return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, '0')}`;
};

function resumoDoMes(mes: string) {
  const txs = loadTxs().filter((t) => t.date.slice(0, 7) === mes && !INTERNA.has(t.category ?? ''));
  const porCat: Record<string, number> = {};
  let entradas = 0;
  let saidas = 0;
  for (const t of txs) {
    if (t.amount > 0) entradas += t.amount;
    else {
      saidas += -t.amount;
      porCat[t.category ?? 'Sem categoria'] = (porCat[t.category ?? 'Sem categoria'] ?? 0) - t.amount;
    }
  }
  const top = Object.entries(porCat).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return { entradas: Math.round(entradas), saidas: Math.round(saidas), maioresCategorias: top.map(([c, v]) => ({ categoria: c, valor: Math.round(v) })) };
}

export async function GET(req: Request) {
  await connection();
  const mes = new URL(req.url).searchParams.get('mes') ?? agora().mes;
  const row = db.prepare('SELECT text, created_at FROM ai_summaries WHERE month=?').get(mes) as { text: string; created_at: string } | undefined;
  return Response.json({ mes, resumo: row?.text ?? null, criadoEm: row?.created_at ?? null });
}

// POST { mes? } gera (ou regera) a análise; usado pelo botão e pelo cron mensal
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const mes: string = /^\d{4}-\d{2}$/.test(b.mes ?? '') ? b.mes : agora().mes;
  const atual = resumoDoMes(mes);
  const prev = resumoDoMes(anterior(mes));
  const { mes: mesAgora, dia, diasNoMes } = agora();
  const emAndamento = mes === mesAgora;
  const fator = emAndamento ? diasNoMes / dia : 1;
  const valorPrev = new Map(prev.maioresCategorias.map((c) => [c.categoria, c.valor]));
  const dados = {
    mes,
    mesEmAndamento: emAndamento,
    ...(emAndamento ? { diaAtual: dia, diasNoMes, saidasProjetadasParaOMesInteiro: Math.round(atual.saidas * fator) } : {}),
    ...atual,
    // variação calculada aqui (não pela IA): positivo = gastou mais que no mês anterior
    variacaoPorCategoria: atual.maioresCategorias.map((c) => {
      const antes = valorPrev.get(c.categoria) ?? 0;
      const proj = Math.round(c.valor * fator);
      return { categoria: c.categoria, valorNoMes: c.valor, projecaoMes: proj, mesAnterior: antes, diferencaProjetada: proj - antes };
    }),
    mesAnterior: prev,
    gastosFixosMensais: Math.round(detectarFixos(loadTxs(), mes).reduce((s, f) => s + f.valor, 0)),
    orcamentos: db.prepare('SELECT category, monthly_limit FROM budgets').all(),
    metas: listarMetas().map((m) => ({ nome: m.name, alvo: m.target, guardado: m.saved, prazo: m.deadline, guardarPorMes: Math.round(m.porMes) })),
  };
  try {
    const texto = await perguntar(
      'Você é um assistente de finanças pessoais, direto e sem moralismo. Responda em português do Brasil, em no máximo 180 palavras, neste formato: 1 frase de panorama do mês; "O que mudou" (até 3 itens comparando com o mês anterior); "Onde cortar" (até 3 itens, com valores); "Metas" (1-2 frases sobre o ritmo das metas). Não use markdown (sem **, # ou tabelas), apenas texto simples com os títulos em linhas próprias. Use apenas os números fornecidos e não invente nada. Se mesEmAndamento for true, o mês está incompleto: compare usando as projeções (projecaoMes e diferencaProjetada), nunca o total parcial com o mês anterior inteiro, e diga que é uma projeção. diferencaProjetada positiva significa gasto MAIOR que no mês anterior; negativa, MENOR. Sugestões de corte devem ser apenas em categorias não essenciais (evite mercado, saúde, moradia) e nunca maiores que o valor gasto na categoria.',
      JSON.stringify(dados),
    );
    db.prepare('INSERT INTO ai_summaries (month, text, created_at) VALUES (?,?,?) ON CONFLICT(month) DO UPDATE SET text=excluded.text, created_at=excluded.created_at').run(
      mes,
      texto,
      new Date().toISOString(),
    );
    return Response.json({ mes, resumo: texto });
  } catch (e) {
    if (e instanceof IaIndisponivel) return Response.json({ error: e.message }, { status: 503 });
    console.error('summary', e);
    return Response.json({ error: 'Falha ao consultar a IA.' }, { status: 502 });
  }
}
