import { closedCardsOfSubjects, openCardsOfType } from "@/entities/boards";
import { mustPagesIn } from "@/kernel/data/read";
import { source } from "../adapters";
import { MUST_SUBJECT } from "../lib/kinds";
import { mustDoItemId, type MustDo } from "../lib/must";
import { mustCardTitle } from "../lib/must-card-words";
import { mustCardSubjectId, planMustCards, type MustAssignee, type MustCardPlan } from "../lib/must-cards";
import { reportOf, type MustCardsReport } from "../lib/must-cards-report";
import { phrasebook } from "../lib/must-words";
import { cardBoard, type CardBoard } from "./card-board";
import { propertyDb } from "./db";
import { readLimits } from "./limits";
import { readEveryMustDo } from "./must";
import { closeHandedOverPins, readHandovers, wasPinnedByKey, type HandoverWant } from "./must-cards-handover";
import { writePlan } from "./must-cards-write";
import { readRules } from "./rules";

// After a complete sync, the must-do cards brought in step with the must dos (lib/must-cards.ts says
// how). In report mode the plan is worked out the same way and only told. A failed read raises, so no
// card moves on half a picture; a failed write is in the report's failures.

/** Who each owner's cards go to: the person their login is linked to, or nobody, and why. Every sync links the logins first. */
async function readAssignees(musts: readonly MustDo[]): Promise<(m: MustDo) => MustAssignee> {
  const ownerIds = [...new Set(musts.flatMap((m) => m.ownerId ?? []))];
  const rows = await mustPagesIn<{ id: string; name: string | null; person_id: string | null }>(ownerIds, "[property] who must-do cards go to", (slice, from, to) =>
    propertyDb.from("property_members").select("id, name, person_id").in("id", slice).order("id").range(from, to),
  );
  const members = new Map(rows.map((r) => [r.id, r]));
  return ({ ownerId }) => {
    const nobody = (name: string | null, reason: string): MustAssignee => ({ personId: null, name, reason });
    if (!ownerId) return nobody(null, `no owner in ${source.name}`);
    const member = members.get(ownerId);
    if (!member) return nobody(null, `its owner is not among ${source.name}'s logins`);
    return member.person_id ? { personId: member.person_id, name: member.name, reason: null } : nobody(member.name, `${member.name ?? "its owner"} has no login here`);
  };
}

export async function refreshMustCards(board: CardBoard): Promise<MustCardsReport & { failures: string[] }> {
  const [musts, cards, rules, limits] = await Promise.all([readEveryMustDo(), openCardsOfType(board.id, MUST_SUBJECT), readRules(), readLimits()]);
  const words = { book: phrasebook(source.name, rules), zone: limits.zone };
  const live = musts.filter((m) => !m.shadow);
  // A live must do with no open card may have a closed one, which comes back rather than a second opening.
  const carded = new Set(cards.map((c) => c.subject_id));
  const uncarded = [...new Set(live.map(mustCardSubjectId))].filter((s) => !carded.has(s));
  const [closed, assigneeOf] = await Promise.all([closedCardsOfSubjects(board.id, MUST_SUBJECT, uncarded), readAssignees(live)]);
  const plan = planMustCards({ book: words.book, musts, cards, closed, assigneeOf, hasWaitingColumn: board.waitingColumnId !== null });

  const report = reportOf(board.mustCards, plan, words);
  if (board.mustCards !== "write") return { ...report, failures: [] };
  const failures: string[] = [];
  const handovers = await readHandovers(board, handoverWants(plan, (m) => mustCardTitle(words.book, m)));
  const written = await writePlan(board, plan, words, wasPinnedByKey(handovers), failures);
  // Only once every must do has its card, so no pin closes for a card that did not open.
  const pins = failures.length === 0 && handovers.length > 0 ? await closeHandedOverPins(board, handovers) : { closed: 0, failures: [] };
  return { ...report, written, pins_closed: pins.closed, failures: [...failures, ...pins.failures] };
}

/** Each live must do with an item a person could have pinned. */
function handoverWants(plan: MustCardPlan, titleOf: (m: MustDo) => string): HandoverWant[] {
  return plan.live.flatMap(({ key, must }) => {
    const itemId = mustDoItemId(must);
    return itemId ? [{ key, subjectId: mustCardSubjectId(must), itemId, title: titleOf(must) }] : [];
  });
}

/** How many of these must dos have an open card, for the leaders' totals; null when there is no property board. */
export async function countCardedMustDos(musts: readonly Pick<MustDo, "id" | "stage">[]): Promise<number | null> {
  const board = await cardBoard();
  if (!board) return null;
  const open = new Set((await openCardsOfType(board.id, MUST_SUBJECT)).map((c) => c.subject_id));
  return musts.filter((m) => open.has(mustCardSubjectId(m))).length;
}
