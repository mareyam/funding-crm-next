/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { after } from 'next/server';
import { queueClient } from '@/lib/jobs/queue';
import { writeFundingBook } from '@/lib/google/fundingBookWrite';
import { workspaceToken } from '@/lib/google/server';
import { tellErrors } from '@/lib/alerts/errors';
import { psfForFunding } from '@/lib/google/psf';

/** Write the Funding Book right after a funding was saved, without making the person wait. The hourly job catches anything missed. */
export function bookAfter(userId: string, fundedDeal?: string) {
  after(async () => {
    try {
      const sb: any = queueClient();
      if (!sb) return;
      const { data: me } = await sb.from('members').select('workspace_id').eq('user_id', userId).eq('active', true).limit(1).maybeSingle();
      if (!me) return;
      // a deal just marked funded: its PSF email may have come before (first, so the Funding Book row gets the amount too)
      if (fundedDeal) {
        try { const { token } = await workspaceToken(sb, me.workspace_id); await psfForFunding(sb, me.workspace_id, token, fundedDeal); }
        catch (e) { console.error('[psf]', (e as Error).message); await tellErrors(sb, me.workspace_id, 'PSF for a new funding', [`${fundedDeal}: ${(e as Error).message}`]); }
      }
      await writeFundingBook(sb, me.workspace_id);
    } catch (e) { console.error('[funding book]', (e as Error).message); }
  });
}
