import { pluggy } from '@/lib/pluggy';

export async function POST() {
  const { accessToken } = await pluggy.createConnectToken();
  return Response.json({ accessToken });
}
