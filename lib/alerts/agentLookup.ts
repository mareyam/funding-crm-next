/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Agent lookup (user, 12/24): when a deal has no agent_name, check the submission sheet for the agent.
// If the sheet has no agent either, ask once in #funding-doctors who brought the deal in.
import { sendSlack } from './slack';
import { markTold, toldList } from './docCheck';
import { queueClient } from '@/lib/jobs/queue';
import { esc, dealLink, tellErrors } from './errors';
import { workspaceToken, google } from '@/lib/google/server';
import { toRows, parseSubmissions, groupDeals, type SheetRow } from '@/lib/google/mapping';

const PREFIX = 'agent-ask:';

/** Find the agent for a deal from the parsed submission sheet. */
function agentFromSheet(groups: ReturnType<typeof groupDeals>, business: string): string | null {
  const biz = business.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!biz) return null;
  for (const g of groups) {
    const gb = g.business.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (gb === biz && g.agent) return g.agent as string;
  }
  return null;
}

export async function checkAgentless(sb: any, ws: string) {
  const { data: deals } = await sb.from('deals').select('id, code, business, agent_name, extra')
    .eq('workspace_id', ws).or('agent_name.is.null,agent_name.eq.').order('created_at', { ascending: false }).limit(100);
  if (!deals?.length) return { checked: 0, found: 0, asked: 0 };

  const q = queueClient(sb);
  const alreadyAsked = await toldList(q, ws, PREFIX);
  let found = 0, asked = 0;

  // Try the submission sheet first
  let groups: ReturnType<typeof groupDeals> | null = null;
  try {
    const { data: srcs } = await sb.from('sheet_sources').select('*').eq('workspace_id', ws).eq('kind', 'submissions').limit(1);
    const src = srcs?.[0];
    if (src) {
      const { token } = await workspaceToken(sb, ws);
      const range = encodeURIComponent(`'${src.sheet_name.replace(/'/g, "''")}'`);
      const v = await google<{ values?: string[][] }>(token, `https://sheets.googleapis.com/v4/spreadsheets/${src.spreadsheet_id}/values/${range}?valueRenderOption=FORMATTED_VALUE`);
      if (v.values?.length) {
        const { rows } = toRows(v.values, src.header_row || 1);
        const { ok } = parseSubmissions(rows, src.mapping || {});
        groups = groupDeals(ok);
      }
    }
  } catch (e) {
    await tellErrors(sb, ws, 'Agent lookup: sheet read', [(e as Error).message]);
  }

  for (const deal of deals) {
    if (alreadyAsked.includes(deal.id)) continue;

    // Try the sheet
    if (groups) {
      const agent = agentFromSheet(groups, deal.business);
      if (agent) {
        await sb.from('deals').update({ agent_name: agent }).eq('id', deal.id);
        await markTold(q, ws, PREFIX, [deal.id]);
        found++;
        continue;
      }
    }

    // Check extra.agent (may have been set by email processing)
    if (deal.extra?.agent) {
      await sb.from('deals').update({ agent_name: deal.extra.agent }).eq('id', deal.id);
      await markTold(q, ws, PREFIX, [deal.id]);
      found++;
      continue;
    }

    // Ask in Slack once
    const mine = await markTold(q, ws, PREFIX, [deal.id]);
    if (!mine.length) continue;
    const text = `❓ *Who is the agent working on ${esc(deal.business)}?*\n• Deal: <${dealLink(deal.code)}|${esc(deal.code)}>`;
    const sent = await sendSlack(sb, ws, text);
    if (sent) { asked++; } else {
      await tellErrors(sb, ws, 'Agent lookup: Slack message not sent', [`Could not ask about ${deal.business}`], { code: deal.code, business: deal.business });
    }
  }

  return { checked: deals.length, found, asked };
}
