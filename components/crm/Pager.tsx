'use client';
// Pages for long lists: 50 rows a page by default (25 / 50 / 100 / All). Call usePager() at the top of the page
// (before any early return), then pager(pg, rows).items for the rows and pager(pg, rows).bar under the table.
// When the list changes length (a filter or search), it goes back to page 1.
import { useState, type ReactNode } from 'react';

type St = { p: number; size: number; n: number };
export type Pg = { st: St; set: (s: St) => void };

export function usePager(size = 50): Pg {
  const [st, set] = useState<St>({ p: 0, size, n: -1 });
  return { st, set };
}

export function pager<T>(pg: Pg, rows: T[]): { items: T[]; bar: ReactNode } {
  const n = rows.length, size = pg.st.size || n || 1;
  const pages = Math.max(1, Math.ceil(n / size));
  const p = pg.st.n === n ? Math.min(pg.st.p, pages - 1) : 0;
  const items = rows.slice(p * size, p * size + size);
  if (n <= 25) return { items, bar: null };
  const go = (np: number) => pg.set({ ...pg.st, p: Math.max(0, Math.min(np, pages - 1)), n });
  const bar = (
    <div className="row pgbar" style={{ gap: 8, alignItems: 'center', justifyContent: 'flex-end', padding: '10px 4px', flexWrap: 'wrap' }}>
      <span className="mute" style={{ marginRight: 'auto' }}>Showing {n ? p * size + 1 : 0}–{Math.min(n, p * size + size)} of {n}</span>
      <label className="mute" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>Per page
        <select value={pg.st.size} onChange={(e) => pg.set({ p: 0, size: +e.target.value, n })} aria-label="Rows per page">
          {[25, 50, 100].map((s) => <option key={s} value={s}>{s}</option>)}<option value={0}>All</option>
        </select>
      </label>
      <button className="btn sm" disabled={p === 0} onClick={() => go(0)} aria-label="First page">«</button>
      <button className="btn sm" disabled={p === 0} onClick={() => go(p - 1)}>‹ Prev</button>
      <span style={{ whiteSpace: 'nowrap' }}>Page <b>{p + 1}</b> of {pages}</span>
      <button className="btn sm" disabled={p >= pages - 1} onClick={() => go(p + 1)}>Next ›</button>
      <button className="btn sm" disabled={p >= pages - 1} onClick={() => go(pages - 1)} aria-label="Last page">»</button>
    </div>
  );
  return { items, bar };
}
