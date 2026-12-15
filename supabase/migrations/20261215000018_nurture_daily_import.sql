-- Nurture: remember when the source sheet was last copied into the CRM (daily import).
alter table public.nurture_settings add column if not exists sheet_imported_at timestamptz;
