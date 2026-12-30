import db from '@/lib/db';
import { CATEGORIAS } from '@/lib/categorias';
import { IaIndisponivel, chamarComTools, type ChatMsg } from '@/lib/ai';
import { INTERNA, agora, chave, limpa, listarMetas, loadTxs, painel } from '@/lib/insights';

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const porNome = new Map<string, string>();
for (const [en, [pt]] of Object.entries(CATEGORIAS)) {
  porNome.set(semAcento(pt), en);
  porNome.set(semAcento(en), en);
}
const rotulo = (c: string | null) => CATEGORIAS[c ?? '']?.[0] ?? c ?? 'Sem categoria';
const resolveCategoria = (txt: string) => porNome.get(semAcento(txt)) ?? null;

const TOOLS = [
  fn('ver_painel', 'Situação atual do mês: renda estimada, gastos fixos, quanto pode gastar por dia, alertas de orçamento e metas.', {}),
  fn('gastos_por_categoria', 'Total gasto por categoria em um mês (ignora transferências entre contas).', { mes: { type: 'string', description: 'YYYY-MM; padrão: mês atual' } }),
  fn('buscar_transacoes', 'Lista transações (até 30) filtrando por texto da descrição, categoria e/ou mês.', {
    texto: { type: 'string' },
    categoria: { type: 'string' },
    mes: { type: 'string', description: 'YYYY-MM' },
  }),
  fn(
    'recategorizar',
    'Muda a categoria de todas as transações cuja descrição contém o texto (vale também para as futuras do mesmo estabelecimento). O servidor avisa com precisaConfirmar quando o alcance for grande; só então pergunte ao usuário e, se ele aprovar, chame de novo com confirmado=true.',
    { texto: { type: 'string' }, categoria: { type: 'string' }, confirmado: { type: 'boolean' } },
    ['texto', 'categoria'],
  ),
  fn('definir_orcamento', 'Define o limite mensal de uma categoria. limite 0 remove o orçamento.', { categoria: { type: 'string' }, limite: { type: 'number' } }, ['categoria', 'limite']),
  fn('criar_meta', 'Cria uma meta de economia.', { nome: { type: 'string' }, valor: { type: 'number' }, prazo: { type: 'string', description: 'YYYY-MM-DD' }, guardado: { type: 'number' } }, ['nome', 'valor', 'prazo']),
  fn('guardar_na_meta', 'Soma um valor guardado a uma meta existente (procura pelo nome).', { nome: { type: 'string' }, valor: { type: 'number' } }, ['nome', 'valor']),
];

function fn(name: string, description: string, properties: Record<string, unknown>, required: string[] = []) {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } };
}

const SYSTEM = () => {
  const { hoje, mes } = agora();
  const lista = Object.entries(CATEGORIAS).map(([en, [pt]]) => `${pt} (${en})`).join('; ');
  return `Você é o assistente financeiro dentro do app Axis Finance do Gabriel. Hoje é ${hoje} (mês ${mes}). Responda em português do Brasil, curto e direto, sem markdown.
Você tem ferramentas para consultar e alterar os dados reais dele. Regras:
- Nunca invente valores: consulte com as ferramentas antes de afirmar números.
- Para mudar categoria, primeiro use buscar_transacoes se não souber exatamente o que o usuário quer atingir; descreva o que mudou depois.
- Se o pedido do usuário for claro, EXECUTE com a ferramenta, sem pedir confirmação. Pergunte antes só se o pedido for ambíguo ou se a ferramenta devolver precisaConfirmar (use confirmado=true apenas após o usuário aprovar).
- Use apenas categorias existentes. Só crie categoria nova se o usuário pedir explicitamente. A categoria "Entre contas" é ignorada nos totais (use para transferências entre contas dele).
- Você não apaga nada. Se pedirem para apagar metas ou dados, diga que isso é feito pela tela.
Categorias disponíveis: ${lista}.`;
};

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => Number(v) || 0;

function executar(nome: string, a: Args): { dados: unknown; acao?: string; mudou?: boolean } {
  const { mes: mesAtual } = agora();
  switch (nome) {
    case 'ver_painel': {
      const p = painel();
      return { dados: { renda: p.renda, fixosTotal: p.fixosTotal, metasMes: p.metasMes, gastoVariavel: p.gastoVariavel, restanteNoMes: p.restante, podeGastarPorDia: p.porDia, diasRestantes: p.diasRestantes, alertas: p.alertas, metas: p.metas.map((m) => ({ nome: m.name, guardado: m.saved, alvo: m.target, prazo: m.deadline, guardarPorMes: Math.round(m.porMes) })) } };
    }
    case 'gastos_por_categoria': {
      const mes = /^\d{4}-\d{2}$/.test(str(a.mes)) ? str(a.mes) : mesAtual;
      const por: Record<string, number> = {};
      for (const t of loadTxs()) if (t.date.slice(0, 7) === mes && t.amount < 0 && !INTERNA.has(t.category ?? '')) por[rotulo(t.category)] = (por[rotulo(t.category)] ?? 0) - t.amount;
      return { dados: { mes, porCategoria: Object.entries(por).sort((x, y) => y[1] - x[1]).map(([c, v]) => ({ categoria: c, valor: Math.round(v * 100) / 100 })) } };
    }
    case 'buscar_transacoes': {
      const cat = str(a.categoria) ? resolveCategoria(str(a.categoria)) : null;
      if (str(a.categoria) && !cat) return { dados: { erro: 'Categoria desconhecida.' } };
      const txt = semAcento(str(a.texto));
      const mes = /^\d{4}-\d{2}$/.test(str(a.mes)) ? str(a.mes) : null;
      const achadas = loadTxs().filter((t) => (!txt || semAcento(t.description).includes(txt)) && (!cat || t.category === cat) && (!mes || t.date.slice(0, 7) === mes));
      return { dados: { total: achadas.length, transacoes: achadas.slice(0, 30).map((t) => ({ data: t.date.slice(0, 10), descricao: limpa(t.description), valor: t.amount, categoria: rotulo(t.category) })) } };
    }
    case 'recategorizar': {
      const alvo = semAcento(str(a.texto));
      const destino = resolveCategoria(str(a.categoria)) ?? (a.categoria ? str(a.categoria).trim().slice(0, 40) : '');
      if (alvo.length < 3 || !destino) return { dados: { erro: 'Informe um texto (mín. 3 letras) e a categoria.' } };
      const achadas = loadTxs().filter((t) => semAcento(t.description).includes(alvo));
      if (achadas.length === 0) return { dados: { erro: 'Nenhuma transação encontrada com esse texto.' } };
      const chaves = new Set(achadas.map((t) => chave(t.description)));
      if (chaves.size > 15) return { dados: { erro: 'Texto amplo demais (muitos estabelecimentos). Peça um nome mais específico.' } };
      if (achadas.length > 10 && a.confirmado !== true) {
        return { dados: { precisaConfirmar: true, transacoes: achadas.length, estabelecimentos: [...chaves], paraCategoria: rotulo(destino), mensagem: 'Pergunte ao usuário se pode aplicar.' } };
      }
      const antes = [...new Set(achadas.map((t) => rotulo(t.category)))];
      const regra = db.prepare('INSERT INTO merchant_rules (key, category) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET category=excluded.category');
      const unica = db.prepare('INSERT INTO tx_category (tx_id, category) VALUES (?,?) ON CONFLICT(tx_id) DO UPDATE SET category=excluded.category');
      for (const t of achadas) {
        const k = chave(t.description);
        if (k.length >= 3) regra.run(k, destino);
        else unica.run(t.id, destino);
        unica.run(t.id, destino); // garante também sobre correções antigas da própria transação
      }
      return { dados: { ok: true, transacoes: achadas.length, de: antes, para: rotulo(destino) }, acao: `${achadas.length} transações de "${str(a.texto)}" → ${rotulo(destino)}`, mudou: true };
    }
    case 'definir_orcamento': {
      const cat = resolveCategoria(str(a.categoria));
      if (!cat) return { dados: { erro: 'Categoria desconhecida.' } };
      const limite = num(a.limite);
      if (limite > 0) db.prepare('INSERT INTO budgets (category, monthly_limit) VALUES (?,?) ON CONFLICT(category) DO UPDATE SET monthly_limit=excluded.monthly_limit').run(cat, limite);
      else db.prepare('DELETE FROM budgets WHERE category=?').run(cat);
      return { dados: { ok: true }, acao: limite > 0 ? `Orçamento de ${rotulo(cat)}: R$ ${limite}/mês` : `Orçamento de ${rotulo(cat)} removido`, mudou: true };
    }
    case 'criar_meta': {
      const valor = num(a.valor);
      if (!str(a.nome).trim() || valor <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(str(a.prazo))) return { dados: { erro: 'Preciso de nome, valor e prazo (YYYY-MM-DD).' } };
      db.prepare('INSERT INTO goals (name, target, saved, deadline, created_at) VALUES (?,?,?,?,?)').run(str(a.nome).trim(), valor, Math.max(num(a.guardado), 0), str(a.prazo), new Date().toISOString());
      return { dados: { ok: true }, acao: `Meta criada: ${str(a.nome).trim()} (R$ ${valor} até ${str(a.prazo)})`, mudou: true };
    }
    case 'guardar_na_meta': {
      const achadas = listarMetas().filter((m) => semAcento(m.name).includes(semAcento(str(a.nome))));
      if (achadas.length !== 1) return { dados: { erro: achadas.length ? 'Mais de uma meta combina; seja mais específico.' : 'Meta não encontrada.', metas: listarMetas().map((m) => m.name) } };
      db.prepare('UPDATE goals SET saved = MAX(saved + ?, 0) WHERE id=?').run(num(a.valor), achadas[0].id);
      return { dados: { ok: true }, acao: `+R$ ${num(a.valor)} em "${achadas[0].name}"`, mudou: true };
    }
    default:
      return { dados: { erro: 'Ferramenta desconhecida.' } };
  }
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const historico: ChatMsg[] = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m: { role?: string; content?: unknown }) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content)
    .slice(-14)
    .map((m: { role: 'user' | 'assistant'; content: string }) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  if (historico.at(-1)?.role !== 'user') return Response.json({ error: 'Mensagem vazia.' }, { status: 400 });

  const msgs: ChatMsg[] = [{ role: 'system', content: SYSTEM() }, ...historico];
  const acoes: string[] = [];
  let mudou = false;
  try {
    for (let i = 0; i < 6; i++) {
      const m = await chamarComTools(msgs, TOOLS);
      msgs.push({ role: 'assistant', content: m.content ?? null, tool_calls: m.tool_calls });
      if (!m.tool_calls?.length) return Response.json({ reply: (m.content ?? '').replace(/\*\*/g, ''), acoes, mudou });
      for (const c of m.tool_calls) {
        let args: Args = {};
        try {
          args = JSON.parse(c.function.arguments || '{}');
        } catch {}
        const r = executar(c.function.name, args);
        if (r.acao) acoes.push(r.acao);
        if (r.mudou) mudou = true;
        msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(r.dados) });
      }
    }
    return Response.json({ reply: 'Fiz o que consegui, mas a conversa ficou longa. Pode reformular o pedido?', acoes, mudou });
  } catch (e) {
    if (e instanceof IaIndisponivel) return Response.json({ error: e.message }, { status: 503 });
    console.error('chat', e);
    return Response.json({ error: 'Falha ao consultar a IA.', acoes, mudou }, { status: 502 });
  }
}
