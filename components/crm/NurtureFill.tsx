'use client';
// The values for the shared [brackets] in the template emails of one Nurture folder. Saved once, used by all nine.
import { useState } from 'react';
import { PHONE, SIGNER } from '@/lib/email/template';
import { SHARED, templateSteps, unfilled, type Fill } from '@/lib/nurture/templates';

const SUGGEST: Fill = { 'Your name': SIGNER, Phone: PHONE, '3': '3' }; // shown in the box, used only after Save

export function NurtureFill({ seq, fill, save }: { seq: string; fill: Fill; save: (fill: Fill) => Promise<void> }) {
  const [edit, setEdit] = useState<Fill>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const used = new Set(unfilled(...templateSteps(seq).flatMap((s) => [s.subject, s.body])));
  const fields = SHARED.filter((f) => used.has(`[${f.key}]`));
  const left = fields.filter((f) => !fill[f.key]?.trim());
  const value = (k: string) => edit[k] ?? (fill[k] || SUGGEST[k] || '');
  const typed = ['[Any other required item]', '[day/time]', '[Option 1]', '[Option 2]'].filter((b) => used.has(b));
  const fromDeal = ['[Missing months]', '[Outstanding items]'].filter((b) => used.has(b));
  const onSave = async () => {
    setBusy(true); setNote('');
    try { await save(Object.fromEntries(fields.map((f) => [f.key, value(f.key)]))); setEdit({}); setNote('Saved.'); } catch (e) { setNote('Error: ' + (e as Error).message); }
    setBusy(false);
  };
  return (
    <details className="card" open={left.length > 0} style={{ margin: '0 0 16px' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Details for the emails {left.length ? <span className="badge b-warn">{left.length} not saved yet</span> : <span className="badge b-good">Done</span>}</summary>
      <p className="mute" style={{ fontSize: 13, margin: '6px 0 10px' }}>These replace the [brackets] in the emails of all nine sequences. A sequence cannot be approved while one is empty.
        {typed.length ? ` Type ${typed.join(', ')} in the email itself.` : ''}{fromDeal.length ? ` ${fromDeal.join(', ')}: filled in for each person from their deal.` : ''}</p>
      <div className="fg">
        {fields.map((f) => <label key={f.key}>{f.label}<input value={value(f.key)} maxLength={300} placeholder={f.hint} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })} /></label>)}
      </div>
      <div className="row" style={{ gap: 10, marginTop: 10 }}>
        <button className="btn sm pri" disabled={busy} onClick={onSave}>{busy ? 'Saving…' : 'Save details'}</button>
        {note ? <span role="status">{note}</span> : null}
      </div>
    </details>
  );
}
