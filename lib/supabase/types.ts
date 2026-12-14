import type { Database } from './database.types';
type T = Database['public']['Tables'];
export type Row<K extends keyof T> = T[K]['Row'];
export type Insert<K extends keyof T> = T[K]['Insert'];
export type Update<K extends keyof T> = T[K]['Update'];
export type DealRow = Row<'deals'>;
export type LeadRow = Row<'leads'>;
export type LenderRow = Row<'lenders'>;
export type MemberRow = Row<'members'>;
