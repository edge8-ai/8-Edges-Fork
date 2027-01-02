-- fork-schema-upgrade: 20261223114949 -> 20261229125504
-- GENERATED FILE: do not edit by hand. Produced by scripts/gen-fork-schema.mjs
-- in the upstream repository, as the DDL that takes a database built from
-- 01-schema.sql version 20261223114949 (then 02-rebrand.sql) to version 20261229125504.
-- Apply with scripts/fork-upgrade.sh, which runs it in one transaction and
-- records the new version; README Step 3b. Reference data is not here: a fresh
-- install inserts it once, and an upgraded database keeps its own rows.
--

-- The extensions 00-prereqs.sql creates, for a database built before one joined it.
create extension if not exists citext with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists btree_gist with schema extensions;

ALTER TABLE "company_os"."leave_adjustments"
  DROP CONSTRAINT "leave_adjustments_leave_type_check";

ALTER TABLE "company_os"."reimbursement_claim_items"
  DROP CONSTRAINT "reimbursement_claim_items_lost_receipt_abroad";

ALTER TABLE "company_os"."time_off"
  DROP CONSTRAINT "time_off_leave_type_check";

CREATE TABLE "htt"."session_prompts" (
  "session_id" text                     NOT NULL,
  "sent_at"    timestamp with time zone NOT NULL,
  "person_id"  uuid,
  "repo_id"    uuid,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "session_prompts_pkey" PRIMARY KEY (session_id, sent_at),
  CONSTRAINT "session_prompts_session_id_check" CHECK (((length(session_id) >= 8) AND (length(session_id) <= 64)))
);

ALTER TABLE "htt"."session_prompts"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "company_os"."leave_policies"
  ADD COLUMN "leave_types" jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "company_os"."reimbursement_claim_items"
  ADD COLUMN "notes" text;

ALTER TABLE "company_os"."reimbursement_claim_items"
  ADD COLUMN "typed_by_hand" boolean NOT NULL DEFAULT false;

ALTER TABLE "company_os"."leave_adjustments"
  ADD CONSTRAINT "leave_adjustments_leave_type_check"
    CHECK
    ((leave_type = ANY (ARRAY['vacation'::text, 'sick'::text, 'sick_social_insurance'::text, 'wedding'::text, 'personal'::text, 'parental'::text, 'bereavement'::text,
    'unpaid'::text, 'public_holiday'::text, 'other'::text])));

ALTER TABLE "company_os"."leave_policies"
  ADD CONSTRAINT "leave_policies_leave_types_check" CHECK ((jsonb_typeof(leave_types) = 'array'::text));

ALTER TABLE "company_os"."time_off"
  ADD CONSTRAINT "time_off_leave_type_check"
    CHECK
    ((leave_type = ANY (ARRAY['vacation'::text, 'sick'::text, 'sick_social_insurance'::text, 'wedding'::text, 'personal'::text, 'parental'::text, 'bereavement'::text,
    'unpaid'::text, 'public_holiday'::text, 'other'::text])));

ALTER TABLE "htt"."session_prompts"
  ADD CONSTRAINT "session_prompts_person_id_fkey" FOREIGN KEY (person_id) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "htt"."session_prompts"
  ADD CONSTRAINT "session_prompts_repo_id_fkey" FOREIGN KEY (repo_id) REFERENCES htt.repos(id) ON DELETE CASCADE;

CREATE INDEX session_prompts_person_repo_sent_idx ON htt.session_prompts USING btree (person_id, repo_id, sent_at);

COMMENT ON COLUMN "company_os"."leave_policies"."leave_types" IS 'Leave types this policy offers, in the order people see them, as a JSON array of {type, label, note}: type is a time_off.leave_type value, label the name shown, note one line on what it does. An empty array offers every type under its usual name.';

COMMENT ON COLUMN "company_os"."reimbursement_claim_items"."lost_receipt_note" IS 'The owner''s written explanation for having no receipt: one lost abroad, or a bank transfer that stands on its own as the proof. The app allows it in Vietnam only on such a transfer.';

COMMENT ON COLUMN "company_os"."reimbursement_claim_items"."notes" IS 'Anything the owner wants the checker to know that the other fields do not say, in their own words. Optional; null when they wrote nothing, which includes every item from before this column.';

COMMENT ON COLUMN "company_os"."reimbursement_claim_items"."typed_by_hand" IS 'Whether the owner filled the item in on the form rather than dropping a file to be read, so Edit opens the whole form even when a file is attached. False on every item from before this column.';

COMMENT ON COLUMN "htt"."session_prompts"."created_at" IS 'Row creation time.';

COMMENT ON COLUMN "htt"."session_prompts"."person_id" IS 'FK to people; resolved from the email of the Claude account. Null when nobody claims that email.';

COMMENT ON COLUMN "htt"."session_prompts"."repo_id" IS 'FK to htt.repos; the repo the session was opened in. Null when it was opened outside a repo.';

COMMENT ON COLUMN "htt"."session_prompts"."sent_at" IS 'When the message was sent, by the clock of the machine Claude ran on.';

COMMENT ON COLUMN "htt"."session_prompts"."session_id" IS 'Claude Code session UUID, lower case; matches pull_requests.session_id. Primary key with sent_at, so a repeated delivery adds nothing.';

COMMENT ON TABLE "htt"."session_prompts" IS 'One message in a Claude Code session: when, on whose account and on which repo, never what it said. Turns Claude starts on its own are reported the same way. Read only by the token count on trial; it must not feed man_hour_entries.';

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "htt"."session_prompts" TO "postgres";

GRANT INSERT, SELECT ON TABLE "htt"."session_prompts" TO "service_role";
