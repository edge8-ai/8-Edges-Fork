// What happens when a card lands in a sprint, written once (A.41).
//
// land-card.ts is the column half of a card's placement; this is the sprint
// half. Three actions used to spell it out themselves: committing a card to a
// sprint (setCardSprint), rolling a closing sprint's unfinished cards on
// (closeSprint) and undoing a sprint move (undoCardSprint). Each wrote the
// tasks row, the stage-log row and the audit row by hand, and all three
// returned on a failed stage-log write BEFORE the audit row, so a sprint move
// that had persisted went unaudited (BUG-5). That is the order landCard was
// fixed out of in A.1, and the copies had kept the old one.
//
// The callers decide WHICH cards go WHERE; this module owns what landing
// means: the target is a sprint on this board, an open one, one write moves
// the cards and names their mover, every card gets its row in the audit trail,
// and a failure after the write says what did land. Since O2.162 the database
// writes each card's row in the history from that same write.
import { recordAuditMany } from "@/kernel/audit/audit";
import { companyOs } from "@/kernel/data/supabase";
import type { BoardActor } from "./access";
import { refresh } from "./card-helpers";
import type { CardMoveOutcome } from "./land-card";
import { updateTasks } from "./writes";

export type SprintLanding = {
  // One card for a move or an undo; every unfinished card for a rollover.
  taskIds: string[];
  // Already gated by the caller through boardMutation.
  actor: BoardActor;
  // The board the cards are on, which the target sprint must be on too.
  boardId: string;
  // The sprint the cards land in; null is the backlog. The sprint each card
  // leaves is read from the row itself by the database when it logs the move.
  to: string | null;
  // The stage-log row's kind, which the database writes (O2.162). Kept as the
  // values the history already holds: the Flow view and carry-history read them.
  kind: "sprint_move" | "sprint_rollover";
  logNote: string | null;
  // The board slugs whose pages the landing invalidates.
  refreshSlugs: string[];
};

type SprintRow = { id: string; board_id: string; name: string; status: string };

export async function landInSprint(l: SprintLanding): Promise<CardMoveOutcome> {
  const { taskIds, actor, to } = l;

  // Only the target is read: a landing asks nothing of the sprint it leaves.
  let target: SprintRow | null = null;
  if (to) {
    const { data, error } = await companyOs.from("sprints").select("id, board_id, name, status").in("id", [to]);
    if (error) return { ok: false, error: `Could not read the sprint: ${error.message}` };
    target = ((data ?? []) as SprintRow[]).find((x) => x.id === to) ?? null;
  }
  if (to && (!target || target.board_id !== l.boardId)) return { ok: false, error: "That sprint is not on this board." };
  // A closed sprint is history (W.202.3): a card filed into it shows on no
  // live sprint and skews the week it already reported.
  if (target?.status === "closed") return { ok: false, error: `${target.name} is closed. Pick an open sprint.` };
  // Nothing to land is not a failure: a sprint can close with every card done.
  // The target is still checked above, so a rollover into another board's
  // sprint is refused whether or not anything would have rolled.
  if (!taskIds.length) return { ok: true };

  // The mover, the note and the kind ride on the same write, and the database
  // copies them into each card's stage-log row (O2.162), so the history is
  // written in the move's own transaction for every writer, not after it.
  const { error } = await updateTasks({
    sprint_id: to,
    stage_moved_by: actor.personId,
    stage_move_note: l.logNote,
    stage_move_kind: l.kind,
  }).in("id", taskIds);
  if (error) return { ok: false, error: error.message };

  await recordAuditMany(
    taskIds.map((id) => ({ table: "tasks", recordId: id, operation: "update" as const, actor: actor.label, newData: { sprint_id: to } })),
  );
  for (const slug of l.refreshSlugs) refresh(slug);
  return { ok: true };
}
