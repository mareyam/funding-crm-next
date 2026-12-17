'use client';
import { useState } from 'react';
import { pager, usePager } from '@/components/crm/Pager';
import { useCrm, type Task } from '@/lib/crm/store';
import { Loading, PageHead, TaskRow } from '@/components/crm/ui';

const FILTERS: [string, string][] = [['open', 'All open'], ['overdue', 'Overdue'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['done', 'Done']];

// Tasks: filter chips with counts; tick done, delete and new task use the original handlers.
export function TasksPage() {
  const crm = useCrm();
  const [taskF, setTaskF] = useState('open');
  const pg = usePager();
  if (!crm) return <Loading />;
  const { S, h, c } = crm;
  const today = h.startDay(Date.now());
  const groups: Record<string, (t: Task) => boolean> = {
    overdue: t => !t.done && h.parseDay(t.due) < today,
    today: t => !t.done && h.parseDay(t.due) >= today && h.parseDay(t.due) < today + c.DAY,
    upcoming: t => !t.done && h.parseDay(t.due) >= today + c.DAY,
    open: t => !t.done,
    done: t => t.done,
  };
  const rows = S.tasks.filter(groups[taskF]).sort((a: Task, b: Task) => a.due.localeCompare(b.due));

  return (
    <main className="view">
      <PageHead crumb="Work" title="Tasks" sub="Follow-ups for you and the team." actions={<button className="btn pri" data-act="new-task">+ New task</button>} />
      <div className="filters">
        {FILTERS.map(([k, l]) => (
          <button key={k} className={'chip' + (taskF === k ? ' on' : '')} onClick={() => setTaskF(k)}>{l} · {S.tasks.filter(groups[k]).length}</button>
        ))}
      </div>
      {(() => { const pp = pager(pg, rows); return <><div className="card list">{rows.length ? pp.items.map((t: Task) => <TaskRow key={t.id} crm={crm} t={t} />) : <p className="empty">Nothing here.</p>}</div>{pp.bar}</>; })()}
    </main>
  );
}
