import { kindOf, lostReasonsFor, lostStage, referralSources, stageLabel, stageOf, type KindKey, type Need, type SalesProfile, type StageKey } from "../profile";
import { REFERRER_NEEDED, SOURCE_NEEDED } from "./source-change";

// Whether an opportunity may move to a stage. What a stage needs is the
// profile's data, never this file's: a requirement at a stage holds at that
// stage and every stage after it, so a jump ahead still needs the earlier
// stage's data, and the lost stage asks only for what is set at it. Blocks
// refuse the move; reminders let it go ahead and are said beside it.

/** What the rules know about an opportunity, gathered by the caller. */
export type OpportunityFacts = {
  stage: StageKey;
  kind: KindKey;
  source: string | null;
  referrer: string | null;
  nextFollowUpOn: string | null;
  /** The first of the month the customer chose, or null. */
  timingMonth: string | null;
  /** The people on the customer's side. */
  contacts: readonly { name: string; hasEmail: boolean }[];
  /** The company's own fields, by key; one that is not here is empty. */
  fields: Readonly<Record<string, string | number | boolean | null>>;
  /** The reason it is being marked lost with. */
  lostReason: string | null;
};

type Missing = { at: StageKey; need: Need | "stage"; text: string };
export type MoveCheck = { allowed: boolean; blocks: Missing[]; reminders: Missing[] };

const filled = (value: string | null) => (value ?? "").trim() !== "";

/** Whether a requirement set at `at` holds for a move of this kind to `to`. */
export function holdsAt(profile: SalesProfile, kind: KindKey, at: StageKey, to: StageKey): boolean {
  if (at === to) return true;
  const lost = lostStage(profile);
  if (at === lost || to === lost) return false;
  // What a stage that stands apart waits on is asked for there only.
  if (stageOf(profile, at).standsApart) return false;
  // A stage this kind never climbs asks nothing of it.
  const climbs = kindOf(profile, kind).climbs;
  return climbs.includes(at) && climbs.indexOf(at) <= climbs.indexOf(to);
}

/** Whether one of the company's own fields holds something: a "yes" is ticked, and 0 is an amount. */
function hasField(o: OpportunityFacts, key: string): boolean {
  const value = o.fields[key] ?? null;
  return typeof value === "string" ? filled(value) : typeof value === "boolean" ? value : value !== null;
}

/** What is missing for this need, in the words the person reads, or null when it is met. */
function missingText(profile: SalesProfile, need: Need, o: OpportunityFacts): string | null {
  switch (need) {
    case "source":
      return filled(o.source) ? null : SOURCE_NEEDED;
    case "referrer":
      return !referralSources(profile).includes((o.source ?? "").trim()) || filled(o.referrer) ? null : REFERRER_NEEDED;
    case "next_follow_up":
      return filled(o.nextFollowUpOn) ? null : "Set the next follow-up date.";
    case "timing_month":
      return filled(o.timingMonth) ? null : "Pick the month they want.";
    case "contact_emails": {
      if (o.contacts.length === 0) return "Add a contact with an email.";
      const without = o.contacts.filter((c) => !c.hasEmail).map((c) => c.name);
      return without.length === 0 ? null : `Add an email for ${without.join(" & ")}.`;
    }
    case "lost_reason":
      return o.lostReason !== null && lostReasonsFor(profile, o.kind).includes(o.lostReason) ? null : "Pick a reason from the list.";
    default: {
      const key = need.slice("field:".length);
      if (hasField(o, key)) return null;
      return profile.fields.find((f) => f.key === key)?.missing ?? `Add ${key}.`;
    }
  }
}

/** Whether this opportunity may move to `to`, and what is missing: blocks refuse it, reminders don't. */
export function canMove(opportunity: OpportunityFacts, to: StageKey, profile: SalesProfile): MoveCheck {
  const blocks: Missing[] = [];
  const reminders: Missing[] = [];
  // Asked first: no requirement would hold at a stage this kind never climbs, so nothing else would refuse it.
  if (to !== lostStage(profile) && !kindOf(profile, opportunity.kind).climbs.includes(to)) {
    const text = `${kindOf(profile, opportunity.kind).label} does not go to ${stageLabel(profile, to, opportunity.kind)}.`;
    return { allowed: false, blocks: [{ at: to, need: "stage", text }], reminders };
  }
  for (const requirement of profile.requirements) {
    if (!holdsAt(profile, opportunity.kind, requirement.at, to)) continue;
    const text = missingText(profile, requirement.need, opportunity);
    if (text === null) continue;
    (requirement.level === "block" ? blocks : reminders).push({ at: requirement.at, need: requirement.need, text });
  }
  return { allowed: blocks.length === 0, blocks, reminders };
}
