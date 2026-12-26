import { readdirSync, readFileSync } from "node:fs";
import { expectedHere } from "@/scripts/fork-tree.mjs";
import { describe, expect, it } from "vitest";

// The database writes a card's move log (O2.162) and announces its close
// (O2.161). The migrations' comments state three invariants; this pins each
// one to the newest definition of the function that keeps it, read from the
// migrations as card-stage.test.ts reads the stage trigger. The behaviour
// itself is proved against Postgres in the migrations' rolled-back proof
// transaction before they merge; what this catches is a later migration or a
// later writer quietly undoing one of them.

const ROOT = new URL("../../../", import.meta.url);
const MIGRATIONS = new URL("supabase/migrations/", ROOT);

// SQL with its line comments removed, so a sentence about a rule never
// satisfies the test for the rule.
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");

function migrations(): string[] {
  return readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => code(readFileSync(new URL(f, MIGRATIONS), "utf8")));
}

/** The body of the newest `create or replace function company_os.<name>()`. */
function newestFunction(name: string): string {
  const defines = new RegExp(`create or replace function company_os\\.${name}\\(\\)[\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`, "i");
  const bodies = migrations()
    .map((sql) => defines.exec(sql)?.[1])
    .filter((b): b is string => b !== undefined);
  expect(bodies.length, `a migration that defines ${name}`).toBeGreaterThan(0);
  return bodies[bodies.length - 1].replace(/\s+/g, " ").toLowerCase();
}

/** When the newest `create trigger <name>` fires, e.g. "before insert or update". */
function newestTiming(name: string): string {
  const declares = new RegExp(`create trigger ${name}\\s+((?:before|after)\\s+[\\w\\s]+?)\\s+on company_os\\.tasks`, "i");
  const timings = migrations()
    .map((sql) => declares.exec(sql)?.[1])
    .filter((t): t is string => t !== undefined);
  expect(timings.length, `a migration that creates the trigger ${name}`).toBeGreaterThan(0);
  return timings[timings.length - 1].replace(/\s+/g, " ").toLowerCase();
}

const MOVER = ["stage_moved_by", "stage_move_note", "stage_move_kind"];

// The public fork carries no migrations, so there is no trigger to read there.
const here = expectedHere(".", "supabase/migrations");

describe("a mover is never logged without its own move (O2.162)", () => {
  it.skipIf(!here)("clears the mover on a child and on a write that moves nothing, before it is stored", () => {
    expect(newestTiming("tasks_stage_mover_belongs_to_move")).toBe("before insert or update");
    const body = newestFunction("tasks_stage_mover_belongs_to_move");
    // A subtask or blocker has no move, inserted or updated.
    expect(body).toContain("if new.parent_task_id is not null or");
    // An update that changes neither column nor sprint, unless it promotes.
    expect(body).toContain("new.board_column_id is not distinct from old.board_column_id");
    expect(body).toContain("new.sprint_id is not distinct from old.sprint_id");
    expect(body).toContain("not (old.parent_task_id is not null and new.parent_task_id is null)");
    for (const col of MOVER) expect(body, col).toContain(`new.${col} := null`);
  });

  it.skipIf(!here)("clears the mover after every logged write, whether or not a row was written", () => {
    expect(newestTiming("tasks_stage_logs_move")).toBe("after insert or update");
    const body = newestFunction("tasks_stage_logs_move");
    // The clearing update is guarded only by a value being there: a guard on
    // "a row was logged" kept a value a write named without logging.
    expect(body).toMatch(/if new\.stage_moved_by is not null or new\.stage_move_note is not null or new\.stage_move_kind is not null then update company_os\.tasks set stage_moved_by = null, stage_move_note = null, stage_move_kind = null where id = new\.id;/);
  });
});

describe("a move is logged once, by the database (O2.162)", () => {
  it.skipIf(!here)("logs a sprint change only on the card's own board", () => {
    // A move to another board clears the sprint as part of that move. A
    // sprint row there would offer undoCardSprint a sprint on a board the card
    // has left.
    const body = newestFunction("tasks_stage_logs_move");
    expect(body).toContain("if new.sprint_id is distinct from old.sprint_id and new.board_id is not distinct from old.board_id then");
  });

  it.skipIf(!here)("leaves no writer of task_stage_log rows outside the migrations", () => {
    // ESLint's TASK_STAGE_LOG_DIRECT_WRITE covers entities/, app/, kernel/ and
    // lib/, but not scripts/ (plain .mjs that also write to the database) or
    // SQL, so every source here is read.
    const writes = [
      /\.from\(\s*["']task_stage_log["']\s*\)\s*\.(insert|upsert)\(/,
      /insert\s+into\s+(company_os\.)?task_stage_log\b/i,
    ];
    const offenders: string[] = [];
    for (const top of ["entities", "kernel", "app", "scripts", "lib"]) {
      let files: string[];
      try {
        files = readdirSync(new URL(`${top}/`, ROOT), { recursive: true }) as string[];
      } catch {
        continue;
      }
      for (const f of files) {
        if (!/\.(ts|tsx|mjs|js|sql)$/.test(f) || /\.test\.(ts|tsx|mjs)$/.test(f)) continue;
        const text = readFileSync(new URL(`${top}/${f}`, ROOT), "utf8");
        if (writes.some((w) => w.test(text))) offenders.push(`${top}/${f}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("a close is announced once, through the outbox (O2.161)", () => {
  it.skipIf(!here)("writes one outbox row per finish, and none for a card that was already done", () => {
    expect(newestTiming("tasks_close_announced")).toBe("after insert or update");
    const body = newestFunction("tasks_close_announced");
    // The key is the card and its finish time: a replay adds nothing, and a
    // card reopened and finished again is a second close.
    expect(body).toMatch(/new\.id::text \|\| ':' \|\| to_char\(new\.completed_at/);
    expect(body).toContain("on conflict (event_name, dedupe_key) do nothing");
    // Staying done (an edit, the mover's clearing update, a move between two
    // Done columns) is not a close; a child promoted into Done is.
    expect(body).toContain("old.parent_task_id is null and old.status = 'done'");
  });
});

describe("a PR link is announced once, through the outbox (O2.170)", () => {
  it.skipIf(!here)("asks for a new link text from any writer, and for nothing a stamp or a landing writes", () => {
    // `of metadata`: a write that leaves metadata out of its SET list cannot
    // change the link, so the trigger is not even run for it.
    expect(newestTiming("tasks_pr_link_announced")).toBe("after insert or update of metadata");
    const body = newestFunction("tasks_pr_link_announced");
    // An update keeping the link's text (pr-stamp's stamp, pr-done's landing)
    // is not a new link; the App asks for an unchanged link itself (pr-stamp.ts).
    // Trimmed as JavaScript's trim() is, so a link ending in a newline matches.
    expect(body).toContain("if tg_op = 'update' and btrim(coalesce(old.metadata ->> 'pr_url', ''), e' \\t\\r\\n') = typed then return null;");
    // pr_url is free text and the catalogue's prUrl must be a URL, so only the
    // pull request the text names is sent, rebuilt with its scheme.
    expect(body).toContain("link := 'https://github.com/' || pr[1] || '/' || pr[2] || '/pull/' || pr[3];");
    expect(body).toContain("jsonb_build_object('taskid', new.id, 'prurl', link)");
    // The key holds an md5 of the link, so no typed text can push it past the
    // unique btree index's size limit and fail the card's save.
    expect(body).toContain("new.id::text || ':' || md5(link) || ':'");
    expect(body).toContain("on conflict (event_name, dedupe_key) do nothing");
  });

  it.skipIf(!here)("tests a link exactly as prKey does, so the App and the database agree on what a PR link is", () => {
    // PR_LINK is private to types.ts, so its source is read. A change to it
    // must change the trigger's pattern in a new migration, and this test.
    const types = readFileSync(new URL("entities/boards/lib/types.ts", ROOT), "utf8");
    expect(types).toContain("const PR_LINK = /github\\.com\\/([^/]+)\\/([^/]+)\\/pull\\/(\\d+)(?:[/?#]|$)/i;");
    expect(newestFunction("tasks_pr_link_announced")).toContain("regexp_match(typed, 'github\\.com/([^/]+)/([^/]+)/pull/([0-9]+)(?:[/?#]|$)', 'i')");
  });
});
