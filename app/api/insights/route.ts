import { connection } from 'next/server';
import { painel } from '@/lib/insights';

export async function GET() {
  await connection();
  return Response.json(painel());
}
