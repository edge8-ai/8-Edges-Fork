// Closing a sprint, written once: roll its unfinished cards (and subtasks) on
// to the next sprint or the backlog, then mark it closed. Two callers decide
// WHO may do it. `closeSprint` (sprint-actions.ts, a server action) gates a
// person through boardMutation and keeps that guard inline (ADR 0007). The
// Finish sprints routine calls `closeSprintAsSystem` in-process on Wednesday
// morning (W.207.1). This file is deliberately not a "use server" module:
// nothing a browser can reach may close a sprint without passing the board's gate.
import { recordAudit } from "@/kernel/audit/audit";
import { companyOs } from "@/kernel/data/supabase";
import type { BoardActor } from "./access";
import { refresh } from "./card-helpers";
import { OPEN_STATUS } from "./card-stage";
import type { CardMoveOutcome } from "./land-card";
import { landInSprint } from "./land-in-sprint";

export type SprintClose = {
  sprintId: string;
  boardId: string;
  boardSlug: string;
  // The sprint the unfinished cards land in; null sends them to the backlog.
  rolloverToSprintId: string | null;
};

// How many cards moved, so a routine can say what it carried.
export type SprintCloseOutcome = Exclude<CardMoveOutcome, { ok: true }> | { ok: true; carried: number };

/**
 * Already-gated close: the caller has decided that `actor` may close this
 * sprint. `logNote` goes on the rollover's history rows; a routine passes one
 * naming itself, since its actor has no person for stage_moved_by.
 */
export async function closeSprintFor(c: SprintClose & { actor: BoardActor; logNote?: string | null }): Promise<SprintCloseOutcome> {
  const { sprintId, boardId, boardSlug, rolloverToSprintId, actor } = c;
  const { data: openCards, error: openErr } = await companyOs
    .from("tasks")
    .select("id")
    .eq("sprint_id", sprintId)
    .eq("status", OPEN_STATUS)
    .is("archived_at", null);
  // If this read fails we must not go on to close the sprint: an empty list
  // here would silently strand every unfinished card in a closed sprint.
  if (openErr) return { ok: false, error: `Could not load the sprint's open cards: ${openErr.message}` };
  const ids = ((openCards ?? []) as { id: string }[]).map((t) => t.id);
  // The rollover is one landing for every unfinished card. It runs even when
  // there are none, because it is also where the target is checked against
  // this board: a close naming another board's sprint is refused either way.
  const rolled = await landInSprint({
    taskIds: ids,
    actor,
    boardId,
    to: rolloverToSprintId,
    kind: "sprint_rollover",
    logNote: c.logNote ?? null,
    refreshSlugs: [boardSlug],
  });
  // A refused rollover moved no card (one update carries them all), so the
  // sprint stays open and the close can simply be asked for again.
  if (!rolled.ok) return { ok: false, error: rolled.error };
  const { error } = await companyOs
    .from("sprints")
    .update({ status: "closed", closed_at: new Date().toISOString() })
    .eq("id", sprintId);
  if (error) return { ok: false, error: error.message };
  await recordAudit({
    table: "sprints",
    recordId: sprintId,
    operation: "update",
    actor: actor.label,
    newData: { status: "closed", rolled: ids.length, to: rolloverToSprintId },
  });
  refresh(boardSlug);
  return { ok: true, carried: ids.length };
}

// A sprint closed by a routine rather than a person. The label names the
// routine on the audit rows and, as "Moved by <label>", in the history rows'
// note, the way landCardAsSystem names a routine's move: there is no person
// for stage_moved_by. Otherwise the same landing as a manual close.
export function closeSprintAsSystem(c: SprintClose & { label: string }): Promise<SprintCloseOutcome> {
  return closeSprintFor({ ...c, actor: { label: c.label, personId: null, isAdmin: true }, logNote: `Moved by ${c.label}` });
}
