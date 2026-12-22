'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useSession } from '@/components/auth/SessionProvider';
import { isGlobal } from '@/lib/crm/access';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { PageHead } from '@/components/crm/ui';
import { usePager, pager } from '@/components/crm/Pager';

const OUTCOMES = [
  { value: 'interested', label: 'Interested', color: 'var(--good)' },
  { value: 'qualified', label: 'Qualified', color: 'var(--good)' },
  { value: 'callback', label: 'Callback Requested', color: 'var(--acc)' },
  { value: 'app_requested', label: 'Application Requested', color: 'var(--good)' },
  { value: 'docs_needed', label: 'Documents Needed', color: 'var(--acc)' },
  { value: 'follow_up', label: 'Follow-up Required', color: 'var(--acc)' },
  { value: 'not_interested', label: 'Not Interested', color: 'var(--bad)' },
  { value: 'wrong_number', label: 'Wrong Contact', color: 'var(--bad)' },
  { value: 'dnc', label: 'Do Not Call', color: 'var(--bad)' },
  { value: 'no_answer', label: 'No Answer', color: '' },
  { value: 'voicemail', label: 'Voicemail', color: '' },
  { value: 'busy', label: 'Busy', color: '' },
];

const LINE_STATES = ['Idle', 'Dialing', 'Ringing', 'Connected', 'Voicemail', 'Busy', 'No Answer', 'Canceled'] as const;
const TABS = ['dashboard', 'calling', 'lists', 'history', 'numbers', 'settings', 'reports'] as const;
type Tab = typeof TABS[number];

function fmt(ph: string) {
  const d = String(ph || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : ph;
}
function dur(s: number) { const m = Math.floor(s / 60); return m ? `${m}m ${s % 60}s` : `${s}s`; }

export function DialerPage() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>('dashboard');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  // Session state
  const [session, setSession] = useState<any>(null);
  const [mode, setMode] = useState<'power' | 'parallel'>('power');
  const [lines, setLines] = useState(1);
  const [lineStates, setLineStates] = useState<string[]>(['Idle']);
  const [queue, setQueue] = useState<any[]>([]);
  const [queueIdx, setQueueIdx] = useState(0);
  const [callTimer, setCallTimer] = useState(0);
  const timerRef = useRef<any>(null);

  // Current call
  const [activeLead, setActiveLead] = useState<any>(null);
  const [callNotes, setCallNotes] = useState('');
  const [callOutcome, setCallOutcome] = useState('');
  const [callbackDate, setCallbackDate] = useState('');
  const [qualification, setQualification] = useState<any>({});

  // VAPI state
  const [vapiCallId, setVapiCallId] = useState<string | null>(null);
  const [vapiStatus, setVapiStatus] = useState('');
  const [vapiTranscript, setVapiTranscript] = useState('');
  const [vapiSummary, setVapiSummary] = useState('');
  const [vapiCost, setVapiCost] = useState<number | null>(null);
  const vapiPollRef = useRef<any>(null);

  // Filters for lists
  const [listName, setListName] = useState('');
  const [filters, setFilters] = useState<any>({ source: '', state: '', industry: '', owner: '', status: '' });

  // Import
  const [importData, setImportData] = useState<any>(null);

  // History filters
  const [histQ, setHistQ] = useState('');
  const [histOutcome, setHistOutcome] = useState('');

  const pg = usePager();

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/dialer', { cache: 'no-store' });
      const j = await r.json();
      if (r.ok) setData(j); else setErr(j?.error || 'Error');
    } catch (e: any) { setErr(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const call = async (action: string, body: any = {}) => {
    const r = await fetch('/api/dialer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) });
    return r.json();
  };

  const run = (label: string, fn: () => Promise<string>) => {
    setBusy(label); setMsg('');
    fn().then((m) => { setMsg(m); setBusy(''); load(); }).catch((e) => { setMsg(`Error: ${e.message}`); setBusy(''); });
  };

  const vapiCall = async (action: string, body: any = {}) => {
    const r = await fetch('/api/vapi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) });
    return r.json();
  };

  const pollVapiStatus = useCallback((callId: string) => {
    if (vapiPollRef.current) clearInterval(vapiPollRef.current);
    vapiPollRef.current = setInterval(async () => {
      try {
        const r = await vapiCall('get_call', { callId });
        if (r.error) return;
        setVapiStatus(r.status || '');
        if (r.status === 'ringing') setLineStates((prev) => { const n = [...prev]; n[0] = 'Ringing'; return n; });
        if (r.status === 'in-progress') setLineStates((prev) => { const n = [...prev]; n[0] = 'Connected'; return n; });
        if (r.status === 'ended' || r.status === 'failed') {
          clearInterval(vapiPollRef.current);
          vapiPollRef.current = null;
          setLineStates((prev) => prev.map(() => 'Idle'));
          if (r.transcript) setVapiTranscript(r.transcript);
          if (r.summary) setVapiSummary(r.summary);
          if (r.cost != null) setVapiCost(r.cost);
          if (r.duration != null) setCallTimer(Math.round(r.duration));
          const reason = r.endedReason || '';
          if (!callOutcome) {
            if (reason === 'customer-did-not-answer') setCallOutcome('no_answer');
            else if (reason === 'voicemail') setCallOutcome('voicemail');
            else if (reason === 'customer-busy') setCallOutcome('busy');
          }
        }
      } catch { /* ignore poll errors */ }
    }, 2000);
  }, [callOutcome]);

  useEffect(() => { return () => { if (vapiPollRef.current) clearInterval(vapiPollRef.current); }; }, []);

  const makeVapiCall = useCallback(async (lead: any, lineIdx: number) => {
    const phone = lead.contact_phone || lead.phone;
    if (!phone) { setMsg('No phone number for this lead.'); return; }
    setLineStates((prev) => { const n = [...prev]; n[lineIdx] = 'Dialing'; return n; });
    setActiveLead(lead);
    setCallTimer(0);
    setVapiCallId(null);
    setVapiStatus('');
    setVapiTranscript('');
    setVapiSummary('');
    setVapiCost(null);
    setTab('calling');
    try {
      const r = await vapiCall('make_call', { phone, name: lead.contact_name || lead.name || '', business: lead.business || '' });
      if (r.error) {
        setLineStates((prev) => { const n = [...prev]; n[lineIdx] = 'Idle'; return n; });
        setMsg(`VAPI error: ${r.error}`);
        setActiveLead(null);
        return;
      }
      setVapiCallId(r.callId);
      setVapiStatus(r.status || 'queued');
      setLineStates((prev) => { const n = [...prev]; n[lineIdx] = 'Ringing'; return n; });
      timerRef.current = setInterval(() => setCallTimer((t) => t + 1), 1000);
      pollVapiStatus(r.callId);
    } catch (e: any) {
      setLineStates((prev) => { const n = [...prev]; n[lineIdx] = 'Idle'; return n; });
      setMsg(`Call failed: ${e.message}`);
      setActiveLead(null);
    }
  }, [pollVapiStatus]);

  const startSession = () => {
    run('Starting session…', async () => {
      const deals = data?.deals || [];
      if (!deals.length) return 'No callable leads found.';
      const q = deals.slice(0, 100);
      setQueue(q);
      setQueueIdx(0);
      setLineStates(Array(mode === 'parallel' ? lines : 1).fill('Idle'));
      const r = await call('start_session', { name: `Session ${new Date().toLocaleString()}`, mode, lines: mode === 'parallel' ? lines : 1 });
      setSession(r.session);
      return `Session started: ${q.length} leads in queue.`;
    });
  };

  const dialNext = () => {
    if (queueIdx >= queue.length) { setMsg('Queue complete — all leads dialed.'); return; }
    const lead = queue[queueIdx];
    setQueueIdx((i) => i + 1);
    makeVapiCall(lead, 0);
  };

  const endCall = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (vapiPollRef.current) { clearInterval(vapiPollRef.current); vapiPollRef.current = null; }
    if (vapiCallId) vapiCall('end_call', { callId: vapiCallId }).catch(() => {});
    setLineStates((prev) => prev.map(() => 'Idle'));
    if (activeLead && callOutcome) {
      call('log_call', {
        phone: activeLead.contact_phone || activeLead.phone,
        name: activeLead.contact_name || activeLead.name || activeLead.business,
        dealId: activeLead.id, outcome: callOutcome, duration: callTimer,
        notes: callNotes, qualification: Object.keys(qualification).length ? qualification : null,
        callbackAt: callOutcome === 'callback' && callbackDate ? callbackDate : null,
        sessionId: session?.id,
      }).then(() => load());
      if (callOutcome === 'dnc') call('add_dnc', { phone: activeLead.contact_phone || activeLead.phone });
    }
    setActiveLead(null);
    setCallNotes('');
    setCallOutcome('');
    setCallbackDate('');
    setQualification({});
    setCallTimer(0);
    setVapiCallId(null);
    setVapiStatus('');
    setVapiTranscript('');
    setVapiSummary('');
    setVapiCost(null);
  };

  const stopSession = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (vapiPollRef.current) { clearInterval(vapiPollRef.current); vapiPollRef.current = null; }
    if (vapiCallId) vapiCall('end_call', { callId: vapiCallId }).catch(() => {});
    setVapiCallId(null); setVapiStatus(''); setVapiTranscript(''); setVapiSummary(''); setVapiCost(null);
    if (session) call('update_session', { sessionId: session.id, status: 'stopped', callsMade: queueIdx, callsConnected: 0 });
    setSession(null);
    setActiveLead(null);
    setQueue([]);
    setQueueIdx(0);
    setLineStates(['Idle']);
    setMsg('Session stopped.');
  };

  // Filtered callable leads
  const callable = useMemo(() => {
    if (!data) return [];
    const all = [...(data.deals || []).map((d: any) => ({ ...d, type: 'deal', name: d.contact_name, phone: d.contact_phone, email: d.contact_email })),
      ...(data.leads || []).map((l: any) => ({ ...l, type: 'lead' }))];
    return all.filter((x: any) => {
      if (filters.source && x.source !== filters.source) return false;
      if (filters.state && x.state !== filters.state) return false;
      if (filters.industry && x.industry !== filters.industry) return false;
      if (filters.owner && x.owner_id !== filters.owner) return false;
      return true;
    });
  }, [data, filters]);

  // History
  const history = useMemo(() => {
    if (!data) return [];
    return (data.calls || []).filter((c: any) => {
      if (histQ && !String(c.name + c.phone + c.notes).toLowerCase().includes(histQ.toLowerCase())) return false;
      if (histOutcome && c.outcome !== histOutcome) return false;
      return true;
    });
  }, [data, histQ, histOutcome]);

  const { items: histPage, bar: histBar } = pager(pg, history);

  // CSV import
  const handleCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const text = ev.target?.result as string;
      const lines = text.split('\n').filter(Boolean);
      if (lines.length < 2) { setMsg('CSV must have a header row and at least one data row.'); return; }
      const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
      const rows = lines.slice(1).map((line) => {
        const vals = line.split(',').map((v) => v.trim().replace(/^"|"$/g, ''));
        const obj: any = {};
        headers.forEach((h, i) => { obj[h] = vals[i] || ''; });
        return obj;
      });
      const r = await call('import_csv', { rows });
      setImportData(r);
    };
    reader.readAsText(file);
  };

  const saveImport = () => {
    if (!importData) return;
    const valid = importData.rows.filter((r: any) => r.status === 'new' || r.status === 'existing');
    run('Saving list…', async () => {
      const r = await call('create_list', {
        name: listName || `Import ${new Date().toLocaleDateString()}`,
        items: valid.map((r: any) => ({ phone: r.phone, name: r.name, business: r.business })),
      });
      setImportData(null);
      setListName('');
      return `List created with ${valid.length} leads.`;
    });
  };

  // Stats
  const stats = data?.stats || {};
  const sources = useMemo(() => [...new Set([...(data?.deals || []).map((d: any) => d.source), ...(data?.leads || []).map((l: any) => l.source)].filter(Boolean))], [data]);
  const states = useMemo(() => [...new Set([...(data?.deals || []).map((d: any) => d.state), ...(data?.leads || []).map((l: any) => l.state)].filter(Boolean))].sort(), [data]);
  const industries = useMemo(() => [...new Set([...(data?.deals || []).map((d: any) => d.industry), ...(data?.leads || []).map((l: any) => l.industry)].filter(Boolean))].sort(), [data]);

  const Spin = () => <span className="spinner" style={{ width: 14, height: 14, marginRight: 6 }} />;

  return (
    <main className="view" style={{ maxWidth: 'none' }}>
      <PageHead crumb="Dialer" title="Dialer" sub="Outbound calling system · Simulated calls" actions={
        <div className="row" style={{ gap: 6 }}>
          {session ? <>
            {session.status === 'active' ? <button className="btn sm" onClick={() => { call('update_session', { sessionId: session.id, status: 'paused' }); setSession({ ...session, status: 'paused' }); }}>⏸ Pause</button> : null}
            {session.status === 'paused' ? <button className="btn sm pri" onClick={() => { call('update_session', { sessionId: session.id, status: 'active' }); setSession({ ...session, status: 'active' }); }}>▶ Resume</button> : null}
            <button className="btn sm" style={{ background: 'var(--bad)', color: '#fff' }} onClick={stopSession}>■ Stop</button>
          </> : <button className="btn sm pri" onClick={() => setTab('dashboard')}>+ New Session</button>}
        </div>
      } />

      {msg || busy ? <div className="alert acc" role="status" style={{ marginBottom: 10 }}><span>{busy ? <><Spin />{busy}</> : msg}</span></div> : null}
      {err ? <div className="alert warn" role="alert" style={{ marginBottom: 10 }}><span>{err}</span></div> : null}

      {/* Tab nav */}
      <div className="row" style={{ gap: 4, marginBottom: 14, flexWrap: 'wrap' }}>
        {TABS.map((t) => <button key={t} className={'btn sm' + (tab === t ? ' pri' : '')} onClick={() => setTab(t)} style={{ textTransform: 'capitalize' }}>{t}</button>)}
      </div>

      {data && tab === 'dashboard' && <Dashboard data={data} stats={stats} session={session} mode={mode} setMode={setMode} lines={lines} setLines={setLines} queue={queue} queueIdx={queueIdx} lineStates={lineStates} startSession={startSession} dialNext={dialNext} callable={callable} />}
      {data && tab === 'calling' && <CallingScreen lead={activeLead} callTimer={callTimer} callNotes={callNotes} setCallNotes={setCallNotes} callOutcome={callOutcome} setCallOutcome={setCallOutcome} callbackDate={callbackDate} setCallbackDate={setCallbackDate} qualification={qualification} setQualification={setQualification} endCall={endCall} lineStates={lineStates} queue={queue} queueIdx={queueIdx} dialNext={dialNext} data={data} vapiCallId={vapiCallId} vapiStatus={vapiStatus} vapiTranscript={vapiTranscript} vapiSummary={vapiSummary} vapiCost={vapiCost} />}
      {data && tab === 'lists' && <Lists data={data} callable={callable} filters={filters} setFilters={setFilters} sources={sources} states={states} industries={industries} listName={listName} setListName={setListName} run={run} call={call} load={load} importData={importData} handleCSV={handleCSV} saveImport={saveImport} />}
      {data && tab === 'history' && <History history={histPage} histQ={histQ} setHistQ={setHistQ} histOutcome={histOutcome} setHistOutcome={setHistOutcome} bar={histBar} total={history.length} />}
      {data && tab === 'numbers' && <Numbers data={data} />}
      {data && tab === 'settings' && <Settings data={data} />}
      {data && tab === 'reports' && <Reports data={data} />}
    </main>
  );
}

function StatCard({ label, value, color }: { label: string; value: any; color?: string }) {
  return <div className="card" style={{ padding: '10px 14px', margin: 0 }}><div className="mute" style={{ fontSize: 12 }}>{label}</div><b style={{ fontSize: 24, color: color || undefined }}>{value ?? 0}</b></div>;
}

function Dashboard({ data, stats, session, mode, setMode, lines, setLines, queue, queueIdx, lineStates, startSession, dialNext, callable }: any) {
  return <>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10, marginBottom: 14 }}>
      <StatCard label="Total Leads" value={(data.deals?.length || 0) + (data.leads?.length || 0)} />
      <StatCard label="Callable" value={callable.length} />
      <StatCard label="Calls Made" value={stats.totalCalls} />
      <StatCard label="Connected" value={stats.connected} color="var(--good)" />
      <StatCard label="Connection Rate" value={stats.connectionRate + '%'} />
      <StatCard label="Do Not Call" value={stats.dncCount} color="var(--bad)" />
    </div>

    {!session && <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
      <h3 style={{ marginTop: 0 }}>Start a Calling Session</h3>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Mode</label>
          <select className="srch" value={mode} onChange={(e) => setMode(e.target.value as any)} style={{ minWidth: 150 }}>
            <option value="power">Power Dialing (1 line)</option>
            <option value="parallel">Parallel Dialing</option>
          </select>
        </div>
        {mode === 'parallel' && <div>
          <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Lines</label>
          <select className="srch" value={lines} onChange={(e) => setLines(+e.target.value)} style={{ minWidth: 80 }}>
            {[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} lines</option>)}
          </select>
        </div>}
      </div>
      <button className="btn pri" onClick={startSession} disabled={!callable.length}>▶ Start Session ({callable.length} leads)</button>
    </div>}

    {session && <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
      <h3 style={{ marginTop: 0 }}>Active Session <span className="badge b-good">{session.status}</span></h3>
      <div className="row" style={{ gap: 20, marginBottom: 12 }}>
        <div><span className="mute">Mode:</span> {session.mode === 'parallel' ? `Parallel (${session.lines} lines)` : 'Power (1 line)'}</div>
        <div><span className="mute">Progress:</span> {queueIdx} / {queue.length}</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${lineStates.length},1fr)`, gap: 8, marginBottom: 12 }}>
        {lineStates.map((st: string, i: number) => (
          <div key={i} className="card" style={{ padding: '8px 12px', margin: 0, textAlign: 'center', border: st === 'Connected' ? '2px solid var(--good)' : st === 'Ringing' || st === 'Dialing' ? '2px solid var(--acc)' : undefined }}>
            <div className="mute" style={{ fontSize: 11 }}>Line {i + 1}</div>
            <b style={{ color: st === 'Connected' ? 'var(--good)' : st === 'Ringing' || st === 'Dialing' ? 'var(--acc)' : st === 'Busy' || st === 'No Answer' ? 'var(--bad)' : undefined }}>{st}</b>
          </div>
        ))}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn sm pri" onClick={dialNext} disabled={lineStates.some((s: string) => s !== 'Idle')}>Dial Next</button>
        {queueIdx < queue.length && <span className="mute">Next: {queue[queueIdx]?.business || queue[queueIdx]?.contact_name || 'Unknown'} — {fmt(queue[queueIdx]?.contact_phone || queue[queueIdx]?.phone)}</span>}
      </div>
    </div>}

    {queue.length > 0 && <div className="card" style={{ padding: 16, margin: 0 }}>
      <h3 style={{ marginTop: 0 }}>Queue ({queue.length - queueIdx} remaining)</h3>
      <div style={{ maxHeight: 300, overflow: 'auto' }}>
        <table className="tbl">
          <thead><tr><th>#</th><th>Business</th><th>Contact</th><th>Phone</th><th>Status</th></tr></thead>
          <tbody>
            {queue.slice(Math.max(0, queueIdx - 2), queueIdx + 10).map((lead: any, i: number) => {
              const idx = Math.max(0, queueIdx - 2) + i;
              return <tr key={idx} style={{ opacity: idx < queueIdx ? 0.5 : 1, background: idx === queueIdx ? 'var(--hover)' : undefined }}>
                <td>{idx + 1}</td>
                <td>{lead.business}</td>
                <td>{lead.contact_name || lead.name}</td>
                <td>{fmt(lead.contact_phone || lead.phone)}</td>
                <td>{idx < queueIdx ? <span className="badge">Done</span> : idx === queueIdx ? <span className="badge b-acc">Next</span> : <span className="badge">Pending</span>}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </div>}
  </>;
}

function CallingScreen({ lead, callTimer, callNotes, setCallNotes, callOutcome, setCallOutcome, callbackDate, setCallbackDate, qualification, setQualification, endCall, lineStates, queue, queueIdx, dialNext, data, vapiCallId, vapiStatus, vapiTranscript, vapiSummary, vapiCost }: any) {
  const prevCalls = useMemo(() => lead ? (data.calls || []).filter((c: any) => c.phone === (lead.contact_phone || lead.phone)).slice(0, 10) : [], [lead, data]);
  const qf = (key: string, label: string) => (
    <label key={key} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0' }}>
      <input type="checkbox" checked={!!qualification[key]} onChange={(e) => setQualification({ ...qualification, [key]: e.target.checked })} />
      {label}
    </label>
  );

  if (!lead) return <div className="card" style={{ padding: 20 }}>
    <h3 style={{ marginTop: 0 }}>No Active Call</h3>
    <p className="mute">Start a session and dial a lead from the Dashboard tab, or click Dial Next.</p>
    {lineStates[0] !== 'Idle' && <div style={{ padding: 12, background: 'var(--hover)', borderRadius: 8, marginTop: 12 }}>
      <b>Line Status:</b> {lineStates.map((s: string, i: number) => <span key={i} className="badge" style={{ marginLeft: 6 }}>{s}</span>)}
    </div>}
    <button className="btn sm pri" style={{ marginTop: 12 }} onClick={dialNext} disabled={!queue.length || queueIdx >= queue.length || lineStates.some((s: string) => s !== 'Idle')}>Dial Next</button>
  </div>;

  return <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 14 }}>
    <div>
      <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h2 style={{ margin: 0 }}>{lead.business || 'Unknown Business'}</h2>
            <div style={{ marginTop: 4 }}><b>{lead.contact_name || lead.name}</b> — {fmt(lead.contact_phone || lead.phone)}</div>
            {lead.contact_email || lead.email ? <div className="mute">{lead.contact_email || lead.email}</div> : null}
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              {lead.state && <span className="badge">{lead.state}</span>}
              {lead.industry && <span className="badge">{lead.industry}</span>}
              {lead.source && <span className="badge">{lead.source}</span>}
              {lead.stage && <span className="badge b-acc">{lead.stage}</span>}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 28, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{Math.floor(callTimer / 60)}:{String(callTimer % 60).padStart(2, '0')}</div>
            <span className="badge b-good" style={{ fontSize: 13 }}>{vapiStatus === 'in-progress' ? 'Connected (VAPI)' : vapiStatus === 'ringing' ? 'Ringing…' : vapiStatus === 'queued' ? 'Queued…' : vapiStatus === 'ended' || vapiStatus === 'failed' ? `Ended` : vapiCallId ? `VAPI: ${vapiStatus}` : 'Connected'}</span>
            {vapiCallId && <div className="mute" style={{ fontSize: 11, marginTop: 2 }}>ID: {vapiCallId.slice(0, 8)}…</div>}
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
        <h3 style={{ marginTop: 0 }}>Suggested Script</h3>
        <div style={{ background: 'var(--hover)', padding: 12, borderRadius: 8, fontSize: 14, lineHeight: 1.6 }}>
          <p style={{ margin: '0 0 8px' }}><b>Intro:</b> &ldquo;Hi {lead.contact_name || lead.name || 'there'}, this is [Your Name] from Allstate Fund Pros. How are you doing today?&rdquo;</p>
          <p style={{ margin: '0 0 8px' }}><b>Purpose:</b> &ldquo;I&apos;m reaching out because we help businesses like {lead.business || 'yours'} get quick access to working capital. Do you have a minute?&rdquo;</p>
          <p style={{ margin: '0 0 8px' }}><b>Qualify:</b> &ldquo;How much funding are you looking for? How long have you been in business? What&apos;s your monthly revenue?&rdquo;</p>
          <p style={{ margin: 0 }}><b>Close:</b> &ldquo;Based on what you&apos;ve told me, I think we can get you some great options. Can I send you a quick application?&rdquo;</p>
        </div>
      </div>

      <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
        <h3 style={{ marginTop: 0 }}>Call Outcome</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(160px,1fr))', gap: 6, marginBottom: 12 }}>
          {OUTCOMES.map((o) => (
            <button key={o.value} className={'btn sm' + (callOutcome === o.value ? ' pri' : '')} onClick={() => setCallOutcome(o.value)}
              style={callOutcome === o.value && o.color ? { background: o.color, borderColor: o.color } : {}}>{o.label}</button>
          ))}
        </div>
        {callOutcome === 'callback' && <div style={{ marginBottom: 12 }}>
          <label className="mute" style={{ fontSize: 12 }}>Callback date/time</label>
          <input type="datetime-local" className="srch" value={callbackDate} onChange={(e) => setCallbackDate(e.target.value)} style={{ maxWidth: 250 }} />
        </div>}
        <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Notes</label>
        <textarea className="srch" rows={3} value={callNotes} onChange={(e) => setCallNotes(e.target.value)} placeholder="Call notes…" style={{ width: '100%', resize: 'vertical' }} />
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          <button className="btn pri" onClick={endCall} disabled={!callOutcome}>Save & End Call</button>
          <button className="btn sm" onClick={endCall}>End Without Saving</button>
        </div>
      </div>

      {prevCalls.length > 0 && <div className="card" style={{ padding: 16, margin: 0 }}>
        <h3 style={{ marginTop: 0 }}>Previous Calls ({prevCalls.length})</h3>
        <table className="tbl">
          <thead><tr><th>Date</th><th>Outcome</th><th>Duration</th><th>Notes</th></tr></thead>
          <tbody>
            {prevCalls.map((c: any) => <tr key={c.id}>
              <td>{new Date(c.calledAt).toLocaleDateString()}</td>
              <td><span className="badge">{c.outcome}</span></td>
              <td>{dur(c.duration || 0)}</td>
              <td>{c.notes}</td>
            </tr>)}
          </tbody>
        </table>
      </div>}
    </div>

    <div>
      <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
        <h3 style={{ marginTop: 0 }}>Qualification Checklist</h3>
        {qf('amount', 'Requested amount discussed')}
        {qf('revenue', 'Monthly revenue confirmed')}
        {qf('tib', 'Time in business (6+ months)')}
        {qf('credit', 'Credit score discussed')}
        {qf('positions', 'Existing MCA positions')}
        {qf('urgency', 'Funding urgency')}
        {qf('statements', 'Bank statements available')}
        <div style={{ marginTop: 8, padding: '6px 10px', background: 'var(--hover)', borderRadius: 6 }}>
          <span className="mute">Score:</span> <b>{Object.values(qualification).filter(Boolean).length} / 7</b>
        </div>
      </div>

      {lead.amount && <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
        <h3 style={{ marginTop: 0 }}>Deal Info</h3>
        <div><span className="mute">Amount:</span> ${Number(lead.amount).toLocaleString()}</div>
        {lead.code && <div><span className="mute">Code:</span> <Link href={`/deals/${lead.code}`}>{lead.code}</Link></div>}
      </div>}

      {vapiCallId && <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
        <h3 style={{ marginTop: 0 }}>VAPI Call Info</h3>
        <div style={{ marginBottom: 6 }}><span className="mute">Status:</span> <span className="badge">{vapiStatus}</span></div>
        {vapiCost != null && <div style={{ marginBottom: 6 }}><span className="mute">Cost:</span> ${vapiCost.toFixed(4)}</div>}
        {vapiSummary && <div style={{ marginBottom: 6 }}><span className="mute">Summary:</span> <div style={{ padding: 8, background: 'var(--hover)', borderRadius: 6, marginTop: 4, fontSize: 13, lineHeight: 1.5 }}>{vapiSummary}</div></div>}
        {vapiTranscript && <div><span className="mute">Transcript:</span> <div style={{ padding: 8, background: 'var(--hover)', borderRadius: 6, marginTop: 4, fontSize: 12, lineHeight: 1.5, maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{typeof vapiTranscript === 'string' ? vapiTranscript : JSON.stringify(vapiTranscript, null, 2)}</div></div>}
      </div>}
    </div>
  </div>;
}

function Lists({ data, callable, filters, setFilters, sources, states, industries, listName, setListName, run, call, load, importData, handleCSV, saveImport }: any) {
  return <>
    <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
      <h3 style={{ marginTop: 0 }}>Create a Calling List</h3>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <input className="srch" placeholder="List name" value={listName} onChange={(e) => setListName(e.target.value)} style={{ minWidth: 200 }} />
        <select className="srch" value={filters.source} onChange={(e) => setFilters({ ...filters, source: e.target.value })}>
          <option value="">All sources</option>
          {sources.map((s: string) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="srch" value={filters.state} onChange={(e) => setFilters({ ...filters, state: e.target.value })}>
          <option value="">All states</option>
          {states.map((s: string) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="srch" value={filters.industry} onChange={(e) => setFilters({ ...filters, industry: e.target.value })}>
          <option value="">All industries</option>
          {industries.map((s: string) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="srch" value={filters.owner} onChange={(e) => setFilters({ ...filters, owner: e.target.value })}>
          <option value="">All reps</option>
          {(data.members || []).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <span className="mute">{callable.length} callable leads</span>
        <button className="btn sm pri" disabled={!callable.length || !listName} onClick={() => {
          run('Creating list…', async () => {
            const r = await call('create_list', {
              name: listName, filters,
              items: callable.slice(0, 500).map((x: any) => ({ dealId: x.type === 'deal' ? x.id : null, leadId: x.type === 'lead' ? x.id : null, phone: x.phone || x.contact_phone, name: x.name || x.contact_name || '', business: x.business || '' })),
            });
            setListName('');
            return `List "${listName}" created with ${callable.length > 500 ? 500 : callable.length} leads.`;
          });
        }}>Create List</button>
      </div>
    </div>

    <div className="card" style={{ padding: 16, margin: '0 0 14px' }}>
      <h3 style={{ marginTop: 0 }}>Import CSV</h3>
      <input type="file" accept=".csv" onChange={handleCSV} style={{ marginBottom: 12 }} />
      {importData && <div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, marginBottom: 12 }}>
          <StatCard label="Valid" value={importData.valid} color="var(--good)" />
          <StatCard label="Existing in CRM" value={importData.existing} />
          <StatCard label="Invalid Phone" value={importData.invalid} color="var(--bad)" />
          <StatCard label="Do Not Call" value={importData.dnc} color="var(--bad)" />
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input className="srch" placeholder="List name for import" value={listName} onChange={(e) => setListName(e.target.value)} style={{ minWidth: 200 }} />
          <button className="btn sm pri" onClick={saveImport} disabled={!importData.valid && !importData.existing}>Save as List ({importData.valid + importData.existing} leads)</button>
        </div>
      </div>}
    </div>

    <div className="card" style={{ padding: 16, margin: 0 }}>
      <h3 style={{ marginTop: 0 }}>Saved Lists ({(data.lists || []).length})</h3>
      {(data.lists || []).length === 0 ? <p className="mute">No saved lists yet.</p> :
        <table className="tbl">
          <thead><tr><th>Name</th><th>Description</th><th>Created</th><th>Status</th></tr></thead>
          <tbody>
            {(data.lists || []).map((l: any) => <tr key={l.id}>
              <td><b>{l.name}</b></td>
              <td>{l.description}</td>
              <td>{new Date(l.created_at).toLocaleDateString()}</td>
              <td><span className="badge">{l.status}</span></td>
            </tr>)}
          </tbody>
        </table>}
    </div>
  </>;
}

function History({ history, histQ, setHistQ, histOutcome, setHistOutcome, bar, total }: any) {
  const global = isGlobal(useSession());
  return <div className="card" style={{ padding: 16, margin: 0 }}>
    <h3 style={{ marginTop: 0 }}>Call History ({total})</h3>
    <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
      <input className="srch" placeholder="Search calls…" value={histQ} onChange={(e) => setHistQ(e.target.value)} style={{ minWidth: 200 }} />
      <select className="srch" value={histOutcome} onChange={(e) => setHistOutcome(e.target.value)}>
        <option value="">All outcomes</option>
        {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {global ? <button className="btn sm" onClick={() => {
        const csv = ['Date,Name,Phone,Outcome,Duration,Notes', ...history.map((c: any) => `${new Date(c.calledAt).toLocaleString()},${c.name},${c.phone},${c.outcome},${c.duration || 0},${(c.notes || '').replace(/,/g, ';')}`)].join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'call-history.csv'; a.click();
      }}>Export CSV</button> : null}
    </div>
    <table className="tbl">
      <thead><tr><th>Date</th><th>Name</th><th>Phone</th><th>Outcome</th><th>Duration</th><th>Notes</th></tr></thead>
      <tbody>
        {history.length === 0 ? <tr><td colSpan={6} className="mute" style={{ textAlign: 'center' }}>No calls yet</td></tr> :
          history.map((c: any) => <tr key={c.id}>
            <td>{new Date(c.calledAt).toLocaleString()}</td>
            <td>{c.name}</td>
            <td>{fmt(c.phone)}</td>
            <td><span className="badge">{c.outcome}</span></td>
            <td>{dur(c.duration || 0)}</td>
            <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.notes}</td>
          </tr>)}
      </tbody>
    </table>
    {bar}
  </div>;
}

function Numbers({ data }: any) {
  const nums = data?.numbers || [];
  return <div className="card" style={{ padding: 16, margin: 0 }}>
    <h3 style={{ marginTop: 0 }}>Phone Numbers</h3>
    {!nums.length ? <p className="mute">No phone numbers configured. Add numbers in Settings &gt; Phone Numbers to manage your outbound caller IDs.</p> :
      <table className="tbl">
        <thead><tr><th>Number</th><th>Label</th><th>Default</th><th>Status</th></tr></thead>
        <tbody>
          {nums.map((n: any) => <tr key={n.id}>
            <td>{fmt(n.num)}</td>
            <td>{n.label}</td>
            <td>{n.def ? <span className="badge b-good">Default</span> : ''}</td>
            <td><span className="badge b-good">Active</span></td>
          </tr>)}
        </tbody>
      </table>}
  </div>;
}

function Settings({ data }: any) {
  const ds = data?.dialSet || {};
  return <div className="card" style={{ padding: 16, margin: 0 }}>
    <h3 style={{ marginTop: 0 }}>Dialer Settings</h3>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, maxWidth: 600 }}>
      <div>
        <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Calling hours start</label>
        <input className="srch" type="time" defaultValue={ds.startTime || '09:00'} style={{ width: '100%' }} />
      </div>
      <div>
        <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Calling hours end</label>
        <input className="srch" type="time" defaultValue={ds.endTime || '17:00'} style={{ width: '100%' }} />
      </div>
      <div>
        <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Daily attempt limit</label>
        <input className="srch" type="number" defaultValue={ds.dailyLimit || 3} min={1} max={10} style={{ width: '100%' }} />
      </div>
      <div>
        <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Total attempt limit</label>
        <input className="srch" type="number" defaultValue={ds.totalLimit || 10} min={1} max={50} style={{ width: '100%' }} />
      </div>
      <div>
        <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Min time between attempts</label>
        <input className="srch" type="number" defaultValue={ds.minGap || 60} min={5} style={{ width: '100%' }} placeholder="minutes" />
      </div>
      <div>
        <label className="mute" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>Max parallel lines</label>
        <input className="srch" type="number" defaultValue={ds.maxLines || 5} min={1} max={10} style={{ width: '100%' }} />
      </div>
    </div>
    <div style={{ marginTop: 14 }}>
      <h4>Do Not Call ({(data.dnc || []).length})</h4>
      {(data.dnc || []).length === 0 ? <p className="mute">No numbers on the DNC list.</p> :
        <div style={{ maxHeight: 200, overflow: 'auto', fontSize: 13 }}>
          {(data.dnc || []).map((ph: string) => <div key={ph} style={{ padding: '2px 0' }}>{fmt(ph)}</div>)}
        </div>}
    </div>
    <p className="mute" style={{ marginTop: 12, fontSize: 12 }}>Settings are saved to the workspace. Changes take effect on the next session.</p>
  </div>;
}

function Reports({ data }: any) {
  const calls = data?.calls || [];
  const members = data?.members || [];
  const byRep = new Map<string, any[]>();
  calls.forEach((c: any) => {
    const key = c.dealId ? 'rep' : 'unknown';
    byRep.set(key, [...(byRep.get(key) || []), c]);
  });

  const outcomeCounts = new Map<string, number>();
  calls.forEach((c: any) => outcomeCounts.set(c.outcome, (outcomeCounts.get(c.outcome) || 0) + 1));
  const sorted = [...outcomeCounts.entries()].sort((a, b) => b[1] - a[1]);

  const totalConnected = calls.filter((c: any) => !['no_answer', 'voicemail', 'busy'].includes(c.outcome)).length;
  const qualified = calls.filter((c: any) => c.outcome === 'qualified').length;
  const appRequested = calls.filter((c: any) => c.outcome === 'app_requested').length;
  const callbacks = calls.filter((c: any) => c.outcome === 'callback').length;

  return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
    <div className="card" style={{ padding: 16, margin: 0 }}>
      <h3 style={{ marginTop: 0 }}>Call Outcomes</h3>
      <table className="tbl">
        <thead><tr><th>Outcome</th><th>Count</th><th>%</th></tr></thead>
        <tbody>
          {sorted.map(([outcome, count]) => <tr key={outcome}>
            <td style={{ textTransform: 'capitalize' }}>{outcome.replace(/_/g, ' ')}</td>
            <td>{count}</td>
            <td>{calls.length ? Math.round(count / calls.length * 100) : 0}%</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className="card" style={{ padding: 16, margin: 0 }}>
      <h3 style={{ marginTop: 0 }}>Performance Summary</h3>
      <div style={{ display: 'grid', gap: 8 }}>
        <StatCard label="Total Calls" value={calls.length} />
        <StatCard label="Connected" value={totalConnected} color="var(--good)" />
        <StatCard label="Connection Rate" value={calls.length ? Math.round(totalConnected / calls.length * 100) + '%' : '0%'} />
        <StatCard label="Qualified Leads" value={qualified} color="var(--good)" />
        <StatCard label="Applications Requested" value={appRequested} color="var(--good)" />
        <StatCard label="Callbacks Scheduled" value={callbacks} />
      </div>
    </div>
    <div className="card" style={{ padding: 16, margin: 0, gridColumn: '1/-1' }}>
      <h3 style={{ marginTop: 0 }}>Sessions</h3>
      {!(data.sessions || []).length ? <p className="mute">No calling sessions yet.</p> :
        <table className="tbl">
          <thead><tr><th>Name</th><th>Started</th><th>Mode</th><th>Status</th><th>Calls</th><th>Connected</th></tr></thead>
          <tbody>
            {(data.sessions || []).map((s: any) => <tr key={s.id}>
              <td>{s.name}</td>
              <td>{new Date(s.started_at || s.created_at).toLocaleString()}</td>
              <td>{s.mode} ({s.lines} line{s.lines > 1 ? 's' : ''})</td>
              <td><span className={'badge' + (s.status === 'active' ? ' b-good' : s.status === 'stopped' ? ' b-bad' : '')}>{s.status}</span></td>
              <td>{s.calls_made || 0}</td>
              <td>{s.calls_connected || 0}</td>
            </tr>)}
          </tbody>
        </table>}
    </div>
  </div>;
}
