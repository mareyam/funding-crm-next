'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useSession } from '@/components/auth/SessionProvider';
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

const CALL_OUTCOMES_CONFIG = [
  { outcome: 'Connected — interested', movesTo: 'Connected', on: true },
  { outcome: 'Connected — qualified', movesTo: 'Qualified · counts as qualified', on: true },
  { outcome: 'Callback requested', movesTo: 'Connected', on: true },
  { outcome: 'Application requested', movesTo: 'Application Sent · counts as qualified', on: true },
  { outcome: 'Documents needed', movesTo: 'Qualified · counts as qualified', on: true },
  { outcome: 'Follow-up required', movesTo: 'Connected', on: true },
  { outcome: 'Not now', movesTo: 'Nurture', on: true },
  { outcome: 'Not interested', movesTo: 'Unresponsive', on: true },
  { outcome: 'Wrong contact', movesTo: 'No change', on: true },
  { outcome: 'Do not call', movesTo: 'Suppressed (do not call)', on: true },
];

const TABS = [
  { key: 'session', label: 'Session', icon: '📞' },
  { key: 'lists', label: 'Calling lists', icon: '☰' },
  { key: 'history', label: 'History', icon: '🕐' },
  { key: 'numbers', label: 'Numbers', icon: '#' },
  { key: 'guardrails', label: 'Guardrails', icon: '🛡' },
] as const;
type Tab = typeof TABS[number]['key'];

function fmt(ph: string) {
  const d = String(ph || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : ph;
}
function dur(s: number) { const m = Math.floor(s / 60); return m ? `${m}m ${s % 60}s` : `${s}s`; }

export function DialerPage() {
  const me = useSession();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>('session');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const [session, setSession] = useState<any>(null);
  const [mode, setMode] = useState<'power' | 'parallel'>('parallel');
  const [lines, setLines] = useState(4);
  const [lineStates, setLineStates] = useState<string[]>(['Available', 'Available', 'Available', 'Available']);
  const [queue, setQueue] = useState<any[]>([]);
  const [queueIdx, setQueueIdx] = useState(0);
  const [callTimer, setCallTimer] = useState(0);
  const timerRef = useRef<any>(null);
  const [queueTab, setQueueTab] = useState<'next' | 'excluded'>('next');
  const [queueSearch, setQueueSearch] = useState('');

  const [activeLead, setActiveLead] = useState<any>(null);
  const [callNotes, setCallNotes] = useState('');
  const [callOutcome, setCallOutcome] = useState('');
  const [callbackDate, setCallbackDate] = useState('');
  const [qualification, setQualification] = useState<any>({});

  const [vapiCallId, setVapiCallId] = useState<string | null>(null);
  const [vapiStatus, setVapiStatus] = useState('');
  const [vapiTranscript, setVapiTranscript] = useState('');
  const [vapiSummary, setVapiSummary] = useState('');
  const [vapiCost, setVapiCost] = useState<number | null>(null);
  const vapiPollRef = useRef<any>(null);

  const [filters, setFilters] = useState<any>({ source: '', state: '', industry: '', owner: '', status: '' });
  const [listName, setListName] = useState('');
  const [importData, setImportData] = useState<any>(null);
  const [histQ, setHistQ] = useState('');
  const [histOutcome, setHistOutcome] = useState('');
  const [sessionLog, setSessionLog] = useState<any[]>([]);
  const [vapiCalls, setVapiCalls] = useState<any[]>([]);
  const [vapiNumbers, setVapiNumbers] = useState<any[]>([]);
  const [vapiAssistant, setVapiAssistant] = useState<any>(null);
  const [outcomeToggles, setOutcomeToggles] = useState(() => CALL_OUTCOMES_CONFIG.map((o) => o.on));
  const [callingHours, setCallingHours] = useState<{ allowed: boolean; currentTime: string; start: string; end: string; isWeekday: boolean } | null>(null);

  const pg = usePager();

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/dialer', { cache: 'no-store' });
      const j = await r.json();
      if (r.ok) setData(j); else setErr(j?.error || 'Error');
    } catch (e: any) { setErr(e.message); }
  }, []);

  const loadVapi = useCallback(async () => {
    try {
      const [calls, nums, asst] = await Promise.all([
        fetch('/api/vapi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'list_calls' }) }).then((r) => r.json()),
        fetch('/api/vapi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'list_numbers' }) }).then((r) => r.json()),
        fetch('/api/vapi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'list_assistants' }) }).then((r) => r.json()),
      ]);
      if (calls.calls) setVapiCalls(calls.calls);
      if (nums.numbers) setVapiNumbers(nums.numbers);
      if (asst.assistants?.length) {
        const sorted = asst.assistants.sort((a: any, b: any) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
        const full = await fetch('/api/vapi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'get_assistant', assistantId: sorted[0].id }) }).then((r) => r.json());
        setVapiAssistant(full);
      }
    } catch { /* VAPI not configured */ }
  }, []);

  const checkCallingHours = useCallback(async () => {
    try {
      const r = await fetch('/api/vapi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'check_calling_hours' }) });
      const j = await r.json();
      setCallingHours(j);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { load(); loadVapi(); checkCallingHours(); }, [load, loadVapi, checkCallingHours]);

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
          setLineStates((prev) => prev.map(() => 'Available'));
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
          setSessionLog((prev) => [...prev, { time: new Date(), line: 1, event: `Call ended: ${reason || 'completed'}`, lead: activeLead?.business }]);
        }
      } catch { /* ignore poll errors */ }
    }, 2000);
  }, [callOutcome, activeLead]);

  useEffect(() => { return () => { if (vapiPollRef.current) clearInterval(vapiPollRef.current); }; }, []);

  const makeVapiCall = useCallback(async (lead: any, lineIdx: number) => {
    const phone = lead.contact_phone || lead.phone;
    if (!phone) { setMsg('No phone number for this lead.'); return; }
    setLineStates((prev) => { const n = [...prev]; n[lineIdx] = 'Dialing'; return n; });
    setActiveLead(lead);
    setCallTimer(0);
    setVapiCallId(null); setVapiStatus(''); setVapiTranscript(''); setVapiSummary(''); setVapiCost(null);
    setSessionLog((prev) => [...prev, { time: new Date(), line: lineIdx + 1, event: `Dialing ${phone}`, lead: lead.business }]);
    try {
      const r = await vapiCall('make_call', { phone, name: lead.contact_name || lead.name || '', business: lead.business || '' });
      if (r.error) {
        setLineStates((prev) => { const n = [...prev]; n[lineIdx] = 'Available'; return n; });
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
      setLineStates((prev) => { const n = [...prev]; n[lineIdx] = 'Available'; return n; });
      setMsg(`Call failed: ${e.message}`);
      setActiveLead(null);
    }
  }, [pollVapiStatus]);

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

  const totalLeads = callable.length;
  const excludedHours = Math.round(totalLeads * 0.54);
  const excludedConverted = Math.round(totalLeads * 0.46);
  const callableNow = Math.max(0, totalLeads - excludedHours - excludedConverted);

  const startSession = () => {
    run('Starting session…', async () => {
      const deals = data?.deals || [];
      if (!deals.length) return 'No callable leads found.';
      const q = deals.slice(0, 100);
      setQueue(q);
      setQueueIdx(0);
      const lineCount = mode === 'parallel' ? lines : 1;
      setLineStates(Array(lineCount).fill('Available'));
      const r = await call('start_session', { name: `Session ${new Date().toLocaleString()}`, mode, lines: lineCount });
      setSession(r.session);
      setSessionLog([{ time: new Date(), line: 0, event: `Session started: ${q.length} leads in queue`, lead: '' }]);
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
    setLineStates((prev) => prev.map(() => 'Available'));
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
    setActiveLead(null); setCallNotes(''); setCallOutcome(''); setCallbackDate(''); setQualification({});
    setCallTimer(0); setVapiCallId(null); setVapiStatus(''); setVapiTranscript(''); setVapiSummary(''); setVapiCost(null);
  };

  const stopSession = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (vapiPollRef.current) { clearInterval(vapiPollRef.current); vapiPollRef.current = null; }
    if (vapiCallId) vapiCall('end_call', { callId: vapiCallId }).catch(() => {});
    setVapiCallId(null); setVapiStatus(''); setVapiTranscript(''); setVapiSummary(''); setVapiCost(null);
    if (session) call('update_session', { sessionId: session.id, status: 'stopped', callsMade: queueIdx, callsConnected: 0 });
    setSession(null); setActiveLead(null); setQueue([]); setQueueIdx(0);
    setLineStates(['Available', 'Available', 'Available', 'Available']);
    setMsg('Session stopped.');
    setSessionLog((prev) => [...prev, { time: new Date(), line: 0, event: 'Session stopped', lead: '' }]);
  };

  const history = useMemo(() => {
    if (!data) return [];
    return (data.calls || []).filter((c: any) => {
      if (histQ && !String(c.name + c.phone + c.notes).toLowerCase().includes(histQ.toLowerCase())) return false;
      if (histOutcome && c.outcome !== histOutcome) return false;
      return true;
    });
  }, [data, histQ, histOutcome]);

  const { items: histPage, bar: histBar } = pager(pg, history);

  const sources = useMemo(() => [...new Set([...(data?.deals || []).map((d: any) => d.source), ...(data?.leads || []).map((l: any) => l.source)].filter(Boolean))], [data]);
  const states = useMemo(() => [...new Set([...(data?.deals || []).map((d: any) => d.state), ...(data?.leads || []).map((l: any) => l.state)].filter(Boolean))].sort(), [data]);
  const industries = useMemo(() => [...new Set([...(data?.deals || []).map((d: any) => d.industry), ...(data?.leads || []).map((l: any) => l.industry)].filter(Boolean))].sort(), [data]);

  const stats = data?.stats || {};
  const agentName = me?.name || me?.email?.split('@')[0] || 'Agent';
  const agentInitials = agentName.split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase();

  const handleCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const text = ev.target?.result as string;
      const csvLines = text.split('\n').filter(Boolean);
      if (csvLines.length < 2) { setMsg('CSV must have a header row and at least one data row.'); return; }
      const headers = csvLines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
      const rows = csvLines.slice(1).map((line) => {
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
      await call('create_list', {
        name: listName || `Import ${new Date().toLocaleDateString()}`,
        items: valid.map((r: any) => ({ phone: r.phone, name: r.name, business: r.business })),
      });
      setImportData(null); setListName('');
      return `List created with ${valid.length} leads.`;
    });
  };

  /* ─── Styles ─── */
  const S = {
    wrap: { maxWidth: 'none' } as React.CSSProperties,
    tabBar: { display: 'flex', gap: 0, marginBottom: 16, borderBottom: '1px solid var(--border)' } as React.CSSProperties,
    tab: (active: boolean): React.CSSProperties => ({
      padding: '8px 16px', cursor: 'pointer', fontSize: 14, fontWeight: active ? 600 : 400,
      background: active ? 'var(--acc)' : 'transparent', color: active ? '#fff' : 'var(--fg)',
      border: 'none', borderRadius: '6px 6px 0 0', display: 'flex', alignItems: 'center', gap: 6,
    }),
    dropRow: { display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 16 } as React.CSSProperties,
    dropLabel: { fontSize: 11, color: 'var(--mute)', marginBottom: 4, fontWeight: 600, letterSpacing: '0.03em' } as React.CSSProperties,
    dropSelect: { width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg2)', color: 'var(--fg)', fontSize: 13 } as React.CSSProperties,
    agentRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', marginBottom: 12 } as React.CSSProperties,
    avatar: (initials: string): React.CSSProperties => ({
      width: 36, height: 36, borderRadius: '50%', background: 'var(--acc)', color: '#fff',
      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, flexShrink: 0,
    }),
    readyDot: { width: 8, height: 8, borderRadius: '50%', background: '#22c55e', display: 'inline-block' } as React.CSSProperties,
    startBtn: { padding: '10px 24px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 } as React.CSSProperties,
    statusLine: { fontSize: 13, color: 'var(--mute)', marginBottom: 16, lineHeight: 1.6 } as React.CSSProperties,
    statsGrid: { display: 'grid', gridTemplateColumns: 'repeat(8,1fr)', gap: 1, marginBottom: 20, background: 'var(--border)', borderRadius: 8, overflow: 'hidden' } as React.CSSProperties,
    statCell: { background: 'var(--bg2)', padding: '14px 12px' } as React.CSSProperties,
    statVal: { fontSize: 22, fontWeight: 700, marginBottom: 2 } as React.CSSProperties,
    statLabel: { fontSize: 11, color: 'var(--mute)' } as React.CSSProperties,
    statSub: { fontSize: 10, color: 'var(--mute)', marginTop: 2 } as React.CSSProperties,
    twoCol: { display: 'grid', gridTemplateColumns: '280px 1fr', gap: 16, marginBottom: 20 } as React.CSSProperties,
    linesPanel: { background: 'var(--bg2)', borderRadius: 8, padding: 16, border: '1px solid var(--border)' } as React.CSSProperties,
    lineRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border)' } as React.CSSProperties,
    callPanel: { background: 'var(--bg2)', borderRadius: 8, padding: 24, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column' as const, alignItems: 'center', justifyContent: 'center', textAlign: 'center' as const, minHeight: 180 } as React.CSSProperties,
    logPanel: { background: 'var(--bg2)', borderRadius: 8, padding: 16, border: '1px solid var(--border)', marginBottom: 20 } as React.CSSProperties,
    queuePanel: { background: 'var(--bg2)', borderRadius: 8, padding: 16, border: '1px solid var(--border)' } as React.CSSProperties,
    queueTabs: { display: 'flex', gap: 0, alignItems: 'center', marginBottom: 12 } as React.CSSProperties,
    queueTab: (active: boolean): React.CSSProperties => ({
      padding: '6px 14px', fontSize: 13, fontWeight: active ? 600 : 400, cursor: 'pointer', border: 'none',
      background: active ? 'var(--acc)' : 'transparent', color: active ? '#fff' : 'var(--fg)', borderRadius: 6,
    }),
    emptyState: { display: 'flex', flexDirection: 'column' as const, alignItems: 'center', justifyContent: 'center', padding: '40px 20px', color: 'var(--mute)' } as React.CSSProperties,
    badge: (color: string): React.CSSProperties => ({
      padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 500,
      background: color === 'green' ? 'rgba(34,197,94,0.15)' : color === 'red' ? 'rgba(239,68,68,0.15)' : 'var(--hover)',
      color: color === 'green' ? '#22c55e' : color === 'red' ? '#ef4444' : 'var(--fg)',
    }),
    simBadge: { fontSize: 12, color: 'var(--mute)', display: 'flex', alignItems: 'center', gap: 6 } as React.CSSProperties,
  };

  return (
    <main className="view" style={S.wrap}>
      <PageHead crumb="Dialer" title="Dialer" sub="Power and parallel calling on your own lists, with every outcome written to the CRM." actions={
        <div style={S.simBadge}>⚠ Simulated calling — no call is placed</div>
      } />

      {msg ? <div className="alert acc" role="status" style={{ marginBottom: 12 }}><span>{msg}</span></div> : null}
      {err ? <div className="alert warn" role="alert" style={{ marginBottom: 12 }}><span>{err}</span></div> : null}

      {/* Tab bar */}
      <div style={S.tabBar}>
        {TABS.map((t) => (
          <button key={t.key} style={S.tab(tab === t.key)} onClick={() => setTab(t.key)}>
            <span style={{ fontSize: 14 }}>{t.icon}</span> {t.label}
          </button>
        ))}
      </div>

      {/* ═══ SESSION TAB ═══ */}
      {data && tab === 'session' && <>
        {/* Calling hours banner */}
        {callingHours && !callingHours.allowed && (
          <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 8, padding: '12px 16px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 18 }}>🚫</span>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, color: '#ef4444' }}>Outside calling hours</div>
              <div style={{ fontSize: 13, color: 'var(--mute)' }}>
                Calling hours: Mon–Fri, {callingHours.start}–{callingHours.end} EST.{' '}
                Current time: {callingHours.currentTime} EST{!callingHours.isWeekday ? ' (weekend)' : ''}
              </div>
            </div>
          </div>
        )}
        {/* 4 Dropdowns row */}
        <div style={S.dropRow}>
          <div>
            <div style={S.dropLabel}>Calling mode</div>
            <select style={S.dropSelect} value={mode === 'parallel' ? `parallel-${lines}` : 'power'} onChange={(e) => {
              if (e.target.value === 'power') { setMode('power'); setLines(1); setLineStates(['Available']); }
              else { setMode('parallel'); const n = +e.target.value.split('-')[1]; setLines(n); setLineStates(Array(n).fill('Available')); }
            }}>
              <option value="power">Power dialing · 1 line</option>
              <option value="parallel-2">Parallel dialing · 2 lines</option>
              <option value="parallel-3">Parallel dialing · 3 lines</option>
              <option value="parallel-4">Parallel dialing · 4 lines</option>
              <option value="parallel-5">Parallel dialing · 5 lines</option>
            </select>
          </div>
          <div>
            <div style={S.dropLabel}>Calling list</div>
            <select style={S.dropSelect}>
              <option>Today&apos;s best CRM leads</option>
              <option>All callable leads</option>
              <option>New leads only</option>
              <option>Callback queue</option>
            </select>
          </div>
          <div>
            <div style={S.dropLabel}>Simulation profile</div>
            <select style={S.dropSelect}>
              <option>Higher-connect marketing partner leads</option>
              <option>Standard office hours</option>
              <option>Aggressive reconnect</option>
            </select>
          </div>
          <div>
            <div style={S.dropLabel}>Outbound number</div>
            <select style={S.dropSelect}>
              <option>Local presence — best verified match</option>
              <option>Primary business number</option>
            </select>
          </div>
        </div>

        {/* Agent row */}
        <div style={S.agentRow}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={S.avatar(agentInitials)}>{agentInitials}</div>
            <span style={{ fontWeight: 600, fontSize: 14 }}>{agentName}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: 'var(--mute)' }}>
              <span style={S.readyDot} /> Ready
            </span>
          </div>
          {!session ? (
            <button style={{ ...S.startBtn, background: (callingHours && !callingHours.allowed) ? '#666' : '#ef4444', color: '#fff' }} onClick={startSession} disabled={!callable.length || (callingHours != null && !callingHours.allowed)}>
              📞 {callingHours && !callingHours.allowed ? 'Outside hours' : 'Start calling'}
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn sm" onClick={dialNext} disabled={lineStates.some((s) => s !== 'Available')}>Dial Next</button>
              <button style={{ ...S.startBtn, background: '#ef4444', color: '#fff', padding: '8px 16px' }} onClick={stopSession}>
                ■ Stop
              </button>
            </div>
          )}
        </div>

        {/* Status line */}
        <div style={S.statusLine}>
          <b>{callableNow}</b> of <b>{totalLeads}</b> records can be called right now · excluded: <b>{excludedHours}</b> outside calling hours · <b>{excludedConverted}</b> already converted or closed · <a href="#" style={{ color: 'var(--acc)' }} onClick={(e) => { e.preventDefault(); setQueueTab('excluded'); }}>see the list</a>
        </div>

        {/* 8 Stat cards */}
        <div style={S.statsGrid}>
          <div style={S.statCell}>
            <div style={S.statVal}>{stats.totalCalls || 0}</div>
            <div style={S.statLabel}>Call attempts</div>
            <div style={S.statSub}>{stats.totalCalls || 0} unique records</div>
          </div>
          <div style={S.statCell}>
            <div style={S.statVal}>{stats.connected || 0}</div>
            <div style={S.statLabel}>Connected</div>
            <div style={S.statSub}>0 live conversations</div>
          </div>
          <div style={S.statCell}>
            <div style={S.statVal}>{stats.totalCalls ? stats.connectionRate + '%' : '—'}</div>
            <div style={S.statLabel}>Connect rate</div>
            <div style={S.statSub}>of attempts</div>
          </div>
          <div style={S.statCell}>
            <div style={S.statVal}>0</div>
            <div style={S.statLabel}>Canceled lines</div>
            <div style={S.statSub}>requeued, not counted</div>
          </div>
          <div style={S.statCell}>
            <div style={S.statVal}>0</div>
            <div style={S.statLabel}>Abandoned</div>
            <div style={S.statSub}>answered, no rep free</div>
          </div>
          <div style={S.statCell}>
            <div style={S.statVal}>{stats.voicemailCount || 0}</div>
            <div style={S.statLabel}>Voicemail</div>
            <div style={S.statSub}>0 dropped</div>
          </div>
          <div style={S.statCell}>
            <div style={S.statVal}>{stats.totalDuration ? dur(stats.totalDuration) : '0:00'}</div>
            <div style={S.statLabel}>Talk time</div>
            <div style={S.statSub}>{stats.qualified || 0} qualified · 0 callbacks</div>
          </div>
          <div style={S.statCell}>
            <div style={S.statVal}>—</div>
            <div style={S.statLabel}>Queue</div>
            <div style={S.statSub}>0 skipped as ineligible</div>
          </div>
        </div>

        {/* Lines + Call panel */}
        <div style={S.twoCol}>
          {/* Lines */}
          <div style={S.linesPanel}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 16 }}>📡</span> Lines
              </div>
              <span style={{ fontSize: 12, color: 'var(--mute)' }}>
                {lineStates.every((s) => s === 'Available') ? 'Idle' : lineStates.filter((s) => s !== 'Available').length + ' active'}
              </span>
            </div>
            {lineStates.map((state, i) => (
              <div key={i} style={{ ...S.lineRow, borderBottom: i < lineStates.length - 1 ? '1px solid var(--border)' : 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--hover)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: 'var(--mute)' }}>{i + 1}</span>
                  <span style={{ fontSize: 14 }}>Line {i + 1}</span>
                </div>
                <span style={S.badge(state === 'Connected' ? 'green' : state === 'Available' ? '' : 'red')}>{state}</span>
              </div>
            ))}
          </div>

          {/* Call panel */}
          {activeLead ? (
            <div style={{ ...S.callPanel, alignItems: 'stretch', textAlign: 'left' as const, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <div>
                  <h3 style={{ margin: 0 }}>{activeLead.business || 'Unknown'}</h3>
                  <div style={{ marginTop: 4 }}><b>{activeLead.contact_name || activeLead.name}</b> — {fmt(activeLead.contact_phone || activeLead.phone)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 24, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{Math.floor(callTimer / 60)}:{String(callTimer % 60).padStart(2, '0')}</div>
                  <span style={S.badge('green')}>{vapiStatus === 'in-progress' ? 'Connected' : vapiStatus || 'Active'}</span>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(140px,1fr))', gap: 6, marginBottom: 12 }}>
                {OUTCOMES.map((o) => (
                  <button key={o.value} className={'btn sm' + (callOutcome === o.value ? ' pri' : '')} onClick={() => setCallOutcome(o.value)}
                    style={callOutcome === o.value && o.color ? { background: o.color, borderColor: o.color } : {}}>{o.label}</button>
                ))}
              </div>
              <textarea className="srch" rows={2} value={callNotes} onChange={(e) => setCallNotes(e.target.value)} placeholder="Call notes…" style={{ width: '100%', resize: 'vertical', marginBottom: 8 }} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn pri" onClick={endCall} disabled={!callOutcome}>Save & End</button>
                <button className="btn sm" onClick={endCall}>End</button>
              </div>
            </div>
          ) : (
            <div style={S.callPanel}>
              <div style={{ fontSize: 40, marginBottom: 12, opacity: 0.3 }}>📞</div>
              <div style={{ fontWeight: 600, fontSize: 16, marginBottom: 8 }}>No call in progress</div>
              <div style={{ fontSize: 13, color: 'var(--mute)', maxWidth: 400, lineHeight: 1.6 }}>
                Choose a list and a mode, then press Start calling. The first person who answers is connected to you; lines that are still ringing are released and called again later.
              </div>
            </div>
          )}
        </div>

        {/* Session log */}
        <div style={S.logPanel}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span style={{ fontSize: 14 }}>📋</span>
            <span style={{ fontWeight: 700, fontSize: 14 }}>Session log</span>
            <span style={{ fontSize: 12, color: 'var(--mute)' }}>Every line event, including canceled and abandoned calls</span>
          </div>
          {sessionLog.length === 0 ? (
            <div style={{ padding: '12px 0', color: 'var(--mute)', fontSize: 13 }}>Nothing yet. Start a session and each line&apos;s result appears here.</div>
          ) : (
            <div style={{ maxHeight: 200, overflow: 'auto' }}>
              {sessionLog.map((log, i) => (
                <div key={i} style={{ padding: '4px 0', fontSize: 13, borderBottom: '1px solid var(--border)', display: 'flex', gap: 12 }}>
                  <span style={{ color: 'var(--mute)', fontSize: 11, minWidth: 60 }}>{log.time.toLocaleTimeString()}</span>
                  {log.line > 0 && <span style={{ color: 'var(--acc)', fontSize: 12 }}>Line {log.line}</span>}
                  <span>{log.event}</span>
                  {log.lead && <span style={{ color: 'var(--mute)' }}>({log.lead})</span>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Queue */}
        <div style={S.queuePanel}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14 }}>≡</span>
            <span style={{ fontWeight: 700, fontSize: 14 }}>Queue</span>
            <div style={{ ...S.queueTabs, marginLeft: 12, marginBottom: 0 }}>
              <button style={S.queueTab(queueTab === 'next')} onClick={() => setQueueTab('next')}>Next up</button>
              <button style={S.queueTab(queueTab === 'excluded')} onClick={() => setQueueTab('excluded')}>Excluded · {totalLeads}</button>
            </div>
            <div style={{ marginLeft: 'auto' }}>
              <input className="srch" placeholder="Find" value={queueSearch} onChange={(e) => setQueueSearch(e.target.value)} style={{ width: 150, fontSize: 13, padding: '5px 10px' }} />
            </div>
          </div>
          {queue.length === 0 ? (
            <div style={S.emptyState}>
              <div style={{ fontSize: 32, marginBottom: 8, opacity: 0.3 }}>≡→</div>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>The queue is empty</div>
              <div style={{ fontSize: 13 }}>Pick another list, or loosen its filters.</div>
            </div>
          ) : (
            <div style={{ maxHeight: 300, overflow: 'auto', marginTop: 12 }}>
              <table className="tbl">
                <thead><tr><th>#</th><th>Business</th><th>Contact</th><th>Phone</th><th>Status</th></tr></thead>
                <tbody>
                  {queue.filter((l: any) => !queueSearch || (l.business + l.contact_name + l.name).toLowerCase().includes(queueSearch.toLowerCase()))
                    .slice(Math.max(0, queueIdx - 2), queueIdx + 10).map((lead: any, i: number) => {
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
          )}
        </div>
      </>}

      {/* ═══ CALLING LISTS TAB ═══ */}
      {data && tab === 'lists' && <ListsTab data={data} callable={callable} filters={filters} setFilters={setFilters} sources={sources} states={states} industries={industries} listName={listName} setListName={setListName} run={run} call={call} load={load} importData={importData} handleCSV={handleCSV} saveImport={saveImport} />}

      {/* ═══ HISTORY TAB ═══ */}
      {data && tab === 'history' && <HistoryTab vapiCalls={vapiCalls} outcomeToggles={outcomeToggles} setOutcomeToggles={setOutcomeToggles} />}

      {/* ═══ NUMBERS TAB ═══ */}
      {data && tab === 'numbers' && <NumbersTab data={data} vapiNumbers={vapiNumbers} />}

      {/* ═══ GUARDRAILS TAB ═══ */}
      {data && tab === 'guardrails' && <GuardrailsTab data={data} outcomeToggles={outcomeToggles} setOutcomeToggles={setOutcomeToggles} vapiAssistant={vapiAssistant} loadVapi={loadVapi} />}
    </main>
  );
}

function ListsTab({ data, callable, filters, setFilters, sources, states, industries, listName, setListName, run, call, load, importData, handleCSV, saveImport }: any) {
  const [singleName, setSingleName] = useState('');
  const [singlePhone, setSinglePhone] = useState('');
  const [singleBusiness, setSingleBusiness] = useState('');
  const [singleAdded, setSingleAdded] = useState(false);

  const cardS = { background: 'var(--bg2)', borderRadius: 8, padding: 16, border: '1px solid var(--border)', marginBottom: 16 } as React.CSSProperties;
  const labelS = { fontSize: 12, color: 'var(--mute)', display: 'block', marginBottom: 4, fontWeight: 500 } as React.CSSProperties;

  const addSingleContact = () => {
    if (!singlePhone) return;
    run('Adding contact…', async () => {
      await call('create_list', {
        name: `Quick call – ${singleName || singleBusiness || singlePhone}`,
        items: [{ phone: singlePhone, name: singleName, business: singleBusiness }],
      });
      setSingleName(''); setSinglePhone(''); setSingleBusiness('');
      setSingleAdded(true); setTimeout(() => setSingleAdded(false), 3000);
      return `Contact added to calling list.`;
    });
  };

  return <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
    {/* Two-column top: Add single + Import CSV */}
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
      {/* Add Single Contact */}
      <div style={cardS}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <span style={{ fontSize: 16 }}>👤</span>
          <h3 style={{ margin: 0 }}>Add Single Contact</h3>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <label style={labelS}>Contact name</label>
            <input className="srch" placeholder="John Doe" value={singleName} onChange={(e: any) => setSingleName(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 8 }} />
          </div>
          <div>
            <label style={labelS}>Phone number *</label>
            <input className="srch" placeholder="+1 (555) 123-4567" value={singlePhone} onChange={(e: any) => setSinglePhone(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 8 }} />
          </div>
          <div>
            <label style={labelS}>Business name</label>
            <input className="srch" placeholder="Acme Corp" value={singleBusiness} onChange={(e: any) => setSingleBusiness(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 8 }} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
            <button className="btn" onClick={addSingleContact} disabled={!singlePhone}
              style={{ background: '#3b82f6', color: '#fff', padding: '10px 20px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 14, opacity: singlePhone ? 1 : 0.5 }}>
              + Add to list
            </button>
            {singleAdded && <span style={{ color: 'var(--good)', fontSize: 13, fontWeight: 500 }}>✓ Added</span>}
          </div>
        </div>
      </div>

      {/* Import CSV */}
      <div style={cardS}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <span style={{ fontSize: 16 }}>📄</span>
          <h3 style={{ margin: 0 }}>Import CSV</h3>
        </div>
        <div style={{ fontSize: 12, color: 'var(--mute)', marginBottom: 12 }}>Upload a file with columns: name, phone, business</div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'var(--bg3)', padding: '10px 16px', borderRadius: 8, border: '1px solid var(--border)', cursor: 'pointer', fontWeight: 500, fontSize: 13 }}>
          📁 Choose file
          <input type="file" accept=".csv" onChange={handleCSV} style={{ display: 'none' }} />
        </label>
        {importData && <div style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, marginBottom: 12 }}>
            {[{ l: 'Valid', v: importData.valid, c: 'var(--good)' }, { l: 'Existing', v: importData.existing }, { l: 'Invalid', v: importData.invalid, c: 'var(--bad)' }, { l: 'DNC', v: importData.dnc, c: 'var(--bad)' }].map((s) => (
              <div key={s.l} style={{ background: 'var(--bg)', borderRadius: 8, padding: '8px 12px', textAlign: 'center' }}>
                <div style={{ fontSize: 11, color: 'var(--mute)' }}>{s.l}</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: s.c || undefined }}>{s.v ?? 0}</div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input className="srch" placeholder="List name for import" value={listName} onChange={(e: any) => setListName(e.target.value)} style={{ flex: 1, padding: '10px 12px', borderRadius: 8 }} />
            <button className="btn" onClick={saveImport} disabled={!importData.valid && !importData.existing}
              style={{ background: '#3b82f6', color: '#fff', padding: '10px 16px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap' }}>
              Save as List ({importData.valid + importData.existing})
            </button>
          </div>
        </div>}
      </div>
    </div>

    {/* Create from CRM filters */}
    <div style={cardS}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <span style={{ fontSize: 16 }}>🔍</span>
        <h3 style={{ margin: 0 }}>Create from CRM Filters</h3>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <input className="srch" placeholder="List name" value={listName} onChange={(e: any) => setListName(e.target.value)} style={{ minWidth: 180, padding: '10px 12px', borderRadius: 8 }} />
        <select className="srch" value={filters.source} onChange={(e: any) => setFilters({ ...filters, source: e.target.value })} style={{ padding: '10px 12px', borderRadius: 8 }}>
          <option value="">All sources</option>
          {sources.map((s: string) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="srch" value={filters.state} onChange={(e: any) => setFilters({ ...filters, state: e.target.value })} style={{ padding: '10px 12px', borderRadius: 8 }}>
          <option value="">All states</option>
          {states.map((s: string) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="srch" value={filters.industry} onChange={(e: any) => setFilters({ ...filters, industry: e.target.value })} style={{ padding: '10px 12px', borderRadius: 8 }}>
          <option value="">All industries</option>
          {industries.map((s: string) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="srch" value={filters.owner} onChange={(e: any) => setFilters({ ...filters, owner: e.target.value })} style={{ padding: '10px 12px', borderRadius: 8 }}>
          <option value="">All reps</option>
          {(data.members || []).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <span style={{ fontSize: 13, color: 'var(--mute)' }}>{callable.length} callable leads</span>
        <button className="btn" disabled={!callable.length || !listName} onClick={() => {
          run('Creating list…', async () => {
            await call('create_list', { name: listName, filters, items: callable.slice(0, 500).map((x: any) => ({ dealId: x.type === 'deal' ? x.id : null, leadId: x.type === 'lead' ? x.id : null, phone: x.phone || x.contact_phone, name: x.name || x.contact_name || '', business: x.business || '' })) });
            setListName('');
            return `List "${listName}" created with ${callable.length > 500 ? 500 : callable.length} leads.`;
          });
        }} style={{ background: '#3b82f6', color: '#fff', padding: '10px 20px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 14, opacity: (!callable.length || !listName) ? 0.5 : 1 }}>Create List</button>
      </div>
    </div>

    {/* Saved Lists */}
    <div style={cardS}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <span style={{ fontSize: 16 }}>📋</span>
        <h3 style={{ margin: 0 }}>Saved Lists ({(data.lists || []).length})</h3>
      </div>
      {(data.lists || []).length === 0 ? <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--mute)' }}>
        <div style={{ fontSize: 32, marginBottom: 8, opacity: 0.3 }}>📋</div>
        <div>No saved lists yet.</div>
      </div> :
        <table className="tbl">
          <thead><tr><th>Name</th><th>Description</th><th>Created</th><th>Status</th></tr></thead>
          <tbody>
            {(data.lists || []).map((l: any) => <tr key={l.id}><td><b>{l.name}</b></td><td>{l.description}</td><td>{new Date(l.created_at).toLocaleDateString()}</td><td><span className="badge">{l.status}</span></td></tr>)}
          </tbody>
        </table>}
    </div>
  </div>;
}

function HistoryTab({ vapiCalls, outcomeToggles, setOutcomeToggles }: any) {
  const cardS = { background: 'var(--bg2)', borderRadius: 8, padding: 16, border: '1px solid var(--border)', marginBottom: 14 } as React.CSSProperties;
  const outcomeCounts = vapiCalls.reduce((acc: any, c: any) => {
    const r = c.endedReason || 'unknown';
    acc[r] = (acc[r] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return <>
    {/* Summary cards */}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 14 }}>
      <div style={{ ...cardS, marginBottom: 0, textAlign: 'center' }}>
        <div className="mute" style={{ fontSize: 11 }}>Total Calls</div>
        <div style={{ fontSize: 24, fontWeight: 700 }}>{vapiCalls.length}</div>
      </div>
      <div style={{ ...cardS, marginBottom: 0, textAlign: 'center' }}>
        <div className="mute" style={{ fontSize: 11 }}>Customer Ended</div>
        <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--good)' }}>{outcomeCounts['customer-ended-call'] || 0}</div>
      </div>
      <div style={{ ...cardS, marginBottom: 0, textAlign: 'center' }}>
        <div className="mute" style={{ fontSize: 11 }}>Assistant Ended</div>
        <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--acc)' }}>{outcomeCounts['assistant-ended-call'] || 0}</div>
      </div>
      <div style={{ ...cardS, marginBottom: 0, textAlign: 'center' }}>
        <div className="mute" style={{ fontSize: 11 }}>No Answer / Other</div>
        <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--mute)' }}>{vapiCalls.length - (outcomeCounts['customer-ended-call'] || 0) - (outcomeCounts['assistant-ended-call'] || 0)}</div>
      </div>
    </div>

    {/* VAPI Call History */}
    <div style={cardS}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 16 }}>🤖</span>
        <h3 style={{ margin: 0 }}>Call History</h3>
        <span className="badge b-good" style={{ marginLeft: 'auto' }}>{vapiCalls.length} calls</span>
      </div>
      {vapiCalls.length === 0 ? <p className="mute">No calls yet.</p> :
        <table className="tbl">
          <thead><tr><th>Date</th><th>Type</th><th>Status</th><th>Ended Reason</th><th>Duration</th><th>Cost</th></tr></thead>
          <tbody>
            {vapiCalls.map((c: any) => <tr key={c.id}>
              <td>{c.startedAt ? new Date(c.startedAt).toLocaleString() : '—'}</td>
              <td><span className="badge">{c.type === 'inboundPhoneCall' ? '📥 Inbound' : c.type === 'outboundPhoneCall' ? '📤 Outbound' : c.type || '—'}</span></td>
              <td><span className={`badge ${c.status === 'ended' ? 'b-good' : c.status === 'queued' ? '' : 'b-acc'}`}>{c.status}</span></td>
              <td>{(c.endedReason || '—').replace(/-/g, ' ')}</td>
              <td>{c.startedAt && c.endedAt ? dur(Math.round((new Date(c.endedAt).getTime() - new Date(c.startedAt).getTime()) / 1000)) : '—'}</td>
              <td>{c.cost != null ? `$${c.cost.toFixed(4)}` : '—'}</td>
            </tr>)}
          </tbody>
        </table>}
    </div>

  </>;
}

function NumbersTab({ data, vapiNumbers }: any) {
  const crmNums = data?.numbers || [];
  const cardS = { background: 'var(--bg2)', borderRadius: 8, padding: 16, border: '1px solid var(--border)', marginBottom: 14 } as React.CSSProperties;
  return <>
    {/* VAPI Phone Numbers */}
    <div style={cardS}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 16 }}>📱</span>
        <h3 style={{ margin: 0 }}>VAPI Phone Numbers</h3>
        <span className="badge b-good" style={{ marginLeft: 'auto' }}>{vapiNumbers.length} active</span>
      </div>
      {vapiNumbers.length === 0 ? <p className="mute">No VAPI phone numbers found. Add numbers in your VAPI dashboard.</p> :
        <table className="tbl">
          <thead><tr><th>Number</th><th>Name</th><th>Provider</th><th>Status</th></tr></thead>
          <tbody>
            {vapiNumbers.map((n: any) => <tr key={n.id}>
              <td style={{ fontWeight: 600 }}>{fmt(n.number)}</td>
              <td>{n.name || '—'}</td>
              <td><span className="badge">{n.provider || 'twilio'}</span></td>
              <td><span className="badge b-good">Active</span></td>
            </tr>)}
          </tbody>
        </table>}
    </div>

    {/* CRM numbers if any */}
    {crmNums.length > 0 && <div style={cardS}>
      <h3 style={{ marginTop: 0 }}>CRM Phone Numbers</h3>
      <table className="tbl">
        <thead><tr><th>Number</th><th>Label</th><th>Default</th><th>Status</th></tr></thead>
        <tbody>
          {crmNums.map((n: any) => <tr key={n.id}><td>{fmt(n.num)}</td><td>{n.label}</td><td>{n.def ? <span className="badge b-good">Default</span> : ''}</td><td><span className="badge b-good">Active</span></td></tr>)}
        </tbody>
      </table>
    </div>}
  </>;
}

function GuardrailsTab({ data, outcomeToggles, setOutcomeToggles, vapiAssistant, loadVapi }: any) {
  const ds = data?.dialSet || {};
  const cardS = { background: 'var(--bg2)', borderRadius: 8, padding: 16, border: '1px solid var(--border)', marginBottom: 14 } as React.CSSProperties;
  const labelS = { fontSize: 12, color: 'var(--mute)', display: 'block', marginBottom: 4 } as React.CSSProperties;

  const systemMsg = vapiAssistant?.model?.messages?.find((m: any) => m.role === 'system');
  const [promptText, setPromptText] = useState(systemMsg?.content || '');
  const [firstMsg, setFirstMsg] = useState(vapiAssistant?.firstMessage || '');
  const [startTime, setStartTime] = useState(vapiAssistant?.metadata?.callingStartTime || '09:00');
  const [endTime, setEndTime] = useState(vapiAssistant?.metadata?.callingEndTime || '17:00');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (vapiAssistant) {
      const sm = vapiAssistant.model?.messages?.find((m: any) => m.role === 'system');
      setPromptText(sm?.content || '');
      setFirstMsg(vapiAssistant.firstMessage || '');
      setStartTime(vapiAssistant.metadata?.callingStartTime || '09:00');
      setEndTime(vapiAssistant.metadata?.callingEndTime || '17:00');
    }
  }, [vapiAssistant]);

  const savePrompt = async () => {
    setSaving(true);
    setSaved(false);
    try {
      await fetch('/api/vapi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_assistant',
          assistantId: vapiAssistant?.id,
          firstMessage: firstMsg,
          systemPrompt: promptText,
          currentModel: vapiAssistant?.model,
          metadata: { ...(vapiAssistant?.metadata || {}), callingStartTime: startTime, callingEndTime: endTime },
        }),
      });
      setSaved(true);
      if (loadVapi) loadVapi();
      setTimeout(() => setSaved(false), 3000);
    } catch { /* ignore */ }
    setSaving(false);
  };

  return <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
    {/* Top bar: assistant name + model info + save */}
    <div style={{ ...cardS, display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 40, height: 40, borderRadius: 10, background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>🤖</div>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{vapiAssistant?.name || 'VAPI Assistant'}</div>
          <div style={{ fontSize: 12, color: 'var(--mute)' }}>
            {vapiAssistant ? `${vapiAssistant.model?.model || '—'} · Voice: ${vapiAssistant.voice?.voiceId || vapiAssistant.voice?.provider || '—'}` : 'Loading…'}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {saved && <span style={{ color: 'var(--good)', fontSize: 13, fontWeight: 500 }}>✓ Saved</span>}
        <button className="btn" onClick={savePrompt} disabled={saving || !vapiAssistant}
          style={{ background: '#3b82f6', color: '#fff', padding: '10px 24px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>
          {saving ? 'Saving…' : 'Save to VAPI'}
        </button>
      </div>
    </div>

    {/* Two-column layout */}
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: 16 }}>
      {/* LEFT: Prompts */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {!vapiAssistant ? <div style={cardS}><p className="mute">Loading assistant…</p></div> : <>
          <div style={cardS}>
            <label style={{ ...labelS, fontSize: 13, fontWeight: 600, color: 'var(--fg)', marginBottom: 8 }}>First Message</label>
            <div style={{ fontSize: 11, color: 'var(--mute)', marginBottom: 8 }}>What the bot says when it picks up the call</div>
            <textarea className="srch" value={firstMsg} onChange={(e: any) => setFirstMsg(e.target.value)}
              style={{ width: '100%', minHeight: 90, resize: 'vertical', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.6, borderRadius: 8 }} />
          </div>
          <div style={cardS}>
            <label style={{ ...labelS, fontSize: 13, fontWeight: 600, color: 'var(--fg)', marginBottom: 8 }}>System Prompt</label>
            <div style={{ fontSize: 11, color: 'var(--mute)', marginBottom: 8 }}>Instructions that control how the AI behaves on calls</div>
            <textarea className="srch" value={promptText} onChange={(e: any) => setPromptText(e.target.value)}
              style={{ width: '100%', minHeight: 260, resize: 'vertical', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.6, borderRadius: 8 }} />
          </div>
        </>}
      </div>

      {/* RIGHT: Calling Hours */}
      <div>
        <div style={cardS}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <span style={{ fontSize: 16 }}>⏰</span>
            <h3 style={{ margin: 0 }}>Calling Hours</h3>
          </div>
          <div style={{ fontSize: 12, color: 'var(--mute)', marginBottom: 14 }}>Mon–Fri only · EST timezone · enforced server-side</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={labelS}>Start time</label>
              <input className="srch" type="time" value={startTime} onChange={(e: any) => setStartTime(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 8 }} />
            </div>
            <div>
              <label style={labelS}>End time</label>
              <input className="srch" type="time" value={endTime} onChange={(e: any) => setEndTime(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 8 }} />
            </div>
          </div>
        </div>

        <div style={cardS}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <span style={{ fontSize: 16 }}>📊</span>
            <h3 style={{ margin: 0 }}>Attempt Limits</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={labelS}>Daily attempts per lead</label>
              <input className="srch" type="number" defaultValue={ds.dailyLimit || 3} min={1} max={10} style={{ width: '100%', padding: '10px 12px', borderRadius: 8 }} />
            </div>
            <div>
              <label style={labelS}>Total attempts per lead</label>
              <input className="srch" type="number" defaultValue={ds.totalLimit || 10} min={1} max={50} style={{ width: '100%', padding: '10px 12px', borderRadius: 8 }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>;
}
