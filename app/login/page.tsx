'use client';
import { useState } from 'react';

export default function Login() {
  const [password, setPassword] = useState('');
  const [erro, setErro] = useState('');
  const [busy, setBusy] = useState(false);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErro('');
    const r = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ password }) });
    if (r.ok) {
      window.location.href = '/';
      return;
    }
    setErro((await r.json().catch(() => ({}))).error ?? 'Não foi possível entrar.');
    setBusy(false);
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <form onSubmit={entrar} className="fade-up w-full max-w-sm space-y-6 rounded-3xl border border-line bg-card p-7">
        <div className="text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-brand to-emerald-400 text-2xl font-bold text-black">
            A
          </div>
          <h1 className="mt-4 text-2xl font-semibold">Axis Finance</h1>
          <p className="mt-1 text-sm text-white/45">Entre para ver suas finanças</p>
        </div>
        <div className="space-y-2">
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            placeholder="Senha"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-line bg-card-2 px-4 py-3.5 text-base outline-none transition focus:border-brand"
          />
          {erro && <p className="text-sm text-down">{erro}</p>}
        </div>
        <button
          disabled={busy || !password}
          className="w-full rounded-xl bg-white py-3.5 font-medium text-black transition active:scale-[0.98] disabled:opacity-40"
        >
          {busy ? 'Entrando...' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
