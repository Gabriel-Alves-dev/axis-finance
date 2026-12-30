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
    <main className="flex min-h-screen items-center justify-center p-6">
      <form onSubmit={entrar} className="w-full max-w-sm space-y-5 rounded-xl border border-gray-700 p-8">
        <div className="text-center">
          <h1 className="text-2xl font-semibold">Axis Finance</h1>
          <p className="mt-1 text-sm opacity-60">Entre para ver suas finanças</p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="senha" className="text-sm opacity-70">
            Senha
          </label>
          <input
            id="senha"
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-gray-600 bg-transparent px-3 py-2 outline-none focus:border-white"
          />
          {erro && <p className="text-sm text-red-500">{erro}</p>}
        </div>
        <button
          disabled={busy || !password}
          className="w-full rounded-lg bg-white py-2 font-medium text-black disabled:opacity-50"
        >
          {busy ? 'Entrando...' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
