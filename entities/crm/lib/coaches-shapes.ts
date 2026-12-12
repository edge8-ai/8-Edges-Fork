// What a coach profile is, shared by the Coach Pipeline page, its actions and
// the Revenue cockpit. Pure, and safe in the browser.
//
// A business coach is a partner, not a buyer, so a coaching practice is never
// a deal. It is a company with one row in company_os.coach_profiles: what we
// know about the practice, and where it stands in the coach pipeline. The
// money a coach brings is on the sales deals that name the practice as their
// referrer, so a coach card carries no amount.
import { z } from "zod";

export const COACH_STAGES = ["lead", "qualify", "proposal", "agreement", "first_sale", "lost"] as const;
export type CoachStage = (typeof COACH_STAGES)[number];

export const COACH_STAGE_LABEL: Record<CoachStage, string> = {
  lead: "Lead list",
  qualify: "Qualify",
  proposal: "Proposal",
  agreement: "Agreement",
  first_sale: "First Sale",
  lost: "Lost",
};

/** What each lane means, shown under its name on the board. */
export const COACH_STAGE_HINT: Record<CoachStage, string> = {
  lead: "On the list, no conversation yet.",
  qualify: "A real conversation has happened.",
  proposal: "The partner offer is with them.",
  agreement: "How we work together is agreed.",
  first_sale: "A referred deal is won.",
  lost: "Not going ahead.",
};

/** The board's lanes: every stage after the lead list. */
export const COACH_BOARD_STAGES = COACH_STAGES.filter((s) => s !== "lead");

/**
 * The stage a practice is shown at. First Sale is earned, not typed: a practice
 * with a won referral is at First Sale whatever its row says, unless we have
 * marked it lost.
 */
export function effectiveCoachStage(stage: CoachStage, wonReferrals: number): CoachStage {
  if (stage === "lost") return "lost";
  return wonReferrals > 0 ? "first_sale" : stage;
}

export const COACH_SOURCES = ["coach_intro", "client_intro", "referral", "network", "event", "inbound", "research", "other"] as const;
export type CoachSource = (typeof COACH_SOURCES)[number];

export const COACH_SOURCE_LABEL: Record<CoachSource, string> = {
  coach_intro: "Coach introduction",
  client_intro: "Client introduction",
  referral: "Referral",
  network: "Coach network",
  event: "Event",
  inbound: "Inbound",
  research: "Research",
  other: "Other",
};

export const COACH_TERMS = ["commission", "reciprocal", "both"] as const;
export type CoachTerms = (typeof COACH_TERMS)[number];

export const COACH_TERMS_LABEL: Record<CoachTerms, string> = {
  commission: "A share of the work",
  reciprocal: "Referrals back, no commission",
  both: "A share and referrals back",
};

/** The 2027 coach channel goals the page and the cockpit count against. */
export const COACH_GOALS = { leads: 1000, conversations: 40, systemsBuilt: 10, referring: 5, clients: 15 } as const;

const optionalText = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .transform((v) => (v ? v : null));
const optionalDay = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date."), z.literal("")])
  .optional()
  .transform((v) => (v ? v : null));
// A count typed into a form: blank is "not known", anything else a whole number.
const optionalCount = (min: number, message: string) =>
  z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => (v === undefined || v === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= min), message);
const optionalChoice = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.enum(values), z.literal("")])
    .optional()
    .transform((v) => (v ? v : null));

const profileFields = {
  source: optionalChoice(COACH_SOURCES),
  framework: optionalText,
  network: optionalText,
  areaServed: optionalText,
  coachCount: optionalCount(1, "A practice has at least one coach."),
  activeClients: optionalCount(0, "Clients cannot be negative."),
  clientProfile: optionalText,
  engagementModel: optionalText,
  tools: optionalText,
  aiStance: optionalText,
  audience: optionalText,
  terms: optionalChoice(COACH_TERMS),
  systemBuilt: z.boolean().optional().default(false),
  aiOfficerCertified: z.boolean().optional().default(false),
  nextStep: optionalText,
  nextStepDate: optionalDay,
  notes: optionalText,
};

export const AddCoachInput = z
  .object({
    practiceName: z.string().trim().min(1, "Which practice?").max(200),
    website: z
      .string()
      .trim()
      .max(300)
      .optional()
      .transform((v) => (v ? v : null)),
    coachName: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((v) => (v ? v : null)),
    coachEmail: z
      .union([z.string().trim().toLowerCase().email("Enter a valid email."), z.literal("")])
      .optional()
      .transform((v) => (v ? v : null)),
    stage: z.enum(["lead", "qualify"]),
    source: profileFields.source,
    framework: profileFields.framework,
    network: profileFields.network,
    areaServed: profileFields.areaServed,
    coachCount: profileFields.coachCount,
  })
  .superRefine((v, ctx) => {
    if (v.coachEmail && !v.coachName) ctx.addIssue({ code: "custom", path: ["coachName"], message: "Name the coach that email belongs to." });
    if (v.coachName && !v.coachEmail) ctx.addIssue({ code: "custom", path: ["coachEmail"], message: "A contact needs an email. Leave the coach blank to add them later." });
  });
export type AddCoachFields = z.input<typeof AddCoachInput>;

export const UpdateCoachInput = z.object({ id: z.string().uuid(), ...profileFields });
export type UpdateCoachFields = z.input<typeof UpdateCoachInput>;

export const MoveCoachInput = z
  .object({
    id: z.string().uuid(),
    stage: z.enum(COACH_STAGES),
    lostReason: optionalText,
  })
  .superRefine((v, ctx) => {
    if (v.stage === "lost" && !v.lostReason) ctx.addIssue({ code: "custom", path: ["lostReason"], message: "Say why it was lost." });
  });
export type MoveCoachFields = z.input<typeof MoveCoachInput>;

/** The first message a failed parse carries, for the form to show. */
export function firstCoachIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form.";
}
