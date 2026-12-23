'use client';
import { useEffect, useState } from 'react';

// Settings → Slack alerts: two boxes, each with its own incoming-webhook link. Missing documents go to the team's channel,
// errors and files that could not be read go to Maryam privately.
type State = { connected: boolean; tail: string | null };
const TEXT = {
  slack: { title: 'Slack alerts', about: 'When an application email is missing bank statements or a signed application, an alert goes to Slack straight away. It stops once everything has arrived.', label: 'Slack webhook link', post: <><b>#funding-doctors</b> under “Post to”</> },
  slack_errors: { title: 'Error alerts (Maryam)', about: 'When something in the CRM fails, or a file cannot be read or saved, a private Slack message goes to Maryam. The same error is sent at most once a day.', label: 'Slack webhook link for error alerts', post: <><b>your own name</b> under “Post to”, so the alerts come to you directly</> },
};
export function SlackCard() {
  return <><SlackBox to="slack" /><SlackBox to="slack_errors" /></>;
}

function SlackBox({ to }: { to: keyof typeof TEXT }) {
  const x = TEXT[to];
  const [st, setSt] = useState<State | null>(null);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => fetch('/api/alerts/slack').then((r) => r.json()).then((j) => setSt(j.error ? null : to === 'slack' ? j : j.errors)).catch(() => setSt(null));
  useEffect(() => { load(); }, []);
  const act = async (body: object) => {
    setBusy(true); setMsg('');
    try {
      const r = await fetch('/api/alerts/slack', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, to }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error?.message || 'Something went wrong.');
      setMsg(j.saved ? (j.test ? 'Saved. A test message was sent to Slack.' : 'Saved, but Slack refused the test message. Check the link.') : j.off ? 'These alerts are turned off.' : j.test ? 'Test message sent.' : 'Slack refused the message.');
      setUrl(''); await load();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="card"><h2 style={{ marginBottom: 6 }}>{x.title}</h2>
      <p className="mute" style={{ margin: '0 0 10px' }}>{x.about}</p>
      <p style={{ margin: '0 0 10px' }}>Status: {st?.connected ? <b style={{ color: 'var(--good)' }}>Connected (link ending …{st.tail})</b> : <b>Not connected</b>}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input className="inp" style={{ flex: 1, minWidth: 260 }} type="password" autoComplete="off" placeholder="Paste Slack webhook link (https://hooks.slack.com/…)" value={url} onChange={(e) => setUrl(e.target.value)} aria-label={x.label} />
        <button className="btn pri" disabled={busy || !url} onClick={() => act({ action: 'save', url })}>Save</button>
        {st?.connected ? <><button className="btn" disabled={busy} onClick={() => act({ action: 'test' })}>Send test</button><button className="btn" disabled={busy} onClick={() => act({ action: 'off' })}>Turn off</button></> : null}
      </div>
      {msg ? <p className="t2" style={{ margin: '8px 0 0' }}>{msg}</p> : null}
      <p className="t2" style={{ margin: '10px 0 0' }}>How to get the link: in Slack open <b>Apps → Incoming Webhooks</b> (or api.slack.com/apps → your app → Incoming Webhooks), add a webhook, choose {x.post}, then copy the link here.</p>
    </div>
  );
}
