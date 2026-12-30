'use client';
import { useEffect, useRef, useState } from 'react';

type Msg = { role: 'user' | 'assistant'; content: string; acoes?: string[]; anexos?: string[] };
type Anexo = { type: 'image' | 'pdf'; name: string; data: string; preview?: string };

const MAX_BYTES = 4 * 1024 * 1024;

const SUGESTOES = [
  'Como estou este mês?',
  'Quais compras estão como "Compras" genérico?',
  'Quero um orçamento de R$ 300 para delivery',
  'Criar meta de R$ 5.000 até junho',
];

const lerArquivo = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error('leitura'));
    r.readAsDataURL(f);
  });

// reduz a foto (lado maior 1600px, JPEG) para o envio ficar leve no celular
async function reduzirImagem(f: File): Promise<string> {
  const bmp = await createImageBitmap(f);
  const esc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * esc);
  cv.height = Math.round(bmp.height * esc);
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.82);
}

export default function Chat({ onMudou }: { onMudou: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const [anexos, setAnexos] = useState<Anexo[]>([]);
  const [erroAnexo, setErroAnexo] = useState('');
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

  async function escolher(files: FileList | null) {
    setErroAnexo('');
    const novos: Anexo[] = [];
    for (const f of Array.from(files ?? []).slice(0, 3 - anexos.length)) {
      try {
        if (f.type === 'application/pdf') {
          if (f.size > MAX_BYTES) throw new Error(`${f.name} passa de 4 MB.`);
          novos.push({ type: 'pdf', name: f.name, data: (await lerArquivo(f)).split(',')[1] });
        } else if (f.type.startsWith('image/')) {
          const data = await reduzirImagem(f);
          if (data.length > 5_500_000) throw new Error(`${f.name} ficou grande demais.`);
          novos.push({ type: 'image', name: f.name || 'foto.jpg', data, preview: data });
        } else {
          throw new Error('Use foto ou PDF.');
        }
      } catch (e) {
        setErroAnexo(e instanceof Error ? e.message : 'Não consegui ler o arquivo.');
      }
    }
    setAnexos((a) => [...a, ...novos]);
  }

  async function enviar(t: string) {
    const conteudo = t.trim();
    if ((!conteudo && anexos.length === 0) || busy) return;
    const enviados = anexos;
    const novo: Msg[] = [...msgs, { role: 'user', content: conteudo || 'Veja este anexo.', anexos: enviados.map((a) => a.name) }];
    setMsgs(novo);
    setTexto('');
    setAnexos([]);
    setBusy(true);
    try {
      const r = await fetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          messages: novo.map(({ role, content }) => ({ role, content })),
          attachments: enviados.map(({ type, name, data }) => ({ type, name, data })),
        }),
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
              Fale comigo como falaria com uma pessoa. Eu consulto seus dados e posso mudar categorias, orçamentos e metas. Também leio fotos e PDFs (nota fiscal,
              comprovante, fatura) e lanço o que o banco não mostra, depois que você confirmar.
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
                {m.anexos && m.anexos.length > 0 && <span className="mt-1 block text-xs opacity-70">📎 {m.anexos.join(', ')}</span>}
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
              <span className="animate-pulse">lendo e pensando…</span>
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
        className="sticky bottom-3 rounded-2xl border border-line bg-card/95 p-2 backdrop-blur"
      >
        {(anexos.length > 0 || erroAnexo) && (
          <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
            {anexos.map((a, i) => (
              <span key={i} className="flex items-center gap-2 rounded-lg border border-line bg-card-2 py-1 pl-1 pr-2 text-xs text-white/70">
                {a.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.preview} alt="" className="h-8 w-8 rounded object-cover" />
                ) : (
                  <span className="grid h-8 w-8 place-items-center">📄</span>
                )}
                <span className="max-w-[7rem] truncate">{a.name}</span>
                <button type="button" onClick={() => setAnexos(anexos.filter((_, k) => k !== i))} aria-label="Remover anexo" className="text-white/40">
                  ✕
                </button>
              </span>
            ))}
            {erroAnexo && <span className="text-xs text-down">{erroAnexo}</span>}
          </div>
        )}
        <div className="flex gap-2">
          <label className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-line bg-card-2 text-lg active:scale-95" aria-label="Anexar foto ou PDF">
            📎
            <input
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                escolher(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Pergunte ou envie um anexo"
            className="min-w-0 flex-1 bg-transparent px-2 py-2 text-base outline-none placeholder:text-white/30"
          />
          <button disabled={busy || (!texto.trim() && anexos.length === 0)} className="shrink-0 rounded-xl bg-white px-4 text-sm font-medium text-black disabled:opacity-40">
            Enviar
          </button>
        </div>
      </form>
      {msgs.length > 0 && (
        <button onClick={() => setMsgs([])} className="mx-auto mt-3 text-xs text-white/30">
          limpar conversa
        </button>
      )}
    </div>
  );
}
