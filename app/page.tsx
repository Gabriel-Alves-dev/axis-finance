'use client';
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';

// o widget usa `window` ao importar, então só carrega no navegador
const PluggyConnect = dynamic(() => import('react-pluggy-connect').then((m) => m.PluggyConnect), { ssr: false });

type Account = { id: string; name: string; type: string; balance: number; currency: string };
type Tx = { id: string; date: string; description: string; amount: number; category: string | null; account: string };

const TIPO: Record<string, string> = { BANK: 'Conta', CREDIT: 'Cartão' };
// transferências entre as próprias contas não são receita nem gasto
const INTERNA = new Set(['Same person transfer']);

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function Home() {
  const [token, setToken] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [busy, setBusy] = useState(false);
  const [mes, setMes] = useState('todos');

  const load = useCallback(async () => {
    const d = await fetch('/api/data').then((r) => r.json());
    setAccounts(d.accounts);
    setTxs(d.transactions);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function connect() {
    const d = await fetch('/api/connect-token', { method: 'POST' }).then((r) => r.json());
    setToken(d.accessToken);
  }
  async function sync(itemId?: string) {
    setBusy(true);
    await fetch('/api/sync', { method: 'POST', body: JSON.stringify({ itemId }) });
    await load();
    setBusy(false);
  }

  const meses = Array.from(new Set(txs.map((t) => t.date.slice(0, 7)))).sort().reverse();
  const lista = mes === 'todos' ? txs : txs.filter((t) => t.date.slice(0, 7) === mes);
  const reais = lista.filter((t) => !INTERNA.has(t.category ?? ''));
  const entradas = reais.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const saidas = reais.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Axis Finance</h1>
        <div className="flex gap-2">
          <button onClick={connect} className="rounded bg-black px-3 py-1.5 text-white">
            Conectar banco
          </button>
          <button onClick={() => sync()} disabled={busy} className="rounded border px-3 py-1.5">
            {busy ? 'Sincronizando...' : 'Sincronizar'}
          </button>
        </div>
      </header>

      <section className="grid grid-cols-3 gap-3">
        <div className="rounded border p-3">
          <p className="text-sm opacity-60">Saldo total</p>
          <p className="text-xl">{brl(accounts.reduce((s, a) => s + a.balance, 0))}</p>
        </div>
        <div className="rounded border p-3">
          <p className="text-sm opacity-60">Entradas</p>
          <p className="text-xl text-green-600">{brl(entradas)}</p>
        </div>
        <div className="rounded border p-3">
          <p className="text-sm opacity-60">Saídas</p>
          <p className="text-xl text-red-600">{brl(saidas)}</p>
        </div>
      </section>

      <section>
        <h2 className="mb-2 font-medium">Contas</h2>
        {accounts.map((a) => (
          <div key={a.id} className="flex justify-between border-b py-1.5">
            <span>
              {a.name.trim()} <span className="opacity-50">({TIPO[a.type] ?? a.type})</span>
            </span>
            <span>{brl(a.balance)}</span>
          </div>
        ))}
      </section>

      <section>
        <div className="mb-2 flex items-center gap-3">
          <h2 className="font-medium">Transações</h2>
          <select value={mes} onChange={(e) => setMes(e.target.value)} className="rounded border px-2 py-1 text-sm">
            <option value="todos">Todos os meses</option>
            {meses.map((m) => (
              <option key={m} value={m}>
                {m.slice(5)}/{m.slice(0, 4)}
              </option>
            ))}
          </select>
          <span className="text-xs opacity-50">totais excluem transferências entre suas contas</span>
        </div>
        {lista.map((t) => (
          <div key={t.id} className="flex justify-between border-b py-1.5 text-sm">
            <span>
              {new Date(t.date).toLocaleDateString('pt-BR')} · {t.description}{' '}
              <span className="opacity-50">{t.category}</span>
            </span>
            <span className={t.amount < 0 ? 'text-red-600' : 'text-green-600'}>{brl(t.amount)}</span>
          </div>
        ))}
      </section>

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
    </main>
  );
}
