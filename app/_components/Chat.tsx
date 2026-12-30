'use client';
import { useEffect, useRef, useState } from 'react';

type Msg = { role: 'user' | 'assistant'; content: string; acoes?: string[] };

const SUGESTOES = [
  'Como estou este mês?',
  'Quais compras estão como "Compras" genérico?',
  'Quero um orçamento de R$ 300 para delivery',
  'Criar meta de R$ 5.000 até junho',
];

export default function Chat({ onMudou }: { onMudou: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const fim = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      setMsgs(JSON.parse(localStorage.getItem('axis_chat') ?? '[]'));
    } catch {}
  }, []);
  useEffect(() => {
    localStorage.setItem('axis_chat', JSON.stringify(msgs.slice(-30)));
    fim.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, busy]);

  async function enviar(t: string) {
    const conteudo = t.trim();
    if (!conteudo || busy) return;
    const novo: Msg[] = [...msgs, { role: 'user', content: conteudo }];
    setMsgs(novo);
    setTexto('');
    setBusy(true);
    try {
      const r = await fetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ messages: novo.map(({ role, content }) => ({ role, content })) }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) {
        window.location.href = '/login';
        return;
      }
      setMsgs([...novo, { role: 'assistant', content: r.ok ? j.reply : (j.error ?? 'Não consegui responder agora.'), acoes: j.acoes }]);
      if (j.mudou) onMudou();
    } catch {
      setMsgs([...novo, { role: 'assistant', content: 'Sem conexão com o servidor. Tente de novo.' }]);
    }
    setBusy(false);
  }

  return (
    <div className="fade-up mt-5 flex flex-col">
      <div className="space-y-3 pb-4">
        {msgs.length === 0 && (
          <div className="rounded-2xl border border-line bg-card p-4">
            <p className="text-sm text-white/70">
              Fale comigo como falaria com uma pessoa. Eu consulto seus dados e posso mudar categorias, orçamentos e metas aqui dentro.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGESTOES.map((s) => (
                <button key={s} onClick={() => enviar(s)} className="rounded-full border border-line bg-card-2 px-3 py-1.5 text-left text-xs text-white/70 active:scale-95">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div className="max-w-[88%] space-y-2">
              <div
                className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  m.role === 'user' ? 'rounded-br-md bg-brand text-white' : 'rounded-bl-md border border-line bg-card text-white/90'
                }`}
              >
                {m.content}
              </div>
              {m.acoes?.map((a, k) => (
                <div key={k} className="rounded-xl border border-up/30 bg-up/10 px-3 py-1.5 text-xs text-up">
                  ✓ {a}
                </div>
              ))}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-md border border-line bg-card px-4 py-3 text-sm text-white/50">
              <span className="animate-pulse">pensando…</span>
            </div>
          </div>
        )}
        <div ref={fim} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          enviar(texto);
        }}
        className="sticky bottom-3 flex gap-2 rounded-2xl border border-line bg-card/95 p-2 backdrop-blur"
      >
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Pergunte ou peça uma mudança"
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-base outline-none placeholder:text-white/30"
        />
        <button disabled={busy || !texto.trim()} className="shrink-0 rounded-xl bg-white px-4 text-sm font-medium text-black disabled:opacity-40">
          Enviar
        </button>
      </form>
      {msgs.length > 0 && (
        <button onClick={() => setMsgs([])} className="mx-auto mt-3 text-xs text-white/30">
          limpar conversa
        </button>
      )}
    </div>
  );
}
