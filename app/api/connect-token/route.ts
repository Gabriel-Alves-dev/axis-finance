import { getPluggy } from '@/lib/pluggy';

export async function POST() {
  const { accessToken } = await getPluggy().createConnectToken();
  return Response.json({ accessToken });
}
