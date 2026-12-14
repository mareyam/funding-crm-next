import { fail, HttpError } from '@/lib/google/server';
import { ownerOnly } from '@/lib/jotform/context';
import { addWebhook, forms, webhooks } from '@/lib/jotform/api';

export const maxDuration = 300;

// Tell Jotform to call this CRM when any active form is submitted. Needs an address Jotform can reach
// (the live site or a tunnel); localhost is not reachable from the internet.
export async function POST(req: Request) {
  try {
    await ownerOnly();
    const { baseUrl } = await req.json().catch(() => ({}));
    if (!/^https:\/\/[^/]+$/.test(String(baseUrl || '').replace(/\/$/, ''))) throw new HttpError(400, 'Give the public https address of the CRM, e.g. https://funding-crm-next.vercel.app');
    const hook = `${String(baseUrl).replace(/\/$/, '')}/api/webhooks/jotform?secret=${process.env.JOTFORM_WEBHOOK_SECRET}`;
    const list = (await forms()).filter((f: any) => f.status === 'ENABLED'); // eslint-disable-line @typescript-eslint/no-explicit-any
    let added = 0, already = 0; const errors: string[] = [];
    for (const f of list) {
      try { const have = await webhooks(f.id); if (have.some((u) => u.startsWith(hook.split('?')[0]))) { already++; continue; } await addWebhook(f.id, hook); added++; }
      catch (e) { errors.push(`${f.title}: ${(e as Error).message}`); }
    }
    return Response.json({ forms: list.length, added, already, errors });
  } catch (e) { return fail(e); }
}
