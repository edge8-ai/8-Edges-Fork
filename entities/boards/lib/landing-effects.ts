// What a card owes once its row is where it is, written once (A.53).
//
// A card arrives in a column two ways: it moves there (landCard, land-card.ts)
// or it is born there (bearCard, bear-card.ts). Either way the arrival owes the
// same things in the same order: the audit row, the refreshed pages, and the
// landing event a subscriber acts on. Before A.53 only a move paid all of them;
// the births each paid their own subset.
//
// Two follow-ups moved into the database, because a writer outside the App
// owed them too and skipped them: the stage-log row the Flow view ages a card
// from (tasks_stage_logs_move, O2.162) and `board.card.completed`, which the
// database writes to the outbox when a card enters done (tasks_close_announced,
// O2.161). The caller names the mover and the note on its own write for both.
//
// It lives apart from land-card.ts because land-card.ts reaches repeat-write.ts
// for a repeating card's successor, and a successor is itself a birth: one file
// for the follow-ups keeps the module graph a line rather than a loop.
import { recordAudit } from "@/kernel/audit/audit";
import { publish } from "@/kernel/events";
import type { BoardActor } from "./access";
import { refresh } from "./card-helpers";
import type { TaskStatus } from "./types";

export type Arrival = {
  taskId: string;
  actor: BoardActor;
  // A birth is audited as an insert of the row, a move as an update.
  audit: { operation: "insert" | "update"; newData: Record<string, unknown> };
  refreshSlugs: string[];
  boardSlug: string;
  status: TaskStatus;
  subject: { type: string | null; id: string | null };
  // The card as written, for the event's title and assignee (S.3) and the
  // spark it was picked up from (W.192); null when the write returned no row.
  card: { title: string; assignee_id: string | null; metadata: unknown } | null;
};

/**
 * The follow-ups of an arrival whose row has persisted. Every one is tried
 * whatever happened to the one before it: the audit row and the event were
 * earned by the write. The bus logs and audits a handler's failure itself, so
 * nothing here can fail the arrival.
 */
export async function arrivalFollowUps(a: Arrival): Promise<void> {
  const { taskId, actor } = a;
  const addressed = a.card
    ? { title: a.card.title, assigneeId: a.card.assignee_id, actorPersonId: actor.personId }
    : { actorPersonId: actor.personId };
  // The spark a card was picked up from rides on the event (W.192), so the
  // ideas entity can say it was set aside without reading the card again.
  const ideaId = (a.card?.metadata as { idea_id?: unknown } | null | undefined)?.idea_id;
  const fromSpark = typeof ideaId === "string" && ideaId ? { ideaId } : {};

  await recordAudit({ table: "tasks", recordId: taskId, operation: a.audit.operation, actor: actor.label, newData: a.audit.newData });
  for (const slug of a.refreshSlugs) refresh(slug);

  // Published after the write has persisted and been audited, so a subscriber
  // never acts on a card that is not there, and under the board the card now
  // lives on, so a subscriber that links back links to where the card is.
  // Every arrival, whatever it did to the status, for the subscriber whose
  // card stands for something else's state (a day of content, a campaign).
  // A completion is not published here: the database announces it (O2.161).
  await publish("board.card.landed", { taskId, boardSlug: a.boardSlug, status: a.status, subjectType: a.subject.type, subjectId: a.subject.id, ...fromSpark, ...addressed });
}
