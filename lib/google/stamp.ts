// Notes on the deal where its newest data came in from (Sheet, Gmail or Jotform), for the source tags in the CRM.
// Reads the deal's extra right before writing, so other extra fields are kept.
type Sb = any;
/** Changes the deal's extra without losing what someone else saves at the same moment: if the deal changed between
 *  reading and writing, it is read again and the change is worked out again. row: other columns saved with it. */
export async function changeExtra(sb: Sb, dealId: string, change: (extra: any) => any, row: Record<string, unknown> = {}): Promise<any> {
  for (let i = 0; i < 8; i++) {
    const { data: d, error } = await sb.from('deals').select('extra, updated_at').eq('id', dealId).single();
    if (error) throw new Error(`deal: ${error.message}`);
    const r = await sb.from('deals').update({ ...row, extra: change(d.extra || {}) }).eq('id', dealId).eq('updated_at', d.updated_at).select('*').maybeSingle();
    if (r.error) throw new Error(`deal: ${r.error.message}`);
    if (r.data) return r.data;
    await new Promise((z) => setTimeout(z, 40 + Math.random() * 120 * (i + 1)));
  }
  throw new Error('The deal kept changing while it was being saved.');
}
export type InSource = 'Sheet' | 'Gmail' | 'Jotform';
export async function stampIn(sb: Sb, dealId: string, by: InSource, what = '') {
  try {
    await changeExtra(sb, dealId, (extra) => ({ ...extra, lastIn: { by, at: new Date().toISOString(), ...(what ? { what: what.slice(0, 160) } : {}) } }));
  } catch { /* a missing tag never stops a sync */ }
}
