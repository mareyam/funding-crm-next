'use client';
import { createContext, useContext, useSyncExternalStore } from 'react';

// UI phase: the CRM data still lives in the original engine (browser localStorage).
// The engine exposes window.__CRM (live state + the original helper functions, so every
// number and date format is identical) and fires 'crm:change' whenever data or the view changes.
// In the Supabase phase this hook is replaced by server data; components keep the same shape.

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Deal = any;
export type Lead = any;
export type Task = any;
export type Stage = { id: string; name: string; type: 'open' | 'won' | 'lost'; prob: number };

export type CrmHelpers = {
  esc(v: unknown): string;
  money(n: number): string;
  short(n: number): string;
  ago(t: number): string;
  fdate(t: number): string;
  parseDay(s: string): number;
  startDay(t: number): number;
  localISO(t: number): string;
  pl(n: number, w: string): string;
  stage(id: string): Stage;
  sIdx(id: string): number;
  open(d: Deal): boolean;
  user(id: string): { id?: string; name: string; color: string };
  initials(n: string): string;
  deal(id: string): Deal | undefined;
  lender(id: string): any;
  need(d: Deal): string[];
  missing(d: Deal): string[];
  last(d: Deal): number;
  stalled(d: Deal): boolean;
  estComm(d: Deal): number;
  paper(d: Deal): { g: string | null; why: string };
  docsFor(p: string): string[];
  allContacts(): any[];
  calEvents(): { day: string; txt: string; c: string; h: string; kind: string }[];
  conn(k: string): boolean;
  first(n: string): string;
};

export type Crm = {
  S: any;
  v: number;
  h: CrmHelpers;
  c: { DAY: number; DOCS: Record<string, string>; PRODUCTS: string[]; DAYN: string[] };
  ui: { setCalSel(v: string): void; getCalSel(): string; openDeal(id: string, tab?: string, hist?: string): void; getDealTab(): string; getHistF(): string; applySuggestion(x: any): string; getRunF(): string; getSetTab(): string; getMkTab(): string; defNumber(): string; blob(id: string): { url: string; type: string } | null; cop(): { open: boolean; deal: { id: string; business: string } | null; hist: { label: string; a: string }[]; qs: [string, string][] }; getSmsSel(): string; aud(): [string, string, any[]][]; audName(k: string): string; audCount(k: string): number; getAuditQ(): string; integrations(): [string, string, string][]; wfDef(id: string): any; trig(k: string): string; notifs(): { k: string; t: number; txt: string; h: string; c: string }[]; search(q: string): [string, string, string][]; markAllRead(): void; setupFlag(k: string): void };
  render(): void;
};

declare global {
  interface Window {
    __CRM?: Crm;
    __crmNav?: (path: string) => void;
  }
}

function subscribe(cb: () => void) {
  window.addEventListener('crm:change', cb);
  window.addEventListener('crm:ready', cb);
  return () => {
    window.removeEventListener('crm:change', cb);
    window.removeEventListener('crm:ready', cb);
  };
}
const snapshot = () => (typeof window === 'undefined' || !window.__CRM ? -1 : window.__CRM.v);

/** Live CRM state. Returns null until the data has loaded (server render and first paint). */
export function useCrm(): Crm | null {
  const v = useSyncExternalStore(subscribe, snapshot, () => -1);
  return v < 0 ? null : (window.__CRM as Crm);
}

/** Deal timelines load after the CRM opens: 'loading', then 'ready' (or 'error' until a retry works). Pages redraw on every change. */
export const timelineState = () => (typeof window === 'undefined' ? 'ready' : window.__CRM_BOOT?.timeline?.state ?? 'ready');

/** On the fast deal page (lib/crm/quick.ts): true until the old system is here, which does all the saving. The buttons that need it wait. */
export const Waiting = createContext(false);
export const useWaiting = () => useContext(Waiting);

/* ---- Owner view / My view scope, shared by Home and Deals (same as the original's `mine`). */
let mine = false;
const scopeSubs = new Set<() => void>();
export function setMine(v: boolean) {
  mine = v;
  scopeSubs.forEach(f => f());
}
export function useMine(): boolean {
  return useSyncExternalStore(
    cb => {
      scopeSubs.add(cb);
      return () => scopeSubs.delete(cb);
    },
    () => mine,
    () => false,
  );
}
