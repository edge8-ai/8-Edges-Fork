-- fork-schema-upgrade: 20261123052029 -> 20261128120000
-- Written by hand, not by scripts/gen-fork-schema.mjs: the generator's delta
-- step needs two throwaway Docker databases, which the authoring machine could
-- not run. CI's fork job proves it: it replays the baseline plus every delta
-- and requires a pg_dump equal to a fresh install of 01-schema.sql version
-- 20261128120000. Apply with scripts/fork-upgrade.sh, which runs it in one
-- transaction and records the new version; README Step 3b.
--
-- What changed upstream (equipment purchases): migration 20261128120000 adds
-- five nullable columns to company_os.equipment_requests (when the purchase was
-- ordered and by whom, the item it became, and the red invoice number and PDF
-- path), each with a comment, and a foreign key to company_os.equipment. No row
-- is written; existing rows take nulls.

alter table company_os.equipment_requests
  add column if not exists ordered_at timestamptz,
  add column if not exists ordered_by text,
  add column if not exists equipment_id uuid,
  add column if not exists invoice_number text,
  add column if not exists invoice_file_path text;

alter table company_os.equipment_requests
  add constraint equipment_requests_equipment_id_fkey
    foreign key (equipment_id) references company_os.equipment(id) on delete set null;

comment on column company_os.equipment_requests.ordered_at is 'When the accountant paid the vendor by company bank transfer and marked the approved request ordered; null until then.';
comment on column company_os.equipment_requests.ordered_by is 'Email of the person who marked the request ordered.';
comment on column company_os.equipment_requests.equipment_id is 'The register item (company_os.equipment) the request became when it was fulfilled; null until then.';
comment on column company_os.equipment_requests.invoice_number is 'The red invoice (hóa đơn đỏ) number the vendor issued in Edge8''s name for this purchase; null until it is uploaded.';
comment on column company_os.equipment_requests.invoice_file_path is 'Path of the red invoice PDF in the private equipment-invoices bucket; null until it is uploaded.';
