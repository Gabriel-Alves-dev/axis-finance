import db from '@/lib/db';
import { CATEGORIAS } from '@/lib/categorias';
import { randomUUID } from 'node:crypto';
import { IaIndisponivel, chamarComTools, type ChatMsg, type ContentPart } from '@/lib/ai';
import { INTERNA, agora, chave, limpa, listarMetas, loadTxs, painel } from '@/lib/insights';

// sem acento, sem pontuação (McDonald's = McDonalds) e com espaços normalizados
const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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
  fn('buscar_transacoes', 'Busca transações por texto da descrição, categoria, mês e/ou ano. Já devolve os TOTAIS (gasto, entradas, quantidade e soma por mês) de tudo que casou, então para "quanto gastei em X" basta UMA chamada, sem consultar mês a mês. Sem mes/ano, busca em todo o histórico. Lista só as 30 mais recentes.', {
    texto: { type: 'string' },
    categoria: { type: 'string' },
    mes: { type: 'string', description: 'YYYY-MM' },
    ano: { type: 'string', description: 'YYYY' },
  }),
  fn(
    'recategorizar',
    'Muda a categoria de todas as transações cuja descrição contém o texto (vale também para as futuras do mesmo estabelecimento). O servidor avisa com precisaConfirmar quando o alcance for grande; só então pergunte ao usuário e, se ele aprovar, chame de novo com confirmado=true.',
    { texto: { type: 'string' }, categoria: { type: 'string' }, confirmado: { type: 'boolean' } },
    ['texto', 'categoria'],
  ),
  fn('definir_orcamento', 'Define o limite mensal de uma categoria. limite 0 remove o orçamento.', { categoria: { type: 'string' }, limite: { type: 'number' } }, ['categoria', 'limite']),
  fn('criar_meta', 'Cria uma meta de economia.', { nome: { type: 'string' }, valor: { type: 'number' }, prazo: { type: 'string', description: 'YYYY-MM-DD' }, guardado: { type: 'number' } }, ['nome', 'valor', 'prazo']),
  fn(
    'registrar_gasto_manual',
    'Lança um gasto (ou entrada) que o banco não mostra, por exemplo dinheiro em espécie ou comprovante. Só funciona com confirmado=true, e isso só vale depois que o usuário viu o que você leu e respondeu aprovando.',
    {
      descricao: { type: 'string', description: 'estabelecimento ou motivo' },
      valor: { type: 'number', description: 'sempre positivo' },
      data: { type: 'string', description: 'YYYY-MM-DD' },
      categoria: { type: 'string' },
      tipo: { type: 'string', enum: ['gasto', 'entrada'], description: 'padrão: gasto' },
      confirmado: { type: 'boolean' },
    },
    ['descricao', 'valor', 'data', 'categoria'],
  ),
  fn(
    'registrar_gastos_lote',
    'Lança VÁRIOS gastos de uma vez (fatura de cartão, lista de compras em dinheiro). Mesma regra do registrar_gasto_manual: a 1ª chamada (sem confirmado) devolve a prévia e o que seria ignorado por já existir; só chame com confirmado=true depois de o usuário ver a lista e aprovar, em uma mensagem sem anexo. Use o nome do cartão/banco em origem quando souber (ex.: "Cartão Mercado Pago").',
    {
      itens: {
        type: 'array',
        description: 'até 60 itens',
        items: {
          type: 'object',
          properties: {
            descricao: { type: 'string' },
            valor: { type: 'number', description: 'positivo' },
            data: { type: 'string', description: 'YYYY-MM-DD' },
            categoria: { type: 'string' },
          },
          required: ['descricao', 'valor', 'data', 'categoria'],
        },
      },
      origem: { type: 'string', description: 'ex.: Cartão Mercado Pago' },
      confirmado: { type: 'boolean' },
    },
    ['itens'],
  ),
  fn('remover_gasto_manual', 'Remove um lançamento manual feito por este chat (nunca transações do banco). Informe o texto da descrição.', { texto: { type: 'string' } }, ['texto']),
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
- Nunca invente valores: consulte com as ferramentas antes de afirmar números. Perguntas sobre os dados dele ("quanto gastei em X", "como estou") você responde chamando as ferramentas, não com conselhos genéricos. Prefira poucas chamadas: buscar_transacoes já traz os totais.
- Para mudar categoria, primeiro use buscar_transacoes se não souber exatamente o que o usuário quer atingir; descreva o que mudou depois.
- Se o pedido do usuário for claro, EXECUTE com a ferramenta, sem pedir confirmação. Pergunte antes só se o pedido for ambíguo ou se a ferramenta devolver precisaConfirmar (use confirmado=true apenas após o usuário aprovar).
- Use apenas categorias existentes. Só crie categoria nova se o usuário pedir explicitamente. A categoria "Entre contas" é ignorada nos totais (use para transferências entre contas dele).
- Você pode receber fotos e PDFs (nota fiscal, comprovante, fatura, boleto, contrato). Descreva em poucas linhas o que leu (estabelecimento, valor, data) e, se for um gasto que o banco não mostra, proponha lançar com registrar_gasto_manual. NUNCA lance na mesma resposta em que o anexo chegou: mostre a leitura, pergunte se está certo e só lance depois que o usuário aprovar (confirmado=true). Se o valor ou a data estiverem ilegíveis, pergunte em vez de chutar. Antes de lançar, confira com buscar_transacoes se o mesmo gasto já não veio do banco (mesmo valor e data próxima) para não duplicar.
- Aprovação: se na sua mensagem anterior você já mostrou a lista/prévia e perguntou se podia lançar, e o usuário respondeu aprovando (sim, pode, lança, ok), chame IMEDIATAMENTE a ferramenta com confirmado=true e os mesmos itens. Não repita a prévia nem pergunte de novo.
- Cartão do Mercado Pago: o banco não envia as compras dele. Se o usuário mandar a fatura/print dele, liste os itens lidos, informe o total e use registrar_gastos_lote (origem "Cartão Mercado Pago") após a aprovação. Ignore da fatura linhas de pagamento da própria fatura e juros/encargos só se o usuário pedir; avise quando o total lido não bater com o total da fatura.
- Lançamentos manuais (os que foram lançados por este chat, marcados "manual") PODEM ser removidos: quando o usuário pedir para desfazer ou remover um deles, chame remover_gasto_manual com um trecho da descrição. Só recuse (dizendo que é pela tela) se o pedido for apagar metas ou transações que vieram do banco.
Categorias disponíveis: ${lista}.`;
};

type Args = Record<string, unknown>;
type Ctx = { temAnexo: boolean; req: string; ultimaFala: string };

// prévias de lote aguardando aprovação (em memória; some se o servidor reiniciar, aí a prévia é refeita)
const g = globalThis as unknown as { __pendentes?: Map<string, { req: string; em: number }> };
const pendentes = (g.__pendentes ??= new Map());
const APROVA = /\b(sim|pode|podes|lanca|lance|lancar|ok|okay|confirm\w*|isso|manda|mande|vai|claro|certo|positivo|beleza|fechado|aprovo|aprovado)\b/;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => Number(v) || 0;

function executar(nome: string, a: Args, contexto: Ctx): { dados: unknown; acao?: string; mudou?: boolean } {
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
      const ano = /^\d{4}$/.test(str(a.ano)) ? str(a.ano) : null;
      const achadas = loadTxs().filter((t) => (!txt || semAcento(t.description).includes(txt)) && (!cat || t.category === cat) && (!mes || t.date.slice(0, 7) === mes) && (!ano || t.date.slice(0, 4) === ano));
      const gastos = achadas.filter((t) => t.amount < 0);
      const porMes: Record<string, number> = {};
      for (const t of gastos) porMes[t.date.slice(0, 7)] = Math.round(((porMes[t.date.slice(0, 7)] ?? 0) - t.amount) * 100) / 100;
      return { dados: { total: achadas.length, totalGasto: Math.round(-gastos.reduce((s, t) => s + t.amount, 0) * 100) / 100, totalEntradas: Math.round(achadas.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0) * 100) / 100, gastoPorMes: porMes, mostrandoAsMaisRecentes: Math.min(achadas.length, 30), transacoes: achadas.slice(0, 30).map((t) => ({ data: t.date.slice(0, 10), descricao: limpa(t.description), valor: t.amount, categoria: rotulo(t.category) })) } };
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
    case 'registrar_gasto_manual': {
      const valor = Math.abs(num(a.valor));
      const cat = resolveCategoria(str(a.categoria));
      const data = str(a.data);
      if (!str(a.descricao).trim() || valor <= 0 || !cat || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
        return { dados: { erro: 'Preciso de descrição, valor, data (YYYY-MM-DD) e uma categoria existente.' } };
      }
      const entrada = str(a.tipo) === 'entrada';
      const resumo = { descricao: str(a.descricao).trim(), valor, data, categoria: rotulo(cat), tipo: entrada ? 'entrada' : 'gasto' };
      // só aceita a confirmação se o usuário respondeu depois de ver a leitura (sem anexo novo na mensagem)
      if (a.confirmado !== true || contexto.temAnexo) {
        return { dados: { precisaConfirmar: true, ...resumo, mensagem: 'Mostre estes dados ao usuário e pergunte se pode lançar. Não diga que já lançou.' } };
      }
      db.prepare('INSERT INTO transactions (id, account_id, date, description, amount, type, category) VALUES (?,?,?,?,?,?,?)').run(
        `manual-${randomUUID()}`,
        'manual',
        `${data}T12:00:00.000Z`,
        resumo.descricao,
        entrada ? valor : -valor,
        entrada ? 'CREDIT' : 'DEBIT',
        cat,
      );
      return { dados: { ok: true }, acao: `Lançado: ${resumo.descricao} · R$ ${valor.toFixed(2)} · ${resumo.categoria}`, mudou: true };
    }
    case 'registrar_gastos_lote': {
      const brutos = Array.isArray(a.itens) ? (a.itens as Args[]).slice(0, 60) : [];
      const origem = str(a.origem).trim().slice(0, 40);
      const validos: { descricao: string; valor: number; data: string; cat: string }[] = [];
      const invalidos: string[] = [];
      for (const it of brutos) {
        const cat = resolveCategoria(str(it.categoria));
        const valor = Math.abs(num(it.valor));
        if (!str(it.descricao).trim() || valor <= 0 || !cat || !/^\d{4}-\d{2}-\d{2}$/.test(str(it.data))) invalidos.push(str(it.descricao) || '(sem descrição)');
        else validos.push({ descricao: (origem ? `${origem} · ` : '') + str(it.descricao).trim(), valor, data: str(it.data), cat });
      }
      if (validos.length === 0) return { dados: { erro: 'Nenhum item válido (precisa de descrição, valor, data YYYY-MM-DD e categoria existente).', invalidos } };

      // já lançados antes (mesma descrição, data e valor) são ignorados, para não duplicar a mesma fatura
      const existentes = new Set(
        (db.prepare("SELECT description, substr(date,1,10) d, amount FROM transactions WHERE id LIKE 'manual-%'").all() as { description: string; d: string; amount: number }[]).map((t) => `${semAcento(t.description)}|${t.d}|${-t.amount}`),
      );
      const novos = validos.filter((v) => !existentes.has(`${semAcento(v.descricao)}|${v.data}|${v.valor}`));
      const repetidos = validos.length - novos.length;
      const total = Math.round(novos.reduce((s, v) => s + v.valor, 0) * 100) / 100;
      const previa = novos.slice(0, 60).map((v) => `${v.data} ${v.descricao} R$ ${v.valor.toFixed(2)} (${rotulo(v.cat)})`);

      // confirmação imposta aqui: a prévia precisa ter sido gerada em uma requisição ANTERIOR, com a mesma lista,
      // e a mensagem atual do usuário precisa ser uma aprovação, sem anexo novo
      const hash = novos.map((v) => `${v.data}|${v.valor}`).sort().join(';');
      const pend = pendentes.get(hash);
      const aprovado = !contexto.temAnexo && !!pend && pend.req !== contexto.req && Date.now() - pend.em < 30 * 60_000 && APROVA.test(semAcento(contexto.ultimaFala));
      if (!aprovado) {
        pendentes.set(hash, { req: contexto.req, em: Date.now() });
        return { dados: { precisaConfirmar: true, itens: novos.length, total, jaLancadosIgnorados: repetidos, invalidos, previa, mensagem: 'Mostre a lista e o total ao usuário e pergunte se pode lançar. Não diga que já lançou. Quando o usuário aprovar na próxima mensagem, chame ESTA MESMA ferramenta de novo com os mesmos itens e confirmado=true (não mostre a prévia outra vez).' } };
      }
      pendentes.delete(hash);
      if (novos.length === 0) return { dados: { ok: true, lancados: 0, jaLancadosIgnorados: repetidos } };
      const ins = db.prepare('INSERT INTO transactions (id, account_id, date, description, amount, type, category) VALUES (?,?,?,?,?,?,?)');
      db.exec('BEGIN');
      try {
        for (const v of novos) ins.run(`manual-${randomUUID()}`, 'manual', `${v.data}T12:00:00.000Z`, v.descricao, -v.valor, 'DEBIT', v.cat);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return { dados: { ok: true, lancados: novos.length, total, jaLancadosIgnorados: repetidos }, acao: `${novos.length} gastos lançados (R$ ${total.toFixed(2)})${repetidos ? `, ${repetidos} já existiam` : ''}`, mudou: true };
    }
    case 'remover_gasto_manual': {
      const alvo = semAcento(str(a.texto));
      const achadas = (db.prepare("SELECT id, description, amount FROM transactions WHERE id LIKE 'manual-%'").all() as { id: string; description: string; amount: number }[]).filter((t) => alvo.length >= 3 && semAcento(t.description).includes(alvo));
      if (achadas.length !== 1) return { dados: { erro: achadas.length ? 'Mais de um lançamento manual combina; seja mais específico.' : 'Nenhum lançamento manual encontrado.', manuais: (db.prepare("SELECT description, amount FROM transactions WHERE id LIKE 'manual-%' ORDER BY date DESC LIMIT 10").all() as { description: string; amount: number }[]) } };
      db.prepare('DELETE FROM transactions WHERE id=?').run(achadas[0].id);
      db.prepare('DELETE FROM tx_category WHERE tx_id=?').run(achadas[0].id);
      return { dados: { ok: true }, acao: `Lançamento manual removido: ${achadas[0].description}`, mudou: true };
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

  // anexos valem só para a última mensagem (imagem como data URL, PDF em base64)
  const partes: ContentPart[] = [];
  const anexos: { type?: string; name?: string; data?: string }[] = Array.isArray(body.attachments) ? body.attachments.slice(0, 3) : [];
  for (const x of anexos) {
    if (typeof x.data !== 'string' || x.data.length > 6_000_000) return Response.json({ error: 'Arquivo grande demais (máx. ~4 MB).' }, { status: 413 });
    if (x.type === 'image' && /^data:image\/(jpeg|png|webp);base64,/.test(x.data)) partes.push({ type: 'image_url', image_url: { url: x.data } });
    else if (x.type === 'pdf') partes.push({ type: 'file', file: { filename: (x.name ?? 'documento.pdf').slice(0, 80), file_data: `data:application/pdf;base64,${x.data.replace(/^data:application\/pdf;base64,/, '')}` } });
    else return Response.json({ error: 'Tipo de arquivo não suportado (use foto ou PDF).' }, { status: 415 });
  }
  const contexto: Ctx = { temAnexo: partes.length > 0, req: randomUUID(), ultimaFala: String(historico[historico.length - 1].content ?? '') };
  if (contexto.temAnexo) {
    const ultimo = historico[historico.length - 1];
    historico[historico.length - 1] = { role: 'user', content: [{ type: 'text', text: String(ultimo.content || 'Veja este anexo.') }, ...partes] };
  }

  const msgs: ChatMsg[] = [{ role: 'system', content: SYSTEM() }, ...historico];
  const acoes: string[] = [];
  let mudou = false;
  try {
    for (let i = 0; i < 8; i++) {
      const m = await chamarComTools(msgs, TOOLS);
      msgs.push({ role: 'assistant', content: m.content ?? null, tool_calls: m.tool_calls });
      if (!m.tool_calls?.length) return Response.json({ reply: String(m.content ?? '').replace(/\*\*/g, ''), acoes, mudou });
      for (const c of m.tool_calls) {
        let args: Args = {};
        try {
          args = JSON.parse(c.function.arguments || '{}');
        } catch {}
        const r = executar(c.function.name, args, contexto);
        if (r.acao) acoes.push(r.acao);
        if (r.mudou) mudou = true;
        msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(r.dados) });
      }
    }
    console.error('chat: limite de rodadas de ferramentas', historico.at(-1)?.content);
    return Response.json({ reply: 'Não consegui concluir essa consulta (precisei de passos demais). Tente pedir de outro jeito, por exemplo com um período ou um nome mais específico.', acoes, mudou });
  } catch (e) {
    if (e instanceof IaIndisponivel) return Response.json({ error: e.message }, { status: 503 });
    console.error('chat', e);
    return Response.json({ error: 'Falha ao consultar a IA.', acoes, mudou }, { status: 502 });
  }
}
