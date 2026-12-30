import { connection } from 'next/server';
import { carregarContas } from '@/lib/bancos';
import { loadTxs } from '@/lib/insights';

export async function GET() {
  await connection(); // força execução a cada requisição (não pré-renderizar)
  const { contas, bancoDaConta, bancos } = carregarContas();
  const nomes = new Map(contas.map((a) => [a.id, a.name]));
  // loadTxs já aplica correções manuais e regras da IA
  const transactions = loadTxs().map((t) => ({
    ...t,
    account: nomes.get(t.account_id) ?? '',
    banco: t.account_id === 'manual' ? 'Manual' : (bancoDaConta.get(t.account_id) ?? 'Banco'),
  }));
  const temManual = transactions.some((t) => t.banco === 'Manual');
  return Response.json({ accounts: contas, transactions, bancos: temManual ? [...bancos, 'Manual'] : bancos });
}
