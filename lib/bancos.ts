import db from './db';

type ContaRow = { id: string; item_id: string; name: string; type: string; balance: number; currency: string; credit_limit: number | null; available_credit: number | null };

// "Banco Santander Pessoa Física" -> "Santander"; "Mercado Pago" -> "Mercado Pago"
const limpaNome = (n: string) =>
  n
    .replace(/^banco\s+/i, '')
    .replace(/\s+pessoa\s+f[ií]sica.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

// As conexões vêm todas como "MeuPluggy", então o banco é identificado pelo nome da conta corrente do item.
export function carregarContas() {
  const contas = db.prepare('SELECT id, item_id, name, type, balance, currency, credit_limit, available_credit FROM accounts').all() as ContaRow[];
  const porItem = new Map<string, string>();
  for (const c of contas) {
    const base = contas.filter((x) => x.item_id === c.item_id);
    const ref = base.find((x) => x.type === 'BANK') ?? base[0];
    porItem.set(c.item_id, limpaNome(ref.name) || 'Banco');
  }
  const nTx = new Map(
    (db.prepare('SELECT account_id, COUNT(*) n FROM transactions GROUP BY account_id').all() as { account_id: string; n: number }[]).map((r) => [r.account_id, r.n]),
  );
  const bancoDaConta = new Map(contas.map((c) => [c.id, porItem.get(c.item_id) ?? 'Banco']));
  return {
    // contas vazias (sem saldo e sem transações) só poluem a lista
    contas: contas.filter((c) => c.balance !== 0 || (nTx.get(c.id) ?? 0) > 0).map((c) => ({ ...c, banco: bancoDaConta.get(c.id)! })),
    bancoDaConta,
    bancos: [...new Set(porItem.values())].sort(),
  };
}
