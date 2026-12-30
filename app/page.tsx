'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';

// o widget usa `window` ao importar, então só carrega no navegador
import { CATEGORIAS } from '@/lib/categorias';
import Hoje from './_components/Hoje';
import Metas from './_components/Metas';
import Chat from './_components/Chat';

const PluggyConnect = dynamic(() => import('react-pluggy-connect').then((m) => m.PluggyConnect), { ssr: false });

type Account = { id: string; name: string; type: string; balance: number; currency: string; banco: string; credit_limit: number | null; available_credit: number | null };
type Tx = { id: string; date: string; description: string; amount: number; category: string | null; account: string; banco: string };

const TIPO: Record<string, string> = { BANK: 'Conta', CREDIT: 'Cartão' };
// transferências entre as próprias contas não são receita nem gasto
const INTERNA = new Set(['Same person transfer']);

const cat = (c: string | null): [string, string] => CATEGORIAS[c ?? ''] ?? [c ?? 'Sem categoria', '•'];

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const nomeMes = (m: string) => `${MESES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

function limpaDescricao(d: string) {
  return d
    .replace(/^DEBITO VISA ELECTRON BRASIL \d{2}\/\d{2}\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function rotuloDia(iso: string) {
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
}

function Icone({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export default function Home() {
  const [token, setToken] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mes, setMes] = useState('todos');
  const [banco, setBanco] = useState('todos');
  const [bancos, setBancos] = useState<string[]>([]);
  const [aba, setAba] = useState<'hoje' | 'metas' | 'ia' | 'resumo' | 'transacoes'>('hoje');
  const [budgets, setBudgets] = useState<Record<string, number>>({});
  const [menu, setMenu] = useState(false);
  const [senhaModal, setSenhaModal] = useState(false);
  const [senha, setSenha] = useState({ current: '', next: '' });
  const [senhaMsg, setSenhaMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  const load = useCallback(async () => {
    const [rd, rb] = await Promise.all([fetch('/api/data'), fetch('/api/budgets')]);
    if (rd.status === 401) {
      window.location.href = '/login';
      return;
    }
    const [d, b] = await Promise.all([rd.json(), rb.json()]);
    setAccounts(d.accounts);
    setTxs(d.transactions);
    setBancos(d.bancos ?? []);
    setBudgets(b);
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function setBudget(category: string, limit: number) {
    await fetch('/api/budgets', { method: 'POST', body: JSON.stringify({ category, limit }) });
    setBudgets((b) => {
      const n = { ...b };
      if (limit > 0) n[category] = limit;
      else delete n[category];
      return n;
    });
  }
  async function sair() {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login';
  }
  async function trocarSenha(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch('/api/password', { method: 'POST', body: JSON.stringify(senha) });
    const j = await r.json().catch(() => ({}));
    setSenhaMsg({ ok: r.ok, texto: r.ok ? 'Senha alterada.' : (j.error ?? 'Erro ao alterar.') });
    if (r.ok) setSenha({ current: '', next: '' });
  }
  async function connect() {
    setMenu(false);
    const d = await fetch('/api/connect-token', { method: 'POST' }).then((r) => r.json());
    setToken(d.accessToken);
  }
  async function sync(itemId?: string) {
    setBusy(true);
    await fetch('/api/sync', { method: 'POST', body: JSON.stringify({ itemId }) });
    await load();
    setBusy(false);
  }

  // o filtro de banco só vale no Resumo e no Extrato; Hoje, Metas e IA olham tudo
  const filtraBanco = aba === 'resumo' || aba === 'transacoes';
  const bancoAtivo = filtraBanco ? banco : 'todos';
  const txsB = useMemo(() => (bancoAtivo === 'todos' ? txs : txs.filter((t) => t.banco === bancoAtivo)), [txs, bancoAtivo]);
  const contasB = useMemo(() => (bancoAtivo === 'todos' ? accounts : accounts.filter((a) => a.banco === bancoAtivo)), [accounts, bancoAtivo]);
  const meses = useMemo(() => Array.from(new Set(txsB.map((t) => t.date.slice(0, 7)))).sort().reverse(), [txsB]);
  const lista = useMemo(() => (mes === 'todos' ? txsB : txsB.filter((t) => t.date.slice(0, 7) === mes)), [txsB, mes]);
  const reais = useMemo(() => lista.filter((t) => !INTERNA.has(t.category ?? '')), [lista]);
  const entradas = reais.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const saidas = reais.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  // cartão não é dinheiro disponível: fica fora do saldo
  const saldo = contasB.filter((a) => a.type !== 'CREDIT').reduce((s, a) => s + a.balance, 0);
  const cartoes = contasB.filter((a) => a.type === 'CREDIT').reduce((s, a) => s + a.balance, 0);

  const porCategoria = useMemo(
    () =>
      Object.entries(
        reais
          .filter((t) => t.amount < 0)
          .reduce<Record<string, number>>((acc, t) => {
            const c = t.category ?? 'Sem categoria';
            acc[c] = (acc[c] ?? 0) + -t.amount;
            return acc;
          }, {}),
      ).sort((a, b) => b[1] - a[1]),
    [reais],
  );
  const maiorGasto = porCategoria[0]?.[1] ?? 0;

  const porDia = useMemo(() => {
    const g = new Map<string, Tx[]>();
    for (const t of lista) {
      const k = t.date.slice(0, 10);
      g.set(k, [...(g.get(k) ?? []), t]);
    }
    return Array.from(g.entries());
  }, [lista]);

  const card = 'rounded-2xl border border-line bg-card';

  return (
    <div className="mx-auto min-h-screen w-full max-w-3xl overflow-x-clip px-4 pb-28 pt-5 sm:px-6">
      {/* topo */}
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand to-emerald-400 text-sm font-bold text-black">
            A
          </div>
          <div className="leading-tight">
            <p className="text-[15px] font-semibold">Axis Finance</p>
            <p className="text-xs text-white/40">{bancos.length > 1 ? `${bancos.length} bancos` : (bancos[0] ?? 'Conecte um banco')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => sync()}
            disabled={busy}
            aria-label="Sincronizar"
            className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-card text-white/80 active:scale-95"
          >
            <span className={busy ? 'animate-spin' : ''}>
              <Icone d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" />
            </span>
          </button>
          <button
            onClick={() => setMenu(true)}
            aria-label="Menu"
            className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-card text-white/80 active:scale-95"
          >
            <Icone d="M4 7h16M4 12h16M4 17h16" />
          </button>
        </div>
      </header>

      {/* banco */}
      {bancos.length > 1 && filtraBanco && (
        <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {['todos', ...bancos].map((b) => (
            <button
              key={b}
              onClick={() => {
                setBanco(b);
                setMes('todos');
              }}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-sm transition ${
                banco === b ? 'border border-brand bg-brand/15 font-medium text-white' : 'border border-line bg-card text-white/60'
              }`}
            >
              {b === 'todos' ? 'Todos os bancos' : b}
            </button>
          ))}
        </div>
      )}

      {/* período */}
      {(aba === 'resumo' || aba === 'transacoes') && (
      <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {[['todos', 'Tudo'], ...meses.map((m) => [m, nomeMes(m)])].map(([k, label]) => (
          <button
            key={k}
            onClick={() => setMes(k)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm transition ${
              mes === k ? 'bg-white font-medium text-black' : 'border border-line bg-card text-white/60'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      )}

      {/* saldo */}
      <section className={`fade-up mt-4 overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-[#1a2147] via-card to-card p-5 ${aba === 'ia' ? 'hidden' : ''}`}>
        <p className="text-sm text-white/50">{bancoAtivo === 'todos' ? 'Saldo total' : `Saldo · ${bancoAtivo}`}</p>
        {loading ? (
          <div className="mt-2 h-10 w-48 animate-pulse rounded-lg bg-white/10" />
        ) : (
          <p className="num mt-1 text-4xl font-semibold">{brl(saldo)}</p>
        )}
        {cartoes !== 0 && <p className="mt-1 text-xs text-white/40">+ {brl(cartoes)} em cartão (fora do saldo)</p>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-black/25 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-white/50">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-up/15 text-up">
                <Icone d="M7 17 17 7M8 7h9v9" />
              </span>
              Entradas
            </div>
            <p className="num mt-1.5 text-[17px] font-medium text-up">{brl(entradas)}</p>
          </div>
          <div className="rounded-2xl bg-black/25 p-3.5">
            <div className="flex items-center gap-1.5 text-xs text-white/50">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-down/15 text-down">
                <Icone d="M7 7l10 10M17 8v9H8" />
              </span>
              Saídas
            </div>
            <p className="num mt-1.5 text-[17px] font-medium text-down">{brl(Math.abs(saidas))}</p>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-white/30">Não conta transferências entre suas contas.</p>
      </section>

      {/* abas */}
      <div className="mt-5 grid grid-cols-5 rounded-2xl border border-line bg-card p-1">
        {(
          [
            ['hoje', 'Hoje'],
            ['metas', 'Metas'],
            ['ia', 'IA'],
            ['resumo', 'Resumo'],
            ['transacoes', 'Extrato'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setAba(k)}
            className={`rounded-xl py-2.5 text-[13px] transition ${aba === k ? 'bg-card-2 font-medium text-white' : 'text-white/50'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {aba === 'hoje' && <Hoje nomeCategoria={(c) => cat(c)[0]} onCategorizou={load} />}
      {aba === 'metas' && <Metas />}
      {aba === 'ia' && <Chat onMudou={load} />}

      {aba === 'resumo' && (
        <div className="fade-up mt-5 space-y-6">
          {/* contas */}
          <section>
            <h2 className="mb-2.5 text-sm font-medium text-white/60">Contas</h2>
            <div className="space-y-2">
              {contasB.map((a) => (
                <div key={a.id} className="space-y-1">
                <div className={`${card} flex items-center justify-between gap-3 p-3.5`}>
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ec0000]/15 text-lg">
                      {a.type === 'CREDIT' ? '💳' : '🏦'}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {/* quando o nome é só o do banco, o tipo da conta é a informação útil */}
                        {a.name.replace(/^banco\s+/i, '').replace(/\s+pessoa\s+f[ií]sica.*$/i, '').trim() === a.banco
                          ? a.type === 'CREDIT'
                            ? 'Cartão de crédito'
                            : 'Conta corrente'
                          : a.name.trim()}
                      </p>
                      <p className="text-xs text-white/40">
                        {a.banco}
                        {a.type === 'CREDIT' && a.credit_limit ? ` · limite ${brl(a.credit_limit)}` : ''}
                      </p>
                    </div>
                  </div>
                  <p className="num shrink-0 text-sm font-medium">{a.type === 'CREDIT' && a.credit_limit ? `${brl(a.balance)} usado` : brl(a.balance)}</p>
                </div>
                {a.type === 'CREDIT' && a.credit_limit ? (
                  <div className="-mt-1 px-3.5 pb-1">
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
                      <div
                        className={`h-full rounded-full ${a.balance / a.credit_limit > 0.9 ? 'bg-down' : a.balance / a.credit_limit > 0.7 ? 'bg-amber-400' : 'bg-brand'}`}
                        style={{ width: `${Math.min((a.balance / a.credit_limit) * 100, 100)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-white/30">
                      Disponível {brl(a.available_credit ?? a.credit_limit - a.balance)} · o banco não envia as compras do cartão; lance pelo chat (aba IA) mandando a fatura.
                    </p>
                  </div>
                ) : null}
                </div>
              ))}
              {!loading && contasB.length === 0 && (
                <div className={`${card} p-6 text-center`}>
                  <p className="text-sm text-white/60">Nenhuma conta conectada ainda.</p>
                  <button onClick={connect} className="mt-3 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black">
                    Conectar banco
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* categorias */}
          <section>
            <div className="mb-2.5 flex items-baseline justify-between">
              <h2 className="text-sm font-medium text-white/60">Gastos por categoria</h2>
              {mes === 'todos' && <span className="text-[11px] text-white/30">escolha um mês p/ orçamento</span>}
            </div>
            <div className={`${card} divide-y divide-line`}>
              {porCategoria.map(([c, valor]) => {
                const [nome, emoji] = cat(c);
                const limite = budgets[c];
                const pct = limite && mes !== 'todos' ? (valor / limite) * 100 : null;
                const barra = pct !== null ? Math.min(pct, 100) : maiorGasto ? (valor / maiorGasto) * 100 : 0;
                const cor = pct === null ? 'bg-brand' : pct > 100 ? 'bg-down' : pct > 80 ? 'bg-amber-400' : 'bg-up';
                return (
                  <div key={c} className="p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-card-2 text-base">{emoji}</span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{nome}</p>
                          {pct !== null && (
                            <p className={`text-xs ${pct > 100 ? 'text-down' : 'text-white/40'}`}>
                              {Math.round(pct)}% de {brl(limite)}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <p className={`num text-sm font-medium ${pct !== null && pct > 100 ? 'text-down' : ''}`}>{brl(valor)}</p>
                        <input
                          key={`${c}-${limite ?? ''}`}
                          type="number"
                          min="0"
                          inputMode="decimal"
                          placeholder="meta"
                          defaultValue={limite ?? ''}
                          onBlur={(e) => {
                            const v = Number(e.target.value) || 0;
                            if (v !== (limite ?? 0)) setBudget(c, v);
                          }}
                          className="w-16 rounded-lg border border-line bg-card-2 px-2 py-1.5 text-right text-xs outline-none placeholder:text-white/25 focus:border-brand"
                        />
                      </div>
                    </div>
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/5">
                      <div className={`h-full rounded-full transition-all ${cor}`} style={{ width: `${barra}%` }} />
                    </div>
                  </div>
                );
              })}
              {porCategoria.length === 0 && <p className="p-6 text-center text-sm text-white/40">Sem gastos neste período.</p>}
            </div>
          </section>
        </div>
      )}

      {aba === 'transacoes' && (
        <div className="fade-up mt-5 space-y-5">
          {porDia.map(([dia, itens]) => (
            <section key={dia}>
              <h3 className="mb-2 text-xs font-medium text-white/40 first-letter:uppercase">{rotuloDia(dia)}</h3>
              <div className={`${card} divide-y divide-line`}>
                {itens.map((t) => {
                  const [nome, emoji] = cat(t.category);
                  return (
                    <div key={t.id} className="flex items-center justify-between gap-3 p-3.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-card-2 text-base">{emoji}</span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{limpaDescricao(t.description)}</p>
                          <p className="text-xs text-white/40">
                            {nome}
                            {t.id.startsWith('manual-') ? ' · manual' : ''}
                          </p>
                        </div>
                      </div>
                      <p className={`num shrink-0 text-sm font-medium ${t.amount < 0 ? 'text-white' : 'text-up'}`}>
                        {t.amount > 0 ? '+' : ''}
                        {brl(t.amount)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          {porDia.length === 0 && <p className="py-10 text-center text-sm text-white/40">Nenhuma transação.</p>}
        </div>
      )}

      {/* menu inferior (sheet) */}
      {menu && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/60 backdrop-blur-sm sm:items-center sm:justify-center" onClick={() => setMenu(false)}>
          <div className="sheet-in w-full rounded-t-3xl border border-line bg-card p-4 pb-8 sm:max-w-sm sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/15 sm:hidden" />
            {[
              ['Conectar banco', 'M12 5v14M5 12h14', connect],
              [
                'Alterar senha',
                'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
                () => {
                  setMenu(false);
                  setSenhaMsg(null);
                  setSenhaModal(true);
                },
              ],
              ['Sair', 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10', sair],
            ].map(([label, icone, fn]) => (
              <button
                key={label as string}
                onClick={fn as () => void}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3.5 text-left text-[15px] active:bg-white/5"
              >
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-card-2 text-white/80">
                  <Icone d={icone as string} />
                </span>
                {label as string}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* alterar senha */}
      {senhaModal && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-sm sm:items-center sm:justify-center" onClick={() => setSenhaModal(false)}>
          <form
            onSubmit={trocarSenha}
            onClick={(e) => e.stopPropagation()}
            className="sheet-in w-full space-y-3 rounded-t-3xl border border-line bg-card p-5 pb-8 sm:max-w-sm sm:rounded-3xl"
          >
            <h3 className="text-lg font-semibold">Alterar senha</h3>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Senha atual"
              value={senha.current}
              onChange={(e) => setSenha({ ...senha, current: e.target.value })}
              className="w-full rounded-xl border border-line bg-card-2 px-4 py-3 outline-none focus:border-brand"
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Nova senha (mín. 8 caracteres)"
              value={senha.next}
              onChange={(e) => setSenha({ ...senha, next: e.target.value })}
              className="w-full rounded-xl border border-line bg-card-2 px-4 py-3 outline-none focus:border-brand"
            />
            {senhaMsg && <p className={`text-sm ${senhaMsg.ok ? 'text-up' : 'text-down'}`}>{senhaMsg.texto}</p>}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button type="button" onClick={() => setSenhaModal(false)} className="rounded-xl border border-line py-3 text-sm">
                Fechar
              </button>
              <button disabled={!senha.current || senha.next.length < 8} className="rounded-xl bg-white py-3 text-sm font-medium text-black disabled:opacity-40">
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {token && (
        <PluggyConnect
          connectToken={token}
          includeSandbox={false}
          onSuccess={async ({ item }) => {
            setToken(null);
            await sync(item.id);
          }}
          onError={(e) => {
            console.error(e);
            setToken(null);
          }}
          onClose={() => setToken(null)}
        />
      )}
    </div>
  );
}
