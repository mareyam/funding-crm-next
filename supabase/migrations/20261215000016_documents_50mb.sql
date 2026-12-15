-- Funding CRM: deal documents up to 50 MB each (was 25 MB). Bank statements stay at 3 (bs1..bs3).
update storage.buckets set file_size_limit = 52428800 where id = 'deal-documents';  -- 50 MB
