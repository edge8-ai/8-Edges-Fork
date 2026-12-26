-- fork-schema-upgrade: 20261206065736 -> 20261209131222
-- GENERATED FILE: do not edit by hand. Produced by scripts/gen-fork-schema.mjs
-- in the upstream repository, as the DDL that takes a database built from
-- 01-schema.sql version 20261206065736 (then 02-rebrand.sql) to version 20261209131222.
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

ALTER TABLE "company_os"."marketing_content"
  DROP CONSTRAINT "marketing_content_channel_check";

ALTER TABLE "company_os"."coaching_one_on_ones"
  ADD COLUMN "goal_draft" jsonb;

ALTER TABLE "company_os"."coaching_one_on_ones"
  ADD COLUMN "goal_draft_state" text;

ALTER TABLE "company_os"."coaching_one_on_ones"
  ADD COLUMN "goal_draft_decided_at" timestamp WITH time zone;

ALTER TABLE "company_os"."coaching_one_on_ones"
  ADD COLUMN "goal_draft_decided_by" uuid;

CREATE OR REPLACE FUNCTION company_os.tasks_pr_link_announced()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog'
  AS $function$
declare
  typed text := btrim(coalesce(new.metadata ->> 'pr_url', ''), E' \t\r\n');
  pr text[] := regexp_match(typed, 'github\.com/([^/]+)/([^/]+)/pull/([0-9]+)(?:[/?#]|$)', 'i');
  link text;
begin
  if pr is null then
    return null;
  end if;
  -- An update that keeps the link's text (a stamp, a landing, an edit of
  -- another key) asks for nothing.
  if tg_op = 'UPDATE' and btrim(coalesce(old.metadata ->> 'pr_url', ''), E' \t\r\n') = typed then
    return null;
  end if;
  link := 'https://github.com/' || pr[1] || '/' || pr[2] || '/pull/' || pr[3];

  insert into company_os.event_outbox (event_name, dedupe_key, payload)
  values (
    'board.card.pr_linked',
    new.id::text || ':' || md5(link) || ':' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    jsonb_build_object('taskId', new.id, 'prUrl', link)
  )
  on conflict (event_name, dedupe_key) do nothing;

  return null;
end;
$function$;

ALTER TABLE "company_os"."coaching_one_on_ones"
  ADD CONSTRAINT "coaching_one_on_ones_goal_draft_decided_by_fkey" FOREIGN KEY (goal_draft_decided_by) REFERENCES company_os.team_members(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."coaching_one_on_ones"
  ADD CONSTRAINT "coaching_one_on_ones_goal_draft_state_check" CHECK ((goal_draft_state = ANY (ARRAY['proposed'::text, 'accepted'::text, 'edited'::text, 'dismissed'::text])));

ALTER TABLE "company_os"."coaching_one_on_ones"
  ADD CONSTRAINT "coaching_one_on_ones_goal_draft_state_pairs" CHECK (((goal_draft IS NULL) = (goal_draft_state IS NULL)));

ALTER TABLE "company_os"."marketing_content"
  ADD CONSTRAINT "marketing_content_channel_check"
    CHECK ((channel = ANY (ARRAY['blog'::text, 'email'::text, 'linkedin'::text, 'facebook'::text, 'twitter'::text, 'youtube'::text, 'youtube_short'::text])));

CREATE TRIGGER tasks_pr_link_announced
  AFTER INSERT OR UPDATE OF metadata ON company_os.tasks
  FOR EACH ROW
  EXECUTE FUNCTION company_os.tasks_pr_link_announced();

COMMENT ON COLUMN "company_os"."coaching_one_on_ones"."goal_draft" IS 'The FAST goal the model drafted from this 1-1''s Minutes and the client''s status reports, as {kind: new|update, goal_id, title, description_markdown, metric_unit, start_value, target_value, due_date, evidence: [{source, quote}]}. Coach-tier only, never selected for the member; null when the model found no clear goal (T2.134).';

COMMENT ON COLUMN "company_os"."coaching_one_on_ones"."goal_draft_decided_at" IS 'When the coach accepted, edited or dismissed the drafted goal; null while it is proposed.';

COMMENT ON COLUMN "company_os"."coaching_one_on_ones"."goal_draft_decided_by" IS 'The team member who accepted, edited or dismissed the drafted goal; null while it is proposed.';

COMMENT ON COLUMN "company_os"."coaching_one_on_ones"."goal_draft_state" IS 'Where the coach is with the drafted goal: proposed (waiting), accepted (written to goals as drafted), edited (written to goals after the coach changed it) or dismissed (goals untouched). Null exactly when goal_draft is null.';

COMMENT ON COLUMN "company_os"."marketing_content"."channel" IS 'Publishing channel for the piece. Valid values: [blog, email, linkedin, facebook, twitter, youtube, youtube_short].';

COMMENT ON FUNCTION "company_os"."tasks_pr_link_announced"() IS 'When a card''s metadata.pr_url is set to a new GitHub pull request link, by birth or update, whoever wrote it, writes board.card.pr_linked to event_outbox in the same transaction; the event-outbox routine publishes it and HTT answers with the PR''s state (O2.170, ADR 0027 rule 2, F8).';

GRANT EXECUTE ON FUNCTION "company_os"."tasks_pr_link_announced"() TO "postgres";
