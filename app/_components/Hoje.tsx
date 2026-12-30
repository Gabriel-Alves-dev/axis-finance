'use client';
import { useCallback, useEffect, useState } from 'react';

type Insights = {
  mes: string;
  diasRestantes: number;
  renda: number;
  rendaDetectada: boolean;
  fixosTotal: number;
  fixos: { key: string; nome: string; valor: number; categoria: string | null; pagoNoMes: boolean }[];
  metasMes: number;
  orcamentoVariavel: number;
  gastoVariavel: number;
  gastoHoje: number;
  restante: number;
  porDia: number | null;
  alertas: { nivel: 'alto' | 'medio'; categoria: string; texto: string }[];
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const card = 'rounded-2xl border border-line bg-card';

export default function Hoje({ nomeCategoria, onCategorizou }: { nomeCategoria: (c: string) => string; onCategorizou: () => void }) {
  const [d, setD] = useState<Insights | null>(null);
  const [resumo, setResumo] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [gerando, setGerando] = useState(false);
  const [categorizando, setCategorizando] = useState(false);
  const [verFixos, setVerFixos] = useState(false);

  const carregar = useCallback(async () => {
    const [i, s] = await Promise.all([fetch('/api/insights').then((r) => r.json()), fetch('/api/ai/summary').then((r) => r.json())]);
    setD(i);
    setResumo(s.resumo);
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  async function gerar() {
    setGerando(true);
    setMsg('');
    const r = await fetch('/api/ai/summary', { method: 'POST', body: '{}' });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setResumo(j.resumo);
    else setMsg(j.error ?? 'Não foi possível gerar a análise.');
    setGerando(false);
  }
  async function categorizar() {
    setCategorizando(true);
    setMsg('');
    const r = await fetch('/api/ai/categorize', { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      setMsg(j.revisados ? `IA revisou ${j.revisados} estabelecimentos e ajustou ${j.alterados}.` : 'Nada para revisar.');
      onCategorizou();
      carregar();
    } else setMsg(j.error ?? 'Falha ao categorizar.');
    setCategorizando(false);
  }

  if (!d) return <div className="mt-5 h-40 animate-pulse rounded-2xl bg-white/5" />;

  const usado = d.orcamentoVariavel > 0 ? Math.min((d.gastoVariavel / d.orcamentoVariavel) * 100, 100) : 0;
  const folga = d.porDia ?? 0;

  return (
    <div className="fade-up mt-5 space-y-5">
      {/* quanto posso gastar hoje */}
      <section className="rounded-3xl border border-line bg-gradient-to-br from-[#16283f] via-card to-card p-5">
        <p className="text-sm text-white/50">Pode gastar hoje</p>
        {d.porDia === null ? (
          <p className="mt-2 text-sm text-white/60">
            Ainda não encontrei seu salário no histórico. Assim que entrar um salário, calculo isso sozinho.
          </p>
        ) : (
          <>
            <p className={`num mt-1 text-4xl font-semibold ${d.restante <= 0 ? 'text-down' : 'text-up'}`}>{brl(folga)}</p>
            <p className="mt-1 text-xs text-white/40">
              por dia, nos {d.diasRestantes} dias que faltam do mês · hoje você gastou {brl(d.gastoHoje)}
            </p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/5">
              <div className={`h-full rounded-full ${usado > 90 ? 'bg-down' : usado > 70 ? 'bg-amber-400' : 'bg-up'}`} style={{ width: `${usado}%` }} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <span className="text-white/40">Renda estimada</span>
              <span className="num text-right">{brl(d.renda)}</span>
              <span className="text-white/40">− Gastos fixos</span>
              <span className="num text-right">{brl(d.fixosTotal)}</span>
              <span className="text-white/40">− Metas do mês</span>
              <span className="num text-right">{brl(d.metasMes)}</span>
              <span className="text-white/40">− Já gastou (variável)</span>
              <span className="num text-right">{brl(d.gastoVariavel)}</span>
              <span className="border-t border-line pt-1.5 font-medium text-white/70">Resta no mês</span>
              <span className={`num border-t border-line pt-1.5 text-right font-medium ${d.restante < 0 ? 'text-down' : ''}`}>{brl(d.restante)}</span>
            </div>
          </>
        )}
      </section>

      {/* alertas */}
      {d.alertas.length > 0 && (
        <section className="space-y-2">
          {d.alertas.map((a) => (
            <div key={a.categoria} className={`${card} flex items-start gap-3 p-3.5 ${a.nivel === 'alto' ? 'border-down/40' : 'border-amber-400/30'}`}>
              <span className={a.nivel === 'alto' ? 'text-down' : 'text-amber-400'}>●</span>
              <p className="text-sm">
                <span className="font-medium">{nomeCategoria(a.categoria)}</span> {a.texto}
              </p>
            </div>
          ))}
        </section>
      )}

      {/* análise da IA */}
      <section className={`${card} p-4`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-white/70">Análise do mês (IA)</h2>
          <button onClick={gerar} disabled={gerando} className="rounded-lg border border-line bg-card-2 px-3 py-1.5 text-xs active:scale-95 disabled:opacity-50">
            {gerando ? 'Analisando…' : resumo ? 'Atualizar' : 'Gerar análise'}
          </button>
        </div>
        {resumo ? (
          <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-white/85">{resumo.replace(/\*\*/g, '')}</p>
        ) : (
          <p className="mt-3 text-sm text-white/40">Gere uma análise do mês com o que mudou, onde cortar e como estão suas metas.</p>
        )}
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
          <p className="text-xs text-white/40">Categorias genéricas do banco podem ser refinadas pela IA.</p>
          <button onClick={categorizar} disabled={categorizando} className="shrink-0 rounded-lg border border-line bg-card-2 px-3 py-1.5 text-xs active:scale-95 disabled:opacity-50">
            {categorizando ? 'Revisando…' : 'Melhorar categorias'}
          </button>
        </div>
        {msg && <p className="mt-2 text-xs text-white/60">{msg}</p>}
      </section>

      {/* fixos */}
      <section className={card}>
        <button onClick={() => setVerFixos((v) => !v)} className="flex w-full items-center justify-between p-4 text-left">
          <div>
            <h2 className="text-sm font-medium text-white/70">Gastos fixos e assinaturas</h2>
            <p className="mt-0.5 text-xs text-white/40">{d.fixos.length} detectados que se repetem todo mês</p>
          </div>
          <p className="num text-sm font-medium">{brl(d.fixosTotal)}</p>
        </button>
        {verFixos && (
          <div className="divide-y divide-line border-t border-line">
            {d.fixos.map((f) => (
              <div key={f.key} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm">{f.nome}</p>
                  <p className="text-xs text-white/40">{f.pagoNoMes ? 'já cobrado este mês' : 'ainda não cobrado'}</p>
                </div>
                <p className="num shrink-0 text-sm">{brl(f.valor)}</p>
              </div>
            ))}
            {d.fixos.length === 0 && <p className="p-4 text-sm text-white/40">Preciso de pelo menos 3 meses de histórico para detectar.</p>}
          </div>
        )}
      </section>
    </div>
  );
}
