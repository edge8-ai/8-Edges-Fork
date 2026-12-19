import { readdirSync, readFileSync } from "node:fs";
import { expectedHere } from "@/scripts/fork-tree.mjs";
import { describe, expect, it } from "vitest";

// Archiving a card sets it aside in the database (O2.171), for the App and for
// a direct write to archived_at alike. The trigger works only because of where
// it fires: Postgres runs a table's BEFORE row triggers in name order, so
// tasks_archive_sets_aside must move the card's column before
// tasks_column_sets_stage reads the column to set the status, and before
// tasks_stage_mover_belongs_to_move decides whether the write moved the card
// (a write it sees as no move loses its mover and note, and the move row in
// task_stage_log would name no one). A rename on either side would leave every
// archive open again without any error, so this reads the migrations and
// holds the order. The trigger's behaviour on real rows was proven in a
// rolled-back transaction on production; see the PR for O2.171.

const dir = new URL("../../../supabase/migrations/", import.meta.url);

function migrations(): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(new URL(f, dir), "utf8"));
}

// The BEFORE row triggers on company_os.tasks that the migrations leave in
// place: a later `create trigger` of the same name replaces an earlier one, and
// a later `drop trigger` with no re-creation removes it.
function beforeTriggersOnTasks(): string[] {
  const live = new Map<string, boolean>();
  // [^;] keeps each match inside one statement, so a trigger on another table
  // is never read as one on tasks.
  const statement = /(create\s+trigger\s+(\w+)\s+(before|after)[^;]*?\bon\s+company_os\.tasks\b)|(drop\s+trigger\s+if\s+exists\s+(\w+)\s+on\s+company_os\.tasks\b)/gi;
  for (const sql of migrations()) {
    for (const m of sql.matchAll(statement)) {
      if (m[1]) live.set(m[2], m[3].toLowerCase() === "before");
      else live.delete(m[5]);
    }
  }
  return [...live].filter(([, before]) => before).map(([name]) => name);
}

function newestBody(fn: string): string {
  const defines = new RegExp(`create or replace function company_os\\.${fn}\\(\\)[\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`, "i");
  const bodies = migrations()
    .map((sql) => defines.exec(sql)?.[1])
    .filter((b): b is string => b !== undefined);
  expect(bodies.length, `a migration that defines ${fn}`).toBeGreaterThan(0);
  return bodies[bodies.length - 1];
}

// The public fork carries no migrations, so there is no trigger to read there.
describe.skipIf(!expectedHere(".", "supabase/migrations"))("archiving a card sets it aside (O2.171)", () => {
  it("fires before the triggers that read the card's column", () => {
    const names = beforeTriggersOnTasks().sort();
    expect(names).toContain("tasks_archive_sets_aside");
    const at = (name: string) => names.indexOf(name);
    for (const later of ["tasks_column_sets_stage", "tasks_stage_mover_belongs_to_move"]) {
      expect(names, `${later} is a BEFORE trigger on tasks`).toContain(later);
      expect(at("tasks_archive_sets_aside"), `tasks_archive_sets_aside sorts before ${later}`).toBeLessThan(at(later));
    }
  });

  it("moves an open card to its board's Not Doing column and leaves its status to the column", () => {
    const body = newestBody("tasks_archive_sets_aside");
    // The card goes to the board's flagged Not Doing column...
    expect(body).toMatch(/c\.board_id\s*=\s*new\.board_id\s+and\s+c\.is_not_doing/i);
    expect(body).toMatch(/new\.board_column_id\s*:=\s*not_doing_column/i);
    // ...and only a subtask, which has no column, has its status set here. A
    // card's status is tasks_column_sets_stage's to set (ADR 0037).
    const cardPart = body.slice(body.search(/return new;\s*end if;/i));
    expect(cardPart).not.toMatch(/new\.status\s*:=/i);
  });

  it("leaves the children to the trigger that already closes them (W.148)", () => {
    const body = newestBody("tasks_archive_sets_aside");
    expect(body, "no second copy of the cascade").not.toMatch(/update\s+company_os\.tasks/i);
    const cascade = newestBody("tasks_children_follow_card");
    expect(cascade).toMatch(/new\.status\s+in\s*\(\s*'done'\s*,\s*'not_doing'\s*\)/i);
  });
});
