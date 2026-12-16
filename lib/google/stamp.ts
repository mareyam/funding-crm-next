// Notes on the deal where its newest data came in from (Sheet, Gmail or Jotform), for the source tags in the CRM.
// Reads the deal's extra right before writing, so other extra fields are kept.
type Sb = any;
export type InSource = 'Sheet' | 'Gmail' | 'Jotform';
export async function stampIn(sb: Sb, dealId: string, by: InSource, what = '') {
  try {
    const { data } = await sb.from('deals').select('extra').eq('id', dealId).maybeSingle();
    if (!data) return;
    await sb.from('deals').update({ extra: { ...(data.extra || {}), lastIn: { by, at: new Date().toISOString(), ...(what ? { what: what.slice(0, 160) } : {}) } } }).eq('id', dealId);
  } catch { /* a missing tag never stops a sync */ }
}
