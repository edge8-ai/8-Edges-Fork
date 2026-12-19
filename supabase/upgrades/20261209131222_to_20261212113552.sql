-- fork-schema-upgrade: 20261209131222 -> 20261212113552
-- GENERATED FILE: do not edit by hand. Produced by scripts/gen-fork-schema.mjs
-- in the upstream repository, as the DDL that takes a database built from
-- 01-schema.sql version 20261209131222 (then 02-rebrand.sql) to version 20261212113552.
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

CREATE TABLE "company_os"."coach_profiles" (
  "id"                   uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "company_id"           uuid                     NOT NULL,
  "primary_person_id"    uuid,
  "stage"                text                     NOT NULL DEFAULT 'lead'::text,
  "stage_changed_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "lost_reason"          text,
  "source"               text,
  "framework"            text,
  "network"              text,
  "area_served"          text,
  "coach_count"          integer,
  "active_clients"       integer,
  "client_profile"       text,
  "engagement_model"     text,
  "tools"                text,
  "ai_stance"            text,
  "audience"             text,
  "terms"                text,
  "system_built"         boolean                  NOT NULL DEFAULT false,
  "ai_officer_certified" boolean                  NOT NULL DEFAULT false,
  "next_step"            text,
  "next_step_date"       date,
  "owner_id"             uuid,
  "notes"                text,
  "created_at"           timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"           timestamp with time zone NOT NULL DEFAULT now(),
  "archived_at"          timestamp with time zone,
  "archived_by"          uuid,
  CONSTRAINT "coach_profiles_active_clients_check" CHECK (((active_clients IS NULL) OR (active_clients >= 0))),
  CONSTRAINT "coach_profiles_coach_count_check" CHECK (((coach_count IS NULL) OR (coach_count >= 1))),
  CONSTRAINT "coach_profiles_company_id_key" UNIQUE (company_id),
  CONSTRAINT "coach_profiles_pkey" PRIMARY KEY (id),
  CONSTRAINT "coach_profiles_source_check"
    CHECK
    (((source IS NULL) OR (source = ANY (ARRAY['coach_intro'::text, 'client_intro'::text, 'referral'::text, 'network'::text, 'event'::text, 'inbound'::text, 'research'::text,
    'other'::text])))),
  CONSTRAINT "coach_profiles_stage_check" CHECK ((stage = ANY (ARRAY['lead'::text, 'qualify'::text, 'proposal'::text, 'agreement'::text, 'first_sale'::text, 'lost'::text]))),
  CONSTRAINT "coach_profiles_terms_check" CHECK (((terms IS NULL) OR (terms = ANY (ARRAY['commission'::text, 'reciprocal'::text, 'both'::text]))))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."coach_profiles" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."coach_profiles"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "company_os"."coach_profiles"
  ADD CONSTRAINT "coach_profiles_archived_by_fkey" FOREIGN KEY (archived_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."coach_profiles"
  ADD CONSTRAINT "coach_profiles_company_id_fkey" FOREIGN KEY (company_id) REFERENCES company_os.companies(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."coach_profiles"
  ADD CONSTRAINT "coach_profiles_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."coach_profiles"
  ADD CONSTRAINT "coach_profiles_primary_person_id_fkey" FOREIGN KEY (primary_person_id) REFERENCES company_os.people(id) ON DELETE SET NULL;

CREATE INDEX coach_profiles_stage_idx ON company_os.coach_profiles USING btree (stage, stage_changed_at DESC)
  WHERE (archived_at IS NULL);

COMMENT ON COLUMN "company_os"."coach_profiles"."active_clients" IS 'How many client companies they coach today, as they told us.';

COMMENT ON COLUMN "company_os"."coach_profiles"."ai_officer_certified" IS 'True once the lead coach holds the AI Officer certificate.';

COMMENT ON COLUMN "company_os"."coach_profiles"."ai_stance" IS 'What they do about AI with clients today, in words.';

COMMENT ON COLUMN "company_os"."coach_profiles"."archived_at" IS 'When it was taken off the list (a duplicate or a mistake); null while live. Archived rather than deleted.';

COMMENT ON COLUMN "company_os"."coach_profiles"."archived_by" IS 'The person who archived it.';

COMMENT ON COLUMN "company_os"."coach_profiles"."area_served" IS 'Where their clients are: cities, states or countries, in words.';

COMMENT ON COLUMN "company_os"."coach_profiles"."audience" IS 'Their reach beyond clients: newsletter, podcast, books, talks.';

COMMENT ON COLUMN "company_os"."coach_profiles"."client_profile" IS 'The clients they serve: size and industries, in words.';

COMMENT ON COLUMN "company_os"."coach_profiles"."coach_count" IS 'How many coaches work in the practice; 1 is a solo coach.';

COMMENT ON COLUMN "company_os"."coach_profiles"."company_id" IS 'The coaching practice (companies.id); a solo coach is a practice of one. One profile per company.';

COMMENT ON COLUMN "company_os"."coach_profiles"."created_at" IS 'Insert timestamp.';

COMMENT ON COLUMN "company_os"."coach_profiles"."engagement_model" IS 'How they sell and run coaching (subscription, meeting rhythm, days sold), in words.';

COMMENT ON COLUMN "company_os"."coach_profiles"."framework" IS 'The method they coach with, as its owner names it (EOS, Scaling Up, Metronomics, Pinnacle, System and Soul, their own).';

COMMENT ON COLUMN "company_os"."coach_profiles"."id" IS 'Synthetic primary key.';

COMMENT ON COLUMN "company_os"."coach_profiles"."lost_reason" IS 'Why it was lost, in a sentence; null unless stage is lost.';

COMMENT ON COLUMN "company_os"."coach_profiles"."network" IS 'The coach network or certifying body they belong to, when there is one.';

COMMENT ON COLUMN "company_os"."coach_profiles"."next_step" IS 'The next action with this practice, in a sentence.';

COMMENT ON COLUMN "company_os"."coach_profiles"."next_step_date" IS 'The day the next step is due.';

COMMENT ON COLUMN "company_os"."coach_profiles"."notes" IS 'Free text from whoever keeps the record.';

COMMENT ON COLUMN "company_os"."coach_profiles"."owner_id" IS 'The team member who owns the relationship (people.id).';

COMMENT ON COLUMN "company_os"."coach_profiles"."primary_person_id" IS 'The lead coach we talk to (people.id); the other coaches are people linked to the company through person_companies.';

COMMENT ON COLUMN "company_os"."coach_profiles"."source" IS 'How we came to them. Valid values: [coach_intro, client_intro, referral, network, event, inbound, research, other]';

COMMENT ON COLUMN "company_os"."coach_profiles"."stage" IS 'Where the practice stands in the coach pipeline: lead (on the list, no conversation yet), qualify (a real conversation has happened), proposal (the partner offer is with them), agreement (how we work together is agreed), first_sale (their first referred deal is won; the win for this pipeline), lost (not going ahead). Valid values: [lead, qualify, proposal, agreement, first_sale, lost]';

COMMENT ON COLUMN "company_os"."coach_profiles"."stage_changed_at" IS 'When the stage last changed, set by the writer.';

COMMENT ON COLUMN "company_os"."coach_profiles"."system_built" IS 'True once we have built or installed a system for the practice itself. Optional and independent of the stage.';

COMMENT ON COLUMN "company_os"."coach_profiles"."terms" IS 'What the practice gets for a referral: commission (a share of the work), reciprocal (referrals back, no money), both. Null until agreed. Valid values: [commission, reciprocal, both]';

COMMENT ON COLUMN "company_os"."coach_profiles"."tools" IS 'The software they run clients on and anything they have built themselves.';

COMMENT ON COLUMN "company_os"."coach_profiles"."updated_at" IS 'Last change, set by the writer.';

COMMENT ON TABLE "company_os"."coach_profiles" IS 'One row is: one coaching practice we are building a referral partnership with: what we know about the practice and where it stands in the coach pipeline. [master · Customers & partners | tier 3 support | active]';

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."coach_profiles" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."coach_profiles" TO "service_role";

GRANT SELECT ON TABLE "company_os"."coach_profiles" TO "supabase_read_only_user";
