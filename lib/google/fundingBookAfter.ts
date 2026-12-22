/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { after } from 'next/server';
import { queueClient } from '@/lib/jobs/queue';
import { writeFundingBook } from '@/lib/google/fundingBookWrite';

/** Write the Funding Book right after a funding was saved, without making the person wait. The hourly job catches anything missed. */
export function bookAfter(userId: string) {
  after(async () => {
    try {
      const sb: any = queueClient();
      if (!sb) return;
      const { data: me } = await sb.from('members').select('workspace_id').eq('user_id', userId).eq('active', true).limit(1).maybeSingle();
      if (me) await writeFundingBook(sb, me.workspace_id);
    } catch (e) { console.error('[funding book]', (e as Error).message); }
  });
}
