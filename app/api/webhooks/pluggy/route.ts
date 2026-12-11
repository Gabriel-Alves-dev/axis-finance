import { syncItem } from '@/lib/sync';

export async function POST(req: Request) {
  const event = await req.json();
  if (event.event === 'item/updated' || event.event === 'item/created') {
    // responde rápido (limite de 5s) e sincroniza em segundo plano
    syncItem(event.itemId).catch((e) => console.error('webhook sync', e));
  }
  return Response.json({ received: true });
}
