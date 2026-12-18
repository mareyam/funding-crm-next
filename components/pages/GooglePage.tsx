'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from '@/components/auth/SessionProvider';
import { PageHead } from '@/components/crm/ui';

// Google Sheets + Gmail (read only). Owner only: connect Google, choose sheets and map their columns,
// import (safe to repeat), and read Gmail onto matching leads and deals.
type Field = { key: string; label: string };
type Inspect = { spreadsheetId: string; title: string; tabs: { title: string; rows: number }[]; sheetName: string; headerRow: number; kind: 'submissions' | 'lenders'; headers: string[]; sample: Record<string, string>[]; suggested: Record<string, string>; fields: Field[]; blocks?: { deals: number; submissions: number; skipped: number; first: { business: string; agent: string | null; email: string | null; lenders: string[] }[] } | null };

async function api(path: string, body?: unknown) {
  const r = await fetch(path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}
const when = (s?: string | null) => (s ? new Date(s).toLocaleString() : 'never');

export function GooglePage() {
  const session = useSession();
  const params = useSearchParams();
  const [st, setSt] = useState<any>(null);
  const [err, setErr] = useState<string>(params.get('error') || '');
  const [note, setNote] = useState<string>(params.get('connected') ? 'Google is connected.' : '');
  const [busy, setBusy] = useState('');
  const [link, setLink] = useState('');
  const [kind, setKind] = useState<'submissions' | 'lenders'>('submissions');
  const [ins, setIns] = useState<Inspect | null>(null);
  const [map, setMap] = useState<Record<string, string>>({});
  const [changed, setChanged] = useState(false);

  const load = useCallback(() => api('/api/google/status').then(setSt).catch((e) => setErr(e.message)), []);
  useEffect(() => { if (session?.role === 'owner' && ['info@allstatefundpros.com', 'christine@allstatefundpros.com'].includes(String(session?.email || '').toLowerCase())) load(); }, [load, session?.role, session?.email]);
  useEffect(() => { if (params.get('error') || params.get('connected')) history.replaceState(null, '', '/google'); }, [params]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErr(''); setNote('');
    try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };

  const allowed = session?.role === 'owner' && ['info@allstatefundpros.com', 'christine@allstatefundpros.com'].includes(String(session?.email || '').toLowerCase());
  if (!allowed) {
    return (
      <main className="view">
        <PageHead crumb="Workspace" title="Google Sheets & Gmail" sub="Read your sheets and email into the CRM." />
        <div className="alert warn"><span>Only info@allstatefundpros.com and christine@allstatefundpros.com can connect Google and run imports.</span></div>
      </main>
    );
  }

  const conn = st?.connection;
  const inspect = (sheetName?: string, headerRow?: number) => run('inspect', async () => {
    const j = await api('/api/google/sheets/inspect', { link: ins && !link ? ins.spreadsheetId : link, kind, sheetName, headerRow: headerRow ?? ins?.headerRow ?? 1 });
    setIns(j); setMap(j.suggested);
  });
  const save = () => run('save', async () => {
    if (!ins) return;
    await api('/api/google/sheets/source', { spreadsheetId: ins.spreadsheetId, title: ins.title, sheetName: ins.sheetName, kind: ins.kind, headerRow: ins.headerRow, mapping: map });
    setIns(null); setLink(''); setNote('Sheet saved. Press Import to bring its rows in.'); await load();
  });
  const doImport = (id: string) => run('import:' + id, async () => {
    const { result: r } = await api('/api/google/sheets/import', { sourceId: id });
    setNote(`Imported ${r.rows} rows: ${r.created} new, ${r.updated} updated, ${r.skipped} unchanged${r.errorCount ? `, ${r.errorCount} with problems` : ''}.`);
    setChanged(true); await load();
  });
  const sync = (days?: number) => run('gmail', async () => {
    const { result: r } = await api('/api/google/gmail/sync', days ? { days } : {});
    setNote(`Checked ${r.checked} emails: ${r.saved} newly saved (${r.matchedDeals} matched deals, ${r.matchedLeads} matched leads)${r.toIntake ? `, ${r.toIntake} sent to Intake` : ''}${r.alreadySaved ? `, ${r.alreadySaved} were already saved` : ''}.`);
    setChanged(true); await load();
  });

  const [jot, setJot] = useState<any>(null);
  const jotPreview = () => run('jot', async () => { setJot(await api('/api/google/gmail/jotform', { preview: true, days: 30 })); });
  const jotRun = () => run('jotrun', async () => {
    const j = await api('/api/google/gmail/jotform', { days: 30, max: 5 });
    setJot(j);
    const c = (k: string) => (j.results || []).filter((x: any) => x.status === k).length;
    setNote(`Jotform: ${c('created')} new deals, ${c('updated')} updated, ${c('skipped')} already in the CRM${c('failed') ? `, ${c('failed')} failed` : ''}.`);
    setChanged(true);
  });

  const [stm, setStm] = useState<any>(null);
  const stmRun = (preview: boolean) => run(preview ? 'stm' : 'stmrun', async () => {
    const j = await api('/api/google/gmail/statements', { days: 3, preview, max: 5 });
    setStm(j);
    if (!preview) {
      const withSt = (j.rows || []).filter((r: any) => r.result);
      setNote(`Gmail: looked at ${j.found} emails with attachments, ${withSt.length} with bank statements processed${(j.rows || []).some((r: any) => r.statements && !r.result && !r.seen) ? ' (more left for the next press)' : ''}.`);
      setChanged(true);
    }
  });

  return (
    <main className="view">
      <PageHead crumb="Workspace" title="Google Sheets & Gmail"
        sub="Read your sheets and email into the CRM. Read only: nothing in Google is ever changed, sent or deleted." />

      {err ? <div className="alert warn" role="alert"><span>{err}</span><button className="btn sm" onClick={() => setErr('')}>Dismiss</button></div> : null}
      {note ? <div className="alert good" role="status"><span>{note}</span>{changed ? <button className="btn sm pri" onClick={() => location.reload()}>Refresh CRM</button> : null}</div> : null}

      {!st ? <p className="mute">Loading…</p> : (
        <div className="grid" style={{ display: 'grid', gap: 14 }}>
          {!st.configured ? (
            <div className="alert acc">
              <span><b>Google is not set up on this server yet.</b> Missing: {st.missing.join(', ')}. The steps are in the README under “Google Sheets + Gmail”.</span>
            </div>
          ) : null}

          <section className="card">
            <div className="hd"><b>Google account</b>{conn ? <span className="badge b-good">Connected</span> : <span className="badge">Not connected</span>}</div>
            {conn ? (
              <>
                <p style={{ margin: '0 0 12px' }}>Connected as <b>{conn.google_email || 'your Google account'}</b> since {when(conn.created_at)}. Access: read Sheets, read Gmail.</p>
                <button className="btn" disabled={!!busy} onClick={() => run('disc', async () => { await api('/api/google/disconnect', {}); setNote('Google disconnected.'); await load(); })}>Disconnect</button>
              </>
            ) : (
              <>
                <p className="mute" style={{ margin: '0 0 12px' }}>Google will ask you to allow two things: read your spreadsheets, and read your email. Nothing else.</p>
                <a className={'btn pri' + (st.configured ? '' : ' disabled')} href={st.configured ? '/api/google/connect' : undefined} aria-disabled={!st.configured}
                  onClick={(e) => { if (!st.configured) e.preventDefault(); }}>Connect Google</a>
              </>
            )}
          </section>

          <section className="card">
            <div className="hd"><b>Google Sheets</b><span className="mute">{st.sources.length} saved</span></div>
            {st.sources.length ? (
              <div className="tw" style={{ marginBottom: 14 }}>
                <table className="stack">
                  <thead><tr><th>Sheet</th><th>Imports as</th><th>Last import</th><th>Result</th><th></th></tr></thead>
                  <tbody>
                    {st.sources.map((s: any) => {
                      const r = s.last_result || {};
                      return (
                        <tr key={s.id}>
                          <td className="t1">{s.spreadsheet_title || s.spreadsheet_id}<div className="t2">{s.sheet_name}</div></td>
                          <td>{s.kind === 'lenders' ? 'Lenders' : 'Deals + submissions'}</td>
                          <td className="t2">{when(s.last_import_at)}</td>
                          <td className="t2">
                            {s.last_import_at ? `${r.created ?? 0} new, ${r.updated ?? 0} updated, ${r.skipped ?? 0} unchanged` : '—'}
                            {r.errorCount ? (
                              <details><summary style={{ color: 'var(--bad)', cursor: 'pointer' }}>{r.errorCount} problem{r.errorCount > 1 ? 's' : ''}</summary>
                                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{(r.errors || []).map((x: any, i: number) => <li key={i}>{x.row ? `Row ${x.row}: ` : ''}{x.error}</li>)}</ul>
                              </details>
                            ) : null}
                          </td>
                          <td>
                            <div className="row" style={{ flexWrap: 'nowrap' }}>
                              <button className="btn sm pri" disabled={!conn || !!busy} onClick={() => doImport(s.id)}>{busy === 'import:' + s.id ? 'Importing…' : 'Import'}</button>
                              <button className="btn sm ghost" disabled={!!busy} onClick={() => run('rm', async () => { await api('/api/google/sheets/source', { remove: s.id }); await load(); })}>Remove</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="fg">
              <label className="w">Spreadsheet link
                <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" disabled={!conn} />
              </label>
              <label>What is in it
                <select value={kind} onChange={(e) => { setKind(e.target.value as any); setIns(null); }} disabled={!conn}>
                  <option value="submissions">Deals sent to lenders (one row per submission)</option>
                  <option value="lenders">Lenders and their criteria</option>
                </select>
              </label>
              <label>&nbsp;
                <button className="btn" disabled={!conn || !link.trim() || !!busy} onClick={() => inspect()}>{busy === 'inspect' ? 'Reading…' : 'Read sheet'}</button>
              </label>
            </div>
            {!conn ? <p className="mute" style={{ margin: '10px 0 0' }}>Connect Google first.</p> : null}

            {ins ? (
              <div style={{ marginTop: 16 }}>
                <p style={{ margin: '0 0 10px' }}><b>{ins.title}</b></p>
                <div className="fg">
                  <label>Tab
                    <select value={ins.sheetName} onChange={(e) => inspect(e.target.value)}>
                      {ins.tabs.map((t) => <option key={t.title} value={t.title}>{t.title}</option>)}
                    </select>
                  </label>
                  <label>Header row
                    <input type="number" min={1} max={50} value={ins.headerRow} onChange={(e) => inspect(ins.sheetName, Math.max(1, +e.target.value || 1))} />
                  </label>
                </div>
                {ins.blocks ? (
                  <div className="card" style={{ margin: '14px 0 0', padding: 12 }}>
                    <b>This tab keeps one deal per block of rows.</b> Found {ins.blocks.deals} deals and {ins.blocks.submissions} lender submissions{ins.blocks.skipped ? `, ${ins.blocks.skipped} rows skipped` : ''}. The CRM reads the agent, contact, email, phone and lead source from the rows under each deal, so the field choices below are not used.
                    <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                      {ins.blocks.first.map((d) => <li key={d.business}>{d.business}{d.agent ? ` · ${d.agent}` : ''}{d.email ? ` · ${d.email}` : ''} · {d.lenders.length} lenders</li>)}
                    </ul>
                  </div>
                ) : null}
                <p className="mute" style={{ margin: '14px 0 8px' }}>Match each CRM field to a column. Guesses are filled in; leave a field blank to skip it.</p>
                <div className="fg">
                  {ins.fields.map((f) => (
                    <label key={f.key}>{f.label}{(f.key === 'business' || f.key === 'name') ? ' *' : ''}
                      <select value={map[f.key] || ''} onChange={(e) => setMap({ ...map, [f.key]: e.target.value })}>
                        <option value="">— skip —</option>
                        {ins.headers.map((h) => <option key={h} value={h}>{h}{ins.sample[0]?.[h] ? ` (e.g. ${ins.sample[0][h].slice(0, 30)})` : ''}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <div className="row" style={{ marginTop: 14 }}>
                  <button className="btn pri" disabled={!!busy} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save sheet'}</button>
                  <button className="btn ghost" onClick={() => setIns(null)}>Cancel</button>
                </div>
              </div>
            ) : null}
          </section>

          <section className="card">
            <div className="hd"><b>Gmail</b><span className="mute">Last read: {when(conn?.gmail_last_sync_at)}</span></div>
            <p className="mute" style={{ margin: '0 0 12px' }}>
              Emails to or from a lead's or deal's contact email are saved on that record's timeline (subject and preview only).
              Emails with attachments from unknown senders go to Intake. Each email is saved once.
              Leads have no timeline screen yet, so emails matched to a lead are kept but not shown until that screen exists.
            </p>
            {conn?.gmail_result?.at ? (
              <p style={{ margin: '0 0 12px' }}>
                Last run: {conn.gmail_result.checked} checked, {conn.gmail_result.matchedDeals} matched deals, {conn.gmail_result.matchedLeads} matched leads, {conn.gmail_result.saved} new saved, {conn.gmail_result.toIntake} to Intake
                {conn.gmail_result.errors?.length ? <span style={{ color: 'var(--bad)' }}> · {conn.gmail_result.errors.length} problem(s): {conn.gmail_result.errors[0]}</span> : null}
              </p>
            ) : null}
            <div className="row">
              <button className="btn pri" disabled={!conn || !!busy} onClick={() => sync()}>{busy === 'gmail' ? 'Reading Gmail…' : conn?.gmail_last_sync_at ? 'Read new emails' : 'Read last 30 days'}</button>
              {conn?.gmail_last_sync_at ? <button className="btn" disabled={!!busy} onClick={() => sync(90)}>Re-read last 90 days</button> : null}
            </div>
          </section>

          <section className="card">
            <div className="hd"><b>Jotform applications</b><span className="mute">From the connected Gmail</span></div>
            <p className="mute" style={{ margin: '0 0 12px' }}>
              Reads Jotform notification emails from the last 30 days. Each new application becomes a deal: Claude reads the form answers and the uploaded
              bank statements, the files are stored on the deal, the numbers fill its financial profile, and lenders are ranked with the CRM's match rules.
              Nothing is sent to lenders. Applications already in the CRM are skipped. Up to 5 are processed per press.
            </p>
            <div className="row">
              <button className="btn" disabled={!conn || !!busy} onClick={jotPreview}>{busy === 'jot' ? 'Looking…' : 'Find Jotform emails'}</button>
              <button className="btn pri" disabled={!conn || !!busy} onClick={jotRun}>{busy === 'jotrun' ? 'Claude is reading… (about a minute each)' : 'Process new applications'}</button>
            </div>
            {jot?.mails ? (
              <div style={{ marginTop: 12 }}>
                <p style={{ margin: '0 0 6px' }}>Found {jot.found} Jotform email{jot.found === 1 ? '' : 's'} in {jot.account}.</p>
                {jot.mails.slice(0, 10).map((m: any) => (
                  <div key={m.id} className="t2" style={{ padding: '4px 0', borderTop: '1px solid var(--line)' }}>
                    <b>{m.subject || '(no subject)'}</b> · {when(m.date)} · {m.files.length} file{m.files.length === 1 ? '' : 's'}{m.files.some((f: any) => f.how === 'link') ? ' (as Jotform links)' : ''}
                  </div>
                ))}
              </div>
            ) : null}
            {jot?.results ? (
              <div style={{ marginTop: 12 }}>
                {jot.results.map((r: any) => (
                  <div key={r.mail} className="t2" style={{ padding: '4px 0', borderTop: '1px solid var(--line)' }}>
                    <b>{r.business || r.subject}</b> · {r.status}{r.deal ? <> · <a href={`/deals/${r.deal}`}>{r.deal}</a></> : null}
                    {r.files != null ? ` · ${r.files} file(s) stored` : ''}{r.topLenders?.length ? ` · Best: ${r.topLenders.slice(0, 3).join(', ')}` : ''}
                    {r.note ? <span className="mute"> · {r.note}</span> : null}
                    {r.fileErrors?.length ? <span style={{ color: 'var(--bad)' }}> · {r.fileErrors.join('; ')}</span> : null}
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <section className="card">
            <div className="hd"><b>Bank statements from Gmail</b><span className="mute">Last 3 days, incoming mail with attachments</span></div>
            <p className="mute" style={{ margin: '0 0 12px' }}>
              Claude reads each incoming email with attachments (not your own sent mail, not Jotform notifications), says what it is about, and spots bank
              statements. Emails with statements go through the same steps as Jotform: statements read, files stored on the deal, numbers filled,
              lenders matched. Each email is handled once. Up to 5 with statements are processed per press. Nothing is sent.
            </p>
            <div className="row">
              <button className="btn" disabled={!conn || !!busy} onClick={() => stmRun(true)}>{busy === 'stm' ? 'Claude is sorting…' : 'Sort emails (no changes)'}</button>
              <button className="btn pri" disabled={!conn || !!busy} onClick={() => stmRun(false)}>{busy === 'stmrun' ? 'Claude is reading… (about a minute each)' : 'Read and process statements'}</button>
            </div>
            {stm?.rows ? (
              <div style={{ marginTop: 12 }}>
                <p style={{ margin: '0 0 6px' }}>{stm.found} email{stm.found === 1 ? '' : 's'} with attachments in {stm.account}.</p>
                {stm.rows.map((r: any) => (
                  <div key={r.id} className="t2" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>
                    <div><b>{r.subject || '(no subject)'}</b> <span className="mute">· {r.from} · {when(r.date)}</span></div>
                    <div>{r.statements ? <b style={{ color: 'var(--good)' }}>Bank statements</b> : <span className="mute">{String(r.kind).replace(/_/g, ' ')}</span>}{r.business ? ` · ${r.business}` : ''} · {r.about}</div>
                    {r.result ? <div>{r.result.status}{r.result.deal ? <> · <a href={`/deals/${r.result.deal}`}>{r.result.deal}</a></> : null}{r.result.files != null ? ` · ${r.result.files} file(s) stored` : ''}{r.result.topLenders?.length ? ` · Best: ${r.result.topLenders.slice(0, 3).join(', ')}` : ''}{r.result.note ? <span className="mute"> · {r.result.note}</span> : null}</div> : null}
                    {r.seen ? <div className="mute">Already handled earlier.</div> : null}
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      )}
    </main>
  );
}
