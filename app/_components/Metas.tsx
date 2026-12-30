'use client';
import { useCallback, useEffect, useState } from 'react';

type Meta = {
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

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const card = 'rounded-2xl border border-line bg-card';
const input = 'w-full rounded-xl border border-line bg-card-2 px-4 py-3 text-base outline-none focus:border-brand';

export default function Metas() {
  const [metas, setMetas] = useState<Meta[] | null>(null);
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ name: '', target: '', deadline: '', saved: '' });
  const [erro, setErro] = useState('');
  const [aporte, setAporte] = useState<{ id: number; valor: string } | null>(null);

  const carregar = useCallback(async () => setMetas(await fetch('/api/goals').then((r) => r.json())), []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch('/api/goals', { method: 'POST', body: JSON.stringify(f) });
    if (!r.ok) return setErro((await r.json().catch(() => ({}))).error ?? 'Erro ao criar.');
    setF({ name: '', target: '', deadline: '', saved: '' });
    setErro('');
    setNovo(false);
    carregar();
  }
  async function guardar(id: number) {
    const v = Number(aporte?.valor.replace(',', '.'));
    if (!v) return setAporte(null);
    await fetch('/api/goals', { method: 'PUT', body: JSON.stringify({ id, add: v }) });
    setAporte(null);
    carregar();
  }
  async function apagar(id: number, nome: string) {
    if (!window.confirm(`Apagar a meta "${nome}"?`)) return;
    await fetch('/api/goals', { method: 'DELETE', body: JSON.stringify({ id }) });
    carregar();
  }

  return (
    <div className="fade-up mt-5 space-y-3">
      {metas?.map((m) => {
        const completa = m.faltam === 0;
        return (
          <div key={m.id} className={`${card} p-4`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{m.name}</p>
                <p className="text-xs text-white/40">
                  até {new Date(m.deadline + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                </p>
              </div>
              <button onClick={() => apagar(m.id, m.name)} aria-label="Apagar meta" className="shrink-0 px-2 text-white/30 active:text-down">
                ✕
              </button>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <p className="num text-xl font-semibold">{brl(m.saved)}</p>
              <p className="num text-sm text-white/40">de {brl(m.target)}</p>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/5">
              <div className={`h-full rounded-full ${completa ? 'bg-up' : 'bg-brand'}`} style={{ width: `${m.pct}%` }} />
            </div>
            <p className={`mt-2 text-xs ${m.atrasada ? 'text-down' : 'text-white/50'}`}>
              {completa
                ? 'Meta batida 🎉'
                : m.atrasada
                  ? `Prazo passou. Faltam ${brl(m.faltam)}.`
                  : `Guarde ${brl(m.porMes)} por mês (${Math.max(m.mesesRestantes, 1)} ${m.mesesRestantes === 1 ? 'mês' : 'meses'}) · faltam ${brl(m.faltam)}`}
            </p>
            {aporte?.id === m.id ? (
              <div className="mt-3 flex gap-2">
                <input
                  autoFocus
                  inputMode="decimal"
                  placeholder="Valor guardado"
                  value={aporte.valor}
                  onChange={(e) => setAporte({ id: m.id, valor: e.target.value })}
                  className={input}
                />
                <button onClick={() => guardar(m.id)} className="shrink-0 rounded-xl bg-white px-4 text-sm font-medium text-black">
                  OK
                </button>
              </div>
            ) : (
              !completa && (
                <button onClick={() => setAporte({ id: m.id, valor: '' })} className="mt-3 w-full rounded-xl border border-line bg-card-2 py-2.5 text-sm active:scale-[0.98]">
                  + Guardei dinheiro
                </button>
              )
            )}
          </div>
        );
      })}

      {metas && metas.length === 0 && !novo && (
        <div className={`${card} p-6 text-center`}>
          <p className="text-sm text-white/60">Nenhuma meta ainda. Crie uma e eu calculo quanto guardar por mês.</p>
        </div>
      )}

      {novo ? (
        <form onSubmit={criar} className={`${card} space-y-3 p-4`}>
          <input className={input} placeholder="Nome (ex.: Reserva de emergência)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className={input} inputMode="decimal" placeholder="Valor da meta (R$)" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value.replace(',', '.') })} />
          <input className={input} inputMode="decimal" placeholder="Já guardado (opcional)" value={f.saved} onChange={(e) => setF({ ...f, saved: e.target.value.replace(',', '.') })} />
          <label className="block text-xs text-white/40">
            Prazo
            <input type="date" className={`${input} mt-1`} value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />
          </label>
          {erro && <p className="text-sm text-down">{erro}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setNovo(false)} className="rounded-xl border border-line py-3 text-sm">
              Cancelar
            </button>
            <button className="rounded-xl bg-white py-3 text-sm font-medium text-black">Criar meta</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setNovo(true)} className="w-full rounded-2xl border border-dashed border-line py-4 text-sm text-white/60 active:scale-[0.98]">
          + Nova meta
        </button>
      )}
    </div>
  );
}
