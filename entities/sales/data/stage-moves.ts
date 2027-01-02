import { moveDealOnPipeline } from "@/entities/crm";
import { peopleEmailsOnRecord } from "@/kernel/identity/team-people";
import { lostStage, stageLabel, type StageKey } from "../lib/profile";
import { byHandRefusal } from "../lib/rules/by-hand";
import { canMove, type OpportunityFacts } from "../lib/rules/can-move";
import { nextFollowUp } from "../lib/rules/next-follow-up";
import { salesDb } from "./db";
import { OPPORTUNITY_NOT_FOUND, readOpportunity, type FieldValues, type Opportunity, type OpportunityDetails } from "./opportunities";
import { stageByKey } from "./pipeline";
import { contactsOf } from "./subjects";

// Every stage move, whoever starts it: a person by hand, a step of keeping in
// touch, or a company's own code with facts of its own. The profile's rules are
// asked first; crm moves the deal, so its log, its lead and a win follow; then
// what the stage sets is written beside it.

export type Mover = { email: string; personId: string | null };

/** Facts the move brings with it, not saved yet: a quote typed in the same step. */
export type FactsAdded = { fields?: FieldValues; timingMonth?: string };
/** What the move writes on the opportunity once it is there. */
export type After = Partial<Pick<OpportunityDetails, "next_step" | "next_follow_up_on" | "timing_month" | "timing_note" | "fields" | "nurture_step" | "nurture_stopped_at" | "nurture_stop_reason">>;

type MoveQuestion = { opportunity: Opportunity; to: StageKey; adds?: FactsAdded; lostReason?: string | null };
export type MakeMove = MoveQuestion & { mover: Mover; after?: After; note?: string | null };

export type StageMoveResult =
  /** `reminders`: what was missing but let through, and anything that could not be saved after the move. */
  | { kind: "moved"; reminders: string[] }
  | { kind: "blocked"; blocks: string[] }
  | { kind: "already_there" }
  | { kind: "not_moved"; error: string };
export type MoveResult = { ok: true; reminders: string[] } | { ok: false; error: string };

/** What moving it there would be refused for, and reminded of, before anything is sent. */
export async function whatBlocksMove({ opportunity, to, adds = {}, lostReason = null }: MoveQuestion): Promise<{ blocks: string[]; reminders: string[] }> {
  const { details: d, pipeline, subjectId } = opportunity;
  const contacts = (await contactsOf([subjectId])).get(subjectId) ?? [];
  const emails = await peopleEmailsOnRecord(contacts.flatMap((c) => (c.person_id ? [c.person_id] : [])));
  const facts: OpportunityFacts = {
    stage: opportunity.stage.key,
    kind: opportunity.kind,
    source: d.source,
    referrer: d.referrer_name,
    nextFollowUpOn: d.next_follow_up_on,
    timingMonth: adds.timingMonth ?? d.timing_month,
    contacts: contacts.map((c) => ({ name: c.name, hasEmail: c.person_id !== null && Boolean(emails.get(c.person_id)) })),
    fields: { ...d.fields, ...adds.fields },
    lostReason,
  };
  const check = canMove(facts, to, pipeline.profile);
  return { blocks: check.blocks.map((b) => b.text), reminders: check.reminders.map((r) => r.text) };
}

/** What reaching a stage sets on its own: the profile's next step and follow-up for it. A lost one keeps no follow-up: its next contact is the cadence's. */
export function arrivalAt({ pipeline: { profile } }: Pick<Opportunity, "pipeline">, to: StageKey, today: string, holidays: ReadonlySet<string>): After {
  if (to === lostStage(profile)) return { next_step: null, next_follow_up_on: null };
  const step = profile.nextSteps.reaching[to];
  const followUp = nextFollowUp({ reaching: to }, profile, today, holidays);
  return { ...(step ? { next_step: step } : {}), ...(followUp ? { next_follow_up_on: followUp } : {}) };
}

export async function makeMove(move: MakeMove): Promise<StageMoveResult> {
  const { opportunity, to, mover } = move;
  const { dealId, pipeline, stage, kind } = opportunity;
  const { profile } = pipeline;
  if (stage.key === to) return { kind: "already_there" };
  const lostReason = to === lostStage(profile) ? (move.lostReason ?? null) : null;
  const { blocks, reminders } = await whatBlocksMove({ ...move, lostReason });
  if (blocks.length > 0) return { kind: "blocked", blocks };

  const moved = await moveDealOnPipeline(pipeline.id, {
    dealId,
    toStageId: stageByKey(pipeline, to).id,
    // Refused if someone moved it after its facts were read, since the rules were asked of the stage it was at.
    fromStageId: stage.id,
    mover,
    ...(lostReason ? { lostReason: profile.lostReasons.find((r) => r.name === lostReason)?.crm ?? "other" } : {}),
    note: move.note ?? (lostReason ? `Marked lost: ${lostReason}` : null),
  });
  if (!moved.ok && moved.alreadyThere) return { kind: "already_there" };
  if (!moved.ok && !moved.moved) return { kind: "not_moved", error: moved.error };

  const after: string[] = moved.ok ? [] : [moved.error];
  const res = await salesDb
    .from("sales_opportunities")
    .update({ stage_entered_at: new Date().toISOString(), lost_reason: lostReason, ...move.after })
    .eq("deal_id", dealId)
    .select("deal_id");
  if (res.error || (res.data ?? []).length === 0) {
    // The deal has moved, so this is said beside the move rather than as a refusal of it.
    console.error("[sales] moved, but the opportunity was not written", res.error?.message ?? "no row");
    after.push(`Moved to ${stageLabel(profile, to, kind)}, but its stage date and next step could not be saved.`);
  }
  return { kind: "moved", reminders: [...reminders, ...after] };
}

/** Why it did not move, in the words the person reads. */
export function whyNotMoved(result: Exclude<StageMoveResult, { kind: "moved" }>, opportunity: Opportunity, to: StageKey): string {
  switch (result.kind) {
    case "blocked":
      return result.blocks.join(" ");
    case "already_there":
      return `It is already at ${stageLabel(opportunity.pipeline.profile, to, opportunity.kind)}.`;
    case "not_moved":
      return result.error;
  }
}

/** A move a person makes by hand, on the opportunity's page or by dragging its card. */
export async function moveOpportunity(input: { dealId: string; to: StageKey; lostReason: string | null; mover: Mover }, today: string, holidays: ReadonlySet<string>): Promise<MoveResult> {
  const opportunity = await readOpportunity(input.dealId);
  if (!opportunity) return { ok: false, error: OPPORTUNITY_NOT_FOUND };
  const { to } = input;
  const { profile, stages } = opportunity.pipeline;
  if (!stages.some((s) => s.key === to)) return { ok: false, error: "Pick a stage." };
  if (opportunity.stage.key !== to) {
    const refused = byHandRefusal(profile, opportunity.kind, opportunity.stage.key, to);
    if (refused) return { ok: false, error: refused };
  }
  const result = await makeMove({ opportunity, to, lostReason: input.lostReason, mover: input.mover, after: arrivalAt(opportunity, to, today, holidays) });
  return result.kind === "moved" ? { ok: true, reminders: result.reminders } : { ok: false, error: whyNotMoved(result, opportunity, to) };
}
