import type { PipelineDeal } from "@/entities/crm";
import { PROFILE } from "../../lib/__fixtures__/profile";
import type { SalesProfile } from "../../lib/profile";
import type { Opportunity, OpportunityDetails } from "../opportunities";
import type { SalesPipeline } from "../pipeline";
import type { SubjectContact } from "../subjects";

// The invented kitchens company's records, for the tests of what reads and
// writes them. Each maker takes what a test leans on and fills in the rest: a
// question from the site about one kitchen, two days into its stage, with a follow-up.

export const pipelineOf = (profile: SalesProfile): SalesPipeline => ({
  id: "pipe",
  profileId: "profile-1",
  profile,
  stages: profile.stages.map(({ key, name }) => ({ id: `st-${key}`, key, name })),
});
export const PIPELINE = pipelineOf(PROFILE);

export const detailsRow = (over: Partial<OpportunityDetails> = {}): OpportunityDetails => ({
  deal_id: "deal-1",
  profile_id: "profile-1",
  kind: "fit",
  subject_id: "sub-1",
  source: "Website",
  referrer_name: null,
  referrer_person_id: null,
  asked_for_person_id: null,
  note: null,
  next_step: null,
  next_follow_up_on: "2026-11-30",
  timing_note: null,
  timing_month: null,
  last_activity_at: null,
  stage_entered_at: "2026-11-25T02:00:00.000Z",
  lost_reason: null,
  fields: {},
  nurture_step: 0,
  nurture_stopped_at: null,
  nurture_stop_reason: null,
  updated_at: "2026-11-25T02:00:00.000Z",
  ...over,
});

export const dealRow = (over: Partial<PipelineDeal> = {}): PipelineDeal => ({
  id: "deal-1",
  title: "Kitchen, 14 Example Street",
  stage_id: "st-new",
  status: "open",
  owner_id: "p-ann",
  person_id: "p-customer",
  company_id: null,
  created_at: "2026-11-25T02:00:00.000Z",
  closed_at: null,
  ...over,
});

type Over = Partial<Pick<Opportunity, "dealId" | "kind" | "subjectId" | "ownerId" | "status" | "createdAt" | "closedAt" | "pipeline">> & {
  stage?: string;
  details?: Partial<OpportunityDetails>;
};

/** An opportunity as it is read, at a stage given by its key. */
export function opportunity({ stage = "new", details = {}, ...over }: Over = {}): Opportunity {
  const pipeline = over.pipeline ?? PIPELINE;
  const base = {
    dealId: "deal-1",
    title: "Kitchen, 14 Example Street",
    pipeline,
    stage: pipeline.stages.find((s) => s.key === stage)!,
    kind: "fit",
    subjectId: "sub-1",
    ownerId: "p-ann",
    status: "open" as const,
    createdAt: "2026-11-25T02:00:00.000Z",
    closedAt: null,
    ...over,
  };
  return { ...base, details: detailsRow({ deal_id: base.dealId, kind: base.kind, subject_id: base.subjectId, ...details }) };
}

/** A contact on the kitchen with a person on file, unless told otherwise. */
export const contactRow = (over: Partial<SubjectContact> = {}): SubjectContact => ({
  id: "link-1",
  subject_id: "sub-1",
  person_id: "p-customer",
  company_id: null,
  name: "Dee Example",
  contact: null,
  role: "",
  position: 0,
  ...over,
});
