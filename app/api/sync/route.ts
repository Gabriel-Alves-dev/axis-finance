import db from '@/lib/db';
import { syncItem } from '@/lib/sync';

// POST { itemId } sincroniza um item; sem itemId, sincroniza todos os salvos
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const ids: string[] = body.itemId
    ? [body.itemId]
    : (db.prepare('SELECT id FROM items').all() as { id: string }[]).map((i) => i.id);
  for (const id of ids) await syncItem(id);
  return Response.json({ synced: ids.length });
}
