import db from './db';

// transferências entre as próprias contas não são receita nem gasto
export const INTERNA = new Set(['Same person transfer']);
// categorias que não representam assinatura/gasto fixo
const NAO_FIXO = new Set([
  ...INTERNA,
  'Transfer - PIX',
  'Third party transfer - PIX',
  'Transfers',
  'Salary',
  'Proceeds interests and dividends',
  'Credit card payment',
  'Transfer - Cash',
  'Transfer - Bank Slip',
]);

export type Tx = { id: string; account_id: string; date: string; description: string; amount: number; category: string | null };

export const limpa = (d: string) =>
  d
    .replace(/^DEBITO VISA ELECTRON BRASIL \d{2}\/\d{2}\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

// chave estável do estabelecimento (sem números/datas)
export function chave(desc: string) {
  return limpa(desc)
    .toUpperCase()
    .replace(/[0-9]+/g, ' ')
    .replace(/[^A-ZÀ-Ü ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

// transações com as correções manuais e regras da IA aplicadas
export function loadTxs(): Tx[] {
  const rows = db
    .prepare('SELECT id, account_id, date, description, amount, category FROM transactions ORDER BY date DESC')
    .all() as Tx[];
  const over = new Map(
    (db.prepare('SELECT tx_id, category FROM tx_category').all() as { tx_id: string; category: string }[]).map((r) => [r.tx_id, r.category]),
  );
  const rules = new Map(
    (db.prepare('SELECT key, category FROM merchant_rules').all() as { key: string; category: string }[]).map((r) => [r.key, r.category]),
  );
  return rows.map((t) => ({ ...t, category: over.get(t.id) ?? rules.get(chave(t.description)) ?? t.category }));
}

// "agora" no horário de Brasília (o servidor roda em UTC)
export function agora() {
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return {
    mes: `${y}-${String(m).padStart(2, '0')}`,
    dia: d.getUTCDate(),
    diasNoMes: new Date(Date.UTC(y, m, 0)).getUTCDate(),
    hoje: d.toISOString().slice(0, 10),
  };
}
const idxMes = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
const dif = (a: string, b: string) => idxMes(a) - idxMes(b);

export type Fixo = { key: string; nome: string; valor: number; categoria: string | null; ultimoMes: string; pagoNoMes: boolean };

export function detectarFixos(txs: Tx[], mes: string): Fixo[] {
  const g = new Map<string, Tx[]>();
  for (const t of txs) {
    if (t.amount >= 0 || NAO_FIXO.has(t.category ?? '')) continue;
    const k = chave(t.description);
    if (k.length < 3) continue;
    g.set(k, [...(g.get(k) ?? []), t]);
  }
  const out: Fixo[] = [];
  for (const [key, arr] of g) {
    const meses = new Set(arr.map((t) => t.date.slice(0, 7)));
    if (meses.size < 3) continue;
    const vals = arr.map((t) => -t.amount).sort((a, b) => a - b);
    const med = vals[Math.floor(vals.length / 2)];
    // assinatura cobra praticamente o mesmo valor; compras variáveis ficam de fora
    const perto = vals.filter((v) => Math.abs(v - med) <= med * 0.05).length;
    if (perto / vals.length < 0.6) continue;
    const ultimoMes = Array.from(meses).sort().at(-1)!;
    if (dif(mes, ultimoMes) > 2) continue; // parou de cobrar
    out.push({ key, nome: limpa(arr[0].description), valor: med, categoria: arr[0].category, ultimoMes, pagoNoMes: meses.has(mes) });
  }
  return out.sort((a, b) => b.valor - a.valor);
}

export type Meta = {
  id: number;
  name: string;
  target: number;
  saved: number;
  deadline: string;
  pct: number;
  faltam: number;
  mesesRestantes: number;
  porMes: number;
  atrasada: boolean;
};

export function listarMetas(): Meta[] {
  const { mes } = agora();
  const rows = db.prepare('SELECT id, name, target, saved, deadline FROM goals ORDER BY deadline').all() as {
    id: number;
    name: string;
    target: number;
    saved: number;
    deadline: string;
  }[];
  return rows.map((g) => {
    const faltam = Math.max(g.target - g.saved, 0);
    const restantes = dif(g.deadline.slice(0, 7), mes);
    const atrasada = restantes < 0 && faltam > 0;
    const meses = Math.max(restantes, 1);
    return {
      ...g,
      pct: g.target > 0 ? Math.min((g.saved / g.target) * 100, 100) : 0,
      faltam,
      mesesRestantes: restantes,
      porMes: faltam / meses,
      atrasada,
    };
  });
}

export type Alerta = { nivel: 'alto' | 'medio'; categoria: string; texto: string };

export function painel() {
  const txs = loadTxs();
  const { mes, dia, diasNoMes, hoje } = agora();
  const restantes = diasNoMes - dia + 1;
  const fixos = detectarFixos(txs, mes);
  const fixosKeys = new Set(fixos.map((f) => f.key));
  const fixosTotal = fixos.reduce((s, f) => s + f.valor, 0);

  const doMes = txs.filter((t) => t.date.slice(0, 7) === mes && !INTERNA.has(t.category ?? ''));
  const gastos = doMes.filter((t) => t.amount < 0);
  const variavel = gastos.filter((t) => !fixosKeys.has(chave(t.description)));
  const gastoVariavel = variavel.reduce((s, t) => s - t.amount, 0);
  const gastoHoje = variavel.filter((t) => t.date.slice(0, 10) === hoje).reduce((s, t) => s - t.amount, 0);

  // renda: salário do mês ou a média dos últimos 3 meses com salário, o que for maior
  const sal = new Map<string, number>();
  for (const t of txs) if (t.category === 'Salary' && t.amount > 0) sal.set(t.date.slice(0, 7), (sal.get(t.date.slice(0, 7)) ?? 0) + t.amount);
  const anteriores = Array.from(sal.entries())
    .filter(([m]) => m < mes)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 3)
    .map(([, v]) => v);
  const media = anteriores.length ? anteriores.reduce((s, v) => s + v, 0) / anteriores.length : 0;
  const renda = Math.max(sal.get(mes) ?? 0, media);

  const metas = listarMetas().filter((m) => m.faltam > 0);
  const metasMes = metas.reduce((s, m) => s + m.porMes, 0);
  const orcamentoVariavel = renda - fixosTotal - metasMes;
  const restante = orcamentoVariavel - gastoVariavel;

  // alertas de orçamento
  const budgets = db.prepare('SELECT category, monthly_limit FROM budgets').all() as { category: string; monthly_limit: number }[];
  const porCat = new Map<string, number>();
  for (const t of gastos) porCat.set(t.category ?? 'Sem categoria', (porCat.get(t.category ?? 'Sem categoria') ?? 0) - t.amount);
  const alertas: Alerta[] = [];
  for (const b of budgets) {
    const gasto = porCat.get(b.category) ?? 0;
    const proj = (gasto / dia) * diasNoMes;
    if (gasto >= b.monthly_limit) alertas.push({ nivel: 'alto', categoria: b.category, texto: `estourou o orçamento (${Math.round((gasto / b.monthly_limit) * 100)}%)` });
    else if (gasto >= b.monthly_limit * 0.8) alertas.push({ nivel: 'medio', categoria: b.category, texto: `já usou ${Math.round((gasto / b.monthly_limit) * 100)}% do orçamento` });
    else if (dia >= 5 && proj > b.monthly_limit) alertas.push({ nivel: 'medio', categoria: b.category, texto: `no ritmo atual passa do limite (projeção ${Math.round(proj)})` });
  }

  return {
    mes,
    diasRestantes: restantes,
    renda,
    rendaDetectada: renda > 0,
    fixosTotal,
    fixos,
    metasMes,
    metas: listarMetas(),
    orcamentoVariavel,
    gastoVariavel,
    gastoHoje,
    restante,
    porDia: renda > 0 ? Math.max(restante, 0) / restantes : null,
    alertas,
  };
}
