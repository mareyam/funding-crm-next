/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { google, workspaceToken } from '@/lib/google/server';
import { tellErrors, watched } from '@/lib/alerts/errors';
import { mergeItems, parseMonthTab, planSource, planTeam, type Item, type Stamp } from '@/lib/google/fundingBookPlan';

// CRM + monthly submission tab → Funding Book ("2026 Team Funding" and "Funded By Source 2026").
// Every funding dated FROM or later gets one row in each tab. Rows are only added, or corrected when the CRM funding
// is edited; nothing is ever deleted or cleared. Anything unclear is not written: the team gets a notification instead.
export const BOOK_ID = '1bKsgDi9dBC213DBpoOwCOjyxDU_RQDcxHruzg_k6PW4';
export const SUBMISSION_ID = '1xi2AsqbsDSPMYXtz-cB-_ISttGdTE3oriMby0F4MCB4';
const FROM = '2026-12-01', LOCK_MS = 4 * 60_000, KEY = 'funding_book_write', LOCK = 'funding_book_lock';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';

const nyDay = (t: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(t));
const quote = (t: string) => encodeURIComponent(`'${t.replace(/'/g, "''")}'!A1:Z`);
const must = async (q: any) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };
const read = async (token: string, id: string, tab: string, how: string) => ((await google(token, `${API}/${id}/values/${quote(tab)}?valueRenderOption=${how}`)).values || []) as any[][];

async function batch(token: string, requests: any[]) {
  const r = await fetch(`${API}/${BOOK_ID}:batchUpdate`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ requests }), signal: AbortSignal.timeout(60_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google Sheets said: ${j?.error?.message || r.statusText}`);
}

// One writer at a time, so two runs never add the same row twice.
async function lock(sb: any, ws: string) {
  const row = { workspace_id: ws, key: LOCK, connected: true };
  for (let i = 0; i < 8; i++) {
    const at = String(Date.now());
    const ins = await sb.from('integrations').insert({ ...row, config: { at } });
    if (!ins.error) return at;
    const { data: cur } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', LOCK).maybeSingle();
    const old = String(cur?.config?.at ?? '0');
    if (Date.now() - +old > LOCK_MS) {
      const { data: got } = await sb.from('integrations').update({ config: { at } }).eq('workspace_id', ws).eq('key', LOCK).eq('config->>at', old).select('key');
      if (got?.length) return at;
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}
const unlock = (sb: any, ws: string, at: string) => sb.from('integrations').update({ config: { at: '0' } }).eq('workspace_id', ws).eq('key', LOCK).eq('config->>at', at);

type WriteOpts = { dryRun?: boolean; minGapMs?: number };
export const writeFundingBook = (sb: any, ws: string, o: WriteOpts = {}) => (o.dryRun ? writeBook(sb, ws, o) : watched(sb, ws, 'Funding Book', () => writeBook(sb, ws, o), (r) => ('notes' in r ? r.notes || [] : [])));
async function writeBook(sb: any, ws: string, o: WriteOpts) {
  const dry = !!o.dryRun;
  const { data: st0 } = await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', KEY).maybeSingle();
  if (o.minGapMs && Date.now() - Date.parse(st0?.config?.at || '') < o.minGapMs) return { skipped: 'checked recently' };
  const held = dry ? 'dry' : await lock(sb, ws);
  if (!held) return { skipped: 'another run is writing' };
  try {
    const st = ((await sb.from('integrations').select('config').eq('workspace_id', ws).eq('key', KEY).maybeSingle()).data?.config || {}) as { done?: Record<string, Stamp>; alerted?: Record<string, string> };
    const done = { ...(st.done || {}) }, alerted = { ...(st.alerted || {}) };
    const { token } = await workspaceToken(sb, ws);

    const funds: any[] = await must(sb.from('fundings').select('id, amount, points, psf, funded_at, rep_name, funding_type, extra, lenders(name), deals!inner(id, code, business, contact_name, contact_email, contact_phone, source)')
      .eq('workspace_id', ws).gte('funded_at', `${FROM}T00:00:00-05:00`).limit(2000));
    const crm: Item[] = funds.filter((f) => !/^test(ing)?\b/i.test(f.deals.business)).map((f) => ({ key: 'f:' + f.id, dealId: f.deals.id, deal: f.deals.code, business: f.deals.business, lender: f.lenders?.name || f.extra?.lender || '', amount: +f.amount,
      points: +f.points || null, psf: f.psf == null ? null : +f.psf, crmPsf: f.psf == null ? null : +f.psf, day: nyDay(f.funded_at), rep: f.rep_name || '', type: f.funding_type || '', contact: f.deals.contact_name || '', email: f.deals.contact_email || '', phone: f.deals.contact_phone || '', source: f.deals.source || '' }));

    // the submission tab of this month and last month (December 2026 onward)
    const notes: string[] = [], sheet: Item[] = [];
    const [y, m] = nyDay(Date.now()).split('-').map(Number);
    for (const d of [new Date(Date.UTC(y, m - 2, 1)), new Date(Date.UTC(y, m - 1, 1))]) {
      if (d.toISOString().slice(0, 10) < FROM) continue;
      const tab = `${d.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })} ${d.getUTCFullYear()}`;
      try { sheet.push(...parseMonthTab(await read(token, SUBMISSION_ID, tab, 'FORMATTED_VALUE')).filter((x) => x.day >= FROM)); }
      catch (e) { notes.push(`${tab}: ${(e as Error).message}`); }
    }
    const items = mergeItems(crm, sheet).sort((a, b) => a.day.localeCompare(b.day));

    const meta = await google(token, `${API}/${BOOK_ID}?fields=sheets.properties(sheetId,title)`);
    const gid = (t: string) => (meta.sheets || []).map((s: any) => s.properties).find((p: any) => p.title === t)?.sheetId as number | undefined;
    const added: any[] = [], updated: any[] = [], review: any[] = [];
    for (const kind of ['team', 'source'] as const) {
      const grids = new Map<string, any[][]>();
      for (const it of items) {
        const yr = it.day.slice(0, 4), tab = kind === 'team' ? `${yr} Team Funding` : `Funded By Source ${yr}`, id = gid(tab), sk = `${kind}:${it.key}`;
        const flag = (why: string) => review.push({ tab, key: sk, business: it.business, deal: it.deal, lender: it.lender, amount: it.amount, date: it.day, why });
        if (id === undefined) { flag(`The Funding Book has no "${tab}" tab`); continue; }
        if (!grids.has(tab)) grids.set(tab, await read(token, BOOK_ID, tab, 'FORMULA'));
        const plan = (kind === 'team' ? planTeam : planSource)(grids.get(tab)!, id, it, done[sk]);
        if (plan.action === 'review') { flag(plan.why!); continue; }
        if (plan.action !== 'same') {
          const line = { tab, row: plan.row, business: it.business, deal: it.deal, lender: it.lender, amount: it.amount, date: it.day, note: it.note, values: plan.values };
          if (!dry) {
            try { await batch(token, plan.requests!); } catch (e) { flag((e as Error).message); continue; }
            grids.set(tab, await read(token, BOOK_ID, tab, 'FORMULA'));
          }
          (plan.action === 'add' ? added : updated).push(line);
        }
        done[sk] = { day: it.day, amount: it.amount, points: it.points, lender: it.lender, psf: it.crmPsf ?? null };
        // saved after every row, so a run that stops half-way never repeats one
        if (!dry && plan.action !== 'same') {
          await must(sb.from('integrations').upsert({ workspace_id: ws, key: KEY, connected: true, config: { ...st, done, alerted } }, { onConflict: 'workspace_id,key' }));
          if (kind === 'team' && it.dealId) await sb.from('activities').insert({ workspace_id: ws, deal_id: it.dealId, kind: 'Funded', body: `${plan.action === 'add' ? 'Added to' : 'Updated in'} the Funding Book: ${it.lender} $${it.amount.toLocaleString('en-US')} on ${it.day} (${tab}, row ${plan.row})`, extra: { by: '' } });
        }
      }
    }
    const result = { at: new Date().toISOString(), dryRun: dry, checked: items.length, added, updated, review, notes };
    if (!dry) {
      const fresh = review.filter((r) => alerted[r.key] !== r.why);
      if (fresh.length) {
        await tellErrors(sb, ws, 'Funding Book: not written, needs a check', fresh.map((r) => `${r.business}${r.deal ? ` (${r.deal})` : ''}, ${r.lender}: ${r.why}`));
        const { data: who } = await sb.from('members').select('user_id').eq('workspace_id', ws).eq('active', true).eq('can_fund', true).not('user_id', 'is', null);
        const n = await sb.from('notifications').insert((who || []).flatMap((w: any) => fresh.map((r) => ({ workspace_id: ws, user_id: w.user_id, title: `Funding Book needs a check: ${r.business}`, body: `${r.lender} $${r.amount.toLocaleString('en-US')} on ${r.date}: ${r.why}`.slice(0, 300), link: r.deal ? `/deals/${r.deal}` : '/offers' }))));
        if (!n.error) fresh.forEach((r) => { alerted[r.key] = r.why; });
      }
      await must(sb.from('integrations').upsert({ workspace_id: ws, key: KEY, connected: true, config: { at: result.at, done, alerted, last: { ...result, added: added.length, updated: updated.length } } }, { onConflict: 'workspace_id,key' }));
    }
    return result;
  } finally { if (!dry) await unlock(sb, ws, held); }
}
