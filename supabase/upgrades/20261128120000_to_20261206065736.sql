-- fork-schema-upgrade: 20261128120000 -> 20261206065736
-- GENERATED FILE: do not edit by hand. Produced by scripts/gen-fork-schema.mjs
-- in the upstream repository, as the DDL that takes a database built from
-- 01-schema.sql version 20261128120000 (then 02-rebrand.sql) to version 20261206065736.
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

DROP TRIGGER "tasks_children_follow_card" ON "company_os"."tasks";

ALTER TABLE "company_os"."notification_prefs"
  DROP CONSTRAINT "notification_prefs_kind_check";

ALTER TABLE "company_os"."notifications"
  DROP CONSTRAINT "notifications_kind_check";

ALTER TABLE "company_os"."task_stage_log"
  DROP CONSTRAINT "task_stage_log_from_sprint_id_fkey";

ALTER TABLE "company_os"."task_stage_log"
  DROP CONSTRAINT "task_stage_log_to_sprint_id_fkey";

CREATE TABLE "company_os"."aio_pad_bookings" (
  "id"                       uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "person_id"                uuid                     NOT NULL,
  "unit_slug"                text                     NOT NULL,
  "check_in"                 date                     NOT NULL,
  "check_out"                date                     NOT NULL,
  "num_guests"               integer                  NOT NULL DEFAULT 1,
  "nights"                   integer                  NOT NULL,
  "amount_cents"             integer                  NOT NULL,
  "currency"                 text                     NOT NULL DEFAULT 'usd'::text,
  "stripe_session_id"        text,
  "stripe_payment_intent_id" text,
  "status"                   text                     NOT NULL DEFAULT 'pending'::text,
  "source_site"              text                     NOT NULL DEFAULT 'aio-pad'::text,
  "metadata"                 jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "created_at"               timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"               timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "aio_pad_bookings_dates_in_order" CHECK ((check_out > check_in)),
  CONSTRAINT "aio_pad_bookings_nights_check" CHECK ((nights > 0)),
  CONSTRAINT "aio_pad_bookings_num_guests_check" CHECK (((num_guests >= 1) AND (num_guests <= 4))),
  CONSTRAINT "aio_pad_bookings_pkey" PRIMARY KEY (id),
  CONSTRAINT "aio_pad_bookings_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'failed'::text, 'cancelled'::text, 'refunded'::text]))),
  CONSTRAINT "aio_pad_bookings_stripe_session_id_key" UNIQUE (stripe_session_id),
  CONSTRAINT "aio_pad_bookings_unit_slug_check" CHECK ((unit_slug = ANY (ARRAY['riverside-1br-40th-floor'::text, 'riverside-2br-28th-floor'::text])))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."aio_pad_bookings" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."aio_pad_bookings"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."aio_pad_car_bookings" (
  "id"                       uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "person_id"                uuid                     NOT NULL,
  "start_date"               date                     NOT NULL,
  "end_date"                 date                     NOT NULL,
  "days"                     integer                  NOT NULL,
  "num_passengers"           integer                  NOT NULL DEFAULT 1,
  "amount_cents"             integer                  NOT NULL,
  "currency"                 text                     NOT NULL DEFAULT 'usd'::text,
  "stripe_session_id"        text,
  "stripe_payment_intent_id" text,
  "status"                   text                     NOT NULL DEFAULT 'pending'::text,
  "source_site"              text                     NOT NULL DEFAULT 'aio-pad-car'::text,
  "metadata"                 jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "created_at"               timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"               timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "aio_pad_car_bookings_dates_in_order" CHECK ((end_date >= start_date)),
  CONSTRAINT "aio_pad_car_bookings_days_check" CHECK ((days > 0)),
  CONSTRAINT "aio_pad_car_bookings_num_passengers_check" CHECK (((num_passengers >= 1) AND (num_passengers <= 4))),
  CONSTRAINT "aio_pad_car_bookings_pkey" PRIMARY KEY (id),
  CONSTRAINT "aio_pad_car_bookings_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'failed'::text, 'cancelled'::text, 'refunded'::text]))),
  CONSTRAINT "aio_pad_car_bookings_stripe_session_id_key" UNIQUE (stripe_session_id)
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."aio_pad_car_bookings" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."aio_pad_car_bookings"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."aio_pad_nightly_rates" (
  "id"          uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "unit_slug"   text                     NOT NULL,
  "night"       date                     NOT NULL,
  "price_usd"   integer                  NOT NULL,
  "note"        text,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "created_by"  uuid,
  "updated_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "archived_at" timestamp with time zone,
  "archived_by" uuid,
  CONSTRAINT "aio_pad_nightly_rates_pkey" PRIMARY KEY (id),
  CONSTRAINT "aio_pad_nightly_rates_price_usd_check" CHECK ((price_usd >= 1)),
  CONSTRAINT "aio_pad_nightly_rates_unit_slug_check" CHECK ((unit_slug = ANY (ARRAY['riverside-1br-40th-floor'::text, 'riverside-2br-28th-floor'::text])))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."aio_pad_nightly_rates" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."aio_pad_nightly_rates"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."join_link_joiners" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "link_id"        uuid                     NOT NULL,
  "person_id"      uuid                     NOT NULL,
  "team_member_id" uuid,
  "joined_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "confirmed_at"   timestamp with time zone,
  "confirmed_by"   uuid,
  "removed_at"     timestamp with time zone,
  "removed_by"     uuid,
  "remove_reason"  text,
  CONSTRAINT "join_link_joiners_confirm_shape" CHECK (((confirmed_at IS NULL) = (confirmed_by IS NULL))),
  CONSTRAINT "join_link_joiners_pkey" PRIMARY KEY (id),
  CONSTRAINT "join_link_joiners_remove_reason_check" CHECK (((remove_reason IS NULL) OR (length(btrim(remove_reason)) > 0))),
  CONSTRAINT "join_link_joiners_remove_shape" CHECK ((((removed_at IS NULL) = (removed_by IS NULL)) AND ((removed_at IS NULL) = (remove_reason IS NULL)))),
  CONSTRAINT "join_link_joiners_settled_once" CHECK (((confirmed_at IS NULL) OR (removed_at IS NULL)))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."join_link_joiners" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."join_link_joiners"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "company_os"."join_links" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "token_hash"      text                     NOT NULL,
  "label"           text                     NOT NULL,
  "employment_type" text                     NOT NULL DEFAULT 'full_time'::text,
  "allowed_domains" text[]                   NOT NULL,
  "expires_at"      timestamp with time zone NOT NULL,
  "cap"             integer,
  "use_count"       integer                  NOT NULL DEFAULT 0,
  "created_by"      uuid                     NOT NULL,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "revoked_at"      timestamp with time zone,
  "revoked_by"      uuid,
  CONSTRAINT "join_links_cap_check" CHECK (((cap IS NULL) OR (cap > 0))),
  CONSTRAINT "join_links_employment_type_check" CHECK ((employment_type = ANY (ARRAY['full_time'::text, 'part_time'::text, 'intern'::text, 'contract'::text]))),
  CONSTRAINT "join_links_expiry_window" CHECK (((expires_at > created_at) AND ((expires_at - created_at) <= '30 days'::interval))),
  CONSTRAINT "join_links_label_check" CHECK (((length(btrim(label)) >= 1) AND (length(btrim(label)) <= 120))),
  CONSTRAINT "join_links_pkey" PRIMARY KEY (id),
  CONSTRAINT "join_links_revoke_shape" CHECK (((revoked_at IS NULL) = (revoked_by IS NULL))),
  CONSTRAINT "join_links_token_hash_key" UNIQUE (token_hash),
  CONSTRAINT "join_links_token_hash_shape" CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "join_links_use_count_check" CHECK (((use_count >= 0) AND ((cap IS NULL) OR (use_count <= cap))))
);

-- The default privileges in 01-schema.sql would grant this new table more than production's has; the grants the dump lists follow below.
REVOKE ALL ON TABLE "company_os"."join_links" FROM "chatbot_reader", "chatbot_writer";

ALTER TABLE "company_os"."join_links"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "company_os"."tasks"
  ADD COLUMN "stage_moved_by" uuid;

ALTER TABLE "company_os"."tasks"
  ADD COLUMN "stage_move_note" text;

ALTER TABLE "company_os"."tasks"
  ADD COLUMN "stage_move_kind" text;

CREATE OR REPLACE FUNCTION company_os.board_columns_kind_fixed_while_holding_cards()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'pg_catalog'
  AS $function$
begin
  -- Archived cards count: a restored card must still agree with its column.
  if exists (
    select 1
      from company_os.tasks t
     where t.board_column_id = old.id
       and t.parent_task_id is null
  ) then
    raise exception using
      errcode = 'check_violation',
      message = 'A column''s kind cannot change while it holds cards. Move its cards first, or make a new column.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION company_os.claim_join_link_use (
  p_link_id uuid
)
  RETURNS SETOF company_os.join_links
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  update company_os.join_links
     set use_count = use_count + 1
   where id = p_link_id
     and revoked_at is null
     and expires_at > now()
     and (cap is null or use_count < cap)
  returning *;
$function$;

CREATE OR REPLACE FUNCTION company_os.join_link_domains_valid (
  p_domains text[]
)
  RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
  SET search_path TO ''
  AS $function$
  select coalesce(
    bool_and(d is not null and d ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
    false
  )
  from unnest(p_domains) as d;
$function$;

CREATE OR REPLACE FUNCTION company_os.release_join_link_use (
  p_link_id uuid
)
  RETURNS boolean
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  with released as (
    update company_os.join_links
       set use_count = use_count - 1
     where id = p_link_id
       and use_count > 0
    returning 1
  )
  select exists (select 1 from released);
$function$;

CREATE OR REPLACE FUNCTION company_os.tasks_children_follow_card()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'pg_catalog'
  AS $function$
begin
  -- A subtask has no children (one level), so only a card's change fans out.
  if new.parent_task_id is not null then
    return null;
  end if;

  -- A card finished or set aside closes its open children the same way. The
  -- finish date the children take is the card's, which tasks_column_sets_stage
  -- has already set from the column.
  if new.status in ('done', 'not_doing') then
    update company_os.tasks
       set status = new.status,
           completed_at = case when new.status = 'done' then coalesce(new.completed_at, now()) else null end
     where parent_task_id = new.id
       and status = 'open'
       and archived_at is null;
  -- A card brought back from Not Doing reopens the children that went with it.
  elsif new.status = 'open' and old.status = 'not_doing' then
    update company_os.tasks
       set status = 'open',
           completed_at = null
     where parent_task_id = new.id
       and status = 'not_doing'
       and archived_at is null;
  end if;

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION company_os.tasks_close_announced()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog'
  AS $function$
declare
  board_slug text;
begin
  if new.parent_task_id is not null or new.status is distinct from 'done' then
    return null;
  end if;
  -- A card already done before this write finished nothing now. A child
  -- promoted to a card was not a card, so it counts as not done, as landCard's
  -- becomesDone counts a card with no origin column, and is announced.
  if tg_op = 'UPDATE' and old.parent_task_id is null and old.status = 'done' then
    return null;
  end if;

  select b.slug into board_slug
    from company_os.boards b
   where b.id = new.board_id;

  insert into company_os.event_outbox (event_name, dedupe_key, payload)
  values (
    'board.card.completed',
    new.id::text || ':' || to_char(new.completed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    jsonb_build_object(
      'taskId', new.id,
      'boardSlug', board_slug,
      'subjectType', new.subject_type,
      'subjectId', new.subject_id,
      'assigneeId', new.assignee_id,
      'actorPersonId', new.stage_moved_by
    ) || jsonb_strip_nulls(jsonb_build_object(
      'title', nullif(btrim(new.title), ''),
      'ideaId', nullif(btrim(new.metadata ->> 'idea_id'), '')
    ))
  )
  on conflict (event_name, dedupe_key) do nothing;

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION company_os.tasks_column_sets_stage()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'pg_catalog'
  AS $function$
declare
  column_board uuid;
  column_done boolean;
  column_not_doing boolean;
  column_stage text;
  was_in_done boolean := false;
begin
  -- A subtask or blocker has no column: its own tick is its stage, so the
  -- column is cleared whenever one is written, including when a card becomes
  -- a subtask. Its status is left as the writer set it.
  if new.parent_task_id is not null then
    new.board_column_id := null;
    return new;
  end if;

  if new.board_column_id is null then
    raise exception using
      errcode = 'check_violation',
      message = 'A card must sit in a column of its own board. Give it one of its board''s columns: an open column to leave it open, its Done column to finish it, or its Not Doing column to set it aside.';
  end if;

  select c.board_id, c.is_done, c.is_not_doing
    into column_board, column_done, column_not_doing
    from company_os.board_columns c
   where c.id = new.board_column_id;

  if column_board is distinct from new.board_id then
    raise exception using
      errcode = 'check_violation',
      message = 'A card must sit in a column of its own board. Move it to one of its own board''s columns, or change its board and its column in the same write.';
  end if;

  column_stage := case when column_done then 'done' when column_not_doing then 'not_doing' else 'open' end;

  if tg_op = 'INSERT' then
    -- On insert the column always sets the stage. The status default (open)
    -- cannot be told apart from a value the writer typed, so an insert is
    -- never refused for its status.
    new.status := column_stage;
    -- The finish date defaults to empty, so a date on an insert is always the
    -- writer's: kept when the card is born in Done, refused anywhere else.
    if column_done then
      new.completed_at := coalesce(new.completed_at, now());
    elsif new.completed_at is not null then
      raise exception using
        errcode = 'check_violation',
        message = 'A card''s finish date follows its column: only a card in its board''s Done column has one. To finish the card, move it to its Done column; otherwise leave the finish date out.';
    end if;
    return new;
  end if;

  -- An update that changes the status to something the column contradicts is
  -- refused, so a writer learns the right move instead of reporting a close
  -- that did not happen. An update that leaves the status alone has it set
  -- from the column, so any edit puts a disagreeing row right.
  if new.status is distinct from old.status and new.status is distinct from column_stage then
    raise exception using
      errcode = 'check_violation',
      message = 'A card''s stage follows its column. To finish it, move it to its board''s Done column; to set it aside, move it to its Not Doing column; to reopen it, move it to an open column.';
  end if;
  new.status := column_stage;

  -- Whether the card was in a Done column before this write. A row that was a
  -- subtask had no column, so it was not. The old column's kind cannot have
  -- changed while it held this card (board_columns_kind_fixed_while_holding_cards).
  if old.parent_task_id is null and old.board_column_id is not null then
    if old.board_column_id = new.board_column_id then
      was_in_done := column_done;
    else
      select coalesce(c.is_done, false) into was_in_done
        from company_os.board_columns c
       where c.id = old.board_column_id;
      was_in_done := coalesce(was_in_done, false);
    end if;
  end if;

  if column_done then
    if was_in_done then
      -- Staying in Done keeps the finish date, and a correction is accepted.
      -- Clearing it is refused rather than ignored: a done card always has a
      -- finish date, and a write that reported success while keeping the old
      -- one would let its writer believe the date was gone.
      if new.completed_at is null and old.completed_at is not null then
        raise exception using
          errcode = 'check_violation',
          message = 'A done card keeps its finish date while it stays in its Done column. To correct the date, write the right one; to reopen the card, move it to an open column.';
      end if;
      new.completed_at := coalesce(new.completed_at, now());
    elsif new.completed_at is null or new.completed_at is not distinct from old.completed_at then
      -- Entering Done sets the finish date to now unless this write gave one.
      new.completed_at := now();
    end if;
  else
    -- Outside Done a card has no finish date. Writing one is refused; one left
    -- over from Done, or from before this rule, is cleared.
    if new.completed_at is not null and new.completed_at is distinct from old.completed_at then
      raise exception using
        errcode = 'check_violation',
        message = 'A card''s finish date follows its column: only a card in its board''s Done column has one. To finish the card, move it to its Done column; otherwise leave the finish date out.';
    end if;
    new.completed_at := null;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION company_os.tasks_stage_logs_move()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog'
  AS $function$
declare
  logged boolean := false;
begin
  -- A subtask or blocker has no column, so it has no move to log; the BEFORE
  -- trigger has already cleared anything named on it.
  if new.parent_task_id is not null then
    return null;
  end if;

  if tg_op = 'INSERT' or old.parent_task_id is not null then
    insert into company_os.task_stage_log (task_id, from_column_id, to_column_id, to_sprint_id, kind, moved_by, note)
    values (new.id, null, new.board_column_id, new.sprint_id, 'create', new.stage_moved_by, new.stage_move_note);
    logged := true;
  else
    if new.board_column_id is distinct from old.board_column_id then
      insert into company_os.task_stage_log (task_id, from_column_id, to_column_id, kind, moved_by, note)
      values (new.id, old.board_column_id, new.board_column_id, 'move', new.stage_moved_by, new.stage_move_note);
      logged := true;
    end if;
    -- A sprint belongs to its board, so a move to another board takes the card
    -- out of its sprint as part of that move, and the move row says it.
    if new.sprint_id is distinct from old.sprint_id and new.board_id is not distinct from old.board_id then
      insert into company_os.task_stage_log (task_id, from_sprint_id, to_sprint_id, kind, moved_by, note)
      values (new.id, old.sprint_id, new.sprint_id, coalesce(new.stage_move_kind, 'sprint_move'), new.stage_moved_by, new.stage_move_note);
      logged := true;
    end if;
  end if;

  -- Cleared after the move is logged, so the next writer that names no mover
  -- is logged as unknown rather than inheriting this one.
  if new.stage_moved_by is not null or new.stage_move_note is not null or new.stage_move_kind is not null then
    update company_os.tasks
       set stage_moved_by = null, stage_move_note = null, stage_move_kind = null
     where id = new.id;
  end if;

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION company_os.tasks_stage_mover_belongs_to_move()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'pg_catalog'
  AS $function$
begin
  if new.parent_task_id is not null
     or (tg_op = 'UPDATE'
         and new.board_column_id is not distinct from old.board_column_id
         and new.sprint_id is not distinct from old.sprint_id
         -- A promotion is a move: it is logged as a create.
         and not (old.parent_task_id is not null and new.parent_task_id is null)) then
    new.stage_moved_by := null;
    new.stage_move_note := null;
    new.stage_move_kind := null;
  end if;
  return new;
end;
$function$;

ALTER TABLE "company_os"."aio_pad_bookings"
  ADD CONSTRAINT "aio_pad_bookings_no_overlap" EXCLUDE USING gist (unit_slug WITH =, daterange(check_in, check_out, '[)'::text) WITH &&) WHERE ((status = 'paid'::text));

ALTER TABLE "company_os"."aio_pad_bookings"
  ADD CONSTRAINT "aio_pad_bookings_person_id_fkey" FOREIGN KEY (person_id) REFERENCES company_os.people(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."aio_pad_car_bookings"
  ADD CONSTRAINT "aio_pad_car_bookings_no_overlap" EXCLUDE USING gist (daterange(start_date, end_date, '[]'::text) WITH &&) WHERE ((status = 'paid'::text));

ALTER TABLE "company_os"."aio_pad_car_bookings"
  ADD CONSTRAINT "aio_pad_car_bookings_person_id_fkey" FOREIGN KEY (person_id) REFERENCES company_os.people(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."aio_pad_nightly_rates"
  ADD CONSTRAINT "aio_pad_nightly_rates_archived_by_fkey" FOREIGN KEY (archived_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."aio_pad_nightly_rates"
  ADD CONSTRAINT "aio_pad_nightly_rates_created_by_fkey" FOREIGN KEY (created_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."join_link_joiners"
  ADD CONSTRAINT "join_link_joiners_confirmed_by_fkey" FOREIGN KEY (confirmed_by) REFERENCES company_os.people(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."join_link_joiners"
  ADD CONSTRAINT "join_link_joiners_person_id_fkey" FOREIGN KEY (person_id) REFERENCES company_os.people(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."join_link_joiners"
  ADD CONSTRAINT "join_link_joiners_removed_by_fkey" FOREIGN KEY (removed_by) REFERENCES company_os.people(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."join_link_joiners"
  ADD CONSTRAINT "join_link_joiners_team_member_id_fkey" FOREIGN KEY (team_member_id) REFERENCES company_os.team_members(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."join_links"
  ADD CONSTRAINT "join_links_created_by_fkey" FOREIGN KEY (created_by) REFERENCES company_os.people(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."join_link_joiners"
  ADD CONSTRAINT "join_link_joiners_link_id_fkey" FOREIGN KEY (link_id) REFERENCES company_os.join_links(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."join_links"
  ADD CONSTRAINT "join_links_revoked_by_fkey" FOREIGN KEY (revoked_by) REFERENCES company_os.people(id) ON DELETE RESTRICT;

ALTER TABLE "company_os"."marketing_content"
  ADD CONSTRAINT "marketing_content_pre_publish_status"
    CHECK
    (((pre_publish IS NULL) OR (COALESCE((pre_publish ->> 'status'::text), ''::text) = ANY (ARRAY['idea'::text, 'drafted'::text, 'approved'::text, 'scheduled'::text,
    'published'::text, 'skipped'::text]))));

ALTER TABLE "company_os"."notification_prefs"
  ADD CONSTRAINT "notification_prefs_kind_check"
    CHECK
    ((kind = ANY (ARRAY['card.completed'::text, 'card.set_aside'::text, 'subtask.done'::text, 'leave.approved'::text, 'leave.withdrawn'::text, 'hire.made'::text, 'deal.won'::text,
    'invoice.paid'::text,
    'idea.reacted'::text,
    'idea.built'::text,
    'idea.picked_up'::text,
    'claim.decided'::text,
    'claim.paid'::text,
    'idea.shipped'::text,
    'kudos.received'::text,
    'card.assigned'::text,
    'card.mentioned'::text,
    'card.commented'::text,
    'card.due_tomorrow'::text,
    'idea.set_aside'::text,
    'training.prep_ready'::text,
    'training.session_today'::text,
    'training.homework_due'::text,
    'training.note_updated'::text,
    'training.recap_ready'::text,
    'training.recap_published'::text,
    'training.weekly_recap_waiting'::text,
    'training.weekly_recap_held'::text,
    'approval.waiting'::text,
    'card.replied'::text,
    'blocker.handed'::text,
    'coaching.one_on_one'::text,
    'review.needs_you'::text,
    'quest.called'::text,
    'quest.reacted'::text, 'quest.reactions_waiting'::text, 'training.put_on_record'::text, 'review.part_sent'::text, 'survey.round_due'::text, 'access.joined_by_link'::text])));

ALTER TABLE "company_os"."notifications"
  ADD CONSTRAINT "notifications_kind_check"
    CHECK
    ((kind = ANY (ARRAY['card.completed'::text, 'card.set_aside'::text, 'subtask.done'::text, 'leave.approved'::text, 'leave.withdrawn'::text, 'hire.made'::text, 'deal.won'::text,
    'invoice.paid'::text,
    'idea.reacted'::text,
    'idea.built'::text,
    'idea.picked_up'::text,
    'claim.decided'::text,
    'claim.paid'::text,
    'idea.shipped'::text,
    'kudos.received'::text,
    'card.assigned'::text,
    'card.mentioned'::text,
    'card.commented'::text,
    'card.due_tomorrow'::text,
    'idea.set_aside'::text,
    'training.prep_ready'::text,
    'training.session_today'::text,
    'training.homework_due'::text,
    'training.note_updated'::text,
    'training.recap_ready'::text,
    'training.recap_published'::text,
    'training.weekly_recap_waiting'::text,
    'training.weekly_recap_held'::text,
    'approval.waiting'::text,
    'card.replied'::text,
    'blocker.handed'::text,
    'coaching.one_on_one'::text,
    'review.needs_you'::text,
    'quest.called'::text,
    'quest.reacted'::text, 'quest.reactions_waiting'::text, 'training.put_on_record'::text, 'review.part_sent'::text, 'survey.round_due'::text, 'access.joined_by_link'::text])));

ALTER TABLE "company_os"."task_stage_log"
  ADD CONSTRAINT "task_stage_log_from_sprint_id_fkey" FOREIGN KEY (from_sprint_id) REFERENCES company_os.sprints(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."task_stage_log"
  ADD CONSTRAINT "task_stage_log_to_sprint_id_fkey" FOREIGN KEY (to_sprint_id) REFERENCES company_os.sprints(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."tasks"
  ADD CONSTRAINT "tasks_stage_move_kind_check" CHECK (((stage_move_kind IS NULL) OR (stage_move_kind = ANY (ARRAY['sprint_move'::text, 'sprint_rollover'::text]))));

ALTER TABLE "company_os"."tasks"
  ADD CONSTRAINT "tasks_stage_moved_by_fkey" FOREIGN KEY (stage_moved_by) REFERENCES company_os.people(id) ON DELETE SET NULL;

ALTER TABLE "company_os"."tasks"
  ADD CONSTRAINT "tasks_status_check" CHECK ((status = ANY (ARRAY['open'::text, 'done'::text, 'not_doing'::text])));

CREATE INDEX aio_pad_bookings_person_idx ON company_os.aio_pad_bookings USING btree (person_id);

CREATE INDEX aio_pad_bookings_status_idx ON company_os.aio_pad_bookings USING btree (status);

CREATE INDEX aio_pad_bookings_unit_dates_idx ON company_os.aio_pad_bookings USING btree (unit_slug, check_in, check_out);

CREATE INDEX aio_pad_car_bookings_dates_idx ON company_os.aio_pad_car_bookings USING btree (start_date, end_date);

CREATE INDEX aio_pad_car_bookings_person_idx ON company_os.aio_pad_car_bookings USING btree (person_id);

CREATE INDEX aio_pad_car_bookings_status_idx ON company_os.aio_pad_car_bookings USING btree (status);

CREATE UNIQUE INDEX aio_pad_nightly_rates_one_active_idx ON company_os.aio_pad_nightly_rates USING btree (unit_slug, night)
  WHERE (archived_at IS NULL);

CREATE INDEX join_link_joiners_link_idx ON company_os.join_link_joiners USING btree (link_id);

CREATE UNIQUE INDEX join_link_joiners_team_member_uniq ON company_os.join_link_joiners USING btree (team_member_id)
  WHERE (team_member_id IS NOT NULL);

CREATE UNIQUE INDEX join_link_joiners_unsettled_uniq ON company_os.join_link_joiners USING btree (person_id)
  WHERE ((confirmed_at IS NULL) AND (removed_at IS NULL));

CREATE TRIGGER set_aio_pad_bookings_updated_at
  BEFORE UPDATE ON company_os.aio_pad_bookings
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER set_aio_pad_car_bookings_updated_at
  BEFORE UPDATE ON company_os.aio_pad_car_bookings
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER set_aio_pad_nightly_rates_updated_at
  BEFORE UPDATE ON company_os.aio_pad_nightly_rates
  FOR EACH ROW
  EXECUTE FUNCTION company_os.handle_updated_at();

CREATE TRIGGER board_columns_kind_fixed_while_holding_cards
  BEFORE UPDATE ON company_os.board_columns
  FOR EACH ROW
  WHEN (((old.is_done IS DISTINCT FROM new.is_done) OR (old.is_not_doing IS DISTINCT FROM new.is_not_doing)))
  EXECUTE FUNCTION company_os.board_columns_kind_fixed_while_holding_cards();

CREATE TRIGGER tasks_children_follow_card
  AFTER UPDATE ON company_os.tasks
  FOR EACH ROW
  WHEN ((old.status IS DISTINCT FROM new.status))
  EXECUTE FUNCTION company_os.tasks_children_follow_card();

CREATE TRIGGER tasks_close_announced
  AFTER INSERT OR UPDATE ON company_os.tasks
  FOR EACH ROW
  EXECUTE FUNCTION company_os.tasks_close_announced();

CREATE TRIGGER tasks_column_sets_stage
  BEFORE INSERT OR UPDATE ON company_os.tasks
  FOR EACH ROW
  EXECUTE FUNCTION company_os.tasks_column_sets_stage();

CREATE TRIGGER tasks_stage_logs_move
  AFTER INSERT OR UPDATE ON company_os.tasks
  FOR EACH ROW
  EXECUTE FUNCTION company_os.tasks_stage_logs_move();

CREATE TRIGGER tasks_stage_mover_belongs_to_move
  BEFORE INSERT OR UPDATE ON company_os.tasks
  FOR EACH ROW
  EXECUTE FUNCTION company_os.tasks_stage_mover_belongs_to_move();

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."amount_cents" IS 'The total charged, in cents (stay or hire plus add-ons); 0 for a comp booking.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."check_in" IS 'First night of the stay.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."check_out" IS 'Departure day; the stay occupies check_in up to but not including check_out.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."created_at" IS 'Insert timestamp.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."currency" IS 'ISO currency of amount_cents, lower case as Stripe writes it (usd).';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."id" IS 'Synthetic primary key.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."metadata" IS 'Add-ons chosen, coupon and other checkout detail, as the site writes it.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."nights" IS 'Nights booked (check_out minus check_in).';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."num_guests" IS 'Guests staying, 1 to 4.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."person_id" IS 'The guest who booked (people.id), found by email or created by the site.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."source_site" IS 'The site that took the booking (aio-pad).';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."status" IS 'Where the booking stands: pending (checkout opened, not paid), paid (blocks the calendar), failed, cancelled, refunded. Only paid rows block dates. Valid values: [pending, paid, failed, cancelled, refunded]';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."stripe_payment_intent_id" IS 'The Stripe payment intent, set by the webhook when the payment completes.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."stripe_session_id" IS 'The Stripe Checkout session that took the payment; null for a comp booking.';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."unit_slug" IS 'Which apartment. Valid values: [riverside-1br-40th-floor, riverside-2br-28th-floor]';

COMMENT ON COLUMN "company_os"."aio_pad_bookings"."updated_at" IS 'Last change, set by trigger.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."amount_cents" IS 'The total charged, in cents (stay or hire plus add-ons); 0 for a comp booking.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."created_at" IS 'Insert timestamp.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."currency" IS 'ISO currency of amount_cents, lower case as Stripe writes it (usd).';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."days" IS 'Days hired (end_date minus start_date, plus one).';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."end_date" IS 'Last day of the hire, inclusive.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."id" IS 'Synthetic primary key.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."metadata" IS 'Checkout detail, as the site writes it.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."num_passengers" IS 'Passengers, 1 to 4.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."person_id" IS 'The guest who booked (people.id), found by email or created by the site.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."source_site" IS 'The site that took the booking (aio-pad-car).';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."start_date" IS 'First day of the hire.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."status" IS 'Where the booking stands: pending (checkout opened, not paid), paid (blocks the calendar), failed, cancelled, refunded. Only paid rows block dates. Valid values: [pending, paid, failed, cancelled, refunded]';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."stripe_payment_intent_id" IS 'The Stripe payment intent, set by the webhook when the payment completes.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."stripe_session_id" IS 'The Stripe Checkout session that took the payment; null for a comp booking.';

COMMENT ON COLUMN "company_os"."aio_pad_car_bookings"."updated_at" IS 'Last change, set by trigger.';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."archived_at" IS 'When the price was cleared; null while it applies.';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."archived_by" IS 'The person who cleared it (people.id), when the site knows it; null otherwise.';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."created_at" IS 'Insert timestamp.';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."created_by" IS 'The person who set the price (people.id), when the site knows it; null otherwise.';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."id" IS 'Synthetic primary key.';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."night" IS 'The night priced (the guest sleeps there that night and leaves the next day).';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."note" IS 'Why the night has this price (a holiday, a test), as the admin wrote it.';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."price_usd" IS 'The price of that night in whole US dollars, at least 1.';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."unit_slug" IS 'Which apartment. Valid values: [riverside-1br-40th-floor, riverside-2br-28th-floor]';

COMMENT ON COLUMN "company_os"."aio_pad_nightly_rates"."updated_at" IS 'Last change, set by trigger.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."confirmed_at" IS 'When an admin confirmed them as current staff; null until then.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."confirmed_by" IS 'The admin (company_os.people) who confirmed them; set exactly when confirmed_at is.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."joined_at" IS 'When they verified their email and joined.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."link_id" IS 'The join link (company_os.join_links) they joined through.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."person_id" IS 'The person (company_os.people) who joined.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."remove_reason" IS 'Why they were removed, in the admin''s words; set exactly when removed_at is.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."removed_at" IS 'When an admin removed them; null unless removed.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."removed_by" IS 'The admin (company_os.people) who removed them; set exactly when removed_at is.';

COMMENT ON COLUMN "company_os"."join_link_joiners"."team_member_id" IS 'The team membership (company_os.team_members) the join created; null once Remove has deleted it.';

COMMENT ON COLUMN "company_os"."join_links"."allowed_domains" IS 'The email domains allowed to join through it, lower-case, at least one.';

COMMENT ON COLUMN "company_os"."join_links"."cap" IS 'How many people it may admit at most; null for no cap.';

COMMENT ON COLUMN "company_os"."join_links"."created_at" IS 'When it was made.';

COMMENT ON COLUMN "company_os"."join_links"."created_by" IS 'The admin (company_os.people) who made it.';

COMMENT ON COLUMN "company_os"."join_links"."employment_type" IS 'The employment type its joiners take on their team membership. Valid values: [full_time, part_time, intern, contract]';

COMMENT ON COLUMN "company_os"."join_links"."expires_at" IS 'When it stops working; never more than 30 days after created_at.';

COMMENT ON COLUMN "company_os"."join_links"."id" IS 'Primary key.';

COMMENT ON COLUMN "company_os"."join_links"."label" IS 'The admin''s name for the link, so links and the joiners who came through them can be told apart.';

COMMENT ON COLUMN "company_os"."join_links"."revoked_at" IS 'When it was revoked; null while it is not.';

COMMENT ON COLUMN "company_os"."join_links"."revoked_by" IS 'The admin (company_os.people) who revoked it; set exactly when revoked_at is.';

COMMENT ON COLUMN "company_os"."join_links"."token_hash" IS 'SHA-256 of the link''s token, as 64 lower-case hex characters; unique. The token itself is shown once, when the link is made, and never stored.';

COMMENT ON COLUMN "company_os"."join_links"."use_count" IS 'How many uses have been claimed; never above cap. A failed join hands its use back; removing a joiner does not.';

COMMENT ON COLUMN "company_os"."tasks"."stage_move_kind" IS 'The log kind of a sprint change: sprint_move or sprint_rollover (the sprint close); null means sprint_move. Set with the sprint and cleared once the move is logged (O2.162).';

COMMENT ON COLUMN "company_os"."tasks"."stage_move_note" IS 'Why the card is moving, set with its column or sprint and copied to task_stage_log.note by tasks_stage_logs_move, then cleared (O2.162).';

COMMENT ON COLUMN "company_os"."tasks"."stage_moved_by" IS 'Who is moving the card, set in the same statement as its column or sprint and copied to task_stage_log.moved_by by tasks_stage_logs_move, then cleared; null means the writer did not say (O2.162, ADR 0011).';

COMMENT ON FUNCTION "company_os"."board_columns_kind_fixed_while_holding_cards"() IS 'Refuses a change to a column''s is_done or is_not_doing while any top-level card, live or archived, sits in it, because that would change every card''s stage without anyone moving a card. A column holding no card may change kind (ADR 0037).';

COMMENT ON FUNCTION "company_os"."claim_join_link_use"(uuid) IS 'Takes one use from a live join link (not revoked, not expired, under its cap) and returns the link, or returns no row. Atomic: concurrent claims on the last use produce one winner. Called before the finishing step writes anything (ADR 0038).';

COMMENT ON FUNCTION "company_os"."join_link_domains_valid"(text[]) IS 'True when a join link''s domain list has at least one entry and every entry is a lower-case domain with a dot. Used by the join_links_allowed_domains_check constraint.';

COMMENT ON FUNCTION "company_os"."release_join_link_use"(uuid) IS 'Hands back one use claimed by claim_join_link_use when the join then failed. Removing a joiner never calls it: a removal frees nothing on the cap.';

COMMENT ON FUNCTION "company_os"."tasks_children_follow_card"() IS 'When a card''s status changes, however it changed, its open children (blockers and subtasks) follow: done or not_doing closes them, leaving not_doing reopens the ones that went with it. A child has no column, so none is moved (W.148, ADR 0037).';

COMMENT ON FUNCTION "company_os"."tasks_close_announced"() IS 'When a top-level card enters done, by birth in a Done column or a move into one, whoever wrote it, writes board.card.completed to event_outbox in the same transaction; the event-outbox routine publishes it (O2.161, ADR 0027 rule 2, ADR 0037).';

COMMENT ON FUNCTION "company_os"."tasks_column_sets_stage"() IS 'A top-level card''s column decides its stage: a Done column makes it done with a finish date, a Not Doing column sets it aside, any other column leaves it open, and the finish date is empty outside Done. A write that sets the status or a finish date against the column, clears the finish date of a card staying in Done, or puts a card in no column or another board''s column, is refused with the fix. A child (subtask or blocker) has no column; its tick is its stage (ADR 0037).';

COMMENT ON FUNCTION "company_os"."tasks_stage_logs_move"() IS 'Writes a top-level card''s task_stage_log rows on every birth, promotion, column change and same-board sprint change, whoever writes it, taking the mover, note and sprint kind from the columns the writer set in the same statement, then clears them (O2.162, ADR 0011).';

COMMENT ON FUNCTION "company_os"."tasks_stage_mover_belongs_to_move"() IS 'Clears stage_moved_by, stage_move_note and stage_move_kind on a subtask or blocker and on an update that moves the card nowhere, so a mover named without a move is never logged against a later move (O2.162).';

COMMENT ON TABLE "company_os"."aio_pad_bookings" IS 'One row is: one guest''s stay at one AIO Pad apartment (Lumiere Riverside, Thao Dien), from Stripe checkout opened to paid, cancelled or refunded. [transactional · Revenue documents | tier 3 support | active]';

COMMENT ON TABLE "company_os"."aio_pad_car_bookings" IS 'One row is: one Car & Driver hire booked on aio-pad.com, for one or more consecutive days, with no stay needed. [transactional · Revenue documents | tier 3 support | active]';

COMMENT ON TABLE "company_os"."aio_pad_nightly_rates" IS 'One row is: the price of one night at one AIO Pad apartment, where it differs from the unit''s base rate. [master · Reference & rules | tier 3 support | active]';

COMMENT ON TABLE "company_os"."join_link_joiners" IS 'One row is: one joiner — one person who verified their email through a join link and joined the team — and how an admin settled them. [other · System config & plumbing | tier 3 support | waiting]';

COMMENT ON TABLE "company_os"."join_links" IS 'One row is: one join link — a link an admin made and shared, addressed to nobody, through which anyone with an email at one of its domains may join the team as an employee holding no roles, until it expires, is revoked or reaches its cap (ADR 0038). [other · System config & plumbing | tier 3 support | waiting]';

GRANT EXECUTE ON FUNCTION "company_os"."board_columns_kind_fixed_while_holding_cards"() TO "postgres";

REVOKE ALL ON FUNCTION "company_os"."claim_join_link_use"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."claim_join_link_use"(uuid) TO "postgres", "service_role";

GRANT EXECUTE ON FUNCTION "company_os"."join_link_domains_valid"(text[]) TO "postgres";

REVOKE ALL ON FUNCTION "company_os"."release_join_link_use"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "company_os"."release_join_link_use"(uuid) TO "postgres", "service_role";

GRANT EXECUTE ON FUNCTION "company_os"."tasks_close_announced"() TO "postgres";

GRANT EXECUTE ON FUNCTION "company_os"."tasks_column_sets_stage"() TO "postgres";

GRANT EXECUTE ON FUNCTION "company_os"."tasks_stage_logs_move"() TO "postgres";

GRANT EXECUTE ON FUNCTION "company_os"."tasks_stage_mover_belongs_to_move"() TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."aio_pad_bookings" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."aio_pad_bookings" TO "service_role";

GRANT SELECT ON TABLE "company_os"."aio_pad_bookings" TO "supabase_read_only_user";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."aio_pad_car_bookings" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."aio_pad_car_bookings" TO "service_role";

GRANT SELECT ON TABLE "company_os"."aio_pad_car_bookings" TO "supabase_read_only_user";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."aio_pad_nightly_rates" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."aio_pad_nightly_rates" TO "service_role";

GRANT SELECT ON TABLE "company_os"."aio_pad_nightly_rates" TO "supabase_read_only_user";

REVOKE ALL ON TABLE "company_os"."compensation_sensitive" FROM "service_role";

GRANT INSERT, SELECT, UPDATE ON TABLE "company_os"."compensation_sensitive" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."join_link_joiners" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."join_link_joiners" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "company_os"."join_links" TO "postgres";

GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "company_os"."join_links" TO "service_role";

ALTER TABLE "company_os"."join_links"
  ADD CONSTRAINT "join_links_allowed_domains_check" CHECK (company_os.join_link_domains_valid(allowed_domains));
