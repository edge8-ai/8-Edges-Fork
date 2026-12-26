import { parseProfile, type SalesProfile } from "../profile";

// An invented company that fits kitchens and sells care plans, for the tests.
// Two kinds that climb different stages, a stage that stands apart (waiting),
// one that comes with its own step (fitted), and a cadence: each rule has
// something here to read.
export const PROFILE_DOCUMENT = {
  pipeline: "kitchens",
  subject: { one: "kitchen", many: "kitchens" },
  stages: [
    { key: "new", name: "New", outcome: "open", stallsAfterDays: 2, mustWhenDue: true },
    { key: "survey", name: "Survey", outcome: "open", stallsAfterDays: 7, mustWhenDue: true },
    { key: "quoted", name: "Quoted", outcome: "open", stallsAfterDays: 10 },
    { key: "waiting", name: "Waiting for a date", outcome: "open", standsApart: true },
    { key: "contract", name: "Contract sent", outcome: "open", stallsAfterDays: 5, words: { care: "Plan sent" } },
    { key: "ordered", name: "Ordered", outcome: "won" },
    { key: "fitted", name: "Fitted", outcome: "won", movedByHand: false },
    { key: "lost", name: "Lost", outcome: "lost", words: { fit: "Not now" } },
  ],
  kinds: [
    { key: "fit", label: "Fitting", rep: { label: "Designer", noun: "designer" }, climbs: ["new", "survey", "quoted", "waiting", "contract", "ordered", "fitted"] },
    { key: "care", label: "Care plan", rep: { label: "Account manager", noun: "account manager" }, climbs: ["new", "survey", "quoted", "contract", "ordered"] },
  ],
  sources: [{ name: "Website" }, { name: "Phone" }, { name: "Showroom" }, { name: "Referral", needsReferrer: true, referrerHint: "Who sent them?" }],
  lostReasons: [
    { name: "No reply", crm: "ghosted" },
    { name: "Chose another company", crm: "competitor" },
    { name: "Only wanted a price", kinds: ["fit"], crm: "no_decision" },
    { name: "Kept their old plan", kinds: ["care"], crm: "competitor" },
  ],
  fields: [
    { key: "quote", label: "Quote", type: "money", missing: "Add the quote." },
    { key: "drawings", label: "Drawings", type: "link", missing: "Attach the drawings." },
    { key: "signed", label: "Signed", type: "yes", missing: "Everyone signs first, or upload the signed contract." },
  ],
  requirements: [
    { at: "survey", need: "source", level: "block" },
    { at: "survey", need: "referrer", level: "block" },
    { at: "survey", need: "next_follow_up", level: "reminder" },
    { at: "quoted", need: "field:quote", level: "block" },
    { at: "waiting", need: "timing_month", level: "block" },
    { at: "contract", need: "contact_emails", level: "block" },
    { at: "ordered", need: "field:signed", level: "block" },
    { at: "lost", need: "lost_reason", level: "block" },
  ],
  followUpWorkdays: { new: 1, reaching: { quoted: 3, contract: 2 } },
  nextSteps: { new: "Make the first call", reaching: { survey: "Book the survey", quoted: "Ask what they thought of the quote", contract: "Ask if they have signed" } },
  cadence: {
    steps: [
      { name: "First call", how: "Call", months: 1 },
      { name: "Ideas by email", how: "Email", months: 3 },
      { name: "Second call", how: "Call", months: 6 },
    ],
    repeatFrom: 2,
    repeatMonths: 6,
    words: [{ say: "Ask how the plans are going." }, { say: "Send this season's kitchens.", sayByCall: "Tell them about this season's kitchens." }, { say: "Ask if this year suits." }],
    wordsByReason: {
      "No reply": [{ say: "Ask if they saw the quote." }, { say: "Send this season's kitchens.", sayByCall: "Tell them about this season's kitchens." }, { say: "Ask if they still want to hear from us." }],
    },
    stopReasons: ["Asked us to stop", "Moved away"],
    noReplyMonths: 18,
  },
};

/** The document as the rules read it, with some of it changed. */
export function profileWith(changes: Record<string, unknown> = {}): SalesProfile {
  const result = parseProfile({ ...PROFILE_DOCUMENT, ...changes });
  if (!result.ok) throw new Error(result.problems.join("\n"));
  return result.profile;
}

export const PROFILE = profileWith();
