-- fork-schema-upgrade: 20261212113552 -> 20261223114949
-- GENERATED FILE: do not edit by hand. Produced by scripts/gen-fork-schema.mjs
-- in the upstream repository, as the DDL that takes a database built from
-- 01-schema.sql version 20261212113552 (then 02-rebrand.sql) to version 20261223114949.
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

SET local check_function_bodies = off;

DROP INDEX "company_os"."affiliate_commissions_source_event_source_ref_key";

ALTER TABLE "company_os"."ai_calls"
  DROP CONSTRAINT "ai_calls_provider_check";

CREATE TABLE "company_os"."academy_courses" (
  "slug"         text                     NOT NULL,
  "published"    jsonb,
  "version"      integer                  NOT NULL DEFAULT 0,
  "published_at" timestamp with time zone,
  "published_by" uuid,
  "draft"        jsonb,
  "draft_at"     timestamp with time zone,
  "draft_by"     uuid,
  "created_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "academy_courses_pkey" PRIMARY KEY (slug),
  CONSTRAINT "academy_courses_slug_check" CHECK ((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)),
  CONSTRAINT "academy_courses_version_check" CHECK ((version >= 0))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."academy_courses" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."academy_courses"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_checks" (
  "id"         bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "checked_at" timestamp with time zone NOT NULL DEFAULT now(),
  "check_key"  text                     NOT NULL,
  "scope"      text                     NOT NULL,
  "expected"   integer,
  "actual"     integer,
  "ok"         boolean                  NOT NULL,
  "detail"     jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT "property_checks_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_checks" FROM "chatbot_reader", "chatbot_writer";

-- The identity column's sequence is created with the default privileges too.
DO $$ BEGIN EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM "chatbot_writer"', pg_get_serial_sequence('"company_os"."property_checks"', 'id')); END $$;

GRANT SELECT,USAGE ON SEQUENCE "company_os"."property_checks_id_seq" TO "chatbot_writer";

ALTER TABLE "company_os"."property_checks"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_connections" (
  "system"                  text                     NOT NULL,
  "account_id"              text,
  "access_token"            text,
  "refresh_token"           text,
  "access_token_expires_at" timestamp with time zone,
  "scope"                   text                     NOT NULL DEFAULT ''::text,
  "connected_by"            uuid,
  "connected_at"            timestamp with time zone NOT NULL DEFAULT now(),
  "last_refreshed_at"       timestamp with time zone,
  "created_at"              timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"              timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_connections_pkey" PRIMARY KEY (system),
  CONSTRAINT "property_connections_system_check" CHECK ((length(btrim(system)) > 0))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_connections" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_connections"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_contacts" (
  "id"                text                     NOT NULL,
  "reference"         text,
  "name"              text,
  "email"             text,
  "phone"             text,
  "is_owner"          boolean                  NOT NULL DEFAULT false,
  "is_tenant"         boolean                  NOT NULL DEFAULT false,
  "is_supplier"       boolean                  NOT NULL DEFAULT false,
  "is_archived"       boolean                  NOT NULL DEFAULT false,
  "archived_at"       timestamp with time zone,
  "gone_at"           timestamp with time zone,
  "source_change"     bigint,
  "source_updated_at" timestamp with time zone,
  "synced_at"         timestamp with time zone NOT NULL DEFAULT now(),
  "changed_at"        timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_contacts_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_contacts" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_contacts"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_done" (
  "item_id"       text                     NOT NULL,
  "kind"          text                     NOT NULL,
  "source_id"     text                     NOT NULL,
  "for_member_id" text                     NOT NULL,
  "done_by"       uuid,
  "done_at"       timestamp with time zone NOT NULL DEFAULT now(),
  "still_open_at" timestamp with time zone,
  CONSTRAINT "property_done_pkey" PRIMARY KEY (item_id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_done" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_done"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_groups" (
  "name"        text                     NOT NULL,
  "kind"        text                     NOT NULL,
  "label"       text,
  "position"    integer                  NOT NULL DEFAULT 0,
  "is_backstop" boolean                  NOT NULL DEFAULT false,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_groups_kind_check" CHECK ((kind = ANY (ARRAY['team'::text, 'pod'::text, 'none'::text]))),
  CONSTRAINT "property_groups_label_check" CHECK (((label IS NULL) OR (length(btrim(label)) > 0))),
  CONSTRAINT "property_groups_name_check" CHECK ((length(btrim(name)) > 0)),
  CONSTRAINT "property_groups_pkey" PRIMARY KEY (name)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_groups" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_groups"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_inspections" (
  "id"                text                     NOT NULL,
  "unit_id"           text,
  "manager_id"        text,
  "kind"              text,
  "state"             text                     NOT NULL,
  "source_status"     text,
  "starts_at"         timestamp with time zone,
  "due_on"            date,
  "closed_at"         timestamp with time zone,
  "is_published"      boolean                  NOT NULL DEFAULT false,
  "gone_at"           timestamp with time zone,
  "content_hash"      text,
  "source_change"     bigint,
  "source_updated_at" timestamp with time zone,
  "synced_at"         timestamp with time zone NOT NULL DEFAULT now(),
  "changed_at"        timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_inspections_pkey" PRIMARY KEY (id),
  CONSTRAINT "property_inspections_state_check" CHECK ((state = ANY (ARRAY['booked'::text, 'held'::text, 'closed'::text, 'unknown'::text])))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_inspections" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_inspections"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_item_dates" (
  "item_id"   text NOT NULL,
  "item_date" date NOT NULL,
  "seen_on"   date NOT NULL,
  CONSTRAINT "property_item_dates_pkey" PRIMARY KEY (item_id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_item_dates" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_item_dates"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_jobs" (
  "id"                text                     NOT NULL,
  "unit_id"           text,
  "manager_id"        text,
  "number"            integer,
  "summary"           text,
  "state"             text                     NOT NULL,
  "source_status"     text,
  "rank"              smallint,
  "opened_at"         timestamp with time zone,
  "due_on"            date,
  "closed_at"         timestamp with time zone,
  "gone_at"           timestamp with time zone,
  "source_change"     bigint,
  "source_updated_at" timestamp with time zone,
  "synced_at"         timestamp with time zone NOT NULL DEFAULT now(),
  "changed_at"        timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_jobs_pkey" PRIMARY KEY (id),
  CONSTRAINT "property_jobs_rank_check" CHECK (((rank >= 0) AND (rank <= 3))),
  CONSTRAINT "property_jobs_state_check" CHECK ((state = ANY (ARRAY['open'::text, 'quoted'::text, 'closed'::text, 'unknown'::text])))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_jobs" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_jobs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_member_links" (
  "member_id"  text                     NOT NULL,
  "kind"       text                     NOT NULL,
  "alias_of"   text,
  "note"       text                     NOT NULL DEFAULT ''::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_member_links_alias_names_one" CHECK (((kind = 'alias'::text) = (alias_of IS NOT NULL))),
  CONSTRAINT "property_member_links_kind_check" CHECK ((kind = ANY (ARRAY['shared'::text, 'alias'::text]))),
  CONSTRAINT "property_member_links_not_itself" CHECK ((alias_of IS DISTINCT FROM member_id)),
  CONSTRAINT "property_member_links_pkey" PRIMARY KEY (member_id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_member_links" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_member_links"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_members" (
  "id"           text                     NOT NULL,
  "name"         text,
  "email"        text,
  "groups"       text[]                   NOT NULL DEFAULT '{}'::text[],
  "job_title"    text,
  "person_id"    uuid,
  "is_present"   boolean                  NOT NULL DEFAULT true,
  "content_hash" text,
  "synced_at"    timestamp with time zone NOT NULL DEFAULT now(),
  "changed_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_members_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_members" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_members"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_parked" (
  "member_id" text                     NOT NULL,
  "item_id"   text                     NOT NULL,
  "until_on"  date                     NOT NULL,
  "parked_by" uuid                     NOT NULL,
  "parked_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_parked_pkey" PRIMARY KEY (member_id, item_id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_parked" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_parked"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_rules" (
  "rule_key"   text                     NOT NULL,
  "version"    integer                  NOT NULL,
  "status"     text                     NOT NULL,
  "title"      text                     NOT NULL,
  "plain"      text                     NOT NULL,
  "settings"   jsonb                    NOT NULL,
  "sources"    jsonb                    NOT NULL DEFAULT '[]'::jsonb,
  "note"       text                     NOT NULL DEFAULT ''::text,
  "created_by" uuid,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_rules_kind"
    CHECK
    (((COALESCE((settings ->> 'policy_day'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND (COALESCE((settings ->> 'soon_day'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND
    (COALESCE((settings ->> 'second_after_days'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND (COALESCE((settings ->> 'third_after_days'::text), '0'::text) ~ '^[0-9]{1,4}$'::text)
    AND (COALESCE((settings ->> 'third_legal_days'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND (COALESCE((settings ->> 'backstop_day'::text), '0'::text) ~ '^[0-9]{1,4}$'::text)
    AND (COALESCE((settings ->> 'legal_days'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND
    (COALESCE((settings ->> 'tick_from_days_before_end'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND
    (COALESCE((settings ->> 'window_days'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND
    (COALESCE((settings ->> 'inspection_from_days_before'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND
    (COALESCE((settings ->> 'inspection_to_days_after'::text), '0'::text) ~ '^[0-9]{1,4}$'::text) AND (COALESCE((settings ->> 'open_days'::text), '0'::text) ~ '^[0-9]{1,4}$'::text)
    AND (COALESCE(jsonb_typeof((settings -> 'pause_task_contains'::text)), 'array'::text) = 'array'::text))),
  CONSTRAINT "property_rules_pkey" PRIMARY KEY (rule_key, VERSION),
  CONSTRAINT "property_rules_plain_check" CHECK ((length(btrim(plain)) > 0)),
  CONSTRAINT "property_rules_rule_key_check" CHECK ((rule_key = ANY (ARRAY['arrears'::text, 'final_report'::text, 'inspection_report'::text, 'dispute'::text, 'bond_open'::text]))),
  CONSTRAINT "property_rules_settings_check" CHECK ((jsonb_typeof(settings) = 'object'::text)),
  CONSTRAINT "property_rules_sources_check" CHECK ((jsonb_typeof(sources) = 'array'::text)),
  CONSTRAINT "property_rules_status_check" CHECK ((status = ANY (ARRAY['shadow'::text, 'live'::text, 'retired'::text]))),
  CONSTRAINT "property_rules_title_check" CHECK ((length(btrim(title)) > 0)),
  CONSTRAINT "property_rules_version_check" CHECK ((version > 0))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_rules" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_rules"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_settings" (
  "key"        text                     NOT NULL,
  "value"      jsonb                    NOT NULL,
  "note"       text                     NOT NULL DEFAULT ''::text,
  "updated_by" uuid,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_settings_key_check"
    CHECK
    ((key = ANY (ARRAY['timezone'::text, 'aged_days'::text, 'aged_kinds'::text, 'renewal_days'::text, 'arrears_days'::text, 'quote_wait_days'::text, 'listed_job_ranks'::text,
    'legal_safety'::text, 'vacate'::text, 'history_from'::text]))),
  CONSTRAINT "property_settings_kind" CHECK (
CASE key
    WHEN 'timezone'::text THEN ((jsonb_typeof(value) = 'string'::text) AND (('2000-01-01 00:00:00+00'::timestamp with time zone AT TIME ZONE (value #>> '{}'::text[])) IS NOT NULL))
    WHEN 'history_from'::text THEN
      ((jsonb_typeof(value) = 'string'::text) AND ((value #>> '{}'::text[]) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text) AND (((value #>> '{}'::text[]))::date IS NOT NULL))
    WHEN 'aged_kinds'::text THEN (jsonb_typeof(value) = 'array'::text)
    WHEN 'listed_job_ranks'::text THEN (jsonb_typeof(value) = 'array'::text)
    WHEN 'legal_safety'::text THEN ((jsonb_typeof(value) = 'object'::text) AND (COALESCE(jsonb_typeof((value -> 'title_contains'::text)), 'array'::text) = 'array'::text))
    WHEN 'vacate'::text THEN (jsonb_typeof(value) = 'object'::text)
    ELSE ((jsonb_typeof(value) = 'number'::text) AND ((value #>> '{}'::text[]) ~ '^[0-9]{1,4}$'::text))
END),
  CONSTRAINT "property_settings_pkey" PRIMARY KEY (key)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_settings" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_settings"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_snapshots" (
  "day"      date                     NOT NULL,
  "team"     text,
  "category" text                     NOT NULL,
  "n"        integer                  NOT NULL,
  "taken_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_snapshots_once_a_day" UNIQUE NULLS NOT DISTINCT (day, team, category)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_snapshots" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_snapshots"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_sync_cursors" (
  "resource"        text                     NOT NULL,
  "last_change"     bigint,
  "completed_at"    timestamp with time zone,
  "last_run_at"     timestamp with time zone,
  "last_success_at" timestamp with time zone,
  "last_count"      integer,
  "incomplete"      boolean                  NOT NULL DEFAULT false,
  "last_error"      text,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_sync_cursors_pkey" PRIMARY KEY (resource)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_sync_cursors" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_sync_cursors"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_tasks" (
  "id"                text                     NOT NULL,
  "unit_id"           text,
  "manager_id"        text,
  "contact_id"        text,
  "summary"           text,
  "state"             text                     NOT NULL,
  "source_status"     text,
  "rank"              smallint,
  "steps"             jsonb                    NOT NULL DEFAULT '[]'::jsonb,
  "opened_at"         timestamp with time zone,
  "due_on"            date,
  "closed_at"         timestamp with time zone,
  "gone_at"           timestamp with time zone,
  "source_change"     bigint,
  "source_updated_at" timestamp with time zone,
  "synced_at"         timestamp with time zone NOT NULL DEFAULT now(),
  "changed_at"        timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_tasks_pkey" PRIMARY KEY (id),
  CONSTRAINT "property_tasks_rank_check" CHECK (((rank >= 0) AND (rank <= 3))),
  CONSTRAINT "property_tasks_state_check" CHECK ((state = ANY (ARRAY['open'::text, 'closed'::text, 'unknown'::text]))),
  CONSTRAINT "property_tasks_steps_check" CHECK ((jsonb_typeof(steps) = 'array'::text))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_tasks" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_tasks"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_tenancies" (
  "id"                  text                     NOT NULL,
  "unit_id"             text,
  "contact_id"          text,
  "starts_on"           date,
  "ends_on"             date,
  "agreement_starts_on" date,
  "agreement_ends_on"   date,
  "next_review_on"      date,
  "next_increase_on"    date,
  "break_lease_on"      date,
  "is_active"           boolean                  NOT NULL DEFAULT false,
  "is_closed"           boolean                  NOT NULL DEFAULT false,
  "rent_amount"         numeric(12,2),
  "rent_period"         text,
  "bond_amount"         numeric(12,2),
  "bond_reference"      text,
  "paid_to"             date,
  "arrears_days"        integer,
  "arrears_amount"      numeric(12,2),
  "is_present"          boolean                  NOT NULL DEFAULT true,
  "content_hash"        text,
  "balance_hash"        text,
  "source_updated_at"   timestamp with time zone,
  "synced_at"           timestamp with time zone NOT NULL DEFAULT now(),
  "balance_synced_at"   timestamp with time zone,
  "changed_at"          timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_tenancies_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_tenancies" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_tenancies"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_units" (
  "id"                 text                     NOT NULL,
  "reference"          text,
  "address_text"       text,
  "manager_id"         text,
  "owner_contact_id"   text,
  "tenant_contact_id"  text,
  "is_rental"          boolean                  NOT NULL DEFAULT false,
  "is_vacant"          boolean                  NOT NULL DEFAULT false,
  "next_inspection_on" date,
  "is_archived"        boolean                  NOT NULL DEFAULT false,
  "archived_at"        timestamp with time zone,
  "gone_at"            timestamp with time zone,
  "source_change"      bigint,
  "source_updated_at"  timestamp with time zone,
  "synced_at"          timestamp with time zone NOT NULL DEFAULT now(),
  "changed_at"         timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_units_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_units" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."property_units"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."property_vacate_facts" (
  "id"         bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "tenancy_id" text                     NOT NULL,
  "fact"       text                     NOT NULL,
  "value"      jsonb,
  "set_by"     uuid,
  "set_at"     timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "property_vacate_facts_fact_check" CHECK ((fact ~ '^[a-z][a-z_]{0,40}$'::text)),
  CONSTRAINT "property_vacate_facts_pkey" PRIMARY KEY (id),
  CONSTRAINT "property_vacate_facts_tenancy_id_check" CHECK ((tenancy_id <> ''::text)),
  CONSTRAINT "property_vacate_facts_value_check" CHECK (((value IS NULL) OR (jsonb_typeof(value) <> 'null'::text)))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_vacate_facts" FROM "chatbot_reader", "chatbot_writer";

-- The identity column's sequence is created with the default privileges too.
DO $$ BEGIN EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM "chatbot_writer"', pg_get_serial_sequence('"company_os"."property_vacate_facts"', 'id')); END $$;

GRANT SELECT,USAGE ON SEQUENCE "company_os"."property_vacate_facts_id_seq" TO "chatbot_writer";

ALTER TABLE "company_os"."property_vacate_facts"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."sales_activity" (
  "id"           uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "deal_id"      uuid                     NOT NULL,
  "stage_id"     uuid,
  "kind"         text                     NOT NULL,
  "body"         text,
  "follow_up_on" date,
  "outcome"      text,
  "before"       jsonb,
  "logged_by"    uuid,
  "occurred_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "created_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "sales_activity_before_check" CHECK (((before IS NULL) OR (jsonb_typeof(before) = 'object'::text))),
  CONSTRAINT "sales_activity_body_check" CHECK (((body IS NULL) OR (length(body) <= 4000))),
  CONSTRAINT "sales_activity_kind_check" CHECK ((kind = ANY (ARRAY['call'::text, 'email'::text, 'text'::text, 'note'::text]))),
  CONSTRAINT "sales_activity_note_has_text" CHECK (((kind <> 'note'::text) OR (length(btrim(COALESCE(body, ''::text))) > 0))),
  CONSTRAINT "sales_activity_outcome_check" CHECK (((outcome IS NULL) OR (outcome = ANY (ARRAY['reached'::text, 'no_answer'::text])))),
  CONSTRAINT "sales_activity_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."sales_activity" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."sales_activity"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."sales_opportunities" (
  "deal_id"             uuid                     NOT NULL,
  "profile_id"          uuid                     NOT NULL,
  "kind"                text                     NOT NULL,
  "subject_id"          uuid                     NOT NULL,
  "source"              text,
  "referrer_name"       text,
  "referrer_person_id"  uuid,
  "asked_for_person_id" uuid,
  "note"                text,
  "next_step"           text,
  "next_follow_up_on"   date,
  "timing_note"         text,
  "timing_month"        date,
  "last_activity_at"    timestamp with time zone,
  "stage_entered_at"    timestamp with time zone NOT NULL DEFAULT now(),
  "lost_reason"         text,
  "fields"              jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "nurture_step"        integer                  NOT NULL DEFAULT 0,
  "nurture_stopped_at"  timestamp with time zone,
  "nurture_stop_reason" text,
  "created_by"          uuid,
  "created_at"          timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"          timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "sales_opportunities_fields_check" CHECK ((jsonb_typeof(fields) = 'object'::text)),
  CONSTRAINT "sales_opportunities_kind_check" CHECK ((length(btrim(kind)) > 0)),
  CONSTRAINT "sales_opportunities_nurture_step_check" CHECK ((nurture_step >= 0)),
  CONSTRAINT "sales_opportunities_pkey" PRIMARY KEY (deal_id),
  CONSTRAINT "sales_opportunities_source_check" CHECK (((source IS NULL) OR (length(btrim(source)) > 0))),
  CONSTRAINT "sales_opportunities_timing_month_check" CHECK (((timing_month IS NULL) OR (EXTRACT(day FROM timing_month) = (1)::numeric)))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."sales_opportunities" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."sales_opportunities"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."sales_profiles" (
  "id"          uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "pipeline_id" uuid                     NOT NULL,
  "name"        text                     NOT NULL,
  "document"    jsonb                    NOT NULL,
  "version"     integer                  NOT NULL DEFAULT 1,
  "saved_by"    uuid,
  "saved_at"    timestamp with time zone NOT NULL DEFAULT now(),
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "sales_profiles_document_check" CHECK ((jsonb_typeof(document) = 'object'::text)),
  CONSTRAINT "sales_profiles_name_check" CHECK ((length(btrim(name)) > 0)),
  CONSTRAINT "sales_profiles_pipeline_id_key" UNIQUE (pipeline_id),
  CONSTRAINT "sales_profiles_pkey" PRIMARY KEY (id),
  CONSTRAINT "sales_profiles_version_check" CHECK ((version >= 1))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."sales_profiles" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."sales_profiles"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."sales_rota" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "profile_id" uuid                     NOT NULL,
  "kind"       text                     NOT NULL,
  "person_id"  uuid                     NOT NULL,
  "takes_all"  boolean                  NOT NULL DEFAULT false,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "sales_rota_kind_check" CHECK ((length(btrim(kind)) > 0)),
  CONSTRAINT "sales_rota_once_per_kind" UNIQUE (profile_id, kind, person_id),
  CONSTRAINT "sales_rota_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."sales_rota" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."sales_rota"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."sales_subject_contacts" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "subject_id" uuid                     NOT NULL,
  "person_id"  uuid,
  "company_id" uuid,
  "name"       text                     NOT NULL,
  "contact"    text,
  "role"       text                     NOT NULL DEFAULT ''::text,
  "position"   integer                  NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "sales_subject_contacts_name_check" CHECK ((length(btrim(name)) > 0)),
  CONSTRAINT "sales_subject_contacts_one_party" CHECK (((person_id IS NULL) OR (company_id IS NULL))),
  CONSTRAINT "sales_subject_contacts_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."sales_subject_contacts" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."sales_subject_contacts"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."sales_subjects" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "profile_id" uuid                     NOT NULL,
  "name"       text                     NOT NULL,
  "detail"     text                     NOT NULL DEFAULT ''::text,
  "subject_key" text GENERATED ALWAYS AS (lower(btrim(regexp_replace(((name || ' '::text) || detail), '\s+'::text, ' '::text, 'g'::text)))) STORED,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "sales_subjects_name_check" CHECK ((length(btrim(name)) > 0)),
  CONSTRAINT "sales_subjects_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."sales_subjects" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."sales_subjects"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."sales_targets" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "profile_id" uuid                     NOT NULL,
  "kind"       text                     NOT NULL,
  "month"      date                     NOT NULL,
  "measure"    text                     NOT NULL,
  "figure"     integer                  NOT NULL,
  "set_by"     uuid,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "sales_targets_figure_check" CHECK (((figure >= 0) AND (figure <= 999))),
  CONSTRAINT "sales_targets_kind_check" CHECK ((length(btrim(kind)) > 0)),
  CONSTRAINT "sales_targets_measure_check" CHECK ((length(btrim(measure)) > 0)),
  CONSTRAINT "sales_targets_month_check" CHECK ((EXTRACT(day FROM month) = (1)::numeric)),
  CONSTRAINT "sales_targets_one_per_measure" UNIQUE (profile_id, kind, month, measure),
  CONSTRAINT "sales_targets_pkey" PRIMARY KEY (id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."sales_targets" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."sales_targets"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."team_member_contracts_sensitive" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "team_member_id" uuid                     NOT NULL,
  "starts_on"      date                     NOT NULL,
  "ends_on"        date,
  "filename"       text                     NOT NULL,
  "storage_path"   text                     NOT NULL,
  "sha256"         text                     NOT NULL,
  "size_bytes"     integer                  NOT NULL,
  "dates_read"     jsonb,
  "uploaded_by"    uuid,
  "created_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "archived_at"    timestamp with time zone,
  "archived_by"    uuid,
  CONSTRAINT "team_member_contracts_sensitive_dates" CHECK (((ends_on IS NULL) OR (ends_on >= starts_on))),
  CONSTRAINT "team_member_contracts_sensitive_filename_check" CHECK ((btrim(filename) <> ''::text)),
  CONSTRAINT "team_member_contracts_sensitive_pkey" PRIMARY KEY (id),
  CONSTRAINT "team_member_contracts_sensitive_sha256_check" CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "team_member_contracts_sensitive_size_bytes_check" CHECK ((size_bytes > 0)),
  CONSTRAINT "team_member_contracts_sensitive_storage_path_check" CHECK ((btrim(storage_path) <> ''::text)),
  CONSTRAINT "team_member_contracts_sensitive_storage_path_key" UNIQUE (storage_path)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."team_member_contracts_sensitive" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."team_member_contracts_sensitive"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "company_os"."affiliate_commissions"
  ADD COLUMN "invoice_id" uuid;

ALTER TABLE "company_os"."affiliates"
  ADD COLUMN "takes_work_credit" boolean NOT NULL DEFAULT false;

ALTER TABLE "company_os"."team_members"
  ADD COLUMN "termination_note" text;

CREATE OR REPLACE FUNCTION company_os.practice_check()
  RETURNS SETOF text
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
declare
  flagged text[] := array(select company_os.practice_tables());
  t text;
  rec record;
  refs int;
  limited int;
  crossed bigint;
begin
  if cardinality(flagged) = 0 then return; end if;

  foreach t in array flagged loop
    if not exists (
      select 1 from pg_catalog.pg_attribute a
      where a.attrelid = pg_catalog.format('company_os.%I', t)::regclass and a.attname = 'is_practice'
        and a.attnotnull and a.atttypid = 'boolean'::regtype
    ) then
      return next format('%s: is_practice is not a boolean that is never null', t);
    end if;
    if not exists (
      select 1 from pg_catalog.pg_attrdef ad
      join pg_catalog.pg_attribute a on a.attrelid = ad.adrelid and a.attnum = ad.adnum
      where ad.adrelid = pg_catalog.format('company_os.%I', t)::regclass and a.attname = 'is_practice'
        and pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) = 'company_os.world_is_practice()'
    ) then
      return next format('%s: is_practice does not default to the request''s world', t);
    end if;
    if not exists (
      select 1 from pg_catalog.pg_trigger g
      where g.tgrelid = pg_catalog.format('company_os.%I', t)::regclass and g.tgname = 'world_check'
        and g.tgenabled = 'O' and g.tgfoid = 'company_os.world_check()'::regprocedure
    ) then
      return next format('%s: no trigger world_check', t);
    end if;
  end loop;

  -- A row never points at a row of the other world.
  for rec in
    select ct.relname::text child, ca.attname::text child_col, pt.relname::text parent, pa.attname::text parent_col
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_class ct on ct.oid = k.conrelid
    join pg_catalog.pg_class pt on pt.oid = k.confrelid
    join pg_catalog.pg_namespace cn on cn.oid = ct.relnamespace
    join pg_catalog.pg_namespace pn on pn.oid = pt.relnamespace
    join pg_catalog.pg_attribute ca on ca.attrelid = k.conrelid and ca.attnum = k.conkey[1]
    join pg_catalog.pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = k.confkey[1]
    where k.contype = 'f' and cardinality(k.conkey) = 1
      and cn.nspname = 'company_os' and pn.nspname = 'company_os'
      and ct.relname = any (flagged) and pt.relname = any (flagged)
  loop
    execute format(
      'select count(*) from company_os.%I c join company_os.%I p on p.%I = c.%I where c.is_practice <> p.is_practice',
      rec.child, rec.parent, rec.parent_col, rec.child_col) into crossed;
    if crossed > 0 then
      return next format('%s: %s row(s) point at a row of %s in the other world', rec.child, crossed, rec.parent);
    end if;
  end loop;

  -- A made-up row that ships with an area is known by its id (practice_reset),
  -- so a real row that is one, or names one, came across.
  foreach t in array flagged loop
    execute format('select count(*) from company_os.%I r where not r.is_practice and to_jsonb(r)::text ~ %L', t, '9ac71ce0-') into crossed;
    if crossed > 0 then
      return next format('%s: %s real row(s) carry a practice id', t, crossed);
    end if;
  end loop;

  -- A view that reads one of these tables limits every reference to the request's world.
  for rec in
    select distinct vn.nspname::text sch, vc.relname::text v, t2.relname::text tab, vc.oid
    from pg_catalog.pg_depend d
    join pg_catalog.pg_rewrite r on r.oid = d.objid
    join pg_catalog.pg_class vc on vc.oid = r.ev_class
    join pg_catalog.pg_namespace vn on vn.oid = vc.relnamespace
    join pg_catalog.pg_class t2 on t2.oid = d.refobjid
    join pg_catalog.pg_namespace tn on tn.oid = t2.relnamespace
    where tn.nspname = 'company_os' and t2.relname = any (flagged) and vc.oid <> t2.oid and vc.relkind in ('v', 'm')
  loop
    refs := pg_catalog.regexp_count(pg_catalog.pg_get_viewdef(rec.oid), 'company_os\.' || rec.tab || '\M');
    limited := pg_catalog.regexp_count(pg_catalog.pg_get_viewdef(rec.oid),
      'FROM company_os\.' || rec.tab || '(\s+[a-z0-9_]+)?\s+WHERE\s+\(?[a-z0-9_]+'
        || '\.is_practice = \(\s*SELECT company_os\.world_is_practice\(\) AS world_is_practice\)\)');
    if refs <> limited then
      return next format('view %s.%s reads %s %s time(s), %s of them limited to the request''s world', rec.sch, rec.v, rec.tab, refs, limited);
    end if;
  end loop;

  -- The assistants' roles send no header, so a grant would show them both worlds.
  for rec in
    select c.relname::text tab, g.rolname::text who
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) p
    join pg_catalog.pg_roles g on g.oid = p.grantee
    where n.nspname = 'company_os' and c.relname = any (flagged)
      and g.rolname in ('chatbot_reader', 'chatbot_writer', 'team_chatbot_reader')
  loop
    return next format('%s holds a grant on %s', rec.who, rec.tab);
  end loop;

  -- A function's own SQL is not limited by the app's client, so none may name one of these tables.
  for rec in
    select n.nspname::text sch, p.proname::text fn
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.prosrc ~ ('\m(' || pg_catalog.array_to_string(flagged, '|') || ')\M')
  loop
    return next format('function %s.%s names a table with a practice side', rec.sch, rec.fn);
  end loop;
end $function$;

CREATE OR REPLACE FUNCTION company_os.practice_reset (
  p_tables text[],
  p_rows   jsonb,
  p_actor  text
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
  -- One area's made-up rows plus what people add while practising: room to spare.
  v_cap constant bigint := 3000;
  v_existing bigint := 0;
  v_incoming bigint;
  v_deleted jsonb := '{}'::jsonb;
  v_inserted jsonb := '{}'::jsonb;
  v_n bigint;
  v_t text;
  v_rows jsonb;
  v_cols text;
begin
  if not company_os.world_is_practice() then
    raise exception 'practice_reset runs only in the practice world' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_tables), 0) = 0 or jsonb_typeof(p_rows) is distinct from 'object' then
    raise exception 'practice_reset takes the area''s tables, parents first, and an object of rows by table';
  end if;
  if exists (select 1 from unnest(p_tables) x(t) where x.t is null or x.t not in (select company_os.practice_tables())) then
    raise exception 'practice_reset loads only tables with a practice side';
  end if;
  if exists (select 1 from jsonb_each(p_rows) e where e.key <> all (p_tables) or jsonb_typeof(e.value) <> 'array') then
    raise exception 'practice_reset was given rows for a table it was not asked to load';
  end if;
  -- Every made-up row that ships with an area carries this id prefix, so one
  -- seen in the real company is recognised for what it is.
  if exists (
    select 1 from jsonb_each(p_rows) e cross join lateral jsonb_array_elements(e.value) r(j)
    where coalesce(r.j ->> 'id', '') !~ '^9ac71ce0-'
  ) then
    raise exception 'practice_reset loads only rows with a practice id';
  end if;

  -- One at a time: a second press waits, then loads the same rows again.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('company_os.practice_reset'));

  foreach v_t in array p_tables loop
    execute format('select count(*) from company_os.%I where is_practice', v_t) into v_n;
    v_existing := v_existing + v_n;
  end loop;
  select coalesce(sum(jsonb_array_length(e.value)), 0) into v_incoming from jsonb_each(p_rows) e;
  if v_existing > v_cap or v_incoming > v_cap then
    raise exception 'practice_reset would delete % and insert % rows; its cap is %, so nothing was changed', v_existing, v_incoming, v_cap;
  end if;

  -- Children first.
  for i in reverse cardinality(p_tables) .. 1 loop
    v_t := p_tables[i];
    execute format('delete from company_os.%I where is_practice', v_t);
    get diagnostics v_n = row_count;
    v_deleted := v_deleted || jsonb_build_object(v_t, v_n);
  end loop;

  -- Parents first, each table's rows with the columns they name.
  foreach v_t in array p_tables loop
    v_rows := coalesce(p_rows -> v_t, '[]'::jsonb);
    continue when jsonb_array_length(v_rows) = 0;
    select string_agg(quote_ident(keys.k), ', ' order by keys.k) into v_cols
    from (select distinct jsonb_object_keys(r) as k from jsonb_array_elements(v_rows) r) keys
    where keys.k <> 'is_practice';
    execute format(
      'insert into company_os.%I (%s, is_practice) select %s, true from jsonb_populate_recordset(null::company_os.%I, $1)',
      v_t, v_cols, v_cols, v_t
    ) using v_rows;
    get diagnostics v_n = row_count;
    v_inserted := v_inserted || jsonb_build_object(v_t, v_n);
  end loop;

  insert into company_os.audit_log (table_name, operation, actor_label, context)
  values ('practice_reset', 'bulk_update', p_actor, jsonb_build_object('tables', to_jsonb(p_tables), 'deleted', v_deleted, 'inserted', v_inserted));

  return jsonb_build_object('deleted', v_deleted, 'inserted', v_inserted);
end $function$;

CREATE OR REPLACE FUNCTION company_os.practice_tables()
  RETURNS SETOF text
  LANGUAGE sql
  STABLE
  SET search_path TO ''
  AS $function$
  select c.relname::text
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  join pg_catalog.pg_attribute a on a.attrelid = c.oid
  where n.nspname = 'company_os' and c.relkind in ('r', 'p')
    and a.attname = 'is_practice' and not a.attisdropped
  order by 1
$function$;

CREATE OR REPLACE FUNCTION company_os.property_take_snapshot()
  RETURNS integer
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
  d date := (select today from company_os.property_limits);
  written integer;
begin
  -- A day with nothing to count leaves no count, but it does leave the dates it saw.
  if exists (select 1 from company_os.property_snapshots where day = d)
     or exists (select 1 from company_os.property_item_dates where seen_on = d) then
    return 0;
  end if;
  insert into company_os.property_snapshots (day, team, category, n)
  select d, s.team, s.category, s.n from company_os.property_scorecard s;
  get diagnostics written = row_count;
  insert into company_os.property_snapshots (day, team, category, n)
  select d, o.team, 'dates_pushed', count(*)::integer
  from company_os.property_owner_items o
  join company_os.property_item_dates p on p.item_id = o.item_id
  where o.kind in ('task', 'job', 'quote', 'inspection') and o.item_date > p.item_date
  group by o.team;
  -- Today's dates are what tomorrow compares against.
  delete from company_os.property_item_dates where true;
  insert into company_os.property_item_dates (item_id, item_date, seen_on)
  select i.item_id, i.item_date, d from company_os.property_items i
  where i.kind in ('task', 'job', 'quote', 'inspection') and i.item_date is not null;
  return written;
end
$function$;

CREATE OR REPLACE FUNCTION company_os.record_referral_commission (
  p_invoice   uuid,
  p_affiliate uuid
)
  RETURNS TABLE (
    outcome       text,
    commission_id uuid
  )
  LANGUAGE plpgsql
  SET search_path TO 'pg_catalog'
  AS $function$
declare
  inv company_os.invoices%rowtype;
  aff company_os.affiliates%rowtype;
  number_shown text;
  gross bigint;
  commission bigint;
  new_commission uuid;
  new_payout uuid;
  held numeric;
  granted numeric;
  new_seq bigint;
begin
  select * into inv from company_os.invoices i where i.id = p_invoice;
  if not found or inv.status <> 'paid' then
    return query select 'not_payable'::text, null::uuid;
    return;
  end if;

  select * into aff from company_os.affiliates a where a.id = p_affiliate;
  if not found or not aff.active or aff.program_type <> 'commission' then
    return query select 'no_code'::text, null::uuid;
    return;
  end if;

  -- A hand-typed row that names this invoice only by its number counts too.
  if exists (
    select 1 from company_os.affiliate_commissions c
     where c.invoice_id = inv.id
        or (c.invoice_id is null
            and c.source_event = 'invoice_paid'
            and c.affiliate_id = aff.id
            and c.source_ref = inv.doc_number)
  ) then
    return query select 'already'::text, null::uuid;
    return;
  end if;

  gross := coalesce(inv.amount_usd_cents, case when inv.currency = 'usd' then inv.amount_cents end);
  if gross is null then
    return query select 'no_usd_value'::text, null::uuid;
    return;
  end if;
  if gross <= 0 then
    return query select 'not_payable'::text, null::uuid;
    return;
  end if;

  number_shown := coalesce(inv.doc_number, 'QBO ' || inv.external_id);
  commission := round(gross * 0.2)::bigint;

  insert into company_os.affiliate_commissions as c
    (affiliate_id, invoice_id, source_event, source_ref, gross_cents, rate, commission_cents,
     gross_usd_cents, commission_usd_cents, fx_rate, redemption_choice, chosen_at, notes)
  values
    (aff.id, inv.id, 'invoice_paid', number_shown, gross, 0.2, commission,
     gross, commission, inv.fx_rate,
     case when aff.takes_work_credit then 'work_credit' end,
     case when aff.takes_work_credit then now() end,
     'Accrued from the QuickBooks sync. Gross in USD.')
  on conflict (invoice_id) where invoice_id is not null do nothing
  returning c.id into new_commission;

  -- Another sync recorded it between the check and the insert.
  if new_commission is null then
    return query select 'already'::text, null::uuid;
    return;
  end if;

  if not aff.takes_work_credit then
    return query select 'recorded'::text, new_commission;
    return;
  end if;

  -- The highest seq per company is the whole balance, so nobody may append
  -- between reading it and adding to it. Reads are not blocked.
  lock table htt.token_allocations in share row exclusive mode;

  select t.tokens into held
    from htt.token_allocations t
   where t.company_id = aff.company_id
   order by t.seq desc
   limit 1;
  -- USD 50 a token, so cents / 5000. Not rounded: the next credit adds to this figure.
  granted := round(commission / 5000.0, 4);

  insert into htt.token_allocations (company_id, tokens, kind, reason, set_by_email)
  values (
    aff.company_id,
    coalesce(held, 0) + granted,
    'referral_credit',
    'Referral work credit: 20% of paid Edge8 invoice ' || number_shown
      || ', USD ' || to_char(commission / 100.0, 'FM999,999,990.00') || ' at $50 a token',
    'QuickBooks sync'
  )
  returning seq into new_seq;

  -- The payout row is what locks the choice: without it the partner could still
  -- switch this commission to cash after the tokens were granted.
  insert into company_os.affiliate_payouts (affiliate_id, amount_cents, method, reference, paid_at, notes)
  values (
    aff.id, commission, 'work_credit', 'htt.token_allocations seq ' || new_seq, now(),
    'Applied as Human Tokens by the QuickBooks sync. Not a cash payout.'
  )
  returning id into new_payout;

  update company_os.affiliate_commissions c set payout_id = new_payout where c.id = new_commission;

  return query select 'credited'::text, new_commission;
end;
$function$;

CREATE OR REPLACE FUNCTION company_os.tasks_archive_sets_aside()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'pg_catalog'
  AS $function$
declare
  archiving boolean;
  column_open boolean;
  not_doing_column uuid;
begin
  archiving := new.archived_at is not null
    and (tg_op = 'INSERT' or old.archived_at is null);

  -- A subtask or blocker has no column; its status is its stage. Archiving an
  -- open one sets it aside, as archiving its card would.
  if new.parent_task_id is not null then
    if archiving and new.status = 'open' then
      new.status := 'not_doing';
      new.completed_at := null;
    end if;
    return new;
  end if;

  -- A live card, and an archived card whose column this write leaves alone,
  -- pass unchanged. tasks_column_sets_stage refuses a card with no column.
  if new.archived_at is null or new.board_column_id is null then
    return new;
  end if;
  if not archiving
     and old.parent_task_id is null
     and new.board_column_id is not distinct from old.board_column_id then
    return new;
  end if;

  select not (c.is_done or c.is_not_doing)
    into column_open
    from company_os.board_columns c
   where c.id = new.board_column_id
     and c.board_id = new.board_id;

  -- A done or set-aside card keeps its stage. A column of another board is
  -- left for tasks_column_sets_stage to refuse with its own message.
  if column_open is distinct from true then
    return new;
  end if;

  if not archiving then
    raise exception using
      errcode = 'check_violation',
      message = 'An archived card stays closed. Restore the card first, then move it to an open column.';
  end if;

  select c.id
    into not_doing_column
    from company_os.board_columns c
   where c.board_id = new.board_id
     and c.is_not_doing
   order by c.position
   limit 1;

  if not_doing_column is null then
    raise exception using
      errcode = 'check_violation',
      message = 'Archiving a card sets it aside in its board''s Not Doing column, and this board has none. Add a Not Doing column to the board, then archive the card.';
  end if;

  new.board_column_id := not_doing_column;
  new.stage_move_note := coalesce(new.stage_move_note, 'Archived, so set aside');
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION company_os.world_check()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
declare
  practice boolean := company_os.world_is_practice();
  world text := case when practice then 'practice' else 'real' end;
begin
  if tg_op = 'UPDATE' and new.is_practice is distinct from old.is_practice then
    raise exception 'practice: is_practice on % can''t be changed; the write was refused', tg_table_name;
  end if;
  -- Deleting a person takes their name off the rows of both worlds: the foreign
  -- key does it from inside its own trigger, and it can only empty a column.
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 and not exists (
    select 1 from jsonb_each(to_jsonb(new)) n
    where n.key <> 'updated_at' and n.value <> 'null'::jsonb
      and n.value is distinct from to_jsonb(old) -> n.key
  ) then
    return new;
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.is_practice is distinct from practice then
    raise exception 'practice: a % request can''t change a row of % from the other world; the write was refused', world, tg_table_name;
  end if;
  if tg_op = 'INSERT' and new.is_practice is distinct from practice then
    raise exception 'practice: a % request can''t write a row of % into the other world; the write was refused', world, tg_table_name;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION company_os.world_is_practice()
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
declare
  headers text := nullif(current_setting('request.headers', true), '');
  world text;
begin
  if headers is null then return false; end if;
  world := nullif(headers::json ->> 'x-world', '');
  if world is null or world = 'real' then return false; end if;
  if world = 'practice' then return true; end if;
  raise exception 'practice: the request names an unknown world; it was refused';
end $function$;

ALTER TABLE "company_os"."academy_courses"
  ADD CONSTRAINT "academy_courses_draft_by_fkey" FOREIGN KEY (draft_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."academy_courses"
  ADD CONSTRAINT "academy_courses_published_by_fkey" FOREIGN KEY (published_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."affiliate_commissions"
  ADD CONSTRAINT "affiliate_commissions_invoice_id_fkey" FOREIGN KEY (invoice_id) REFERENCES company_os.invoices(id);

ALTER TABLE "company_os"."affiliates"
  ADD CONSTRAINT "affiliates_work_credit_needs_company" CHECK (((NOT takes_work_credit) OR (company_id IS NOT NULL)));

ALTER TABLE "company_os"."ai_calls"
  ADD CONSTRAINT "ai_calls_provider_check" CHECK ((provider = ANY (ARRAY['anthropic'::text, 'openrouter'::text, 'google'::text, 'vercel'::text])));

ALTER TABLE "company_os"."property_connections"
  ADD CONSTRAINT "property_connections_connected_by_fkey" FOREIGN KEY (connected_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."property_done"
  ADD CONSTRAINT "property_done_done_by_fkey" FOREIGN KEY (done_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."property_members"
  ADD CONSTRAINT "property_members_person_id_fkey" FOREIGN KEY (person_id) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."property_parked"
  ADD CONSTRAINT "property_parked_parked_by_fkey" FOREIGN KEY (parked_by) REFERENCES company_os.people(id) ON DELETE CASCADE;

ALTER TABLE "company_os"."property_rules"
  ADD CONSTRAINT "property_rules_created_by_fkey" FOREIGN KEY (created_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."property_settings"
  ADD CONSTRAINT "property_settings_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."property_vacate_facts"
  ADD CONSTRAINT "property_vacate_facts_set_by_fkey" FOREIGN KEY (set_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_activity"
  ADD CONSTRAINT "sales_activity_logged_by_fkey" FOREIGN KEY (logged_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_activity"
  ADD CONSTRAINT "sales_activity_stage_id_fkey" FOREIGN KEY (stage_id) REFERENCES company_os.pipeline_stages(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_opportunities"
  ADD CONSTRAINT "sales_opportunities_asked_for_person_id_fkey" FOREIGN KEY (asked_for_person_id) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_opportunities"
  ADD CONSTRAINT "sales_opportunities_created_by_fkey" FOREIGN KEY (created_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_opportunities"
  ADD CONSTRAINT "sales_opportunities_deal_id_fkey" FOREIGN KEY (deal_id) REFERENCES company_os.deals(id) ON DELETE CASCADE;

ALTER TABLE "company_os"."sales_activity"
  ADD CONSTRAINT "sales_activity_deal_id_fkey" FOREIGN KEY (deal_id) REFERENCES company_os.sales_opportunities(deal_id) ON DELETE CASCADE;

ALTER TABLE "company_os"."sales_opportunities"
  ADD CONSTRAINT "sales_opportunities_referrer_person_id_fkey" FOREIGN KEY (referrer_person_id) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_profiles"
  ADD CONSTRAINT "sales_profiles_pipeline_id_fkey" FOREIGN KEY (pipeline_id) REFERENCES company_os.pipelines(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."sales_opportunities"
  ADD CONSTRAINT "sales_opportunities_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES company_os.sales_profiles(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."sales_profiles"
  ADD CONSTRAINT "sales_profiles_saved_by_fkey" FOREIGN KEY (saved_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_rota"
  ADD CONSTRAINT "sales_rota_person_id_fkey" FOREIGN KEY (person_id) REFERENCES company_os.people(id) ON DELETE CASCADE;

ALTER TABLE "company_os"."sales_rota"
  ADD CONSTRAINT "sales_rota_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES company_os.sales_profiles(id) ON DELETE CASCADE;

ALTER TABLE "company_os"."sales_subject_contacts"
  ADD CONSTRAINT "sales_subject_contacts_company_id_fkey" FOREIGN KEY (company_id) REFERENCES company_os.companies(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_subject_contacts"
  ADD CONSTRAINT "sales_subject_contacts_person_id_fkey" FOREIGN KEY (person_id) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."sales_subjects"
  ADD CONSTRAINT "sales_subjects_one_per_key" UNIQUE (profile_id, subject_key);

ALTER TABLE "company_os"."sales_opportunities"
  ADD CONSTRAINT "sales_opportunities_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES company_os.sales_subjects(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."sales_subject_contacts"
  ADD CONSTRAINT "sales_subject_contacts_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES company_os.sales_subjects(id) ON DELETE CASCADE;

ALTER TABLE "company_os"."sales_subjects"
  ADD CONSTRAINT "sales_subjects_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES company_os.sales_profiles(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."sales_targets"
  ADD CONSTRAINT "sales_targets_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES company_os.sales_profiles(id) ON DELETE CASCADE;

ALTER TABLE "company_os"."sales_targets"
  ADD CONSTRAINT "sales_targets_set_by_fkey" FOREIGN KEY (set_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."team_member_contracts_sensitive"
  ADD CONSTRAINT "team_member_contracts_sensitive_archived_by_fkey" FOREIGN KEY (archived_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."team_member_contracts_sensitive"
  ADD CONSTRAINT "team_member_contracts_sensitive_team_member_id_fkey" FOREIGN KEY (team_member_id) REFERENCES company_os.team_members(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."team_member_contracts_sensitive"
  ADD CONSTRAINT "team_member_contracts_sensitive_uploaded_by_fkey" FOREIGN KEY (uploaded_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."team_members"
  ADD CONSTRAINT "team_members_termination_note_length" CHECK (((termination_note IS NULL) OR (char_length(termination_note) <= 2000)));

CREATE VIEW "company_os"."property_limits" WITH (security_invoker=true) AS  WITH s AS (
         SELECT COALESCE(jsonb_object_agg(property_settings.key, property_settings.value), '{}'::jsonb) AS o
           FROM company_os.property_settings
        ), t AS (
         SELECT s.o,
            COALESCE((s.o ->> 'timezone'::text), 'UTC'::text) AS tz
           FROM s
        )
 SELECT tz,
    ((now() AT TIME ZONE tz))::date AS today,
    COALESCE(((o ->> 'aged_days'::text))::integer, 30) AS aged_days,
    COALESCE((o -> 'aged_kinds'::text), '["task", "job"]'::jsonb) AS aged_kinds,
    COALESCE(((o ->> 'renewal_days'::text))::integer, 60) AS renewal_days,
    COALESCE(((o ->> 'arrears_days'::text))::integer, 14) AS arrears_days,
    COALESCE(((o ->> 'quote_wait_days'::text))::integer, 7) AS quote_wait_days,
    COALESCE((o -> 'listed_job_ranks'::text), '[0, 1, 2, 3]'::jsonb) AS listed_job_ranks,
    COALESCE((o -> 'legal_safety'::text), '{}'::jsonb) AS legal_safety,
    ((o -> 'vacate'::text) ->> 'task_summary'::text) AS vacate_task_summary,
        CASE
            WHEN (((o -> 'vacate'::text) ->> 'from_days_before'::text) ~ '^[0-9]{1,4}$'::text) THEN (((o -> 'vacate'::text) ->> 'from_days_before'::text))::integer
            ELSE 30
        END AS vacate_from_days_before,
        CASE
            WHEN (jsonb_typeof(((o -> 'vacate'::text) -> 'branch_task_contains'::text)) = 'array'::text) THEN ((o -> 'vacate'::text) -> 'branch_task_contains'::text)
            ELSE '[]'::jsonb
        END AS vacate_branch_words
   FROM t;

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_limits" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_live_units" WITH (security_invoker=true) AS  SELECT id,
    address_text,
    manager_id
   FROM company_os.property_units u
  WHERE ((gone_at IS NULL) AND (NOT is_archived));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_live_units" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_must_dispute" WITH (security_invoker=true) AS  WITH s AS (
         SELECT r.version,
            r.status,
            (r.settings ->> 'task_summary'::text) AS task_summary,
            (r.settings ->> 'legal_section'::text) AS legal_section
           FROM company_os.property_rules r
          WHERE ((r.rule_key = 'dispute'::text) AND (r.status = ANY (ARRAY['shadow'::text, 'live'::text])))
        )
 SELECT ('dispute:'::text || k.id) AS must_id,
    'dispute'::text AS rule_key,
    s.version AS rule_version,
    s.status AS rule_status,
    1 AS stage,
    'due'::text AS state,
    'task'::text AS record_kind,
    k.id AS record_id,
    k.unit_id,
    k.id AS task_id,
    u.manager_id AS owner_id,
    false AS for_backstop,
    'dispute_open'::text AS evidence,
    ((k.opened_at AT TIME ZONE lim.tz))::date AS anchor_on,
    ((k.opened_at AT TIME ZONE lim.tz))::date AS trigger_on,
    NULL::date AS legal_due_on,
    s.legal_section,
    NULL::integer AS days_behind,
    NULL::numeric AS amount,
    NULL::date AS tick_on,
    ( SELECT y.id
           FROM company_os.property_tenancies y
          WHERE ((y.contact_id = k.contact_id) AND (y.unit_id = k.unit_id))
          ORDER BY y.ends_on DESC, y.id
         LIMIT 1) AS tenancy_id
   FROM (((company_os.property_tasks k
     CROSS JOIN s)
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_live_units u ON ((u.id = k.unit_id)))
  WHERE ((k.gone_at IS NULL) AND (k.closed_at IS NULL) AND (k.summary ~~* s.task_summary));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_must_dispute" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_must_inspection_report" WITH (security_invoker=true) AS  WITH s AS (
         SELECT r.version,
            r.status,
            ((r.settings ->> 'policy_day'::text))::integer AS policy_day,
            ((r.settings ->> 'soon_day'::text))::integer AS soon_day,
            (r.settings ->> 'inspection_kind'::text) AS inspection_kind,
            ((r.settings ->> 'window_days'::text))::integer AS window_days,
            COALESCE((r.settings -> 'states'::text), '["booked", "held", "closed"]'::jsonb) AS states,
            (r.settings ->> 'legal_section'::text) AS legal_section,
            ((r.settings ->> 'legal_days'::text))::integer AS legal_days
           FROM company_os.property_rules r
          WHERE ((r.rule_key = 'inspection_report'::text) AND (r.status = ANY (ARRAY['shadow'::text, 'live'::text])))
        ), held AS (
         SELECT i_1.id,
            i_1.unit_id,
            i_1.manager_id,
            i_1.kind,
            i_1.state,
            ((i_1.starts_at AT TIME ZONE lim_1.tz))::date AS held_on
           FROM company_os.property_inspections i_1,
            company_os.property_limits lim_1
          WHERE ((i_1.gone_at IS NULL) AND (NOT i_1.is_published))
        )
 SELECT ('inspection_report:'::text || i.id) AS must_id,
    'inspection_report'::text AS rule_key,
    s.version AS rule_version,
    s.status AS rule_status,
    1 AS stage,
        CASE
            WHEN ((lim.today - i.held_on) >= s.policy_day) THEN 'due'::text
            ELSE 'soon'::text
        END AS state,
    'inspection'::text AS record_kind,
    i.id AS record_id,
    i.unit_id,
    NULL::text AS task_id,
    COALESCE(i.manager_id, u.manager_id) AS owner_id,
    false AS for_backstop,
        CASE
            WHEN (i.state = 'booked'::text) THEN 'still_booked'::text
            ELSE 'not_published'::text
        END AS evidence,
    i.held_on AS anchor_on,
    (i.held_on + s.policy_day) AS trigger_on,
    (i.held_on + s.legal_days) AS legal_due_on,
    s.legal_section,
    NULL::integer AS days_behind,
    NULL::numeric AS amount,
    NULL::date AS tick_on,
    NULL::text AS tenancy_id
   FROM (((held i
     CROSS JOIN s)
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_live_units u ON ((u.id = i.unit_id)))
  WHERE ((i.kind = s.inspection_kind) AND (i.held_on <= (lim.today - s.soon_day)) AND (i.held_on > (lim.today - s.window_days)) AND (s.states ? i.state));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_must_inspection_report" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_steps" WITH (security_invoker=true) AS  SELECT k.id AS task_id,
    k.unit_id,
    btrim(k.summary) AS summary,
    k.closed_at,
        CASE
            WHEN ((c.value ->> 'rank'::text) ~ '^[0-9]{1,9}$'::text) THEN ((c.value ->> 'rank'::text))::integer
            ELSE NULL::integer
        END AS rank,
    btrim((c.value ->> 'name'::text)) AS name,
    COALESCE(((c.value ->> 'done'::text) = 'true'::text), false) AS done,
        CASE
            WHEN (((c.value ->> 'done'::text) = 'true'::text) AND ((c.value ->> 'done_on'::text) ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])'::text)) THEN
            CASE
                WHEN (((substr((c.value ->> 'done_on'::text), 9, 2))::integer)::numeric <= EXTRACT(day FROM ((("left"((c.value ->> 'done_on'::text), 7) || '-01'::text))::date + '1 mon -1 days'::interval))) THEN ("left"((c.value ->> 'done_on'::text), 10))::date
                ELSE NULL::date
            END
            ELSE NULL::date
        END AS done_on
   FROM (company_os.property_tasks k
     CROSS JOIN LATERAL jsonb_array_elements(k.steps) c(value))
  WHERE (k.gone_at IS NULL);

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_steps" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_must_arrears" WITH (security_invoker=true) AS  WITH s AS (
         SELECT r.version,
            r.status,
            ((r.settings ->> 'policy_day'::text))::integer AS policy_day,
            ((r.settings ->> 'soon_day'::text))::integer AS soon_day,
            ((r.settings ->> 'second_after_days'::text))::integer AS second_after,
            ((r.settings ->> 'third_after_days'::text))::integer AS third_after,
            ((r.settings ->> 'third_legal_days'::text))::integer AS third_legal,
            (r.settings ->> 'task_summary'::text) AS task_summary,
            (r.settings ->> 'first_step'::text) AS first_step,
            (r.settings ->> 'second_step'::text) AS second_step,
            (r.settings ->> 'third_step'::text) AS third_step,
            COALESCE((r.settings -> 'legal_sections'::text), '[]'::jsonb) AS sections,
            COALESCE((r.settings -> 'pause_task_contains'::text), '[]'::jsonb) AS pause_words
           FROM company_os.property_rules r
          WHERE ((r.rule_key = 'arrears'::text) AND (r.status = ANY (ARRAY['shadow'::text, 'live'::text])))
        ), ten AS (
         SELECT t.id,
            t.unit_id,
            t.arrears_days,
            t.arrears_amount,
            (lim_1.today - t.arrears_days) AS round_on
           FROM company_os.property_tenancies t,
            company_os.property_limits lim_1
          WHERE (t.is_present AND t.is_active AND (NOT t.is_closed) AND (t.arrears_days > 0) AND ((t.ends_on IS NULL) OR (t.ends_on >= lim_1.today)))
        ), task AS (
         SELECT st.unit_id,
            max(st.task_id) AS task_id,
            max(st.done_on) FILTER (WHERE (st.name ~~* s_1.first_step)) AS first_on,
            max(st.done_on) FILTER (WHERE (st.name ~~* s_1.second_step)) AS second_on,
            max(st.done_on) FILTER (WHERE (st.name ~~* s_1.third_step)) AS third_on
           FROM company_os.property_steps st,
            s s_1
          WHERE ((st.closed_at IS NULL) AND (st.summary ~~* s_1.task_summary))
          GROUP BY st.unit_id
        ), paused AS (
         SELECT DISTINCT k.unit_id
           FROM company_os.property_tasks k,
            s s_1
          WHERE ((k.gone_at IS NULL) AND (k.closed_at IS NULL) AND (EXISTS ( SELECT 1
                   FROM jsonb_array_elements_text(s_1.pause_words) w(word)
                  WHERE (k.summary ~~* (('%'::text || w.word) || '%'::text)))))
        ), x AS (
         SELECT ten.id,
            ten.unit_id,
            ten.arrears_days,
            ten.arrears_amount,
            ten.round_on,
            task.task_id,
            task.first_on,
                CASE
                    WHEN (task.first_on >= ten.round_on) THEN task.first_on
                    ELSE NULL::date
                END AS first_round_on,
                CASE
                    WHEN (task.second_on >= ten.round_on) THEN task.second_on
                    ELSE NULL::date
                END AS second_round_on,
                CASE
                    WHEN (task.third_on >= ten.round_on) THEN task.third_on
                    ELSE NULL::date
                END AS third_round_on,
            (paused.unit_id IS NOT NULL) AS is_paused
           FROM ((ten
             LEFT JOIN task ON ((task.unit_id = ten.unit_id)))
             LEFT JOIN paused ON ((paused.unit_id = ten.unit_id)))
        )
 SELECT ((('arrears:'::text || x.id) || ':'::text) || x.round_on) AS must_id,
    'arrears'::text AS rule_key,
    s.version AS rule_version,
    s.status AS rule_status,
        CASE
            WHEN (x.second_round_on IS NOT NULL) THEN 3
            WHEN (x.first_round_on IS NULL) THEN 1
            ELSE 2
        END AS stage,
        CASE
            WHEN x.is_paused THEN 'paused'::text
            WHEN ((x.second_round_on IS NOT NULL) AND (lim.today >= (x.second_round_on + s.third_after))) THEN 'due'::text
            WHEN (x.second_round_on IS NOT NULL) THEN 'waiting'::text
            WHEN ((x.first_round_on IS NULL) AND (x.arrears_days >= s.policy_day)) THEN 'due'::text
            WHEN (x.first_round_on IS NULL) THEN 'soon'::text
            WHEN (lim.today >= (x.first_round_on + s.second_after)) THEN 'due'::text
            ELSE 'waiting'::text
        END AS state,
    'tenancy'::text AS record_kind,
    x.id AS record_id,
    x.unit_id,
    x.task_id,
    u.manager_id AS owner_id,
    false AS for_backstop,
        CASE
            WHEN (x.second_round_on IS NOT NULL) THEN 'second_ticked'::text
            WHEN (x.first_round_on IS NOT NULL) THEN 'first_ticked'::text
            WHEN (x.task_id IS NULL) THEN 'no_task'::text
            WHEN (x.first_on IS NOT NULL) THEN 'earlier_round_tick'::text
            ELSE 'step_unticked'::text
        END AS evidence,
    x.round_on AS anchor_on,
        CASE
            WHEN (x.second_round_on IS NOT NULL) THEN (x.second_round_on + s.third_after)
            WHEN (x.first_round_on IS NULL) THEN (x.round_on + s.policy_day)
            ELSE (x.first_round_on + s.second_after)
        END AS trigger_on,
        CASE
            WHEN (x.second_round_on IS NOT NULL) THEN (x.second_round_on + s.third_legal)
            ELSE NULL::date
        END AS legal_due_on,
    (s.sections ->>
        CASE
            WHEN (x.second_round_on IS NOT NULL) THEN 2
            WHEN (x.first_round_on IS NULL) THEN 0
            ELSE 1
        END) AS legal_section,
    x.arrears_days AS days_behind,
    x.arrears_amount AS amount,
    COALESCE(x.second_round_on, x.first_round_on, x.first_on) AS tick_on,
    x.id AS tenancy_id
   FROM (((x
     CROSS JOIN s)
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_live_units u ON ((u.id = x.unit_id)))
  WHERE (((x.second_round_on IS NULL) OR (x.third_round_on IS NULL)) AND ((x.second_round_on IS NOT NULL) OR (x.first_round_on IS NOT NULL) OR (x.arrears_days >= s.soon_day)));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_must_arrears" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_must_final_report" WITH (security_invoker=true) AS  WITH s AS (
         SELECT r.version,
            r.status,
            ((r.settings ->> 'policy_day'::text))::integer AS policy_day,
            ((r.settings ->> 'backstop_day'::text))::integer AS backstop_day,
            ((r.settings ->> 'soon_day'::text))::integer AS soon_day,
            ((r.settings ->> 'legal_days'::text))::integer AS legal_days,
            (r.settings ->> 'legal_section'::text) AS legal_section,
            (r.settings ->> 'task_summary'::text) AS task_summary,
            (r.settings ->> 'clear_step'::text) AS clear_step,
            ((r.settings ->> 'tick_from_days_before_end'::text))::integer AS before_days,
            ((r.settings ->> 'window_days'::text))::integer AS window_days,
            (r.settings ->> 'inspection_kind'::text) AS inspection_kind,
            ((r.settings ->> 'inspection_from_days_before'::text))::integer AS inspection_before,
            ((r.settings ->> 'inspection_to_days_after'::text))::integer AS inspection_after
           FROM company_os.property_rules r
          WHERE ((r.rule_key = 'final_report'::text) AND (r.status = ANY (ARRAY['shadow'::text, 'live'::text])))
        ), ended AS (
         SELECT DISTINCT ON (t.unit_id, t.ends_on) t.id,
            t.unit_id,
            t.ends_on
           FROM company_os.property_tenancies t,
            company_os.property_limits lim_1,
            s s_1
          WHERE (t.is_present AND (t.ends_on <= (lim_1.today - s_1.soon_day)) AND (t.ends_on > (lim_1.today - s_1.window_days)))
          ORDER BY t.unit_id, t.ends_on, t.id
        ), x AS (
         SELECT e.id,
            e.unit_id,
            e.ends_on,
            ( SELECT max(st.task_id) AS max
                   FROM company_os.property_steps st
                  WHERE ((st.unit_id = e.unit_id) AND (st.closed_at IS NULL) AND (st.summary ~~* s_1.task_summary))) AS task_id,
            (EXISTS ( SELECT 1
                   FROM company_os.property_steps st
                  WHERE ((st.unit_id = e.unit_id) AND (st.summary ~~* s_1.task_summary) AND (st.name ~~* s_1.clear_step) AND st.done AND (st.done_on >= (e.ends_on - s_1.before_days))))) AS step_ticked,
            (EXISTS ( SELECT 1
                   FROM company_os.property_tasks k
                  WHERE ((k.unit_id = e.unit_id) AND (k.gone_at IS NULL) AND (k.summary ~~* s_1.task_summary) AND (k.closed_at IS NOT NULL) AND (((k.closed_at AT TIME ZONE lim_1.tz))::date >= (e.ends_on - s_1.before_days))))) AS task_closed,
            (EXISTS ( SELECT 1
                   FROM company_os.property_inspections i
                  WHERE ((i.unit_id = e.unit_id) AND (i.gone_at IS NULL) AND (i.kind = s_1.inspection_kind) AND i.is_published AND (i.state <> 'unknown'::text) AND ((((i.starts_at AT TIME ZONE lim_1.tz))::date >= (e.ends_on - s_1.inspection_before)) AND (((i.starts_at AT TIME ZONE lim_1.tz))::date <= (e.ends_on + s_1.inspection_after)))))) AS inspection_published
           FROM ((ended e
             CROSS JOIN s s_1)
             CROSS JOIN company_os.property_limits lim_1)
        )
 SELECT ('final_report:'::text || x.id) AS must_id,
    'final_report'::text AS rule_key,
    s.version AS rule_version,
    s.status AS rule_status,
    1 AS stage,
        CASE
            WHEN ((lim.today - x.ends_on) >= s.policy_day) THEN 'due'::text
            ELSE 'soon'::text
        END AS state,
    'tenancy'::text AS record_kind,
    x.id AS record_id,
    x.unit_id,
    x.task_id,
    u.manager_id AS owner_id,
    COALESCE(((lim.today - x.ends_on) >= s.backstop_day), false) AS for_backstop,
        CASE
            WHEN (x.task_id IS NULL) THEN 'no_task'::text
            ELSE 'step_unticked'::text
        END AS evidence,
    x.ends_on AS anchor_on,
    (x.ends_on + s.policy_day) AS trigger_on,
    (x.ends_on + s.legal_days) AS legal_due_on,
    s.legal_section,
    NULL::integer AS days_behind,
    NULL::numeric AS amount,
    NULL::date AS tick_on,
    x.id AS tenancy_id
   FROM (((x
     CROSS JOIN s)
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_live_units u ON ((u.id = x.unit_id)))
  WHERE (NOT (x.step_ticked OR x.task_closed OR x.inspection_published));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_must_final_report" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_vacates" WITH (security_invoker=true) AS  WITH ten AS (
         SELECT t.id,
            t.unit_id,
            t.contact_id,
            t.ends_on,
            t.break_lease_on,
            t.is_closed,
            t.source_updated_at,
            (t.is_closed OR (NOT t.is_active)) AS is_over
           FROM company_os.property_tenancies t
          WHERE (t.is_present AND (t.ends_on IS NOT NULL))
        ), latest AS (
         SELECT ten.unit_id,
            max(ten.ends_on) AS ends_on
           FROM ten,
            company_os.property_limits lim
          WHERE ((ten.ends_on <= lim.today) AND (ten.unit_id IS NOT NULL))
          GROUP BY ten.unit_id
        ), task AS MATERIALIZED (
         SELECT k.unit_id,
            k.contact_id,
            ((k.closed_at AT TIME ZONE lim.tz))::date AS closed_day,
            COALESCE((k.summary ~~* lim.vacate_task_summary), false) AS is_vacate,
            (EXISTS ( SELECT 1
                   FROM jsonb_array_elements_text(lim.vacate_branch_words) w_1(word)
                  WHERE (k.summary ~~* (('%'::text || w_1.word) || '%'::text)))) AS is_branch
           FROM (company_os.property_tasks k
             CROSS JOIN company_os.property_limits lim)
          WHERE ((k.gone_at IS NULL) AND (k.unit_id IN ( SELECT ten.unit_id
                   FROM ten)))
        ), vacate AS (
         SELECT ten.id,
            count(*) FILTER (WHERE (k.closed_day IS NULL)) AS open_n,
            max(k.closed_day) FILTER (WHERE (k.closed_day >= (ten.ends_on - lim.vacate_from_days_before))) AS closed_day
           FROM ((ten
             CROSS JOIN company_os.property_limits lim)
             JOIN task k ON ((k.is_vacate AND (k.unit_id = ten.unit_id) AND (k.contact_id = ten.contact_id))))
          GROUP BY ten.id
        ), branch AS (
         SELECT ten.id,
            count(*) FILTER (WHERE (k.closed_day IS NULL)) AS open_n,
            max(k.closed_day) FILTER (WHERE (k.closed_day >= ten.ends_on)) AS closed_day
           FROM ((ten
             LEFT JOIN latest l ON ((l.unit_id = ten.unit_id)))
             JOIN task k ON ((k.is_branch AND (k.unit_id = ten.unit_id) AND ((k.contact_id = ten.contact_id) OR ((k.contact_id IS NULL) AND COALESCE((ten.ends_on = l.ends_on), false))))))
          GROUP BY ten.id
        ), held AS (
         SELECT ten.id,
            ten.unit_id,
            ten.contact_id,
            ten.ends_on,
            ten.break_lease_on,
            ten.is_closed,
            ten.source_updated_at,
            ten.is_over,
            lim.tz,
            COALESCE((ten.ends_on = l.ends_on), false) AS latest_on_unit,
            COALESCE(v.open_n, (0)::bigint) AS vacate_open_n,
            v.closed_day AS vacate_closed_on,
            COALESCE(b.open_n, (0)::bigint) AS branch_open_n,
            b.closed_day AS branch_closed_on,
            COALESCE((nv.value = 'true'::jsonb), false) AS not_vacate,
                CASE
                    WHEN (nv.value = 'true'::jsonb) THEN ((nv.set_at AT TIME ZONE lim.tz))::date
                    ELSE NULL::date
                END AS not_vacate_on
           FROM (((((ten
             CROSS JOIN company_os.property_limits lim)
             LEFT JOIN latest l ON ((l.unit_id = ten.unit_id)))
             LEFT JOIN vacate v ON ((v.id = ten.id)))
             LEFT JOIN branch b ON ((b.id = ten.id)))
             LEFT JOIN LATERAL ( SELECT f.value,
                    f.set_at
                   FROM company_os.property_vacate_facts f
                  WHERE ((f.tenancy_id = ten.id) AND (f.fact = 'not_vacate'::text) AND (jsonb_typeof(f.value) = 'boolean'::text))
                  ORDER BY f.set_at DESC, f.id DESC
                 LIMIT 1) nv ON (true))
        ), worked AS (
         SELECT h.id,
            h.unit_id,
            h.contact_id,
            h.ends_on,
            h.break_lease_on,
            h.is_closed,
            h.source_updated_at,
            h.is_over,
            h.tz,
            h.latest_on_unit,
            h.vacate_open_n,
            h.vacate_closed_on,
            h.branch_open_n,
            h.branch_closed_on,
            h.not_vacate,
            h.not_vacate_on,
                CASE
                    WHEN h.not_vacate THEN true
                    WHEN ((h.vacate_open_n > 0) OR (h.branch_open_n > 0)) THEN false
                    WHEN (h.vacate_closed_on IS NOT NULL) THEN true
                    ELSE h.is_over
                END AS ended
           FROM held h
        )
 SELECT id AS tenancy_id,
    unit_id,
    contact_id,
    ends_on,
    break_lease_on,
    is_closed,
    is_over,
    (vacate_open_n > 0) AS vacate_task_open,
    (branch_open_n > 0) AS branch_open,
    latest_on_unit,
    ended,
        CASE
            WHEN not_vacate THEN not_vacate_on
            WHEN ended THEN GREATEST(COALESCE(vacate_closed_on,
            CASE
                WHEN is_over THEN ((source_updated_at AT TIME ZONE tz))::date
                ELSE NULL::date
            END), branch_closed_on)
            ELSE NULL::date
        END AS ended_on,
    not_vacate
   FROM worked w;

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_vacates" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_items" WITH (security_invoker=true) AS  SELECT x.item_id,
    x.kind,
    x.source_id,
    x.unit_id,
    x.title,
    x.item_date,
    x.date_kind,
    x.assignee_id,
    u.manager_id AS unit_manager_id,
    x.rank,
    x.money_at_risk,
    x.tag
   FROM (( SELECT ('task:'::text || t.id) AS "?column?",
            'task'::text AS "?column?",
            t.id,
            t.unit_id,
            COALESCE(NULLIF(btrim(t.summary), ''::text), 'Task'::text) AS "coalesce",
            t.due_on,
            'due'::text AS "?column?",
            t.manager_id,
            NULL::integer AS int4,
            NULL::numeric AS "numeric",
            NULL::text AS text
           FROM company_os.property_tasks t
          WHERE ((t.gone_at IS NULL) AND (t.closed_at IS NULL) AND (t.state <> 'closed'::text))
        UNION ALL
         SELECT ('job:'::text || j.id),
                CASE
                    WHEN (j.state = 'quoted'::text) THEN 'quote'::text
                    ELSE 'job'::text
                END AS "case",
            j.id,
            j.unit_id,
            COALESCE(NULLIF(btrim(j.summary), ''::text), ('Job '::text || j.number), 'Job'::text) AS "coalesce",
            j.due_on,
            'due'::text AS text,
            j.manager_id,
            (j.rank)::integer AS rank,
            NULL::numeric AS "numeric",
            NULL::text AS text
           FROM company_os.property_jobs j
          WHERE ((j.gone_at IS NULL) AND (j.closed_at IS NULL) AND (j.state = ANY (ARRAY['open'::text, 'quoted'::text])))
        UNION ALL
         SELECT ('inspection:'::text || i.id),
            'inspection'::text AS text,
            i.id,
            i.unit_id,
            COALESCE(((upper("left"(i.kind, 1)) || substr(i.kind, 2)) || ' inspection'::text), 'Inspection'::text) AS "coalesce",
            COALESCE(((i.starts_at AT TIME ZONE lim.tz))::date, i.due_on) AS "coalesce",
                CASE
                    WHEN (i.starts_at IS NOT NULL) THEN 'booked'::text
                    ELSE 'due'::text
                END AS "case",
            i.manager_id,
            NULL::integer AS int4,
            NULL::numeric AS "numeric",
            NULL::text AS text
           FROM company_os.property_inspections i,
            company_os.property_limits lim
          WHERE ((i.gone_at IS NULL) AND (i.closed_at IS NULL) AND (i.state = 'booked'::text))
        UNION ALL
         SELECT ('arrears:'::text || t.id),
            'arrears'::text AS text,
            t.id,
            t.unit_id,
            (t.arrears_days ||
                CASE
                    WHEN (t.arrears_days = 1) THEN ' day behind'::text
                    ELSE ' days behind'::text
                END),
            t.paid_to,
            'paid_to'::text AS text,
            NULL::text AS text,
            NULL::integer AS int4,
            t.arrears_amount,
            NULL::text AS text
           FROM company_os.property_tenancies t,
            company_os.property_limits lim
          WHERE (t.is_present AND t.is_active AND (NOT t.is_closed) AND (t.arrears_days > 0) AND ((t.ends_on IS NULL) OR (t.ends_on >= lim.today)) AND ((t.starts_on IS NULL) OR (t.starts_on <= lim.today)))
        UNION ALL
         SELECT ('vacate:'::text || v.tenancy_id),
            'vacate'::text AS text,
            v.tenancy_id,
            v.unit_id,
            'Tenant vacating'::text AS text,
            v.ends_on,
            'moves_out'::text AS text,
            NULL::text AS text,
            NULL::integer AS int4,
            NULL::numeric AS "numeric",
                CASE
                    WHEN (v.break_lease_on IS NOT NULL) THEN 'Break lease'::text
                    ELSE NULL::text
                END AS "case"
           FROM company_os.property_vacates v
          WHERE (NOT v.ended)
        UNION ALL
         SELECT ('move_in:'::text || t.id),
            'move_in'::text AS text,
            t.id,
            t.unit_id,
            'Tenant moving in'::text AS text,
            t.starts_on,
            'moves_in'::text AS text,
            NULL::text AS text,
            NULL::integer AS int4,
            NULL::numeric AS "numeric",
            NULL::text AS text
           FROM company_os.property_tenancies t,
            company_os.property_limits lim
          WHERE (t.is_present AND (NOT t.is_closed) AND (t.starts_on > lim.today))
        UNION ALL
         SELECT ('renewal:'::text || t.id),
            'renewal'::text AS text,
            t.id,
            t.unit_id,
            'Lease renewal'::text AS text,
            LEAST(t.agreement_ends_on, t.next_review_on) AS "least",
                CASE
                    WHEN ((t.next_review_on < t.agreement_ends_on) OR (t.agreement_ends_on IS NULL)) THEN 'review'::text
                    ELSE 'agreement_end'::text
                END AS "case",
            NULL::text AS text,
            NULL::integer AS int4,
            NULL::numeric AS "numeric",
            NULL::text AS text
           FROM company_os.property_tenancies t,
            company_os.property_limits lim
          WHERE (t.is_present AND t.is_active AND (NOT t.is_closed) AND (t.ends_on IS NULL) AND (LEAST(t.agreement_ends_on, t.next_review_on) <= (lim.today + lim.renewal_days)))) x(item_id, kind, source_id, unit_id, title, item_date, date_kind, assignee_id, rank, money_at_risk, tag)
     LEFT JOIN company_os.property_live_units u ON ((u.id = x.unit_id)));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_items" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_who" WITH (security_invoker=true) AS  SELECT m.id AS member_id,
    COALESCE(a.alias_of, m.id) AS counts_as,
    COALESCE(c.name, m.name) AS name,
    COALESCE((a.kind = 'shared'::text), false) AS is_shared,
    ( SELECT COALESCE(g.label, g.name) AS "coalesce"
           FROM company_os.property_groups g
          WHERE ((g.kind = 'team'::text) AND (g.name = ANY (c.groups)))
          ORDER BY g."position", g.name
         LIMIT 1) AS team
   FROM ((company_os.property_members m
     LEFT JOIN company_os.property_member_links a ON ((a.member_id = m.id)))
     LEFT JOIN company_os.property_members c ON ((c.id = COALESCE(a.alias_of, m.id))));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_who" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_bonds_open" WITH (security_invoker=true) AS  WITH s AS (
         SELECT r.version,
            r.status,
            ((r.settings ->> 'open_days'::text))::integer AS open_days,
            (r.settings ->> 'task_summary'::text) AS task_summary,
            (r.settings ->> 'dispute_step'::text) AS dispute_step,
            (r.settings ->> 'court_task_summary'::text) AS court_task_summary,
            ( SELECT (d.settings ->> 'task_summary'::text)
                   FROM company_os.property_rules d
                  WHERE ((d.rule_key = 'dispute'::text) AND (d.status = ANY (ARRAY['shadow'::text, 'live'::text])))) AS dispute_task_summary
           FROM company_os.property_rules r
          WHERE ((r.rule_key = 'bond_open'::text) AND (r.status = ANY (ARRAY['shadow'::text, 'live'::text])))
        ), paired AS (
         SELECT DISTINCT ON (k.id) k.id AS task_id,
            k.unit_id,
            y.id AS tenancy_id,
            y.ends_on
           FROM ((company_os.property_tasks k
             CROSS JOIN s s_1)
             JOIN company_os.property_tenancies y ON (((y.contact_id = k.contact_id) AND (y.unit_id = k.unit_id))))
          WHERE ((k.gone_at IS NULL) AND (k.closed_at IS NULL) AND (k.summary ~~* s_1.task_summary))
          ORDER BY k.id, y.ends_on DESC, y.id
        )
 SELECT ('bond_open:'::text || p.task_id) AS bond_id,
    s.version AS rule_version,
    s.status AS rule_status,
    s.open_days,
    p.task_id,
    ('task:'::text || p.task_id) AS item_id,
    p.unit_id,
    p.tenancy_id,
    p.ends_on,
    (lim.today - p.ends_on) AS days_open,
    ((EXISTS ( SELECT 1
           FROM company_os.property_steps st
          WHERE ((st.task_id = p.task_id) AND st.done AND (st.name ~~* s.dispute_step)))) OR (EXISTS ( SELECT 1
           FROM company_os.property_tasks c
          WHERE ((c.unit_id = p.unit_id) AND (c.gone_at IS NULL) AND (c.closed_at IS NULL) AND ((c.summary ~~* s.court_task_summary) OR (c.summary ~~* s.dispute_task_summary)))))) AS in_dispute,
    u.manager_id AS owner_id,
        CASE
            WHEN w.is_shared THEN NULL::text
            ELSE COALESCE(w.counts_as, u.manager_id)
        END AS owner_member_id,
    w.team,
    u.address_text
   FROM ((((paired p
     CROSS JOIN s)
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_live_units u ON ((u.id = p.unit_id)))
     LEFT JOIN company_os.property_who w ON ((w.member_id = u.manager_id)))
  WHERE ((lim.today - p.ends_on) >= s.open_days);

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_bonds_open" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_judged_items" WITH (security_invoker=true) AS  SELECT i.item_id,
    i.kind,
    i.source_id,
    i.unit_id,
    u.address_text,
    i.title,
    i.item_date,
    i.date_kind,
    i.assignee_id,
    wa.name AS assignee_name,
    i.unit_manager_id,
        CASE
            WHEN (i.item_date IS NULL) THEN 'nodate'::text
            WHEN ((lim.aged_kinds ? i.kind) AND ((lim.today - i.item_date) >= lim.aged_days)) THEN 'aged'::text
            WHEN (i.item_date < lim.today) THEN 'overdue'::text
            WHEN (i.item_date = lim.today) THEN 'today'::text
            WHEN (i.item_date <= ((date_trunc('week'::text, (lim.today)::timestamp with time zone))::date + 13)) THEN 'week'::text
            ELSE 'later'::text
        END AS bucket,
    dl.days_late,
    (COALESCE(((lim.legal_safety -> 'kinds'::text) ? i.kind), false) OR (EXISTS ( SELECT 1
           FROM jsonb_array_elements_text(COALESCE((lim.legal_safety -> 'title_contains'::text), '[]'::jsonb)) p(phrase)
          WHERE (i.title ~~* (('%'::text || p.phrase) || '%'::text))))) AS legal_safety,
    i.rank,
    i.money_at_risk,
    i.tag,
    COALESCE(((i.kind = 'arrears'::text) AND (dl.days_late >= lim.arrears_days)), false) AS arrears_due
   FROM (((((company_os.property_items i
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_tenancies st ON (((i.kind = 'arrears'::text) AND (st.id = i.source_id))))
     CROSS JOIN LATERAL ( SELECT COALESCE(
                CASE
                    WHEN (i.kind = 'arrears'::text) THEN st.arrears_days
                    ELSE NULL::integer
                END, (lim.today - i.item_date)) AS days_late) dl)
     LEFT JOIN company_os.property_who wa ON ((wa.member_id = i.assignee_id)))
     LEFT JOIN company_os.property_live_units u ON ((u.id = i.unit_id)));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_judged_items" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_must_do" WITH (security_invoker=true) AS  SELECT m.must_id,
    m.rule_key,
    m.rule_version,
    m.rule_status,
    m.stage,
    m.state,
    m.record_kind,
    m.record_id,
    m.unit_id,
    m.task_id,
    m.owner_id,
        CASE
            WHEN w.is_shared THEN NULL::text
            ELSE COALESCE(w.counts_as, m.owner_id)
        END AS owner_member_id,
    w.team,
    m.for_backstop,
    m.evidence,
    m.anchor_on,
    m.trigger_on,
    m.legal_due_on,
    m.legal_section,
    (lim.today - m.trigger_on) AS days_past_trigger,
    (lim.today - m.legal_due_on) AS days_past_legal,
    m.days_behind,
    m.amount,
    m.tick_on,
    u.address_text,
    NULLIF(btrim(c.name), ''::text) AS tenant_name
   FROM (((((( SELECT property_must_arrears.must_id,
            property_must_arrears.rule_key,
            property_must_arrears.rule_version,
            property_must_arrears.rule_status,
            property_must_arrears.stage,
            property_must_arrears.state,
            property_must_arrears.record_kind,
            property_must_arrears.record_id,
            property_must_arrears.unit_id,
            property_must_arrears.task_id,
            property_must_arrears.owner_id,
            property_must_arrears.for_backstop,
            property_must_arrears.evidence,
            property_must_arrears.anchor_on,
            property_must_arrears.trigger_on,
            property_must_arrears.legal_due_on,
            property_must_arrears.legal_section,
            property_must_arrears.days_behind,
            property_must_arrears.amount,
            property_must_arrears.tick_on,
            property_must_arrears.tenancy_id
           FROM company_os.property_must_arrears
        UNION ALL
         SELECT property_must_final_report.must_id,
            property_must_final_report.rule_key,
            property_must_final_report.rule_version,
            property_must_final_report.rule_status,
            property_must_final_report.stage,
            property_must_final_report.state,
            property_must_final_report.record_kind,
            property_must_final_report.record_id,
            property_must_final_report.unit_id,
            property_must_final_report.task_id,
            property_must_final_report.owner_id,
            property_must_final_report.for_backstop,
            property_must_final_report.evidence,
            property_must_final_report.anchor_on,
            property_must_final_report.trigger_on,
            property_must_final_report.legal_due_on,
            property_must_final_report.legal_section,
            property_must_final_report.days_behind,
            property_must_final_report.amount,
            property_must_final_report.tick_on,
            property_must_final_report.tenancy_id
           FROM company_os.property_must_final_report
        UNION ALL
         SELECT property_must_inspection_report.must_id,
            property_must_inspection_report.rule_key,
            property_must_inspection_report.rule_version,
            property_must_inspection_report.rule_status,
            property_must_inspection_report.stage,
            property_must_inspection_report.state,
            property_must_inspection_report.record_kind,
            property_must_inspection_report.record_id,
            property_must_inspection_report.unit_id,
            property_must_inspection_report.task_id,
            property_must_inspection_report.owner_id,
            property_must_inspection_report.for_backstop,
            property_must_inspection_report.evidence,
            property_must_inspection_report.anchor_on,
            property_must_inspection_report.trigger_on,
            property_must_inspection_report.legal_due_on,
            property_must_inspection_report.legal_section,
            property_must_inspection_report.days_behind,
            property_must_inspection_report.amount,
            property_must_inspection_report.tick_on,
            property_must_inspection_report.tenancy_id
           FROM company_os.property_must_inspection_report
        UNION ALL
         SELECT property_must_dispute.must_id,
            property_must_dispute.rule_key,
            property_must_dispute.rule_version,
            property_must_dispute.rule_status,
            property_must_dispute.stage,
            property_must_dispute.state,
            property_must_dispute.record_kind,
            property_must_dispute.record_id,
            property_must_dispute.unit_id,
            property_must_dispute.task_id,
            property_must_dispute.owner_id,
            property_must_dispute.for_backstop,
            property_must_dispute.evidence,
            property_must_dispute.anchor_on,
            property_must_dispute.trigger_on,
            property_must_dispute.legal_due_on,
            property_must_dispute.legal_section,
            property_must_dispute.days_behind,
            property_must_dispute.amount,
            property_must_dispute.tick_on,
            property_must_dispute.tenancy_id
           FROM company_os.property_must_dispute) m
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_who w ON ((w.member_id = m.owner_id)))
     LEFT JOIN company_os.property_live_units u ON ((u.id = m.unit_id)))
     LEFT JOIN company_os.property_tenancies t ON ((t.id = m.tenancy_id)))
     LEFT JOIN company_os.property_contacts c ON ((c.id = t.contact_id)));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_must_do" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_must_team_counts" WITH (security_invoker=true) AS  SELECT property_must_do.team,
    property_must_do.rule_key,
    property_must_do.rule_version,
    property_must_do.rule_status,
    property_must_do.stage,
    property_must_do.state,
    (count(*))::integer AS n,
    (count(*) FILTER (WHERE property_must_do.for_backstop))::integer AS n_backstop,
    (count(*) FILTER (WHERE (property_must_do.days_past_legal >= 0)))::integer AS n_past_legal
   FROM company_os.property_must_do
  GROUP BY property_must_do.team, property_must_do.rule_key, property_must_do.rule_version, property_must_do.rule_status, property_must_do.stage, property_must_do.state
UNION ALL
 SELECT property_bonds_open.team,
    'bond_open'::text AS rule_key,
    property_bonds_open.rule_version,
    property_bonds_open.rule_status,
    1 AS stage,
        CASE
            WHEN property_bonds_open.in_dispute THEN 'waiting'::text
            ELSE 'due'::text
        END AS state,
    (count(*))::integer AS n,
    0 AS n_backstop,
    0 AS n_past_legal
   FROM company_os.property_bonds_open
  GROUP BY property_bonds_open.team, property_bonds_open.rule_version, property_bonds_open.rule_status, property_bonds_open.in_dispute;

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_must_team_counts" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_owner_items" WITH (security_invoker=true) AS  SELECT COALESCE(wm.counts_as, wa.counts_as) AS owner_id,
        CASE
            WHEN (wm.counts_as IS NOT NULL) THEN wm.team
            ELSE wa.team
        END AS team,
    i.item_id,
    i.kind,
    i.source_id,
    i.unit_id,
    i.address_text,
    i.title,
    i.item_date,
    i.date_kind,
    i.assignee_id,
    i.assignee_name,
    i.unit_manager_id,
    i.bucket,
    i.days_late,
    i.legal_safety,
    i.rank,
    i.money_at_risk,
    i.tag,
    i.arrears_due
   FROM ((company_os.property_judged_items i
     LEFT JOIN company_os.property_who wa ON ((wa.member_id = i.assignee_id)))
     LEFT JOIN company_os.property_who wm ON ((wm.member_id = i.unit_manager_id)));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_owner_items" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_person_items" WITH (security_invoker=true) AS  SELECT r.counts_as AS member_id,
    r.relation,
    i.item_id,
    i.kind,
    i.source_id,
    i.unit_id,
    i.address_text,
    i.title,
    i.item_date,
    i.date_kind,
    i.assignee_id,
    i.assignee_name,
    i.unit_manager_id,
    i.bucket,
    i.days_late,
    i.legal_safety,
    i.rank,
    i.money_at_risk,
    i.tag,
    p.until_on AS parked_until,
    i.arrears_due
   FROM (((((company_os.property_judged_items i
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_who wa ON ((wa.member_id = i.assignee_id)))
     LEFT JOIN company_os.property_who wm ON ((wm.member_id = i.unit_manager_id)))
     CROSS JOIN LATERAL ( VALUES (wa.counts_as,'assigned'::text,wa.is_shared), (wm.counts_as,'unit'::text,wm.is_shared)) r(counts_as, relation, is_shared))
     LEFT JOIN company_os.property_parked p ON (((p.member_id = r.counts_as) AND (p.item_id = i.item_id) AND (p.until_on > lim.today))))
  WHERE ((r.counts_as IS NOT NULL) AND (NOT r.is_shared) AND (NOT ((r.relation = 'unit'::text) AND (NOT (wa.counts_as IS DISTINCT FROM wm.counts_as)))) AND ((i.kind <> 'job'::text) OR (i.rank IS NULL) OR (lim.listed_job_ranks @> to_jsonb(i.rank))));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_person_items" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_checks_now" WITH (security_invoker=true) AS  WITH item AS MATERIALIZED (
         SELECT property_items.item_id,
            property_items.item_date
           FROM company_os.property_items
        ), owned AS MATERIALIZED (
         SELECT property_owner_items.owner_id,
            property_owner_items.item_id
           FROM company_os.property_owner_items
        ), person AS MATERIALIZED (
         SELECT count(*) AS n,
            count(DISTINCT ROW(property_person_items.member_id, property_person_items.item_id)) AS distinct_n
           FROM company_os.property_person_items
        )
 SELECT 'leaders_count_every_item_once'::text AS check_key,
    'all'::text AS scope,
    ( SELECT (count(*))::integer AS count
           FROM item) AS expected,
    ( SELECT (count(*))::integer AS count
           FROM owned) AS actual,
    (( SELECT count(*) AS count
           FROM item) = ( SELECT count(*) AS count
           FROM owned)) AS ok,
    jsonb_build_object('no_owner', ( SELECT count(*) AS count
           FROM owned
          WHERE (owned.owner_id IS NULL))) AS detail
UNION ALL
 SELECT 'person_lists_hold_items_once'::text AS check_key,
    'all'::text AS scope,
    0 AS expected,
    ( SELECT ((person.n - person.distinct_n))::integer AS int4
           FROM person) AS actual,
    ( SELECT (person.n = person.distinct_n)
           FROM person) AS ok,
    '{}'::jsonb AS detail
UNION ALL
 SELECT 'no_future_closed_dates'::text AS check_key,
    'all'::text AS scope,
    0 AS expected,
    x.n AS actual,
    (x.n = 0) AS ok,
    '{}'::jsonb AS detail
   FROM ( SELECT (((( SELECT count(*) AS count
                   FROM company_os.property_tasks
                  WHERE (property_tasks.closed_at > now())) + ( SELECT count(*) AS count
                   FROM company_os.property_jobs
                  WHERE (property_jobs.closed_at > now()))) + ( SELECT count(*) AS count
                   FROM company_os.property_inspections
                  WHERE (property_inspections.closed_at > now()))))::integer AS n) x
UNION ALL
 SELECT 'owners_present'::text AS check_key,
    'all'::text AS scope,
    0 AS expected,
    x.n AS actual,
    (x.n = 0) AS ok,
    '{}'::jsonb AS detail
   FROM ( SELECT (count(*))::integer AS n
           FROM (owned o
             JOIN company_os.property_members m ON ((m.id = o.owner_id)))
          WHERE (NOT m.is_present)) x
UNION ALL
 SELECT 'aliases_resolve'::text AS check_key,
    'all'::text AS scope,
    0 AS expected,
    x.n AS actual,
    (x.n = 0) AS ok,
    '{}'::jsonb AS detail
   FROM ( SELECT (count(*))::integer AS n
           FROM (company_os.property_member_links a
             JOIN company_os.property_member_links b ON ((b.member_id = a.alias_of)))
          WHERE (a.kind = 'alias'::text)) x
UNION ALL
 SELECT 'statuses_known'::text AS check_key,
    s.kind AS scope,
    0 AS expected,
    s.n AS actual,
    (s.n = 0) AS ok,
    jsonb_build_object('statuses', s.statuses) AS detail
   FROM ( SELECT 'task'::text AS kind,
            (count(*))::integer AS n,
            COALESCE(jsonb_agg(DISTINCT property_tasks.source_status), '[]'::jsonb) AS statuses
           FROM company_os.property_tasks
          WHERE ((property_tasks.gone_at IS NULL) AND (property_tasks.closed_at IS NULL) AND (property_tasks.state = 'unknown'::text))
        UNION ALL
         SELECT 'job'::text AS text,
            (count(*))::integer AS count,
            COALESCE(jsonb_agg(DISTINCT property_jobs.source_status), '[]'::jsonb) AS "coalesce"
           FROM company_os.property_jobs
          WHERE ((property_jobs.gone_at IS NULL) AND (property_jobs.closed_at IS NULL) AND (property_jobs.state = 'unknown'::text))
        UNION ALL
         SELECT 'inspection'::text AS text,
            (count(*))::integer AS count,
            COALESCE(jsonb_agg(DISTINCT property_inspections.source_status), '[]'::jsonb) AS "coalesce"
           FROM company_os.property_inspections
          WHERE ((property_inspections.gone_at IS NULL) AND (property_inspections.closed_at IS NULL) AND (property_inspections.state = 'unknown'::text))) s
UNION ALL
 SELECT 'pins_follow_their_item'::text AS check_key,
    'all'::text AS scope,
    0 AS expected,
    x.n AS actual,
    (x.n = 0) AS ok,
    '{}'::jsonb AS detail
   FROM ( SELECT (count(*))::integer AS n
           FROM (company_os.tasks t
             JOIN item i ON ((i.item_id = ((substr(t.subject_type, (length('property:'::text) + 1)) || ':'::text) || (t.subject_id)::text))))
          WHERE ((t.subject_type ~~ 'property:%'::text) AND (t.status = 'open'::text) AND (t.archived_at IS NULL) AND (t.due_date IS DISTINCT FROM i.item_date))) x;

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_checks_now" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_person_counts" WITH (security_invoker=true) AS  SELECT member_id,
    relation,
    bucket,
    (count(*))::integer AS n
   FROM company_os.property_person_items
  GROUP BY member_id, relation, bucket;

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_person_counts" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_pods" WITH (security_invoker=true) AS  SELECT DISTINCT COALESCE(g.label, n.name) AS pod,
    w.counts_as AS member_id
   FROM (((company_os.property_members m
     CROSS JOIN LATERAL unnest(m.groups) n(name))
     LEFT JOIN company_os.property_groups g ON ((g.name = n.name)))
     JOIN company_os.property_who w ON ((w.member_id = m.id)))
  WHERE (m.is_present AND (btrim(n.name) <> ''::text) AND (COALESCE(g.kind, 'pod'::text) = 'pod'::text) AND (NOT w.is_shared));

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_pods" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_scorecard_items" WITH (security_invoker=true) AS  SELECT c.category,
    o.team,
    o.owner_id,
    o.item_id,
    o.kind,
    o.source_id,
    o.unit_id,
    o.address_text,
    o.title,
    o.item_date,
    o.date_kind,
    o.assignee_id,
    o.assignee_name,
    o.bucket,
    o.days_late,
    o.legal_safety,
    o.rank,
    o.money_at_risk,
    o.tag,
    o.arrears_due
   FROM ((((company_os.property_owner_items o
     CROSS JOIN company_os.property_limits lim)
     LEFT JOIN company_os.property_tasks t ON (((o.kind = 'task'::text) AND (t.id = o.source_id))))
     LEFT JOIN company_os.property_jobs j ON (((o.kind = 'quote'::text) AND (j.id = o.source_id))))
     CROSS JOIN LATERAL ( VALUES ('arrears_long'::text,((o.kind = 'arrears'::text) AND (o.days_late >= lim.arrears_days))), ('tasks_long'::text,((o.kind = 'task'::text) AND (o.days_late >= lim.aged_days))), ('tasks_high'::text,((o.kind = 'task'::text) AND (o.days_late > 0) AND (t.rank >= 2))), ('jobs_long'::text,((o.kind = 'job'::text) AND (o.days_late >= lim.aged_days))), ('jobs_undated'::text,((o.kind = 'job'::text) AND (o.item_date IS NULL))), ('quotes_overdue'::text,((o.kind = 'quote'::text) AND (o.days_late > 0))), ('quotes_waiting'::text,((o.kind = 'quote'::text) AND (o.item_date IS NULL) AND (((j.opened_at AT TIME ZONE lim.tz))::date <= (lim.today - lim.quote_wait_days)))), ('inspections_past'::text,((o.kind = 'inspection'::text) AND (o.days_late > 0))), ('inspections_week'::text,((o.kind = 'inspection'::text) AND (o.date_kind = 'booked'::text) AND ((o.item_date >= lim.today) AND (o.item_date <= (lim.today + 7))))), ('moves_soon'::text,((o.kind = ANY (ARRAY['vacate'::text, 'move_in'::text])) AND ((o.item_date >= lim.today) AND (o.item_date <= (lim.today + 14))))), ('renewals'::text,(o.kind = 'renewal'::text))) c(category, hit))
  WHERE c.hit;

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_scorecard_items" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_scorecard" WITH (security_invoker=true) AS  SELECT team,
    category,
    (count(*))::integer AS n
   FROM company_os.property_scorecard_items
  GROUP BY team, category;

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_scorecard" FROM "chatbot_reader", "chatbot_writer";

CREATE VIEW "company_os"."property_team_counts" WITH (security_invoker=true) AS  SELECT team,
    (owner_id IS NULL) AS no_owner,
    bucket,
    (count(*))::integer AS n
   FROM company_os.property_owner_items o
  GROUP BY team, (owner_id IS NULL), bucket;

-- Default privileges on tables reach a new view too; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."property_team_counts" FROM "chatbot_reader", "chatbot_writer";

CREATE UNIQUE INDEX affiliate_commissions_invoice_id_key ON company_os.affiliate_commissions USING btree (invoice_id)
  WHERE (invoice_id IS NOT NULL);

CREATE UNIQUE INDEX affiliate_commissions_source_without_invoice_key ON company_os.affiliate_commissions USING btree (source_event, source_ref)
  WHERE (invoice_id IS NULL);

CREATE INDEX property_checks_recent_idx ON company_os.property_checks USING btree (checked_at DESC);

CREATE INDEX property_inspections_unit_idx ON company_os.property_inspections USING btree (unit_id);

CREATE INDEX property_jobs_unit_idx ON company_os.property_jobs USING btree (unit_id);

CREATE INDEX property_members_person_idx ON company_os.property_members USING btree (person_id)
  WHERE (person_id IS NOT NULL);

CREATE UNIQUE INDEX property_rules_current_idx ON company_os.property_rules USING btree (rule_key)
  WHERE (status = ANY (ARRAY['shadow'::text, 'live'::text]));

CREATE INDEX property_tasks_unit_idx ON company_os.property_tasks USING btree (unit_id);

CREATE INDEX property_tenancies_contact_idx ON company_os.property_tenancies USING btree (contact_id);

CREATE INDEX property_tenancies_unit_idx ON company_os.property_tenancies USING btree (unit_id);

CREATE INDEX property_units_manager_idx ON company_os.property_units USING btree (manager_id)
  WHERE (NOT is_archived);

CREATE INDEX property_vacate_facts_latest_idx ON company_os.property_vacate_facts USING btree (tenancy_id, fact, set_at DESC, id DESC);

CREATE INDEX sales_activity_deal_idx ON company_os.sales_activity USING btree (deal_id, occurred_at DESC);

CREATE INDEX sales_activity_logged_by_idx ON company_os.sales_activity USING btree (logged_by, occurred_at)
  WHERE (logged_by IS NOT NULL);

CREATE INDEX sales_opportunities_referrer_idx ON company_os.sales_opportunities USING btree (referrer_person_id)
  WHERE (referrer_person_id IS NOT NULL);

CREATE INDEX sales_opportunities_subject_idx ON company_os.sales_opportunities USING btree (profile_id, subject_id);

CREATE UNIQUE INDEX sales_rota_one_takes_all_idx ON company_os.sales_rota USING btree (profile_id, kind)
  WHERE takes_all;

CREATE UNIQUE INDEX sales_subject_contacts_company_idx ON company_os.sales_subject_contacts USING btree (subject_id, company_id)
  WHERE (company_id IS NOT NULL);

CREATE INDEX sales_subject_contacts_contact_idx ON company_os.sales_subject_contacts USING btree (contact)
  WHERE (contact IS NOT NULL);

CREATE UNIQUE INDEX sales_subject_contacts_person_idx ON company_os.sales_subject_contacts USING btree (subject_id, person_id)
  WHERE (person_id IS NOT NULL);

CREATE INDEX sales_subject_contacts_subject_idx ON company_os.sales_subject_contacts USING btree (subject_id, "position");

CREATE UNIQUE INDEX tasks_one_open_property_card_idx ON company_os.tasks USING btree (board_id, subject_type, subject_id)
  WHERE ((subject_type ~~ 'property:%'::text) AND (status = 'open'::text) AND (archived_at IS NULL));

CREATE INDEX team_member_contracts_sensitive_member_idx ON company_os.team_member_contracts_sensitive USING btree (team_member_id, starts_on DESC)
  WHERE (archived_at IS NULL);

CREATE TRIGGER property_connections_updated_at
  BEFORE UPDATE ON company_os.property_connections
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER property_groups_updated_at
  BEFORE UPDATE ON company_os.property_groups
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER property_settings_updated_at
  BEFORE UPDATE ON company_os.property_settings
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER property_sync_cursors_updated_at
  BEFORE UPDATE ON company_os.property_sync_cursors
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER world_check
  BEFORE INSERT OR DELETE OR UPDATE ON company_os.replenishment_jobs
  FOR EACH ROW
  EXECUTE FUNCTION company_os.world_check();

CREATE TRIGGER world_check
  BEFORE INSERT OR DELETE OR UPDATE ON company_os.replenishment_profiles
  FOR EACH ROW
  EXECUTE FUNCTION company_os.world_check();

CREATE TRIGGER world_check
  BEFORE INSERT OR DELETE OR UPDATE ON company_os.replenishment_runs
  FOR EACH ROW
  EXECUTE FUNCTION company_os.world_check();

CREATE TRIGGER sales_opportunities_updated_at
  BEFORE UPDATE ON company_os.sales_opportunities
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER sales_profiles_updated_at
  BEFORE UPDATE ON company_os.sales_profiles
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER sales_rota_updated_at
  BEFORE UPDATE ON company_os.sales_rota
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER sales_subject_contacts_updated_at
  BEFORE UPDATE ON company_os.sales_subject_contacts
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER sales_subjects_updated_at
  BEFORE UPDATE ON company_os.sales_subjects
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER sales_targets_updated_at
  BEFORE UPDATE ON company_os.sales_targets
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER tasks_archive_sets_aside
  BEFORE INSERT OR UPDATE ON company_os.tasks
  FOR EACH ROW
  EXECUTE FUNCTION company_os.tasks_archive_sets_aside();

CREATE TRIGGER team_member_contracts_sensitive_updated_at
  BEFORE UPDATE ON company_os.team_member_contracts_sensitive
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

COMMENT ON COLUMN "company_os"."academy_courses"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."academy_courses"."draft" IS 'The waiting change, a whole course in the same shape; null when none is waiting. Learners never see it.';

COMMENT ON COLUMN "company_os"."academy_courses"."draft_at" IS 'When the draft was last saved; null when none is waiting.';

COMMENT ON COLUMN "company_os"."academy_courses"."draft_by" IS 'FK to people; who saved the draft last.';

COMMENT ON COLUMN "company_os"."academy_courses"."published" IS 'The course as learners see it, in the shape the Academy''s schema defines; null until it is first published.';

COMMENT ON COLUMN "company_os"."academy_courses"."published_at" IS 'When it was last published.';

COMMENT ON COLUMN "company_os"."academy_courses"."published_by" IS 'FK to people; who published it last.';

COMMENT ON COLUMN "company_os"."academy_courses"."slug" IS 'Primary key; the course''s address, lower case words joined by dashes. Never changed once the course exists.';

COMMENT ON COLUMN "company_os"."academy_courses"."version" IS 'How many times it was published through the connector; 0 until the first time.';

COMMENT ON COLUMN "company_os"."affiliate_commissions"."invoice_id" IS 'The paid invoice this commission came from, at most one commission per invoice; null for Stripe orders and manual rows. The key, because two QuickBooks invoices can share a document number.';

COMMENT ON COLUMN "company_os"."affiliates"."takes_work_credit" IS 'The partner''s standing choice: true takes every invoice commission as 20% work credit, added to the company''s Human Tokens as the invoice is paid. False (the default) leaves each commission for them to choose.';

COMMENT ON COLUMN "company_os"."ai_calls"."provider" IS 'The host that served the call. Valid values: [anthropic, openrouter, google, vercel]. anthropic is api.anthropic.com; google is the Gemini image API; vercel is Vercel''s AI Gateway, which serves the Academy''s narration voice.';

COMMENT ON COLUMN "company_os"."property_checks"."actual" IS 'The number it was.';

COMMENT ON COLUMN "company_os"."property_checks"."check_key" IS 'What was checked.';

COMMENT ON COLUMN "company_os"."property_checks"."checked_at" IS 'When it was checked.';

COMMENT ON COLUMN "company_os"."property_checks"."detail" IS 'What helps to find the cause: counts and ids.';

COMMENT ON COLUMN "company_os"."property_checks"."expected" IS 'The number it should be.';

COMMENT ON COLUMN "company_os"."property_checks"."id" IS 'Primary key, in the order they were written.';

COMMENT ON COLUMN "company_os"."property_checks"."ok" IS 'Whether it held.';

COMMENT ON COLUMN "company_os"."property_checks"."scope" IS 'What it was checked on: all, or one kind of record.';

COMMENT ON COLUMN "company_os"."property_connections"."access_token" IS 'The live access token.';

COMMENT ON COLUMN "company_os"."property_connections"."access_token_expires_at" IS 'When the access token stops working.';

COMMENT ON COLUMN "company_os"."property_connections"."account_id" IS 'The account in that system the login is for.';

COMMENT ON COLUMN "company_os"."property_connections"."connected_at" IS 'When it was connected.';

COMMENT ON COLUMN "company_os"."property_connections"."connected_by" IS 'FK to people; who connected it.';

COMMENT ON COLUMN "company_os"."property_connections"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."property_connections"."last_refreshed_at" IS 'When its tokens were last renewed.';

COMMENT ON COLUMN "company_os"."property_connections"."refresh_token" IS 'The token that buys the next access token; replaced every time it is used.';

COMMENT ON COLUMN "company_os"."property_connections"."scope" IS 'What the login was allowed to do.';

COMMENT ON COLUMN "company_os"."property_connections"."system" IS 'Primary key: which system, by its adapter''s name.';

COMMENT ON COLUMN "company_os"."property_connections"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."property_contacts"."archived_at" IS 'When it was archived there.';

COMMENT ON COLUMN "company_os"."property_contacts"."changed_at" IS 'When what it says last changed.';

COMMENT ON COLUMN "company_os"."property_contacts"."email" IS 'Their address there.';

COMMENT ON COLUMN "company_os"."property_contacts"."gone_at" IS 'When the other system stopped having it; null while it does.';

COMMENT ON COLUMN "company_os"."property_contacts"."id" IS 'Primary key: the other system''s id.';

COMMENT ON COLUMN "company_os"."property_contacts"."is_archived" IS 'Whether it is archived there.';

COMMENT ON COLUMN "company_os"."property_contacts"."is_owner" IS 'Whether they own a unit.';

COMMENT ON COLUMN "company_os"."property_contacts"."is_supplier" IS 'Whether they do work on one.';

COMMENT ON COLUMN "company_os"."property_contacts"."is_tenant" IS 'Whether they rent one.';

COMMENT ON COLUMN "company_os"."property_contacts"."name" IS 'Their name there.';

COMMENT ON COLUMN "company_os"."property_contacts"."phone" IS 'Their number there.';

COMMENT ON COLUMN "company_os"."property_contacts"."reference" IS 'Its reference there.';

COMMENT ON COLUMN "company_os"."property_contacts"."source_change" IS 'The other system''s change counter for it.';

COMMENT ON COLUMN "company_os"."property_contacts"."source_updated_at" IS 'When it last changed there.';

COMMENT ON COLUMN "company_os"."property_contacts"."synced_at" IS 'When the sync last saw it.';

COMMENT ON COLUMN "company_os"."property_done"."done_at" IS 'When they said so.';

COMMENT ON COLUMN "company_os"."property_done"."done_by" IS 'FK to people; who said so.';

COMMENT ON COLUMN "company_os"."property_done"."for_member_id" IS 'Whose list it was on (property_members).';

COMMENT ON COLUMN "company_os"."property_done"."item_id" IS 'Primary key: the item, by its kind and its id there.';

COMMENT ON COLUMN "company_os"."property_done"."kind" IS 'What kind of item.';

COMMENT ON COLUMN "company_os"."property_done"."source_id" IS 'Its id in the other system.';

COMMENT ON COLUMN "company_os"."property_done"."still_open_at" IS 'When a later sync found it still open there; null while it has not.';

COMMENT ON COLUMN "company_os"."property_groups"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."property_groups"."is_backstop" IS 'Whether this team picks up a report nobody has sent in time.';

COMMENT ON COLUMN "company_os"."property_groups"."kind" IS 'team, pod (people who cover for each other) or none (left out of both).';

COMMENT ON COLUMN "company_os"."property_groups"."label" IS 'The name to show; null shows the group''s own.';

COMMENT ON COLUMN "company_os"."property_groups"."name" IS 'Primary key: the group''s name exactly as the other system has it.';

COMMENT ON COLUMN "company_os"."property_groups"."position" IS 'The order teams are shown in, and which one wins when somebody is in two.';

COMMENT ON COLUMN "company_os"."property_groups"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."property_inspections"."changed_at" IS 'When what it says last changed.';

COMMENT ON COLUMN "company_os"."property_inspections"."closed_at" IS 'When it was closed.';

COMMENT ON COLUMN "company_os"."property_inspections"."content_hash" IS 'A digest of the record, to tell a change from a second read.';

COMMENT ON COLUMN "company_os"."property_inspections"."due_on" IS 'The day it is due by when it is not booked.';

COMMENT ON COLUMN "company_os"."property_inspections"."gone_at" IS 'When the other system stopped having it; null while it does.';

COMMENT ON COLUMN "company_os"."property_inspections"."id" IS 'Primary key: the other system''s id.';

COMMENT ON COLUMN "company_os"."property_inspections"."is_published" IS 'Whether its report has been sent on.';

COMMENT ON COLUMN "company_os"."property_inspections"."kind" IS 'routine, entry, exit or another word the adapter passes on, in lower case.';

COMMENT ON COLUMN "company_os"."property_inspections"."manager_id" IS 'Who does it (property_members).';

COMMENT ON COLUMN "company_os"."property_inspections"."source_change" IS 'The other system''s change counter for it.';

COMMENT ON COLUMN "company_os"."property_inspections"."source_status" IS 'The other system''s own word.';

COMMENT ON COLUMN "company_os"."property_inspections"."source_updated_at" IS 'When it last changed there.';

COMMENT ON COLUMN "company_os"."property_inspections"."starts_at" IS 'When it is booked for.';

COMMENT ON COLUMN "company_os"."property_inspections"."state" IS 'booked, held, closed, or unknown when the adapter does not know the other system''s word.';

COMMENT ON COLUMN "company_os"."property_inspections"."synced_at" IS 'When the sync last saw it.';

COMMENT ON COLUMN "company_os"."property_inspections"."unit_id" IS 'The unit (property_units).';

COMMENT ON COLUMN "company_os"."property_item_dates"."item_date" IS 'Its date that day.';

COMMENT ON COLUMN "company_os"."property_item_dates"."item_id" IS 'Primary key: the item, by its kind and its id there.';

COMMENT ON COLUMN "company_os"."property_item_dates"."seen_on" IS 'The day it was read.';

COMMENT ON COLUMN "company_os"."property_jobs"."changed_at" IS 'When what it says last changed.';

COMMENT ON COLUMN "company_os"."property_jobs"."closed_at" IS 'When it was closed.';

COMMENT ON COLUMN "company_os"."property_jobs"."due_on" IS 'The day it is due.';

COMMENT ON COLUMN "company_os"."property_jobs"."gone_at" IS 'When the other system stopped having it; null while it does.';

COMMENT ON COLUMN "company_os"."property_jobs"."id" IS 'Primary key: the other system''s id.';

COMMENT ON COLUMN "company_os"."property_jobs"."manager_id" IS 'Who looks after it (property_members).';

COMMENT ON COLUMN "company_os"."property_jobs"."number" IS 'Its number there.';

COMMENT ON COLUMN "company_os"."property_jobs"."opened_at" IS 'When it was raised.';

COMMENT ON COLUMN "company_os"."property_jobs"."rank" IS 'How pressing it is, 0 to 3; null when nobody said.';

COMMENT ON COLUMN "company_os"."property_jobs"."source_change" IS 'The other system''s change counter for it.';

COMMENT ON COLUMN "company_os"."property_jobs"."source_status" IS 'The other system''s own word.';

COMMENT ON COLUMN "company_os"."property_jobs"."source_updated_at" IS 'When it last changed there.';

COMMENT ON COLUMN "company_os"."property_jobs"."state" IS 'open, quoted (waiting for a yes to a price), closed, or unknown when the adapter does not know the other system''s word.';

COMMENT ON COLUMN "company_os"."property_jobs"."summary" IS 'What it is, on one line.';

COMMENT ON COLUMN "company_os"."property_jobs"."synced_at" IS 'When the sync last saw it.';

COMMENT ON COLUMN "company_os"."property_jobs"."unit_id" IS 'The unit (property_units).';

COMMENT ON COLUMN "company_os"."property_member_links"."alias_of" IS 'For an alias, the account it counts as; null for a shared one.';

COMMENT ON COLUMN "company_os"."property_member_links"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."property_member_links"."kind" IS 'shared or alias.';

COMMENT ON COLUMN "company_os"."property_member_links"."member_id" IS 'Primary key: the account (property_members), by the other system''s id.';

COMMENT ON COLUMN "company_os"."property_member_links"."note" IS 'Why, in the agency''s words.';

COMMENT ON COLUMN "company_os"."property_members"."changed_at" IS 'When what it says last changed.';

COMMENT ON COLUMN "company_os"."property_members"."content_hash" IS 'A digest of the record, to tell a change from a second read.';

COMMENT ON COLUMN "company_os"."property_members"."email" IS 'Their address there, used once to find their people row.';

COMMENT ON COLUMN "company_os"."property_members"."groups" IS 'The groups they are in there; property_groups says what each means.';

COMMENT ON COLUMN "company_os"."property_members"."id" IS 'Primary key: the other system''s id.';

COMMENT ON COLUMN "company_os"."property_members"."is_present" IS 'False once the other system no longer lists them.';

COMMENT ON COLUMN "company_os"."property_members"."job_title" IS 'Their role there, as typed.';

COMMENT ON COLUMN "company_os"."property_members"."name" IS 'Their name there.';

COMMENT ON COLUMN "company_os"."property_members"."person_id" IS 'FK to people; null until they are matched.';

COMMENT ON COLUMN "company_os"."property_members"."synced_at" IS 'When the sync last saw it.';

COMMENT ON COLUMN "company_os"."property_parked"."item_id" IS 'The item, by its kind and its id there; part of the primary key.';

COMMENT ON COLUMN "company_os"."property_parked"."member_id" IS 'Whose list it is on (property_members); part of the primary key.';

COMMENT ON COLUMN "company_os"."property_parked"."parked_at" IS 'When they did.';

COMMENT ON COLUMN "company_os"."property_parked"."parked_by" IS 'FK to people; who set it aside.';

COMMENT ON COLUMN "company_os"."property_parked"."until_on" IS 'The day it comes back.';

COMMENT ON COLUMN "company_os"."property_rules"."created_at" IS 'When the version was made.';

COMMENT ON COLUMN "company_os"."property_rules"."created_by" IS 'FK to people; who made this version.';

COMMENT ON COLUMN "company_os"."property_rules"."note" IS 'Why this version was made.';

COMMENT ON COLUMN "company_os"."property_rules"."plain" IS 'What the rule asks for, in plain words.';

COMMENT ON COLUMN "company_os"."property_rules"."rule_key" IS 'Which rule; each has one view that knows its shape.';

COMMENT ON COLUMN "company_os"."property_rules"."settings" IS 'Its days, the names of the tasks and steps it reads, and its legal sections, as the rule''s schema in the entity defines them.';

COMMENT ON COLUMN "company_os"."property_rules"."sources" IS 'Where the rule comes from, as a list the page shows.';

COMMENT ON COLUMN "company_os"."property_rules"."status" IS 'shadow (worked out, shown to nobody but its reviewers), live, or retired.';

COMMENT ON COLUMN "company_os"."property_rules"."title" IS 'The rule''s name as people read it.';

COMMENT ON COLUMN "company_os"."property_rules"."version" IS 'Starts at 1 and goes up by one with every change; part of the primary key.';

COMMENT ON COLUMN "company_os"."property_settings"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."property_settings"."key" IS 'Primary key: which setting, from the list the check names.';

COMMENT ON COLUMN "company_os"."property_settings"."note" IS 'Why it is set so, in the agency''s words.';

COMMENT ON COLUMN "company_os"."property_settings"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."property_settings"."updated_by" IS 'FK to people; who last changed it.';

COMMENT ON COLUMN "company_os"."property_settings"."value" IS 'What the agency decided; a check holds each key to the kind of value it takes.';

COMMENT ON COLUMN "company_os"."property_snapshots"."category" IS 'The heading; "dates_pushed" is how many dates were moved later since the last snapshot.';

COMMENT ON COLUMN "company_os"."property_snapshots"."day" IS 'The day, where the agency works.';

COMMENT ON COLUMN "company_os"."property_snapshots"."n" IS 'How many.';

COMMENT ON COLUMN "company_os"."property_snapshots"."taken_at" IS 'When it was counted.';

COMMENT ON COLUMN "company_os"."property_snapshots"."team" IS 'The team; null for units nobody''s team manages.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."completed_at" IS 'When a read of everything last finished.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."incomplete" IS 'Whether the last run stopped before the end.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."last_change" IS 'The last change counter read from the other system; null reads everything again.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."last_count" IS 'How many records that run read.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."last_error" IS 'What stopped it; null when it went well.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."last_run_at" IS 'When a run last started on it.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."last_success_at" IS 'When a run last finished on it.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."resource" IS 'Primary key: which kind of record.';

COMMENT ON COLUMN "company_os"."property_sync_cursors"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."property_tasks"."changed_at" IS 'When what it says last changed.';

COMMENT ON COLUMN "company_os"."property_tasks"."closed_at" IS 'When it was closed.';

COMMENT ON COLUMN "company_os"."property_tasks"."contact_id" IS 'The tenant it is about (property_contacts); null when it is about none.';

COMMENT ON COLUMN "company_os"."property_tasks"."due_on" IS 'The day it is due.';

COMMENT ON COLUMN "company_os"."property_tasks"."gone_at" IS 'When the other system stopped having it; null while it does.';

COMMENT ON COLUMN "company_os"."property_tasks"."id" IS 'Primary key: the other system''s id.';

COMMENT ON COLUMN "company_os"."property_tasks"."manager_id" IS 'Who it is assigned to (property_members).';

COMMENT ON COLUMN "company_os"."property_tasks"."opened_at" IS 'When it was raised.';

COMMENT ON COLUMN "company_os"."property_tasks"."rank" IS 'How pressing it is, 0 to 3; null when nobody said.';

COMMENT ON COLUMN "company_os"."property_tasks"."source_change" IS 'The other system''s change counter for it.';

COMMENT ON COLUMN "company_os"."property_tasks"."source_status" IS 'The other system''s own word.';

COMMENT ON COLUMN "company_os"."property_tasks"."source_updated_at" IS 'When it last changed there.';

COMMENT ON COLUMN "company_os"."property_tasks"."state" IS 'open, closed, or unknown when the adapter does not know the other system''s word.';

COMMENT ON COLUMN "company_os"."property_tasks"."steps" IS 'Its checklist, in order: rank, name, done and the day it was done.';

COMMENT ON COLUMN "company_os"."property_tasks"."summary" IS 'What it is, on one line.';

COMMENT ON COLUMN "company_os"."property_tasks"."synced_at" IS 'When the sync last saw it.';

COMMENT ON COLUMN "company_os"."property_tasks"."unit_id" IS 'The unit (property_units).';

COMMENT ON COLUMN "company_os"."property_tenancies"."agreement_ends_on" IS 'The last day of the current agreement.';

COMMENT ON COLUMN "company_os"."property_tenancies"."agreement_starts_on" IS 'The first day of the current agreement.';

COMMENT ON COLUMN "company_os"."property_tenancies"."arrears_amount" IS 'How much is owed, in the agency''s own currency.';

COMMENT ON COLUMN "company_os"."property_tenancies"."arrears_days" IS 'How many days behind the rent is; null or 0 when it is not.';

COMMENT ON COLUMN "company_os"."property_tenancies"."balance_hash" IS 'A digest of its balance, read apart.';

COMMENT ON COLUMN "company_os"."property_tenancies"."balance_synced_at" IS 'When the sync last read its balance.';

COMMENT ON COLUMN "company_os"."property_tenancies"."bond_amount" IS 'The bond held, in the agency''s own currency.';

COMMENT ON COLUMN "company_os"."property_tenancies"."bond_reference" IS 'The bond''s reference at whoever holds it.';

COMMENT ON COLUMN "company_os"."property_tenancies"."break_lease_on" IS 'The day a tenant leaving early asked to go; null otherwise.';

COMMENT ON COLUMN "company_os"."property_tenancies"."changed_at" IS 'When what it says last changed.';

COMMENT ON COLUMN "company_os"."property_tenancies"."contact_id" IS 'The tenant (property_contacts).';

COMMENT ON COLUMN "company_os"."property_tenancies"."content_hash" IS 'A digest of the tenancy, to tell a change from a second read.';

COMMENT ON COLUMN "company_os"."property_tenancies"."ends_on" IS 'The day it ended or ends; null while nobody has given notice.';

COMMENT ON COLUMN "company_os"."property_tenancies"."id" IS 'Primary key: the other system''s id.';

COMMENT ON COLUMN "company_os"."property_tenancies"."is_active" IS 'Whether it is the one on its unit now.';

COMMENT ON COLUMN "company_os"."property_tenancies"."is_closed" IS 'Whether it is finished and closed there.';

COMMENT ON COLUMN "company_os"."property_tenancies"."is_present" IS 'False once the other system no longer lists it.';

COMMENT ON COLUMN "company_os"."property_tenancies"."next_increase_on" IS 'The day the next rent increase starts.';

COMMENT ON COLUMN "company_os"."property_tenancies"."next_review_on" IS 'The next rent review.';

COMMENT ON COLUMN "company_os"."property_tenancies"."paid_to" IS 'The day the rent is paid to.';

COMMENT ON COLUMN "company_os"."property_tenancies"."rent_amount" IS 'The rent for one period, as the agency''s system states it, in the agency''s own currency.';

COMMENT ON COLUMN "company_os"."property_tenancies"."rent_period" IS 'How often the rent is paid.';

COMMENT ON COLUMN "company_os"."property_tenancies"."source_updated_at" IS 'When it last changed there.';

COMMENT ON COLUMN "company_os"."property_tenancies"."starts_on" IS 'The day it started or starts.';

COMMENT ON COLUMN "company_os"."property_tenancies"."synced_at" IS 'When the sync last saw it.';

COMMENT ON COLUMN "company_os"."property_tenancies"."unit_id" IS 'The unit (property_units).';

COMMENT ON COLUMN "company_os"."property_units"."address_text" IS 'Its address on one line.';

COMMENT ON COLUMN "company_os"."property_units"."archived_at" IS 'When it was archived there.';

COMMENT ON COLUMN "company_os"."property_units"."changed_at" IS 'When what it says last changed.';

COMMENT ON COLUMN "company_os"."property_units"."gone_at" IS 'When the other system stopped having it; null while it does.';

COMMENT ON COLUMN "company_os"."property_units"."id" IS 'Primary key: the other system''s id.';

COMMENT ON COLUMN "company_os"."property_units"."is_archived" IS 'Whether it is archived there.';

COMMENT ON COLUMN "company_os"."property_units"."is_rental" IS 'Whether it is let rather than sold.';

COMMENT ON COLUMN "company_os"."property_units"."is_vacant" IS 'Whether it is empty.';

COMMENT ON COLUMN "company_os"."property_units"."manager_id" IS 'Who manages it (property_members); null when nobody does.';

COMMENT ON COLUMN "company_os"."property_units"."next_inspection_on" IS 'The next inspection the other system has planned.';

COMMENT ON COLUMN "company_os"."property_units"."owner_contact_id" IS 'Its owner (property_contacts).';

COMMENT ON COLUMN "company_os"."property_units"."reference" IS 'Its reference there.';

COMMENT ON COLUMN "company_os"."property_units"."source_change" IS 'The other system''s change counter for it.';

COMMENT ON COLUMN "company_os"."property_units"."source_updated_at" IS 'When it last changed there.';

COMMENT ON COLUMN "company_os"."property_units"."synced_at" IS 'When the sync last saw it.';

COMMENT ON COLUMN "company_os"."property_units"."tenant_contact_id" IS 'Its present tenant (property_contacts); null when empty.';

COMMENT ON COLUMN "company_os"."property_vacate_facts"."fact" IS 'What kind of fact; "not_vacate" says the tenant is staying.';

COMMENT ON COLUMN "company_os"."property_vacate_facts"."id" IS 'Primary key, in the order they were written.';

COMMENT ON COLUMN "company_os"."property_vacate_facts"."set_at" IS 'When.';

COMMENT ON COLUMN "company_os"."property_vacate_facts"."set_by" IS 'FK to people; who noted it.';

COMMENT ON COLUMN "company_os"."property_vacate_facts"."tenancy_id" IS 'The tenancy (property_tenancies).';

COMMENT ON COLUMN "company_os"."property_vacate_facts"."value" IS 'What was noted; null takes an earlier one back.';

COMMENT ON COLUMN "company_os"."sales_activity"."before" IS 'The follow-up, next step, timing and place in the cadence as they were before it, which undoing it puts back.';

COMMENT ON COLUMN "company_os"."sales_activity"."body" IS 'What was said, 4,000 characters at most; a note always has some.';

COMMENT ON COLUMN "company_os"."sales_activity"."created_at" IS 'When the row was written.';

COMMENT ON COLUMN "company_os"."sales_activity"."deal_id" IS 'The opportunity (sales_opportunities) it was logged on.';

COMMENT ON COLUMN "company_os"."sales_activity"."follow_up_on" IS 'The next follow-up it set; null when it set none.';

COMMENT ON COLUMN "company_os"."sales_activity"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."sales_activity"."kind" IS 'What was done. Valid values: [call, email, text, note]';

COMMENT ON COLUMN "company_os"."sales_activity"."logged_by" IS 'FK to people; who logged it.';

COMMENT ON COLUMN "company_os"."sales_activity"."occurred_at" IS 'When it was done.';

COMMENT ON COLUMN "company_os"."sales_activity"."outcome" IS 'Whether they were reached. Valid values: [reached, no_answer]; null when it was not asked.';

COMMENT ON COLUMN "company_os"."sales_activity"."stage_id" IS 'The stage (pipeline_stages) it was at; null once that stage is gone.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."asked_for_person_id" IS 'FK to people; the teammate the customer asked for, whoever has it now.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."created_by" IS 'FK to people; who added it.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."deal_id" IS 'Primary key; FK to deals, one row a deal, deleted with it.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."fields" IS 'The company''s own fields, by their key in the profile; money is in whole cents.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."kind" IS 'The kind of sale, by its key in the profile.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."last_activity_at" IS 'When something was last logged on it; null when nothing was.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."lost_reason" IS 'Why it was lost, one of the profile''s reasons; null while it is not lost.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."next_follow_up_on" IS 'The day of the next follow-up; rolls forward, never a second one.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."next_step" IS 'The one next step, in words.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."note" IS 'What the customer said when it came in.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."nurture_step" IS 'How many steps of keeping in touch are done since it was lost.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."nurture_stop_reason" IS 'Why contact was stopped, one of the profile''s reasons.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."nurture_stopped_at" IS 'When contact was stopped; null while it goes on.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."profile_id" IS 'The profile (sales_profiles) it is sold under.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."referrer_name" IS 'Who referred them, as typed; null when nobody did.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."referrer_person_id" IS 'FK to people; the teammate who referred them, when it was one.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."source" IS 'Where it came from, one of the profile''s sources; null until somebody picks one.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."stage_entered_at" IS 'When it reached the stage it is at.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."subject_id" IS 'What it is about (sales_subjects).';

COMMENT ON COLUMN "company_os"."sales_opportunities"."timing_month" IS 'The month they named, as its first day.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."timing_note" IS 'The customer''s own timing, in their words.';

COMMENT ON COLUMN "company_os"."sales_opportunities"."updated_at" IS 'When the row last changed; maintained by a trigger, and what a change to fields is guarded by.';

COMMENT ON COLUMN "company_os"."sales_profiles"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."sales_profiles"."document" IS 'The profile itself, in the shape the Sales entity''s schema defines; validated at every write and read.';

COMMENT ON COLUMN "company_os"."sales_profiles"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."sales_profiles"."name" IS 'The profile''s name as its manager wrote it.';

COMMENT ON COLUMN "company_os"."sales_profiles"."pipeline_id" IS 'The pipeline (pipelines) it runs, one profile each; never changed.';

COMMENT ON COLUMN "company_os"."sales_profiles"."saved_at" IS 'When it was last saved.';

COMMENT ON COLUMN "company_os"."sales_profiles"."saved_by" IS 'FK to people; who last saved it.';

COMMENT ON COLUMN "company_os"."sales_profiles"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."sales_profiles"."version" IS 'Starts at 1 and goes up by one on every save.';

COMMENT ON COLUMN "company_os"."sales_rota"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."sales_rota"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."sales_rota"."kind" IS 'The kind of sale, by its key in the profile.';

COMMENT ON COLUMN "company_os"."sales_rota"."person_id" IS 'FK to people; who takes them.';

COMMENT ON COLUMN "company_os"."sales_rota"."profile_id" IS 'The profile (sales_profiles) it is for.';

COMMENT ON COLUMN "company_os"."sales_rota"."takes_all" IS 'True for the one who takes every new one of the kind; false when they take turns. At most one a kind.';

COMMENT ON COLUMN "company_os"."sales_rota"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."company_id" IS 'FK to companies; null for a person.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."contact" IS 'A mobile, when that is how they are reached; null otherwise.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."name" IS 'Their name as it was typed.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."person_id" IS 'FK to people; null for a company, and for someone known by a name and a mobile only.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."position" IS 'The order they are addressed in, from 0.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."role" IS 'What they are to it, in the company''s words; empty when it says nothing.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."subject_id" IS 'The subject (sales_subjects) they are a contact of.';

COMMENT ON COLUMN "company_os"."sales_subject_contacts"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."sales_subjects"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."sales_subjects"."detail" IS 'The second line, as typed; empty when there is none.';

COMMENT ON COLUMN "company_os"."sales_subjects"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."sales_subjects"."name" IS 'The first line, as typed: "14 Example Street".';

COMMENT ON COLUMN "company_os"."sales_subjects"."profile_id" IS 'The profile (sales_profiles) it was added under.';

COMMENT ON COLUMN "company_os"."sales_subjects"."subject_key" IS 'Generated: the name and detail on one line in lower case, unique within the profile.';

COMMENT ON COLUMN "company_os"."sales_subjects"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."sales_targets"."created_at" IS 'When the row was first written.';

COMMENT ON COLUMN "company_os"."sales_targets"."figure" IS 'The target, a whole number from 0 to 999.';

COMMENT ON COLUMN "company_os"."sales_targets"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."sales_targets"."kind" IS 'The kind of sale, by its key in the profile.';

COMMENT ON COLUMN "company_os"."sales_targets"."measure" IS 'What is counted: won, or a stage reached, by its key in the profile.';

COMMENT ON COLUMN "company_os"."sales_targets"."month" IS 'The month, as its first day.';

COMMENT ON COLUMN "company_os"."sales_targets"."profile_id" IS 'The profile (sales_profiles) it is for.';

COMMENT ON COLUMN "company_os"."sales_targets"."set_by" IS 'FK to people; who set it.';

COMMENT ON COLUMN "company_os"."sales_targets"."updated_at" IS 'When the row last changed; maintained by a trigger.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."archived_at" IS 'When an admin removed the contract from the card; null while it shows.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."archived_by" IS 'FK to people; the admin who removed it.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."created_at" IS 'When the contract was saved.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."dates_read" IS 'What the model read from the PDF before the admin saved, as {starts_on, ends_on, read} (read false when no date could be read); kept to see how often the read is corrected.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."ends_on" IS 'The day the contract ends, as the admin saved it; null for an open-ended contract.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."filename" IS 'The PDF''s name as it was uploaded, shown in the card.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."sha256" IS 'The SHA-256 of the stored PDF in lowercase hex, so the file the dates were read from can be checked later.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."size_bytes" IS 'The stored PDF''s size in bytes.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."starts_on" IS 'The day the contract starts, as the admin saved it.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."storage_path" IS 'The object''s path in the private employment-contracts bucket; unique.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."team_member_id" IS 'FK to team_members; whose contract this is. Restricted on delete, so a contract never vanishes with its employment row.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."updated_at" IS 'When the row last changed.';

COMMENT ON COLUMN "company_os"."team_member_contracts_sensitive"."uploaded_by" IS 'FK to people; the admin who uploaded and saved the contract.';

COMMENT ON COLUMN "company_os"."team_members"."termination_note" IS 'Free-text comment on why the employment ended, written by talent beside termination_reason (the code). Null when nobody has written one. Same audience as termination_reason: the service role, chatbot_reader, chatbot_writer (read and write) and the other table-level readers; never team_chatbot_reader, which is granted columns one by one.';

COMMENT ON FUNCTION "company_os"."practice_check"() IS 'Everything wrong with how practice rows and real rows are held apart, one problem a row. It must return none.';

COMMENT ON FUNCTION "company_os"."practice_reset"(text[], jsonb, text) IS 'Puts one area''s made-up rows back as they started: deletes the practice rows of the tables it is given, parents first, and inserts the rows it is given. Practice world only, capped, practice ids only, one audit_log row a run.';

COMMENT ON FUNCTION "company_os"."practice_tables"() IS 'The company_os tables that hold a practice side beside the real one: every table with an is_practice column.';

COMMENT ON FUNCTION "company_os"."property_take_snapshot"() IS 'Counts the scorecard by team once a day into property_snapshots; a second call the same day writes nothing, unless the first found nothing at all.';

COMMENT ON FUNCTION "company_os"."record_referral_commission"(uuid, uuid) IS 'Records the one 20% commission a paid Edge8 invoice earns an affiliate code and, when the code takes work credit, adds it to the company''s Human Tokens at USD 50 and settles it, in one transaction. Outcomes: recorded, credited, already, not_payable, no_code, no_usd_value.';

COMMENT ON FUNCTION "company_os"."tasks_archive_sets_aside"() IS 'On the write that archives a card, sets it aside: an open top-level card moves to its board''s Not Doing column (its stage follows, ADR 0037, and its open children follow it, W.148), an open subtask or blocker becomes not_doing. Refuses moving an archived card into an open column, and archiving on a board with no Not Doing column (O2.171).';

COMMENT ON FUNCTION "company_os"."world_check"() IS 'Trigger: refuses a write whose row is in the other world (practice or real), and any change to is_practice. A foreign key emptying a column after a delete is let through.';

COMMENT ON FUNCTION "company_os"."world_is_practice"() IS 'True only when the request carries the header x-world: practice. False without it: crons, syncs, the assistants and psql are always in the real company.';

COMMENT ON TABLE "company_os"."academy_courses" IS 'One row is: one course of the Academy that was made or changed through its connector — what learners see (published) beside the change that is waiting (draft), each a whole course as one document. [master · Reference & rules | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_checks" IS 'One row is: one thing the Property lists checked about themselves after one sync, and whether it held. [other · Logs, audit & telemetry | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_connections" IS 'One row is: the login to one outside property system, with its live access and refresh tokens. [other · System config & plumbing | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_contacts" IS 'One row is: one owner, tenant or supplier in the system an agency runs on, copied as it is there. [master · Customers & partners | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_done" IS 'One row is: one thing somebody said is done, before the other system says so too. [transactional · Client delivery & work | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_groups" IS 'One row is: one group name from the agency''s own system and what it means here — a team, a smaller group that covers for each other, or nothing. [master · Reference & rules | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_inspections" IS 'One row is: one inspection of one unit, booked or held, copied from the system an agency runs on. [transactional · Client delivery & work | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_item_dates" IS 'One row is: the date one open thing had at the last daily snapshot, kept only to tell whether it was moved later. [other · Logs, audit & telemetry | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_jobs" IS 'One row is: one repair or maintenance job on one unit, copied from the system an agency runs on. [transactional · Client delivery & work | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_member_links" IS 'One row is: one account in the agency''s system that is not simply one person — a shared account, or a second account of somebody who has one already. [master · Reference & rules | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_members" IS 'One row is: one account of the agency''s own staff in the system it runs on, copied as it is there. [master · People & org structure | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_parked" IS 'One row is: one thing somebody set aside on their own Property list until a day. [transactional · Client delivery & work | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_rules" IS 'One row is: one version of one rule about what cannot wait — late rent, a report owed, a dispute, a bond still open — with the days, step names and legal sections one agency works under. [master · Reference & rules | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_settings" IS 'One row is: one thing an agency decided about how its records are read and its lists judged — its time zone, the first day of its records, how many days make a task long overdue, which job ranks a manager lists, what counts as legal or safety. [master · Reference & rules | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_snapshots" IS 'One row is: how many things one team had under one heading on one day. [other · Logs, audit & telemetry | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_sync_cursors" IS 'One row is: how far the Property sync has got through one kind of record, and how its last run went. [other · System config & plumbing | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_tasks" IS 'One row is: one task in the system an agency runs on, with its checklist, copied as it is there. [transactional · Client delivery & work | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_tenancies" IS 'One row is: one tenancy of one unit, with its dates, its rent and how far behind it is, copied from the system an agency runs on. [transactional · Client delivery & work | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_units" IS 'One row is: one flat, house or shop an agency looks after, copied from the system it runs on. [master · Assets & code | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."property_vacate_facts" IS 'One row is: one thing somebody noted about one tenant''s leaving, never changed afterwards; the newest one of its kind counts. [transactional · Client delivery & work | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."sales_activity" IS 'One row is: one call, email, text or note logged on one sales opportunity, at the stage it was then at. [transactional · Pipeline activity | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."sales_opportunities" IS 'One row is: what sales keeps of one deal on a profile''s pipeline — its kind, subject, source, next step, follow-up and own fields — beside the deals row that holds its stage, owner and status. [transactional · Pipeline activity | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."sales_profiles" IS 'One row is: one company''s way of selling on one pipeline — its kinds of sale, stages, what each stage asks for, sources, lost reasons, follow-ups and own fields — held as one document so none of it lives in code. [master · Reference & rules | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."sales_rota" IS 'One row is: one person who takes new opportunities of one kind of sale. [master · Reference & rules | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."sales_subject_contacts" IS 'One row is: one person or company a sales subject is with, in the order they are addressed — someone on file, or only a name and a mobile. [master · Customers & partners | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."sales_subjects" IS 'One row is: one thing a company''s sales opportunities are about — a kitchen, a policy, a house — found again however it is typed, so a returning customer is known. [master · Customers & partners | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."sales_targets" IS 'One row is: one month''s figure for one measure of one kind of sale. Never a person''s. [master · Reference & rules | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."team_member_contracts_sensitive" IS 'One row is: one signed employment or service contract of one team member, as a PDF an admin uploaded, with the dates it runs from and to. [master · People & org structure | tier 3 support | active]';

COMMENT ON VIEW "company_os"."property_bonds_open" IS 'Bonds still open too long after the tenancy ended, and whether one is in dispute.';

COMMENT ON VIEW "company_os"."property_checks_now" IS 'What the lists check about themselves, worked out as it is asked.';

COMMENT ON VIEW "company_os"."property_items" IS 'Everything open, a row each: tasks, jobs, quotes, inspections, late rent, moves out and in, renewals.';

COMMENT ON VIEW "company_os"."property_judged_items" IS 'Each open item with how late it is, the group it falls in and whether it comes first.';

COMMENT ON VIEW "company_os"."property_limits" IS 'One row: what the agency decided (property_settings), with a default for anything it has not, and today''s date where it works.';

COMMENT ON VIEW "company_os"."property_live_units" IS 'The units still under management: not archived, not gone.';

COMMENT ON VIEW "company_os"."property_must_arrears" IS 'Late rent: which of the three steps is due, soon, waiting or paused on each tenancy.';

COMMENT ON VIEW "company_os"."property_must_dispute" IS 'Disputes somebody outside the agency is deciding.';

COMMENT ON VIEW "company_os"."property_must_do" IS 'What cannot wait, from every rule, with whose it is and how many days past its day.';

COMMENT ON VIEW "company_os"."property_must_final_report" IS 'The report owed after each tenancy that has ended.';

COMMENT ON VIEW "company_os"."property_must_inspection_report" IS 'Inspections held whose report has not been sent on.';

COMMENT ON VIEW "company_os"."property_must_team_counts" IS 'How many things that cannot wait each team has, by rule and step.';

COMMENT ON VIEW "company_os"."property_owner_items" IS 'Every open item once, under the unit''s manager or else its assignee, with their team.';

COMMENT ON VIEW "company_os"."property_person_counts" IS 'How many items are in each group of a person''s own list, for that person''s page only.';

COMMENT ON VIEW "company_os"."property_person_items" IS 'One person''s own list: what is assigned to them, and what is open on the units they manage.';

COMMENT ON VIEW "company_os"."property_pods" IS 'The smaller groups people cover for each other in, a member a row.';

COMMENT ON VIEW "company_os"."property_scorecard" IS 'How many items each team has under each heading.';

COMMENT ON VIEW "company_os"."property_scorecard_items" IS 'What to look at across the agency: each item under every heading it belongs to.';

COMMENT ON VIEW "company_os"."property_steps" IS 'Each task''s checklist, a step a row.';

COMMENT ON VIEW "company_os"."property_team_counts" IS 'How many open items each team has in each group.';

COMMENT ON VIEW "company_os"."property_vacates" IS 'Each tenancy with an end date, and whether the tenant''s leaving is finished.';

COMMENT ON VIEW "company_os"."property_who" IS 'Each staff account, whose list its work is on, and that person''s team.';

REVOKE ALL ON FUNCTION "company_os"."practice_check"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."practice_check"() TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "company_os"."practice_reset"(text[], jsonb, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."practice_reset"(text[], jsonb, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "company_os"."practice_tables"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."practice_tables"() TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "company_os"."property_take_snapshot"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."property_take_snapshot"() TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "company_os"."record_referral_commission"(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."record_referral_commission"(uuid, uuid) TO "postgres", "service_role";

GRANT EXECUTE ON FUNCTION "company_os"."tasks_archive_sets_aside"() TO "postgres";

REVOKE ALL ON FUNCTION "company_os"."world_check"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."world_check"() TO "postgres";

REVOKE ALL ON FUNCTION "company_os"."world_is_practice"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."world_is_practice"() TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."academy_courses" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."academy_courses" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_checks" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_checks" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_connections" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_connections" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_contacts" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_contacts" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_done" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_done" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_groups" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_groups" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_inspections" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_inspections" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_item_dates" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_item_dates" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_jobs" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_jobs" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_member_links" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_member_links" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_members" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_members" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_parked" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_parked" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_rules" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_rules" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_settings" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_settings" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_snapshots" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_snapshots" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_sync_cursors" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_sync_cursors" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_tasks" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_tasks" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_tenancies" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_tenancies" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_units" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_units" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_vacate_facts" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."property_vacate_facts" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."sales_activity" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."sales_activity" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."sales_opportunities" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."sales_opportunities" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."sales_profiles" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."sales_profiles" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."sales_rota" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."sales_rota" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."sales_subject_contacts" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."sales_subject_contacts" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."sales_subjects" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."sales_subjects" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."sales_targets" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."sales_targets" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."team_member_contracts_sensitive" TO "postgres";

GRANT INSERT, SELECT, UPDATE ON TABLE "company_os"."team_member_contracts_sensitive" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_bonds_open" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_bonds_open" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_checks_now" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_checks_now" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_items" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_items" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_judged_items" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_judged_items" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_limits" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_limits" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_live_units" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_live_units" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_must_arrears" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_must_arrears" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_must_dispute" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_must_dispute" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_must_do" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_must_do" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_must_final_report" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_must_final_report" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_must_inspection_report" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_must_inspection_report" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_must_team_counts" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_must_team_counts" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_owner_items" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_owner_items" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_person_counts" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_person_counts" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_person_items" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_person_items" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_pods" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_pods" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_scorecard" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_scorecard" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_scorecard_items" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_scorecard_items" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_steps" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_steps" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_team_counts" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_team_counts" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_vacates" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_vacates" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."property_who" TO "postgres";

GRANT SELECT ON TABLE "company_os"."property_who" TO "service_role";

ALTER TABLE "company_os"."replenishment_jobs"
  ADD COLUMN "is_practice" boolean NOT NULL DEFAULT company_os.world_is_practice();

COMMENT ON COLUMN "company_os"."replenishment_jobs"."is_practice" IS 'True for a made-up row of the practice company, false for a real one. Set by the database from the request and never changed.';

ALTER TABLE "company_os"."replenishment_profiles"
  ADD COLUMN "is_practice" boolean NOT NULL DEFAULT company_os.world_is_practice();

COMMENT ON COLUMN "company_os"."replenishment_profiles"."is_practice" IS 'True for a made-up row of the practice company, false for a real one. Set by the database from the request and never changed.';

ALTER TABLE "company_os"."replenishment_runs"
  ADD COLUMN "is_practice" boolean NOT NULL DEFAULT company_os.world_is_practice();

COMMENT ON COLUMN "company_os"."replenishment_runs"."is_practice" IS 'True for a made-up row of the practice company, false for a real one. Set by the database from the request and never changed.';
