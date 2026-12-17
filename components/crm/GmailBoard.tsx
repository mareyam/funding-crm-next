'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// TEMPORARY: where each application stands, judged by Claude from the latest 50 Gmail emails.
// Shown under the Deals board, with the 50 emails listed below it. Nothing is saved in the CRM; the last answer is kept in this browser only

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useCrm } from '@/lib/crm/store';
import { DocTag, dealByName } from '@/components/crm/DocStatus';

const EVERY = 3 * 60_000; // refresh while the page is open

export const GMAIL_KEY = 'gmail-emails-temp';
export const when = (t: string) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Read the latest 50 emails (Claude). Keeps the answer in this browser. */
export async function readGmail() {
  const r = await fetch('/api/google/gmail/overview', { method: 'POST' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
  try { localStorage.setItem(GMAIL_KEY, JSON.stringify(j)); } catch { /* no storage */ }
  return j;
}
const who = (f: string) => (f.match(/^"?([^"<]+?)"?\s*</)?.[1] || f).trim();
// "deals@mintfunding.com, Bob <x@cfgms.com>" → "mintfunding, cfgms"
const domains = (to: string) => [...new Set((to.match(/[\w.+-]+@([\w-]+)\./g) || []).map((a) => a.split('@')[1].split('.')[0]))];
/** The same email sent to many lenders (same sender, subject and files) becomes one row. */
function group(list: any[]) {
  const out: any[] = [];
  for (const e of list) {
    const k = `${who(e.from)}|${e.subject}|${e.files}`;
    const g = out.find((x) => x.key === k);
    if (g) { g.items.push(e); g.to.push(...domains(e.to || '')); } else out.push({ key: k, ...e, items: [e], to: domains(e.to || '') });
  }
  return out;
}

export function savedGmail() { try { const s = localStorage.getItem(GMAIL_KEY); return s ? JSON.parse(s) : null; } catch { return null; } }

export function GmailBoard() {
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState('');
  const crm = useCrm();
  const deals: any[] = (crm?.S as any)?.deals || [];
  const running = useRef(false);
  const read = useCallback(async () => {
    if (running.current) return;
    running.current = true; setBusy(true); setErr('');
    try { setData(await readGmail()); } catch (e) { setErr((e as Error).message); } finally { running.current = false; setBusy(false); }
  }, []);
  // show the last answer at once, then keep it fresh: read now if it is old, and again every few minutes
  useEffect(() => {
    const saved = savedGmail();
    setData(saved);
    if (!saved || Date.now() - Date.parse(saved.at) > EVERY) read();
    const t = setInterval(read, EVERY);
    return () => clearInterval(t);
  }, [read]);
  const app = (data?.applications || []).find((a: any) => a.business === pick);
  const rows = group((data?.emails || []).filter((e: any) => !app || app.emails.includes(e.n)));

  return (
    <section className="card" style={{ marginTop: 14 }}>
      <div className="hd">
        <b>Today's emails: where each application stands <span className="mute">(temporary, refreshes every 3 minutes)</span></b>
        <button className="btn sm" disabled={busy} onClick={read}>{busy ? 'Reading new emails…' : 'Refresh now'}</button>
      </div>
      {err ? <div className="alert bad" role="alert"><span>{err}</span></div> : null}
      {!data ? <p className="mute" style={{ margin: 0 }}>Claude is reading today's emails (read only) and placing each application in a column. The first read of the day takes a few minutes. Nothing is changed in the CRM.</p> : (
        <>
          <p className="mute" style={{ margin: '0 0 8px' }}>{data.emails.length} emails today ({data.day}) in {data.account}, updated {when(data.at)}{data.newEmails ? `, ${data.newEmails} new` : ''}. Click a card to see its emails.</p>
          <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6 }}>
            {data.stages.map((st: string) => {
              const cards = data.applications.filter((a: any) => a.stage === st);
              return (
                <div key={st} style={{ flex: '0 0 220px', background: 'var(--bg2, rgba(127,127,127,.06))', borderRadius: 10, padding: 8 }}>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>{st} <span className="mute">{cards.length}</span></div>
                  {cards.map((a: any) => (
                    <div key={a.business} onClick={() => setPick(pick === a.business ? '' : a.business)} className="card"
                      style={{ padding: 8, marginBottom: 6, cursor: 'pointer', outline: pick === a.business ? '2px solid var(--acc)' : 'none' }}>
                      <b>{a.business}</b>
                      <div className="t2" style={{ fontSize: 12, marginTop: 2 }}>{a.why}</div>
                      {a.lenders.length ? <div className="mute" style={{ fontSize: 12, marginTop: 2 }}>{a.lenders.slice(0, 5).join(' · ')}</div> : null}
                      {(() => { const dd = dealByName(deals, a.business); return dd ? <div style={{ marginTop: 4 }} onClick={(e) => e.stopPropagation()}><Link href={`/deals/${encodeURIComponent(dd.id)}`} style={{ textDecoration: 'none' }}><DocTag d={dd} small /></Link></div> : null; })()}
                      <div className="mute" style={{ fontSize: 12, marginTop: 2 }}>{a.emails.length} email{a.emails.length === 1 ? '' : 's'}</div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          <div className="hd" style={{ marginTop: 14 }}>
            <b>{app ? `Emails about ${app.business}` : "Today's emails"} <span className="mute">({rows.length} rows)</span></b>
            {app ? <button className="btn sm" onClick={() => setPick('')}>Show all emails</button> : <span className="mute">The same file sent to several lenders is one row</span>}
          </div>
          <div className="tw">
            <table className="tbl">
              <thead><tr><th>Time</th><th>From</th><th>To</th><th>Subject</th><th>What it is about</th><th>Business</th></tr></thead>
              <tbody>
                {rows.map((e: any) => (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{when(e.date)}{e.items.length > 1 ? <div className="mute">{e.items.length} emails</div> : null}</td>
                    <td>{who(e.from)}</td>
                    <td>{e.items.length > 1 ? <><b>{e.items.length} recipients</b><div className="mute" style={{ fontSize: 12 }}>{[...new Set(e.to)].join(', ')}</div></> : (e.to.length ? [...new Set(e.to)].join(', ') : <span className="mute">—</span>)}</td>
                    <td>{e.subject || '(no subject)'}{e.files ? <span className="mute"> · {e.files} file{e.files === 1 ? '' : 's'}</span> : null}</td>
                    <td>{e.items.length > 1 ? `Same file sent to ${e.items.length} recipients. ${e.about}` : e.about}</td>
                    <td>{e.business || <span className="mute">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
