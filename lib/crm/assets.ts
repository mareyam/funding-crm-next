'use client';
import type { SupabaseClient } from '@supabase/supabase-js';

// Stores deal documents in the private Supabase Storage bucket `deal-documents`.
// Path: <workspace id>/<deal id>/<doc key>-<time>-<file name>. Storage rules let a user read or
// write a path only if they can see that deal, so agents only reach files on their own deals.
// The engine calls upload(file, {deal, key}) and opens files at /_blob/<path>.
import { BUCKET } from './bucket';

const safe = (n: string) => n.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120) || 'file';
const typeOf = (f: File) => f.type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : 'application/octet-stream');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createAssets(sb: SupabaseClient, ws: string, dealIds: Map<string, string>) {
  return {
    async upload(file: File, where: { deal: string; key: string }) {
      // a brand-new deal gets its database id on its first save, a moment after it is created
      let dealId = dealIds.get(where.deal);
      for (let i = 0; !dealId && i < 10; i++) { await wait(500); dealId = dealIds.get(where.deal); }
      if (!dealId) throw new Error('the deal has not been saved yet, try again in a moment');
      const path = `${ws}/${dealId}/${safe(where.key)}-${Date.now()}-${safe(file.name)}`;
      const contentType = typeOf(file);
      const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType, upsert: false });
      if (error) throw new Error(error.message);
      return { id: path, contentType, sizeBytes: file.size };
    },
  };
}
