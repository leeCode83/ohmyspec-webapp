-- Document import spec (2026-11-28) — schema delta. No new tables, columns,
-- or RPCs: the INSERT grant and membership policies from the document-crud
-- migration already cover the import write path.
--
-- file_type was deliberately a CHECK, not an enum, for exactly this
-- one-line widening. The original inline constraint carries Postgres'
-- auto-name; re-create it with the same name to keep it stable.
alter table public.documents drop constraint documents_file_type_check;

alter table public.documents add constraint documents_file_type_check
  check (file_type in ('md','docx','pdf','xlsx','csv'));

-- Imported extractions cap at 4 MB of markdown (import spec: DB CHECK is
-- the belt over the client's fail-fast). Native rows are exempt — native
-- autosave is a later milestone and must not inherit this cap. Named so
-- errors.ts can key its friendly message on it (house pattern:
-- documents_title_valid).
alter table public.documents add constraint documents_imported_content_cap
  check (source = 'native' or octet_length(content_md) <= 4194304);
