'use client';
// Shows each role only the buttons it may use. The database refuses the same actions, so this is for clarity, not the lock itself.
import { useEffect, useState } from 'react';
import { useSession } from '@/components/auth/SessionProvider';
import { canAssign, canMoney, canSettings, canWrite, isGlobal } from '@/lib/crm/access';

const GLOBAL = ['del-task', 'del-lender', 'del-member', 'ct-del', 'rule-del', 'wh-del', 'prod-del', 'lf-del', 'cl-del', 'vm-del', 'num-del', 'dnc-del', 'new-member', 'edit-member', 'edit-fund',
  'export-csv', 'ct-export', 'export-comm', 'export-json', 'import-json', 'exp', 'calls-export'];
const SETTINGS = ['new-lender', 'lender-active', 'lender-b2', 'lender-points', 'rule-add', 'rule-on', 'rule', 'wf-on', 'wf-ex', 'wf-run', 'wh-add', 'wh-on', 'wh-test', 'int', 'prob', 'prod-doc', 'prod-pts', 'setup-flag',
  'mk-new', 'mk-edit', 'mk-launch', 'mk-pause', 'mk-ai', 'ad-add', 'ad-on', 'ad-spend', 'num-add', 'num-def', 'num-asg', 'dlq-retry', 'dlq-dismiss', 'lf-import'];
// what a read-only role may still click: moving around, filters, opening files
const LOOK = new Set(['tab', 'set-tab', 'mk-tab', 'theme', 'hist-f', 'run-f', 'mode', 'board', 'quick', 'df', 'scope', 'leadf', 'taskf', 'subf', 'ct-f', 'ct-q', 'audit-q', 'len-q', 'len-stage', 'cmp-prod', 'cal-day', 'cal-nav',
  'doc-view', 'dq-view', 'dq-find', 'ds', 'ds-day', 'mclose', 'copilot', 'cop-close', 'cop-q', 'cop-go', 'cop-copy', 'holdup', 'fit-open', 'fit-back', 'sms-sel', 'space', 'copy-json', 'edit-lender', 'set-go', 'set-go2']);
const FORMS = '#dncform,#docform,#exform,#lendform,#mform,#noteform,#prodform,#smsform,#uwform,#wfdesc,#wsform';
const sel = (list: string[]) => list.map((a) => `[data-act="${a}"]`).join(',');

export function AccessGate() {
  const s = useSession();
  const [msg, setMsg] = useState('');
  const write = canWrite(s), global = isGlobal(s), settings = canSettings(s);

  useEffect(() => {
    if (!s || global) return;
    const no = new Set([...GLOBAL, ...(settings ? [] : SETTINGS)]);
    const stop = (e: Event, why: string) => { e.preventDefault(); e.stopImmediatePropagation(); setMsg(why); setTimeout(() => setMsg(''), 3500); };
    const onAct = (e: Event) => {
      const act = (e.target as Element | null)?.closest?.<HTMLElement>('[data-act]')?.dataset.act;
      if (!act) return;
      if (!write && !LOOK.has(act)) stop(e, 'Your role is read only.');
      else if (no.has(act)) stop(e, 'Your role cannot do this.');
    };
    const onSubmit = (e: Event) => {
      const f = e.target as Element;
      if (!write && f.matches?.(FORMS)) stop(e, 'Your role is read only.');
      else if (!settings && f.matches?.('#wsform,#prodform,#wfdesc')) stop(e, 'Your role cannot do this.');
    };
    const onDrag = (e: Event) => { if (!write && (e.target as Element | null)?.closest?.('[data-drag]')) stop(e, 'Your role is read only.'); };
    // capture on window runs before the page's own handlers
    addEventListener('click', onAct, true); addEventListener('change', onAct, true); addEventListener('submit', onSubmit, true); addEventListener('dragstart', onDrag, true);
    return () => { removeEventListener('click', onAct, true); removeEventListener('change', onAct, true); removeEventListener('submit', onSubmit, true); removeEventListener('dragstart', onDrag, true); };
  }, [s, write, global, settings]);

  if (!s) return null;
  const hide = [canMoney(s) ? '' : '.mny', global ? '' : sel(GLOBAL), settings ? '' : sel(SETTINGS.filter((a) => a !== 'lender-active')),
    write ? '' : [sel(['new-deal', 'new-lead', 'new-task', 'new-offer', 'edit-deal', 'edit-lead', 'fund', 'del-deal', 'next', 'attach', 'add-statement', 'ct-add', 'ct-edit', 'submit', 'submit-all', 'accept', 'decline', 'convert', 'imp-leads', 'in-upload', 'up-copy']), '#noteform,#exform'].join(',')]
    .filter(Boolean).join(',');
  const lock = [canAssign(s) ? '' : '[data-act="owner"],#mform select[name="owner"]', write ? '' : 'select[data-act="stage"],select[data-act="sub-status"],[data-act="setstage"],[data-act="doc"],[data-act="task-done"]'].filter(Boolean).join(',');
  return (
    <>
      <style>{(hide ? `${hide}{display:none!important}` : '') + (lock ? `${lock}{pointer-events:none;opacity:.65}` : '')}</style>
      {msg ? <div role="alert" style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 90, background: 'var(--panel)', color: 'var(--ink)', border: '1px solid var(--line)', borderLeft: '4px solid var(--warn)', borderRadius: 10, padding: '10px 14px' }}>{msg}</div> : null}
    </>
  );
}
