// Cliente mínimo da OpenAI. A chave vem só do ambiente (OPENAI_API_KEY).
export class IaIndisponivel extends Error {}

export async function perguntar(system: string, user: string, json = false): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new IaIndisponivel('IA não configurada (falta OPENAI_API_KEY no servidor).');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
      temperature: 0.3,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return j.choices?.[0]?.message?.content ?? '';
}

// categorias do Pluggy que o app entende
export const CATEGORIAS_VALIDAS = [
  'Shopping', 'Eating out', 'Services', 'Gas stations', 'Taxi and ride-hailing', 'Health insurance', 'Groceries',
  'Food delivery', 'Clothing', 'Travel', 'Telecommunications', 'Internet', 'Gambling', 'Pharmacy', 'Music streaming',
  'Accomodation', 'Tickets', 'Food and drinks', 'University', 'Education', 'Parking', 'Vehicle maintenance',
  'Digital services', 'Gaming', 'Electronics', 'Tolls and in vehicle payment', 'Housing', 'Healthcare', 'Leisure',
  'Bookstore', 'Automotive', 'Insurance', 'Loans', 'Pharmacy',
];
