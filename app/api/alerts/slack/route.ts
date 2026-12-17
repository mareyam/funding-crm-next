import { fail, HttpError, ownerContext } from '@/lib/google/server';
import { adminClient } from '@/lib/google/background';
import { SLACK_HOOK, saveSlackHook, sendSlack } from '@/lib/alerts/slack';

// Owner only. GET: is Slack set up. POST {action:'save', url} | {action:'test'} | {action:'off'}.
// The webhook link is saved encrypted and never sent back to the browser.
export async function GET() {
  try {
    const ctx = await ownerContext();
    const { data } = await adminClient().from('integrations').select('connected, config').eq('workspace_id', ctx.ws).eq('key', 'slack').maybeSingle();
    return Response.json({ connected: !!data?.connected, tail: (data?.config as { tail?: string })?.tail || null, savedAt: (data?.config as { saved_at?: string })?.saved_at || null });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const ctx = await ownerContext();
    const sb = adminClient();
    const b = await req.json().catch(() => ({}));
    if (b.action === 'save') {
      const url = String(b.url || '').trim();
      if (!SLACK_HOOK.test(url)) throw new HttpError(400, 'That is not a Slack webhook link (it starts with https://hooks.slack.com/).');
      await saveSlackHook(sb, ctx.ws, url);
      const ok = await sendSlack(sb, ctx.ws, ':white_check_mark: Allstate Fund Pros CRM is connected. Missing-document alerts will arrive here.');
      return Response.json({ saved: true, test: ok });
    }
    if (b.action === 'test') return Response.json({ test: await sendSlack(sb, ctx.ws, ':bell: Test alert from Allstate Fund Pros CRM. Missing-document alerts arrive here.') });
    if (b.action === 'off') { await saveSlackHook(sb, ctx.ws, null); return Response.json({ off: true }); }
    throw new HttpError(400, 'Unknown action.');
  } catch (e) { return fail(e); }
}
