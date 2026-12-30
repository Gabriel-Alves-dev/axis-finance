import { PluggyClient } from 'pluggy-sdk';

let client: PluggyClient | undefined;

// criado sob demanda: no build as credenciais não existem
export function getPluggy() {
  return (client ??= new PluggyClient({
    clientId: process.env.CLIENT_ID!,
    clientSecret: process.env.CLIENT_SECRET!,
  }));
}
