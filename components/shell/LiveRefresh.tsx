'use client';
// For everyone on the team: every minute, checks whether new deals reached the database since this page loaded
// (Jotform, Gmail, sheet, a teammate). If so, a bar at the top says "New deals arrived, click to see".
// The page never reloads by itself (user, 12/19): it reloads only when someone clicks that bar.
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useSession } from '@/components/auth/SessionProvider';

const EVERY = 60_000;

export function LiveRefresh() {
  const session = useSession();
  const sb = useMemo(() => createClient(), []);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!session || session.memberId === 'dev-no-auth') return;
    const since = new Date().toISOString();
    let stop = false;
    const check = async () => {
      if (stop || document.visibilityState !== 'visible') return;
      try {
        const { count: n } = await sb.from('deals').select('id', { count: 'exact', head: true }).gt('created_at', since);
        if (!stop) setCount(n || 0);
      } catch { /* try again next time */ }
    };
    const t = setInterval(check, EVERY);
    const vis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', vis);
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [sb, session]);

  if (!count) return null;
  return (
    <button className="btn pri" onClick={() => location.reload()}
      style={{ position: 'fixed', top: 10, left: '50%', transform: 'translateX(-50%)', zIndex: 60, fontWeight: 700, boxShadow: '0 4px 16px rgb(0 0 0/.3)' }}>
      {count === 1 ? 'New deal arrived' : `${count} new deals arrived`}, click to see
    </button>
  );
}
