-- Allow unlimited bank statement slots (bs1, bs2, ..., bs99+) and stips in documents.doc_key.
-- Existing data is not changed; bs1-bs4 files already stored in blobsRest will be migrated
-- to the documents table by the CRM's sync on next save.
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_doc_key_check;
ALTER TABLE documents ADD CONSTRAINT documents_doc_key_check
  CHECK (doc_key IN ('app','dl','vc','eq','tax','pl','ds','ar','stips') OR doc_key ~ '^bs[0-9]+$');
