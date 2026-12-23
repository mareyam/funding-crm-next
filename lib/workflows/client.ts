/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared by the workflow screens (browser side).
export type WfStep = { id: string; kind: 'email' | 'wait' | 'remove'; subject: string; body: string; wait_minutes: number; workdays?: boolean }; // workdays: the wait counts Monday to Friday only
export async function wfGet(q = '') {
  const r = await fetch('/api/workflows' + q, { cache: 'no-store' }), j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
  return j;
}
export async function wfPost(action: string, extra: any = {}) {
  const r = await fetch('/api/workflows', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) }), j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
  return j;
}
/** Saves the shared details of the template emails. */
export async function saveFill(fill: Record<string, string>) {
  const r = await fetch('/api/nurture', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'settings', fill }) }), j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
}
export const UNITS = [['minutes', 1], ['hours', 60], ['days', 1440]] as const;
/** 4320 -> [3, 1440] (3 days) */
export const splitWait = (m: number): [number, number] => (m && m % 1440 === 0 ? [m / 1440, 1440] : m && m % 60 === 0 ? [m / 60, 60] : m ? [m, 1] : [0, 1440]);
export const waitText = (m: number, workdays?: boolean) => { const [n, u] = splitWait(m), name = workdays ? 'workdays' : UNITS.find((x) => x[1] === u)![0]; return m ? `Wait ${n} ${n === 1 ? name.slice(0, -1) : name}` : 'Wait (choose how long)'; };
export const STATUS: Record<string, [string, string]> = { draft: ['Draft', ''], active: ['Active', 'b-good'], paused: ['Paused', 'b-warn'] };
export const PERSON: Record<string, [string, string]> = { active: ['In workflow', 'b-good'], paused: ['Paused', 'b-warn'], finished: ['Finished', ''], removed: ['Removed', ''], replied: ['Replied', 'b-warn'], opted_out: ['Opted out', 'b-bad'], stopped: ['Stopped', ''], failed: ['On hold', 'b-bad'] };
