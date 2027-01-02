/* eslint-disable @typescript-eslint/no-explicit-any */
// Deal timelines (activities) load in the background after the CRM has opened. This file keeps track of that:
// loading, ready or failed, and the retry. Reading and adding the rows is done in sync.ts.

// The engine's one-time clean-ups, by the flag each one sets when it is done (crm-engine.js, startup). Some move or need
// timeline entries, so while any of them has not run yet, the engine only starts once the timeline is here.
// Only startup clean-ups belong here, not other setup flags (imported, products, team, rules...). tests/timeline.test.ts checks the list.
export const CLEAN_UPS = ['live1', 'lenders1', 'dec2', 'jeq1', 'contacts1', 'paper1', 'contacts2', 'sync1211', 'lfollow_off', 'fix_terms1',
  'lenders_activate1', 'fix_funding2', 'fix_hughes_offers1', 'merge_dups2', 'fix_offer_terms1', 'fix_stages1', 'fix_declines1', 'wf_off1', 'fix_stages2'];
export const cleanUpsWaiting = (S: any) => CLEAN_UPS.some((k) => !S.setupFlags?.[k]);

export type Timeline = { state: 'loading' | 'ready' | 'error'; error: string; retry(): void; ready: Promise<void> };

/** `first` is the read already under way, `again` starts a new one, `add` puts the rows on the deals, `changed` redraws the pages. */
export function followTimeline<T>(first: Promise<T>, again: () => Promise<T>, add: (rows: T) => void, changed: (t: Timeline) => void): Timeline {
  let done!: () => void;
  const t: Timeline = {
    state: 'loading', error: '', ready: new Promise((r) => { done = r; }),
    retry() { if (t.state !== 'error') return; t.state = 'loading'; t.error = ''; changed(t); wait(again()); },
  };
  const wait = async (rows: Promise<T>) => {
    try { add(await rows); t.state = 'ready'; } catch (e: any) { t.state = 'error'; t.error = e?.message || String(e); }
    if (t.state === 'ready') done();
    changed(t);
  };
  wait(first);
  return t;
}

// A fixed React key per entry: a new entry gets its database id later, and a key that changes would close an open edit box.
const keys = new WeakMap<object, number>(); let lastKey = 0;
export const entryKey = (a: object) => { let k = keys.get(a); if (!k) keys.set(a, (k = ++lastKey)); return k; };
/** The same entry, read again by the old system: it keeps its key, so what is open on it stays open. */
export const sameEntry = (now: object, was: object) => { keys.set(now, entryKey(was)); };
