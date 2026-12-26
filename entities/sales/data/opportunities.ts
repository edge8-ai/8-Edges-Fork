import { dealOnPipeline, dealsOnPipeline, dealsOnPipelineByIds, type PipelineDeal } from "@/entities/crm";
import { businessDate } from "@/kernel/config/dates";
import { mustPagesIn } from "@/kernel/data/read";
import { peopleMarketingConsent, peopleOnRecord } from "@/kernel/identity/team-people";
import { stageLabel, stageOf, type KindKey, type StageKey } from "../lib/profile";
import type { OpportunityFacts } from "../lib/rules/can-move";
import type { NextStep } from "../lib/rules/next-step";
import { everyonesConsent } from "../lib/rules/nurture-list";
import { nextStepOf } from "../lib/rules/row-next";
import type { SalesStage } from "../lib/stage-match";
import { salesDb } from "./db";
import { loadPipeline, stageById, type SalesPipeline } from "./pipeline";
import { contactsOf, subjectsById, type SubjectContact } from "./subjects";

export type FieldValues = OpportunityFacts["fields"];

/** What sales keeps of an opportunity, beside its deal in crm. */
export type OpportunityDetails = {
  deal_id: string;
  profile_id: string;
  kind: KindKey;
  subject_id: string;
  source: string | null;
  referrer_name: string | null;
  referrer_person_id: string | null;
  asked_for_person_id: string | null;
  note: string | null;
  next_step: string | null;
  next_follow_up_on: string | null;
  timing_note: string | null;
  timing_month: string | null;
  last_activity_at: string | null;
  stage_entered_at: string;
  lost_reason: string | null;
  fields: FieldValues;
  nurture_step: number;
  nurture_stopped_at: string | null;
  nurture_stop_reason: string | null;
  updated_at: string;
};

const DETAIL_COLUMNS =
  "deal_id, profile_id, kind, subject_id, source, referrer_name, referrer_person_id, asked_for_person_id, note, next_step, next_follow_up_on, timing_note, timing_month, last_activity_at, stage_entered_at, lost_reason, fields, nurture_step, nurture_stopped_at, nurture_stop_reason, updated_at";

/** An opportunity: a live deal on the profile's pipeline, at a stage and of a kind the profile has, and what sales keeps of it. */
export type Opportunity = {
  dealId: string;
  title: string;
  pipeline: SalesPipeline;
  stage: SalesStage;
  kind: KindKey;
  subjectId: string;
  ownerId: string | null;
  /** The deal's: won and lost ones are closed. */
  status: PipelineDeal["status"];
  createdAt: string;
  closedAt: string | null;
  details: OpportunityDetails;
};

export const OPPORTUNITY_NOT_FOUND = "That opportunity was not found.";

export async function detailsOf(dealIds: readonly string[]): Promise<Map<string, OpportunityDetails>> {
  const rows = await mustPagesIn<OpportunityDetails>([...new Set(dealIds)], "[sales] opportunity details", (slice, from, to) =>
    salesDb.from("sales_opportunities").select(DETAIL_COLUMNS).in("deal_id", slice).order("deal_id").range(from, to),
  );
  return new Map(rows.map((r) => [r.deal_id, r]));
}

/** A deal and its details as an opportunity; null when it is not one of this pipeline's. */
export function opportunityOf(pipeline: SalesPipeline, deal: PipelineDeal | null | undefined, details: OpportunityDetails | null | undefined): Opportunity | null {
  if (!deal || !details || details.profile_id !== pipeline.profileId) return null;
  const stage = stageById(pipeline, deal.stage_id);
  if (!stage || !pipeline.profile.kinds.some((k) => k.key === details.kind)) return null;
  const { kind, subject_id: subjectId } = details;
  return { dealId: deal.id, title: deal.title, pipeline, stage, kind, subjectId, ownerId: deal.owner_id, status: deal.status, createdAt: deal.created_at, closedAt: deal.closed_at, details };
}

/** One opportunity, by its deal, whichever profile it belongs to; null when it is not one. */
export async function readOpportunity(dealId: string): Promise<Opportunity | null> {
  const details = (await detailsOf([dealId])).get(dealId);
  if (!details) return null;
  const pipeline = await loadPipeline(details.profile_id);
  return opportunityOf(pipeline, await dealOnPipeline(pipeline.id, dealId), details);
}

async function joined(pipeline: SalesPipeline, deals: readonly PipelineDeal[]): Promise<Opportunity[]> {
  const details = await detailsOf(deals.map((d) => d.id));
  return deals.flatMap((deal) => opportunityOf(pipeline, deal, details.get(deal.id)) ?? []);
}

/** Every opportunity on a pipeline, open and closed, newest first. */
export const opportunitiesOn = async (pipeline: SalesPipeline): Promise<Opportunity[]> => joined(pipeline, await dealsOnPipeline(pipeline.id));

/** Every opportunity there has been about these subjects, newest first. */
export async function opportunitiesAbout(pipeline: SalesPipeline, subjectIds: readonly string[]): Promise<Opportunity[]> {
  const rows = await mustPagesIn<{ deal_id: string }>([...new Set(subjectIds)], "[sales] opportunities about a subject", (slice, from, to) =>
    salesDb.from("sales_opportunities").select("deal_id").eq("profile_id", pipeline.profileId).in("subject_id", slice).order("deal_id").range(from, to),
  );
  return joined(pipeline, await dealsOnPipelineByIds(pipeline.id, rows.map((r) => r.deal_id)));
}

/** An opportunity as a list, a card and its own page show it. */
export type OpportunityRow = {
  id: string;
  kind: KindKey;
  stage: StageKey;
  /** The stage in its kind's words. */
  stageName: string;
  subject: string;
  subjectDetail: string;
  contacts: { name: string; role: string; personId: string | null }[];
  source: string | null;
  referrer: string | null;
  note: string | null;
  /** The one next step, the same on every screen. */
  step: NextStep;
  nextFollowUpOn: string | null;
  timingNote: string | null;
  timingMonth: string | null;
  lostReason: string | null;
  fields: FieldValues;
  /** Contacts made since it was lost, which its place in the cadence is counted from. */
  nurtureStep: number;
  /** Whether everyone on it agreed to marketing email. Read for lost ones only, which alone are sent any. */
  mayEmail: boolean;
  lastActivityAt: string | null;
  stageEnteredAt: string;
  ownerId: string | null;
  ownerName: string | null;
  createdAt: string;
};

/** The day each of these was last reached, from the calls and texts logged. */
async function lastReplies(dealIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await mustPagesIn<{ deal_id: string; occurred_at: string }>(dealIds, "[sales] when they were last reached", (slice, from, to) =>
    salesDb.from("sales_activity").select("deal_id, occurred_at").in("deal_id", slice).eq("outcome", "reached").order("occurred_at").order("id").range(from, to),
  );
  return new Map(rows.map((r) => [r.deal_id, businessDate(r.occurred_at)]));
}

/** An opportunity's consent to marketing email, from the people on its subject. */
export async function consentOn(contacts: readonly Pick<SubjectContact, "person_id">[]): Promise<string | null> {
  const ids = contacts.flatMap((c) => (c.person_id ? [c.person_id] : []));
  const consent = await peopleMarketingConsent(ids);
  // Someone whose consent could not be found has not agreed.
  return everyonesConsent(ids.map((id) => consent.get(id) ?? "unknown"));
}

/** The opportunities as rows, in the order given, each with its one next step worked out. */
export async function opportunityRows(opportunities: readonly Opportunity[], today: string, holidays: ReadonlySet<string>): Promise<OpportunityRow[]> {
  if (opportunities.length === 0) return [];
  const { profile } = opportunities[0].pipeline;
  const lost = opportunities.filter((o) => stageOf(profile, o.stage.key).outcome === "lost");
  const subjectIds = opportunities.map((o) => o.subjectId);
  const [subjects, contacts, owners, replies] = await Promise.all([
    subjectsById(subjectIds),
    contactsOf(subjectIds),
    peopleOnRecord(opportunities.flatMap((o) => (o.ownerId ? [o.ownerId] : []))),
    lastReplies(lost.map((o) => o.dealId)),
  ]);
  const consent = await peopleMarketingConsent(lost.flatMap((o) => (contacts.get(o.subjectId) ?? []).flatMap((c) => (c.person_id ? [c.person_id] : []))));
  const isLost = new Set(lost.map((o) => o.dealId));

  return opportunities.flatMap((o): OpportunityRow[] => {
    const subject = subjects.get(o.subjectId);
    if (!subject) return [];
    const d = o.details;
    const on = contacts.get(o.subjectId) ?? [];
    const agreed = isLost.has(o.dealId) ? everyonesConsent(on.flatMap((c) => (c.person_id ? [consent.get(c.person_id) ?? "unknown"] : []))) : null;
    const step = nextStepOf(
      {
        kind: o.kind,
        stage: o.stage.key,
        stageEnteredAt: d.stage_entered_at,
        nextStep: d.next_step,
        nextFollowUpOn: d.next_follow_up_on,
        timingMonth: d.timing_month,
        lastActivityOn: d.last_activity_at ? businessDate(d.last_activity_at) : null,
        fields: d.fields,
        lostReason: d.lost_reason,
        nurture: { step: d.nurture_step, lastReplyOn: replies.get(o.dealId) ?? null, marketingConsent: agreed, stoppedAt: d.nurture_stopped_at, stopReason: d.nurture_stop_reason },
      },
      profile,
      today,
      holidays,
    );
    return [
      {
        id: o.dealId,
        kind: o.kind,
        stage: o.stage.key,
        stageName: stageLabel(profile, o.stage.key, o.kind),
        subject: subject.name,
        subjectDetail: subject.detail,
        contacts: on.map((c) => ({ name: c.name, role: c.role, personId: c.person_id })),
        source: d.source,
        referrer: d.referrer_name,
        note: d.note,
        step,
        nextFollowUpOn: d.next_follow_up_on,
        timingNote: d.timing_note,
        timingMonth: d.timing_month,
        lostReason: d.lost_reason,
        fields: d.fields,
        nurtureStep: d.nurture_step,
        mayEmail: agreed === "subscribed",
        lastActivityAt: d.last_activity_at,
        stageEnteredAt: d.stage_entered_at,
        ownerId: o.ownerId,
        ownerName: o.ownerId ? (owners.get(o.ownerId)?.name ?? null) : null,
        createdAt: o.createdAt,
      },
    ];
  });
}
