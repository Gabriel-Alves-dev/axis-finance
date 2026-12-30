import db from './db';
import { getPluggy } from './pluggy';

export async function syncItem(itemId: string) {
  const item = await getPluggy().fetchItem(itemId);
  db.prepare(
    `INSERT INTO items (id, connector, status, updated_at) VALUES (?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET status=excluded.status, updated_at=excluded.updated_at`,
  ).run(item.id, item.connector?.name ?? '', item.status, new Date().toISOString());

  const upsertAcc = db.prepare(
    `INSERT INTO accounts (id,item_id,name,type,balance,currency,credit_limit,available_credit) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, balance=excluded.balance,
       credit_limit=excluded.credit_limit, available_credit=excluded.available_credit`,
  );
  const upsertTx = db.prepare(
    `INSERT INTO transactions (id,account_id,date,description,amount,type,category) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET description=excluded.description, amount=excluded.amount, category=excluded.category`,
  );

  const accounts = await getPluggy().fetchAccounts(itemId);
  for (const acc of accounts.results) {
    const cd = acc.creditData;
    upsertAcc.run(acc.id, itemId, acc.name, acc.type, acc.balance, acc.currencyCode, cd?.creditLimit ?? null, cd?.availableCreditLimit ?? null);
    const txs = await getPluggy().fetchAllTransactions(acc.id);
    db.exec('BEGIN');
    try {
      for (const t of txs) {
        upsertTx.run(t.id, acc.id, new Date(t.date).toISOString(), t.description, t.amount, t.type, t.category ?? null);
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}
