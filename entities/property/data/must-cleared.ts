import { doneCardsOfTypeSince } from "@/entities/boards";
import { addDays, zonedInstant } from "@/kernel/config/dates";
import { MUST_SUBJECT } from "../lib/kinds";
import type { MustDo } from "../lib/must";
import { mustCardSubjectId } from "../lib/must-cards";
import { metaOf } from "../lib/pin-handover";
import type { Limits } from "../lib/scorecard";
import { cardBoard } from "./card-board";
import { readRules } from "./rules";

// The must dos a list cleared today, to set beside those still due. A cleared must do leaves the list,
// so its card is the record: it reaches Done when the property system clears the must do, and comes out
// of Done again if the must do comes back. In report mode there are no cards, so none count.

/** The rule whose must dos whoever covers for the managers holds too, once they are old enough. */
const COVERED_RULE = "final_report";

/**
 * The last due day of a final report that is old enough today for whoever covers, or null when the
 * live rule gives it no such day. A card does not carry the day the tenancy ended, but it is due
 * `policy_day` days after it (each sync keeps that so) and covered from `backstop_day` days after it.
 */
async function coveredDueBy(today: string): Promise<string | null> {
  const rule = (await readRules()).find((r) => r.rule_key === COVERED_RULE && r.status === "live");
  const { policy_day: policy, backstop_day: backstop } = rule?.settings ?? {};
  return typeof policy === "number" && typeof backstop === "number" ? addDays(today, policy - backstop) : null;
}

/**
 * How many must dos were cleared today, where the agency works, on a list with these owners: each once
 * a stage, under a rule live now (a card also closes when its rule goes back to being tried out, which
 * clears nothing), and none that is due again at that stage. Whoever covers for the managers also
 * counts the final reports old enough to be theirs, whoever owns them.
 */
export async function readMustClearedToday(
  view: { owners: readonly string[]; liveRules: readonly string[]; due: readonly Pick<MustDo, "id" | "stage">[]; backstop: boolean },
  day: Pick<Limits, "today" | "zone">,
): Promise<number> {
  if (view.owners.length === 0 || view.liveRules.length === 0) return 0;
  const board = await cardBoard();
  if (!board) return 0;
  const dayStart = zonedInstant(day.today, "00:00", day.zone);
  if (!dayStart) throw new Error(`[property] no start of ${day.today} in ${day.zone}`);
  const [cards, dueBy] = await Promise.all([
    doneCardsOfTypeSince(board.id, MUST_SUBJECT, dayStart),
    view.backstop && view.liveRules.includes(COVERED_RULE) ? coveredDueBy(day.today) : null,
  ]);
  const stillDue = new Set(view.due.map(mustCardSubjectId));
  const mine = cards.filter((c) => {
    const { rule_key: rule, owner_member_id: owner } = metaOf(c.metadata);
    if (typeof rule !== "string" || !view.liveRules.includes(rule)) return false;
    const covered = rule === COVERED_RULE && dueBy !== null && c.due_date !== null && c.due_date <= dueBy;
    return covered || (typeof owner === "string" && view.owners.includes(owner));
  });
  return new Set(mine.flatMap((c) => (c.subject_id && !stillDue.has(c.subject_id) ? [c.subject_id] : []))).size;
}
