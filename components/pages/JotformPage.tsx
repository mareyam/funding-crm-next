'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { usePager, pager } from '@/components/crm/Pager';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { PageHead } from '@/components/crm/ui';
import { JOTFORM_SINCE, JOTFORM_SINCE_LABEL } from '@/lib/jotform/range';

// Jotform submissions since JOTFORM_SINCE, all forms. New ones arrive by Jotform's webhook (when the CRM has a
// public address) and by Sync; the page also re-checks every minute while open.
const time = (t: string) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const nyOffset = (day?: string) => (new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(day ? new Date(day + 'T12:00:00Z') : new Date()).find((p) => p.type === 'timeZoneName')?.value || 'GMT-5').replace('GMT', '').replace(/^([+-])(\d)$/, '$10$2:00').replace(/^([+-]\d\d)$/, '$1:00');

// What the Status column shows. "Retry all" uses the same answer, so the two never disagree.
const shownStatus = (r: any): 'done' | 'processing' | 'new' | 'held' | 'skipped' | 'failed' =>
  r.status === 'processed' && r.deal_id ? 'done' : r.status === 'processing' ? 'processing' : r.status === 'new' ? 'new' : r.status === 'held' ? 'held' : r.status === 'skipped' ? 'skipped' : 'failed';
const isFailed = (r: any) => shownStatus(r) === 'failed';

async function api(url: string, body?: unknown) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || j?.error || `Error ${r.status}`);
  return j;
}

export function JotformPage() {
  const sb = useMemo(() => createClient(), []);
  const router = useRouter();
  const [rows, setRows] = useState<any[] | null>(null);
  const pg = usePager();
  const [open, setOpen] = useState<string>('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [form, setForm] = useState('');
  const [deals, setDeals] = useState<Record<string, string>>({});
  const [retry, setRetry] = useState<{ done: number; total: number; ok: number; verb: string } | null>(null);
  const stopRetry = useRef(false);

  const load = useCallback(async () => {
    const start = new Date(JOTFORM_SINCE + 'T00:00:00' + nyOffset(JOTFORM_SINCE)).toISOString();
    const { data, error } = await sb.from('jotform_submissions').select('*').gte('submitted_at', start).order('submitted_at', { ascending: false }).limit(500);
    if (error) { setErr(error.message); return; }
    setRows(data || []);
    const ids = [...new Set((data || []).map((r: any) => r.deal_id).filter(Boolean))];
    if (ids.length) { const { data: d } = await sb.from('deals').select('id,code').in('id', ids); setDeals(Object.fromEntries((d || []).map((x: any) => [x.id, x.code]))); }
  }, [sb]);

  const sync = useCallback(async (quiet = false) => {
    if (!quiet) setBusy('sync');
    try {
      const p = api('/api/jotform/sync');
      setTimeout(load, 1500); // shows "Reading statements…" while Claude works
      const j = await p;
      if (!quiet) setNote(`Checked Jotform: ${j.fetched} submission${j.fetched === 1 ? '' : 's'} since ${JOTFORM_SINCE_LABEL}${j.processed?.length ? `, ${j.processed.length} processed` : ''}.${j.sheet?.written != null ? ` Google Sheet updated (${j.sheet.written} rows).` : j.sheet?.skipped ? ` Google Sheet not updated: ${j.sheet.skipped}` : j.sheet?.error ? ` Google Sheet not updated: ${j.sheet.error}` : ''}`);
      await load();
    }
    catch (e) { if (!quiet) setErr((e as Error).message); }
    finally { if (!quiet) setBusy(''); }
  }, [load]);

  // New forms arrive by the Jotform webhook and the server's 15-minute check; this page only re-reads its list.
  // (It used to call Jotform every minute and keep a live database link open, which overloaded the free database.)
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const process = async (r: any) => {
    setBusy('p:' + r.id); setErr('');
    try {
      const { result } = await api('/api/jotform/process', { id: r.id });
      setNote(`${result.business || r.business || 'Submission'}: ${result.status}${result.deal ? ` as ${result.deal}` : ''}${result.files != null ? `, ${result.files} file(s) stored` : ''}${result.topLenders?.length ? `. Best: ${result.topLenders.slice(0, 3).join(', ')}` : ''}${result.fileErrors?.length ? `. Not read: ${result.fileErrors.join('; ')}` : ''}.`);
      await load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  };

  // Retry every failed submission in the list, one at a time (each one is a Claude read, so not in parallel).
  // Process (waiting) or retry (failed) every submission in the list, one at a time.
  const runAll = async (list: any[], kind: 'retry' | 'process') => {
    const verb = kind === 'retry' ? 'Retrying' : 'Processing';
    stopRetry.current = false; setErr(''); setNote('');
    let ok = 0, done = 0;
    setBusy('retry'); setRetry({ done, total: list.length, ok, verb });
    for (const r of list) {
      if (stopRetry.current) break;
      try { const { result } = await api('/api/jotform/process', { id: r.id }); if (result?.status !== 'failed' && result?.deal) ok++; }
      catch { /* stays failed; counted below */ }
      done++; setRetry({ done, total: list.length, ok, verb });
      await load();
    }
    setBusy(''); setRetry(null);
    setNote(`${kind === 'retry' ? 'Retried' : 'Processed'} ${done} of ${list.length} submission${list.length === 1 ? '' : 's'}: ${ok} on a deal, ${done - ok} failed${done < list.length ? ' (stopped)' : ''}.`);
  };

  const formsToday = [...new Set((rows || []).map((r) => r.form_title))].sort();
  const shown = (rows || []).filter((r) => !form || r.form_title === form);
  const failed = shown.filter(isFailed);
  const waiting = shown.filter((r) => shownStatus(r) === 'new');

  return (
    <main className="view">
      <PageHead crumb="Work" title="Jotform submissions" sub={`Everything submitted on your Jotform forms since ${JOTFORM_SINCE_LABEL} (New York time). Today's application and statement forms are processed on their own: statements downloaded, read by Claude, lenders matched. Older ones wait until you press Process now.`}
        actions={<button className="btn pri" disabled={!!busy} onClick={() => sync()}>{busy === 'sync' ? 'Checking…' : 'Check Jotform now'}</button>} />
      {err ? <div className="alert bad" role="alert"><span>{err}</span></div> : null}
      {note ? <div className="alert good" role="status"><span>{note}</span></div> : null}
      <section className="card">
        <div className="hd">
          <b>{shown.length} submission{shown.length === 1 ? '' : 's'} since {JOTFORM_SINCE_LABEL}</b>
          {retry ? <span style={{ marginLeft: 'auto', marginRight: 10, display: 'inline-flex', gap: 8, alignItems: 'center' }}>
              <span className="mute">{retry.verb} {Math.min(retry.done + 1, retry.total)} of {retry.total}…</span>
              <button className="btn sm" onClick={() => { stopRetry.current = true; }}>Stop</button></span>
            : <span style={{ marginLeft: 'auto', marginRight: 10, display: 'inline-flex', gap: 8 }}>
                <button className="btn" disabled={!!busy || !waiting.length} title={waiting.length ? `Process all ${waiting.length} waiting submissions` : 'Nothing is waiting'} onClick={() => runAll(waiting, 'process')}>Process all ({waiting.length})</button>
                <button className="btn" disabled={!!busy || !failed.length} title={failed.length ? `Retry all ${failed.length} failed submissions` : 'Nothing has failed'} onClick={() => runAll(failed, 'retry')}>Retry all ({failed.length})</button>
              </span>}
          <select value={form} onChange={(e) => setForm(e.target.value)} aria-label="Form">
            <option value="">All forms</option>
            {formsToday.map((f) => <option key={f} value={f}>{f || '(untitled form)'}</option>)}
          </select>
        </div>
        {rows === null ? <p className="mute">Loading…</p> : !shown.length ? <p className="mute">No submissions since {JOTFORM_SINCE_LABEL}. New ones appear here as they come in.</p> : (
          <table className="tbl">
            <thead><tr><th>Time</th><th>Form</th><th>Business</th><th>Contact</th><th>Files</th><th>Status / best lenders</th><th /></tr></thead>
            <tbody>
              {pager(pg, shown).items.map((r) => (
                <Fragment key={r.id}>
                  <tr onClick={() => (r.deal_id && deals[r.deal_id] ? router.push(`/deals/${deals[r.deal_id]}`) : setOpen(open === r.id ? '' : r.id))} style={{ cursor: 'pointer' }} title={r.deal_id && deals[r.deal_id] ? `Open ${deals[r.deal_id]}` : 'Show answers'}>
                    <td>{time(r.submitted_at)}{r.via === 'webhook' ? <span className="mute"> · live</span> : null}</td>
                    <td>{r.form_title}<div><button className="btn sm" style={{ padding: '0 6px', marginTop: 2, fontSize: 12 }} onClick={(e) => { e.stopPropagation(); setOpen(open === r.id ? '' : r.id); }}>{open === r.id ? 'Hide answers' : 'Answers'}</button></div></td>
                    <td><b>{r.business || '—'}</b></td>
                    <td>{r.contact_name}<div className="mute">{[r.email, r.phone].filter(Boolean).join(' · ')}</div></td>
                    <td>{r.files.length || '—'}</td>
                    <td>
                      {shownStatus(r) === 'done' ? <>{r.result?.note === 'waiting for bank statements' ? <b>Waiting for statements</b> : <b style={{ color: 'var(--good)' }}>Matched</b>} · <Link href={`/deals/${deals[r.deal_id] || ''}`} onClick={(e) => e.stopPropagation()}>{deals[r.deal_id] || 'Deal'}</Link></>
                        : shownStatus(r) === 'processing' ? <span>Reading statements…</span>
                        : shownStatus(r) === 'new' ? <span className="mute">Waiting</span>
                        : shownStatus(r) === 'held' ? <span className="mute" title="Imported from before today. Not read by Claude yet; not counted as failed.">Held · not processed</span>
                        : shownStatus(r) === 'skipped' ? <span className="mute">Not a funding form</span>
                        : <span style={{ color: 'var(--bad)' }} title={r.result?.note || ''}>Failed</span>}
                      {r.result?.topLenders?.length ? <div className="mute" style={{ fontSize: 12 }}>{r.result.topLenders.slice(0, 3).join(' · ')}</div> : null}
                      {r.result?.fileErrors?.length ? <div style={{ color: 'var(--bad)', fontSize: 12 }}>{r.result.fileErrors.length} file(s) not read</div> : null}
                    </td>
                    <td><button className="btn sm" disabled={!!busy} onClick={(e) => { e.stopPropagation(); process(r); }}>
                      {busy === 'p:' + r.id ? 'Claude is reading…' : r.status === 'new' || r.status === 'held' || r.status === 'skipped' ? 'Process now' : 'Retry'}</button></td>
                  </tr>
                  {open === r.id ? (
                    <tr><td colSpan={7}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 260px) 1fr', gap: '4px 14px', padding: '6px 0' }}>
                        {r.answers.map((a: any, i: number) => (
                          <div key={i} style={{ display: 'contents' }}>
                            <span className="mute">{a.label}</span>
                            <span>{a.files?.length ? a.files.map((u: string) => { const k = r.files.findIndex((f: any) => f.url === u); return <a key={u} href={`/api/jotform/file?sub=${r.id}&i=${k}`} target="_blank" rel="noreferrer" style={{ marginRight: 10 }}>{r.files[k]?.name || 'file'}</a>; }) : a.value}</span>
                          </div>
                        ))}
                      </div>
                      {r.result?.topLenders?.length ? <p style={{ margin: '8px 0 0' }}>Best lenders: {r.result.topLenders.join(', ')}</p> : null}
                    </td></tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      {pager(pg, shown).bar}
      </section>
    </main>
  );
}
