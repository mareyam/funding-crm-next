'use client';
import { timelineState } from '@/lib/crm/store';

/** "Loading timeline…", or the error with a Retry button. Shows nothing once the timeline is here. `wait`: it is not here, whatever the old system says. */
export function TimelineNote({ wait }: { wait?: boolean }) {
  const s = wait ? 'loading' : timelineState();
  if (s === 'ready') return null;
  if (s === 'loading') return <p className="mute" role="status" style={{ margin: 0 }}>Loading timeline…</p>;
  return (
    <p role="alert" style={{ margin: 0 }}>Could not load the timeline.{' '}
      <button type="button" className="btn sm" onClick={() => window.__CRM_BOOT?.timeline?.retry()}>Retry</button></p>
  );
}
