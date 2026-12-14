'use client';
// Browser side of webhook delivery: the engine reports an event, the server sends it.
// `urls` is only used while login is switched off on this computer; signed in, the server reads
// the webhook list from the database.
export type HookResult = { url: string; ok: boolean; status: number; error?: string };
export const sendHook = async (event: string, data: unknown, urls: string[]): Promise<HookResult[]> => {
  const r = await fetch('/api/webhooks/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event, data, urls }) });
  if (!r.ok) return [];
  return (await r.json()).results || [];
};
