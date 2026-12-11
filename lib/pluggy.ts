import { PluggyClient } from 'pluggy-sdk';

export const pluggy = new PluggyClient({
  clientId: process.env.CLIENT_ID!,
  clientSecret: process.env.CLIENT_SECRET!,
});
