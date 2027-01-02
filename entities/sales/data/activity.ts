import { businessDate, shortDay } from "@/kernel/config/dates";
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { peopleOnRecord } from "@/kernel/identity/team-people";
import { isOpenStage, stageLabel, stageOf } from "../lib/profile";
import { nextFollowUp, type FollowUpWhen } from "../lib/rules/next-follow-up";
import { mustWrite, salesDb } from "./db";
import { OPPORTUNITY_NOT_FOUND, readOpportunity } from "./opportunities";
import { beforeStep, type FollowUpBefore } from "./undo";

type ActivityKind = "call" | "email" | "note" | "text";
const KIND_LABEL: Record<ActivityKind, string> = { call: "Call", email: "Email", note: "Note", text: "Text" };

export type LogInput = {
  dealId: string;
  kind: ActivityKind;
  body: string;
  /** Blank keeps the next step there is. */
  nextStep: string;
  /** The customer's own timing, or null to leave it; `month` is a first day. */
  timing: { note: string; month: string | null } | null;
  /** What sets the next follow-up, or null to keep the date there is. */
  when: Exclude<FollowUpWhen, { reaching: string }> | null;
  /** Log it once: the same line already on this stage is answered, not written again. */
  once?: boolean;
  /** What Undo puts back, when the step changes more than the follow-up: the stage, or the cadence's place. */
  before?: FollowUpBefore;
  /** Whether a call or a text reached them. */
  outcome?: "reached" | "no_answer" | null;
  /** The follow-up is a lost one's next contact, which only keeping in touch sets. */
  nextContact?: boolean;
};

/**
 * Logs a call, email, text or note, and rolls the follow-up forward. A won or lost opportunity takes
 * notes but no follow-ups, a lost one's next contact aside.
 */
export async function logActivity(input: LogInput, actor: { personId: string | null }, today: string, holidays: ReadonlySet<string>): Promise<{ ok: true; followUpOn: string | null } | { ok: false; error: string }> {
  const opportunity = await readOpportunity(input.dealId);
  if (!opportunity) return { ok: false, error: OPPORTUNITY_NOT_FOUND };
  const { dealId, stage, kind } = opportunity;
  const { profile } = opportunity.pipeline;
  const body = input.body.trim();
  if (input.kind === "note" && body === "") return { ok: false, error: "Write the note first." };
  const takesFollowUp = isOpenStage(profile, stage.key) || (input.nextContact === true && stageOf(profile, stage.key).outcome === "lost" && !input.timing);
  if (!takesFollowUp && (input.when || input.timing)) return { ok: false, error: `It is at ${stageLabel(profile, stage.key, kind)}, so it takes notes, not follow-ups.` };

  if (input.once && body) {
    const prior = mustRows(
      await salesDb.from("sales_activity").select("follow_up_on").eq("deal_id", dealId).eq("stage_id", stage.id).eq("kind", input.kind).eq("body", body).limit(1),
      "[sales] activity already logged",
    ) as unknown as { follow_up_on: string | null }[];
    if (prior.length > 0) return { ok: true, followUpOn: prior[0].follow_up_on };
  }

  const followUpOn = input.when ? nextFollowUp(input.when, profile, today, holidays) : null;
  const line = {
    deal_id: dealId,
    stage_id: stage.id,
    kind: input.kind,
    body: body || null,
    follow_up_on: followUpOn,
    logged_by: actor.personId,
    outcome: input.outcome ?? null,
    before: input.before ?? beforeStep(opportunity),
  };
  mustWrite(await salesDb.from("sales_activity").insert(line), "activity");

  const nextStep = input.nextStep.trim();
  const res = await salesDb
    .from("sales_opportunities")
    .update({
      last_activity_at: new Date().toISOString(),
      ...(followUpOn ? { next_follow_up_on: followUpOn } : {}),
      ...(nextStep ? { next_step: nextStep } : {}),
      ...(input.timing ? { timing_note: input.timing.note.trim() || null, timing_month: input.timing.month } : {}),
    })
    .eq("deal_id", dealId);
  mustWrite(res, "activity on the opportunity");
  return { ok: true, followUpOn };
}

/** Notes a change to the record itself (its source, who holds it). Not an activity: nobody was in touch, so its last one stays. */
export async function noteChange(dealId: string, stageId: string, body: string, actor: { personId: string | null }): Promise<void> {
  mustWrite(await salesDb.from("sales_activity").insert({ deal_id: dealId, stage_id: stageId, kind: "note", body, logged_by: actor.personId }), "a change to the record, in its activity");
}

type ActivityRow = { deal_id: string; kind: ActivityKind; body: string | null; follow_up_on: string | null; logged_by: string | null; occurred_at: string };
const ACTIVITY_COLUMNS = "deal_id, kind, body, follow_up_on, logged_by, occurred_at";

/** An opportunity's history, newest first, in words: "Call by Ann Example: Quote discussed. Next follow-up Fri 4 Dec". */
export async function activityOf(dealId: string): Promise<{ at: string; text: string }[]> {
  const rows = mustRows(
    await salesDb.from("sales_activity").select(ACTIVITY_COLUMNS).eq("deal_id", dealId).order("occurred_at", { ascending: false }).limit(200),
    "[sales] activity",
  ) as unknown as ActivityRow[];
  const people = await peopleOnRecord(rows.flatMap((r) => (r.logged_by ? [r.logged_by] : [])));
  return rows.map((r) => {
    const by = r.logged_by ? people.get(r.logged_by)?.name : null;
    const said = r.body ? `: ${r.body}` : "";
    const next = r.follow_up_on ? `${/[.!?]$/.test(said) ? "" : "."} Next follow-up ${shortDay(r.follow_up_on)}` : "";
    return { at: r.occurred_at, text: `${KIND_LABEL[r.kind]}${by ? ` by ${by}` : ""}${said}${next}` };
  });
}

/** The last line on each of these, for a list: "Call, Fri 20 Nov: Quote discussed." */
export async function lastActivityOf(dealIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await mustPagesIn<ActivityRow>(dealIds, "[sales] last activity", (slice, from, to) =>
    salesDb.from("sales_activity").select(ACTIVITY_COLUMNS).in("deal_id", slice).order("occurred_at", { ascending: false }).order("id").range(from, to),
  );
  const last = new Map<string, string>();
  for (const r of rows) {
    if (!last.has(r.deal_id)) last.set(r.deal_id, `${KIND_LABEL[r.kind]}, ${shortDay(businessDate(r.occurred_at))}${r.body ? `: ${r.body}` : ""}`);
  }
  return last;
}
