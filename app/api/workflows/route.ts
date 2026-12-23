/* eslint-disable @typescript-eslint/no-explicit-any */
import { fail, globalContext, HttpError, ownerContext } from '@/lib/google/server';
import { adminClient } from '@/lib/google/background';
import { allRows, noTables, syncFolders } from '@/lib/workflows/engine';
import { FOLDERS } from '@/lib/workflows/folders';
import { savedFill } from '@/lib/workflows/personal';
import { openBrackets, sequence, templateSteps } from '@/lib/nurture/templates';
import { campaignPeople, contacts, previewFor } from '@/lib/workflows/campaigns';

export const maxDuration = 60;

// Manual email workflows: the same people as the Nurture page. Deleting a workflow: Global Admin only (the CRM's delete rule).
// GET            the list with its numbers
// GET ?folder=   the workflow of a Nurture folder: { id } or { id: null } when it has none yet
// GET ?id=       one workflow: steps and people      GET ?person= one person's history      GET ?contacts=1 who can be added
// GET ?campaigns=1 the campaigns on Marketing      GET ?audience= who can be in a campaign of a sequence, and why not
// GET ?eligible= everyone in a Nurture folder, with their place in its workflow
// POST {action}: campaign (new campaign: a draft, or approved) | preview (its emails for one person) | create | save | status | add | remove | sync (add who is new in the folder) | pause / resume (people of a folder)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SETUP = 'The workflow tables are not in the database yet. Run supabase/migrations/20261224000047_email_workflows.sql in the Supabase SQL Editor.';
const FOLDER_SETUP = 'The folder field is not in the database yet. Run supabase/migrations/20261224000048_workflow_folder.sql in the Supabase SQL Editor.';
const CAMPAIGN_SETUP = 'Campaigns are not in the database yet. Run supabase/migrations/20261224000052_marketing_campaigns.sql in the Supabase SQL Editor.';
const must = <T,>(r: { data: T; error: any }): NonNullable<T> => {
  if (/campaign|start_stage/.test(r.error?.message || '') && ['42703', 'PGRST204'].includes(r.error.code)) throw new HttpError(409, CAMPAIGN_SETUP);
  if (r.error?.code === '42703' || (r.error?.code === 'PGRST204' && /folder/.test(r.error.message))) throw new HttpError(409, FOLDER_SETUP);
  if (r.error) throw noTables(r.error) ? new HttpError(409, SETUP) : r.error.code === 'P0001' ? new HttpError(400, r.error.message) : new Error(r.error.message);
  return r.data as NonNullable<T>;
};
const id = (x: unknown) => { if (!UUID.test(String(x))) throw new HttpError(400, 'That does not exist.'); return String(x); };

const WORKDAYS = 'Waits in workdays are not in the database yet. Run supabase/migrations/20261224000050_workflow_workdays.sql in the Supabase SQL Editor.';
/** An active workflow never has an email with a [bracket] nobody filled in. */
async function checkBrackets(db: any, ws: string, steps: any[]) {
  const open = openBrackets(steps, await savedFill(db, ws));
  if (open.length) throw new HttpError(400, `Fill these in first: ${open.map((x) => `step ${x.step}: ${x.open.join(', ')}`).join('; ')}.`);
}

const folder = (x: unknown) => { if (!Object.hasOwn(FOLDERS, String(x))) throw new HttpError(400, 'That folder does not exist.'); return String(x); };

const seqOf = (x: unknown) => { const s = sequence(String(x)); if (!s) throw new HttpError(400, 'That sequence does not exist.'); return s; };

const FOLDER_PEOPLE = 'Pausing one person is not in the database yet. Run supabase/migrations/20261224000049_workflow_everyone_in.sql in the Supabase SQL Editor.';
const flowOf = async (db: any, ws: string, f: string) => ((must(await db.from('email_workflows').select('id').eq('workspace_id', ws).eq('folder', f).neq('status', 'deleted').limit(1)) as any[])[0]?.id || null) as string | null;
const tail = (p: unknown) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };

/** The folder's list (everyone except "excluded", the number on the Eligible card). state: a person status, or 'opted_out' / 'dnc' / 'left'. */
async function eligible(db: any, ws: string, f: string) {
  const wf = await flowOf(db, ws, f);
  const [ms, people, steps, out, dnc, deals] = await Promise.all([
    allRows(() => db.from('nurture_merchants').select('id, business, contact_name, email, phone, lender, segment, status, excluded_reason, next_action, deal_id').eq('workspace_id', ws).eq('sequence', f).neq('status', 'excluded').order('id'), 'merchants'),
    wf ? allRows(() => db.from('email_workflow_people').select('id, email, status, note, step_id').eq('workflow_id', wf).order('id'), 'people') : [],
    wf ? db.from('email_workflow_steps').select('id, position, kind, subject').eq('workflow_id', wf).is('removed_at', null).then(must) as Promise<any[]> : [],
    allRows(() => db.from('email_workflow_people').select('id, email').eq('workspace_id', ws).eq('status', 'opted_out').order('id'), 'opted out'),
    db.from('do_not_call').select('phone').eq('workspace_id', ws).limit(10000).then(must) as Promise<any[]>,
    allRows(() => db.from('deals').select('id, code').eq('workspace_id', ws).order('id'), 'deals')]);
  const by = new Map(people.map((p: any) => [p.email, p])), step = new Map(steps.map((s: any) => [s.id, s])), code = new Map(deals.map((d) => [d.id, d.code]));
  const opted = new Set(out.map((p) => p.email)), noCall = new Set(dnc.map((x: any) => tail(x.phone)).filter(Boolean));
  const rows = ms.map((m) => {
    const email = String(m.email).trim().toLowerCase(), p: any = by.get(email), s: any = p && step.get(p.step_id);
    const gone = m.excluded_reason || ['completed', 'stopped'].includes(m.status);
    const state = m.status === 'opted_out' || opted.has(email) ? 'opted_out' : p && !['active', 'paused'].includes(p.status) ? p.status : noCall.has(tail(m.phone)) ? 'dnc' : gone ? 'left'
      : p ? p.status : ['not_started', 'drafts_ready', 'active', 'no_response'].includes(m.status) ? 'active' : 'left';
    return { id: m.id, business: m.business, name: m.contact_name, email, lender: m.lender, segment: m.segment || '', deal_code: code.get(m.deal_id) || null, state,
      note: state === 'left' ? m.excluded_reason || m.next_action || '' : p?.note || '', step: s && ['active', 'paused'].includes(state) ? `${s.position}. ${s.kind === 'email' ? s.subject || 'Email' : s.kind === 'wait' ? 'Wait' : 'Remove'}` : '' };
  });
  return { workflow: wf, rows: rows.sort((a, b) => (a.business || a.email).localeCompare(b.business || b.email, 'en', { numeric: true })) };
}

async function context() {
  const c = await ownerContext(), db = adminClient();
  if (!db) throw new HttpError(503, 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.');
  return { ...c, db };
}

/** The chosen people. Names and addresses come from the CRM, not from the browser. */
async function pick(db: any, ws: string, campaign: string, given: unknown) {
  const refs = new Set((Array.isArray(given) ? given : []).map(String));
  const people = (campaign ? await campaignPeople(db, ws, campaign) : await contacts(db, ws)).filter((c: any) => refs.has(c.ref) && c.email && !c.why) as any[];
  if (!people.length) throw new HttpError(400, 'Choose at least one person with an email.');
  return people;
}
async function addPicked(db: any, ws: string, wf: string, people: any[], actor: string) {
  const r = must(await db.rpc('email_workflow_add', { p_ws: ws, p_workflow: wf, p_people: people.map((c) => ({ email: c.email, name: c.name, business: c.business, phone: c.phone, deal_id: c.deal_id || '' })), p_actor: actor })) as any;
  // campaigns: a deal that moves on from this stage gets no more emails
  if ((must(await db.from('email_workflows').select('*').eq('id', wf).limit(1)) as any[])[0]?.campaign) {
    for (const stage of new Set(people.filter((c) => c.deal_id && c.stage).map((c) => c.stage))) {
      const deals = people.filter((c) => c.stage === stage && c.deal_id).map((c) => c.deal_id);
      for (let i = 0; i < deals.length; i += 100) must({ data: true, error: (await db.from('email_workflow_people').update({ start_stage: stage }).eq('workflow_id', wf).eq('status', 'active').in('deal_id', deals.slice(i, i + 100))).error });
    }
  }
  return r;
}

export async function GET(req: Request) {
  try {
    const { db, ws, access } = await context(), q = new URL(req.url).searchParams;
    if (q.get('campaigns')) {
      const list = must(await db.from('email_workflows').select('id, name, status, campaign, created_at').eq('workspace_id', ws).not('campaign', 'is', null).neq('status', 'deleted').order('created_at', { ascending: false })) as any[];
      const ids = list.map((w) => w.id);
      const [people, sent] = ids.length ? await Promise.all([allRows(() => db.from('email_workflow_people').select('workflow_id, status').in('workflow_id', ids).order('id'), 'people'),
        allRows(() => db.from('email_workflow_history').select('workflow_id').in('workflow_id', ids).eq('kind', 'email').eq('status', 'sent').order('id'), 'emails')]) : [[], []];
      const n = (f: (p: any) => boolean) => count(people.filter(f).map((p) => p.workflow_id));
      const all = n(() => true), inside = n((p) => p.status === 'active'), replied = n((p) => ['replied', 'opted_out'].includes(p.status)), mails = count(sent.map((h) => h.workflow_id));
      return Response.json({ campaigns: list.map((w) => ({ ...w, people: all[w.id] || 0, active: inside[w.id] || 0, replied: replied[w.id] || 0, sent: mails[w.id] || 0 })) });
    }
    if (q.get('audience')) {
      const { key } = seqOf(q.get('audience'));
      must(await db.from('email_workflows').select('campaign').limit(1));
      return Response.json({ people: await campaignPeople(db, ws, key), fill: await savedFill(db, ws) });
    }
    if (q.get('contacts')) return Response.json({ contacts: await contacts(db, ws) });
    if (q.get('folder')) {
      const f = must(await db.from('email_workflows').select('id').eq('workspace_id', ws).eq('folder', folder(q.get('folder'))).neq('status', 'deleted').limit(1)) as any[];
      return Response.json({ id: f[0]?.id || null });
    }
    if (q.get('eligible')) return Response.json(await eligible(db, ws, folder(q.get('eligible'))));
    if (q.get('person')) {
      const h = must(await db.from('email_workflow_history').select('id, step_id, kind, status, subject, body, detail, at').eq('workspace_id', ws).eq('person_id', id(q.get('person'))).order('at').limit(1000)) as any[];
      return Response.json({ history: h });
    }
    if (q.get('id')) {
      const wf = id(q.get('id'));
      const w = must(await db.from('email_workflows').select('*').eq('workspace_id', ws).eq('id', wf).neq('status', 'deleted').limit(1)) as any[];
      if (!w.length) throw new HttpError(404, 'This workflow does not exist any more.');
      const [steps, people, sent, deals] = await Promise.all([
        db.from('email_workflow_steps').select('*').eq('workflow_id', wf).is('removed_at', null).order('position').then(must),
        allRows(() => db.from('email_workflow_people').select('*').eq('workflow_id', wf).order('created_at').order('id'), 'people'),
        allRows(() => db.from('email_workflow_history').select('person_id, step_id, status').eq('workflow_id', wf).eq('kind', 'email').order('id'), 'emails'),
        allRows(() => db.from('deals').select('id, code').eq('workspace_id', ws).order('id'), 'deals'),
      ]);
      const code = new Map(deals.map((d) => [d.id, d.code])), n = new Map<string, number>();
      for (const h of sent) if (h.status === 'sent') n.set(h.person_id, (n.get(h.person_id) || 0) + 1);
      return Response.json({ workflow: w[0], ...(w[0].campaign ? { fill: await savedFill(db, ws) } : {}), steps, canDelete: access === 'global_admin', sentByStep: count(sent.filter((h) => h.status === 'sent').map((h) => h.step_id)),
        people: people.map((p) => ({ ...p, deal_code: code.get(p.deal_id) || null, sent: n.get(p.id) || 0 })) });
    }
    const r = await db.from('email_workflows').select('*').eq('workspace_id', ws).neq('status', 'deleted').order('created_at');
    if (noTables(r.error)) return Response.json({ workflows: [], setup: SETUP });
    const list = must(r) as any[];
    const [people, sent] = await Promise.all([allRows(() => db.from('email_workflow_people').select('workflow_id, status').eq('workspace_id', ws).order('id'), 'people'),
      allRows(() => db.from('email_workflow_history').select('workflow_id').eq('workspace_id', ws).eq('kind', 'email').eq('status', 'sent').order('id'), 'emails')]);
    const inside = count(people.filter((p) => p.status === 'active').map((p) => p.workflow_id)), all = count(people.map((p) => p.workflow_id)), mails = count(sent.map((h) => h.workflow_id));
    return Response.json({ workflows: list.map((w) => ({ id: w.id, name: w.name, status: w.status, active: inside[w.id] || 0, people: all[w.id] || 0, sent: mails[w.id] || 0 })) });
  } catch (e) { return fail(e); }
}
const count = (xs: string[]) => { const o: Record<string, number> = {}; for (const x of xs) if (x) o[x] = (o[x] || 0) + 1; return o; };

export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === 'status' && b.status === 'deleted') await globalContext();
    const { db, ws, memberId } = await context();
    const name = String(b.name || '').trim().slice(0, 120);
    switch (b.action) {
      case 'preview': {
        const { key } = seqOf(b.key), who = (await contacts(db, ws)).find((c) => c.ref === b.ref) || null;
        const emails = (Array.isArray(b.emails) ? b.emails : []).slice(0, 20).map((e: any) => ({ subject: String(e?.subject || '').slice(0, 200), body: String(e?.body || '').slice(0, 10000) }));
        return Response.json({ emails: await previewFor(db, ws, key, who, emails, await savedFill(db, ws)) });
      }
      case 'campaign': {
        const { key } = seqOf(b.key), base = templateSteps(key), typed = Array.isArray(b.emails) ? b.emails : [];
        if (!name) throw new HttpError(400, 'Give the campaign a name.');
        let n = 0;
        const steps = base.map((s) => { // the waits are always those of the sequence; the emails may have been edited
          const e = s.kind === 'email' ? typed[n++] : null;
          return { ...s, id: crypto.randomUUID(), ...(e ? { subject: String(e.subject || '').slice(0, 200), body: String(e.body || '').slice(0, 10000) } : {}) };
        });
        if (typed.length && typed.length !== n) throw new HttpError(400, 'The emails do not match this sequence. Reload the page.');
        if (b.approve) await checkBrackets(db, ws, steps);
        const people = await pick(db, ws, key, b.refs);
        const made = must(await db.from('email_workflows').insert({ workspace_id: ws, name, created_by: memberId, campaign: key }).select('id').single()) as any;
        const set = async (status: string) => must({ data: true, error: (await db.rpc('email_workflow_status', { p_ws: ws, p_workflow: made.id, p_status: status, p_actor: memberId })).error });
        try {
          must(await db.rpc('email_workflow_save', { p_ws: ws, p_workflow: made.id, p_version: 1, p_name: name, p_steps: steps, p_preview: false }));
          const r = await addPicked(db, ws, made.id, people, memberId);
          if (!r.added) throw new HttpError(400, 'Nobody could be added.');
          if (b.approve) await set('active');
          return Response.json({ id: made.id, ...r });
        } catch (e) { await set('deleted'); throw e; } // all or nothing: a half-made campaign never sends
      }
      case 'create': {
        if (!name) throw new HttpError(400, 'Give the workflow a name.');
        const made = await db.from('email_workflows').insert({ workspace_id: ws, name, created_by: memberId, ...(b.folder ? { folder: folder(b.folder) } : {}) }).select('id').single();
        if (made.error?.code === '23505') throw new HttpError(409, 'Someone else just made the workflow of this folder. Reload the page to open it.');
        return Response.json(must(made));
      }
      case 'save': {
        if (!name) throw new HttpError(400, 'Give the workflow a name.');
        const steps = (Array.isArray(b.steps) ? b.steps : []).map((s: any) => {
          if (!['email', 'wait', 'remove'].includes(s?.kind)) throw new HttpError(400, 'Unknown step.');
          return { id: id(s.id), kind: s.kind, subject: s.kind === 'email' ? String(s.subject || '').slice(0, 200) : '', body: s.kind === 'email' ? String(s.body || '').slice(0, 10000) : '',
            wait_minutes: s.kind === 'wait' ? Math.max(0, Math.min(525600, Math.round(+s.wait_minutes || 0))) : 0, workdays: s.kind === 'wait' && !!s.workdays };
        });
        if (steps.some((s: any) => s.workdays) && (await db.from('email_workflow_steps').select('workdays').limit(1)).error) throw new HttpError(409, WORKDAYS);
        if ((must(await db.from('email_workflows').select('status').eq('workspace_id', ws).eq('id', id(b.id)).limit(1)) as any[])[0]?.status === 'active') await checkBrackets(db, ws, steps);
        const r = await db.rpc('email_workflow_save', { p_ws: ws, p_workflow: id(b.id), p_version: Math.round(+b.version || 0), p_name: name, p_steps: steps, p_preview: !!b.preview });
        if (b.preview && r.error?.code === 'WFPRV') return Response.json({ preview: JSON.parse(r.error.message) }); // nothing was saved
        const saved = must(r);
        await syncFolders(db, ws, id(b.id)); // everyone in the folder is in it by default
        return Response.json(saved);
      }
      case 'status':
        if (b.status === 'active') await checkBrackets(db, ws, must(await db.from('email_workflow_steps').select('kind, subject, body').eq('workspace_id', ws).eq('workflow_id', id(b.id)).is('removed_at', null).order('position')) as any[]);
        must({ data: true, error: (await db.rpc('email_workflow_status', { p_ws: ws, p_workflow: id(b.id), p_status: String(b.status), p_actor: memberId })).error });
        return Response.json({ ok: true });
      case 'sync': return Response.json({ added: await syncFolders(db, ws, id(b.id)) });
      case 'pause': case 'resume': {
        const f = folder(b.folder), wf = await flowOf(db, ws, f), ids = (Array.isArray(b.merchants) ? b.merchants : []).slice(0, 2000).map(id);
        if (!wf) throw new HttpError(400, 'Save the workflow of this folder first.');
        await syncFolders(db, ws, wf); // someone who is new in the folder can be paused right away
        const emails = new Set<string>(), people: string[] = [];
        for (let i = 0; i < ids.length; i += 100) for (const m of must(await db.from('nurture_merchants').select('email').eq('workspace_id', ws).eq('sequence', f).in('id', ids.slice(i, i + 100))) as any[]) emails.add(String(m.email).trim().toLowerCase());
        for (const p of await allRows(() => db.from('email_workflow_people').select('id, email').eq('workflow_id', wf).order('id'), 'people')) if (emails.has(p.email)) people.push(p.id);
        if (!people.length) throw new HttpError(400, 'Nobody to change.');
        const r = await db.rpc('email_workflow_pause', { p_ws: ws, p_people: people, p_pause: b.action === 'pause', p_actor: memberId });
        if (['PGRST202', '42883'].includes(r.error?.code)) throw new HttpError(409, FOLDER_PEOPLE);
        return Response.json(must(r));
      }
      case 'add': {
        const w = (must(await db.from('email_workflows').select('*').eq('workspace_id', ws).eq('id', id(b.id)).limit(1)) as any[])[0];
        return Response.json(await addPicked(db, ws, id(b.id), await pick(db, ws, w?.campaign || '', b.refs), memberId));
      }
      case 'remove': {
        const ids = (Array.isArray(b.people) ? b.people : []).slice(0, 1000).map(id);
        return Response.json({ removed: must({ ...(await db.rpc('email_workflow_stop', { p_ws: ws, p_people: ids, p_status: 'removed', p_note: 'Removed by hand', p_actor: memberId })) }) });
      }
      default: throw new HttpError(400, 'Unknown action');
    }
  } catch (e) { return fail(e); }
}
