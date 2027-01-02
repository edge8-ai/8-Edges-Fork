// A company's way of selling, as data. The core ships no sales process: which
// stages there are, what each one needs, where work comes from and why it is
// lost are one document a company writes (sales_profiles), and every rule beside
// this file reads it. Nothing here names a company, a trade or a stage.
//
// parseProfile checks what a schema cannot: that every stage, kind and field one
// part of the document names is there in another. A rule may then look one up
// without asking whether it exists.
import { z } from "zod";

const Key = z.string().regex(/^[a-z][a-z0-9_]*$/, "a key is lower case letters, digits and underscores, starting with a letter");
const Words = z.string().trim().min(1);
const Days = z.number().int().min(0).max(366);

const Stage = z.object({
  key: Key,
  /** The stage's name on crm's pipeline, which it is matched by. */
  name: Words,
  /** Open while it is being worked on; a won or lost one is closed. */
  outcome: z.enum(["open", "won", "lost"]),
  /** What a kind calls this stage, where that is not its name. */
  words: z.record(Words).default({}),
  /** Days with nothing logged here before an opportunity has stalled. Left out: it never does. */
  stallsAfterDays: Days.optional(),
  /** What this stage asks for is asked for here only, not at the stages after it. */
  standsApart: z.boolean().default(false),
  /** Its step is a must do as soon as it is due, not once it is late. */
  mustWhenDue: z.boolean().default(false),
  /** A person may move an opportunity here, or on from here, themselves. False: only the company's own code does (makeMove). */
  movedByHand: z.boolean().default(true),
  /** The date field this stage waits on, which nobody here can move, such as a delivery the supplier set. */
  dueField: Key.optional(),
});

const Kind = z.object({
  key: Key,
  label: Words,
  /** What the person who holds one is called: a label, and the same inside a sentence. */
  rep: z.object({ label: Words, noun: Words }),
  /** The stages one of these climbs, in order; the lost stage stands beside them. */
  climbs: z.array(Key).min(1),
});

const Source = z.object({
  name: Words,
  /** It needs to say who referred them. */
  needsReferrer: z.boolean().default(false),
  /** The hint in the "Referred by" field. */
  referrerHint: Words.optional(),
});

/** crm's own lost reasons (its deals.lost_reason), which each of the company's is filed under. */
export const CRM_LOST_REASONS = ["price", "competitor", "no_decision", "bad_fit", "bad_timing", "ghosted", "other"] as const;

const LostReason = z.object({
  name: Words,
  /** The kinds that offer it. Left out: every kind. */
  kinds: z.array(Key).optional(),
  crm: z.enum(CRM_LOST_REASONS).default("other"),
});

/** A fact the company keeps on an opportunity, which a stage can ask for. */
const Field = z.object({
  key: Key,
  label: Words,
  type: z.enum(["text", "money", "date", "month", "link", "yes"]),
  /** What a person is told when a stage needs it and it is empty: "Add the price range." */
  missing: Words,
});

const NEEDS = ["source", "referrer", "next_follow_up", "timing_month", "contact_emails", "lost_reason"] as const;
/** A fact a stage can ask for: one every opportunity has, or `field:` and the key of one of the company's own. */
export type Need = (typeof NEEDS)[number] | `field:${string}`;
const NeedText = z.custom<Need>((v) => typeof v === "string" && ((NEEDS as readonly string[]).includes(v) || /^field:[a-z][a-z0-9_]*$/.test(v)), `a need is one of ${NEEDS.join(", ")}, or field: and a field's key`);

const Requirement = z.object({
  at: Key,
  need: NeedText,
  /** A block refuses the move; a reminder lets it go ahead and is said beside it. */
  level: z.enum(["block", "reminder"]),
});

const StepWords = z.object({
  say: Words,
  /** What an email step says when it has to be a call instead. */
  sayByCall: Words.optional(),
});

const Cadence = z.object({
  /** The contacts in order. `months` counts from the one before it; the first, from the day they were lost. */
  steps: z.array(z.object({ name: Words, how: z.enum(["Call", "Email"]), months: z.number().int().min(1).max(24) })).min(1),
  /** After the last step it goes back to this one (1 is the first), so many months on. */
  repeatFrom: z.number().int().min(1),
  repeatMonths: z.number().int().min(1).max(24),
  /** What each step says, in the steps' order. */
  words: z.array(StepWords),
  /** The same, by the reason they were lost, where it should say something else. */
  wordsByReason: z.record(z.array(StepWords)).default({}),
  /** Why a person stops it by hand. */
  stopReasons: z.array(Words).min(1),
  /** Months with no reply after which it stops by itself. */
  noReplyMonths: z.number().int().min(1).max(120),
});

const Profile = z.object({
  /** The slug of the crm pipeline these opportunities are deals on. */
  pipeline: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  /** What an opportunity is about, inside a sentence: one and many. */
  subject: z.object({ one: Words, many: Words }),
  stages: z.array(Stage).min(3),
  kinds: z.array(Kind).min(1),
  sources: z.array(Source).min(1),
  lostReasons: z.array(LostReason).min(1),
  fields: z.array(Field).default([]),
  requirements: z.array(Requirement).default([]),
  /** Working days to the follow-up a new opportunity gets, and the one reaching a stage sets. */
  followUpWorkdays: z.object({ new: Days, reaching: z.record(Days).default({}) }),
  /** What to do first with a new opportunity, and the next step reaching a stage writes. */
  nextSteps: z.object({ new: Words, reaching: z.record(Words).default({}) }),
  /** Stages whose arrivals are counted every month beside the wins, for each kind, and can have a target. */
  countedStages: z.array(Key).default([]),
  /** How lost ones are kept in touch with. Left out: they are not. */
  cadence: Cadence.optional(),
});

export type SalesProfile = z.infer<typeof Profile>;
export type ProfileStage = SalesProfile["stages"][number];
export type ProfileKind = SalesProfile["kinds"][number];
/** A stage's key, and a kind's: names a company's profile chose, so a word and not a list of words. */
export type StageKey = string;
export type KindKey = string;

const twice = (names: readonly string[]) => [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];

/** What one part of the document says that another part does not bear out, a sentence each. */
function crossProblems(p: SalesProfile): string[] {
  const problems: string[] = [];
  const stages = new Map(p.stages.map((s) => [s.key, s]));
  const kinds = new Set(p.kinds.map((k) => k.key));
  const fields = new Map(p.fields.map((f) => [f.key, f]));
  for (const [what, names] of [
    ["stage", p.stages.map((s) => s.key)],
    ["stage name", p.stages.map((s) => s.name)],
    ["kind", p.kinds.map((k) => k.key)],
    ["source", p.sources.map((s) => s.name)],
    ["lost reason", p.lostReasons.map((r) => r.name)],
    ["field", p.fields.map((f) => f.key)],
  ] as const) {
    for (const name of twice(names)) problems.push(`The ${what} "${name}" is there twice.`);
  }

  if (p.stages[0].outcome !== "open") problems.push("The first stage must be an open one: it is where a new opportunity starts.");
  if (!p.stages.some((s) => s.outcome === "won")) problems.push("No stage is won.");
  const lost = p.stages.filter((s) => s.outcome === "lost").length;
  if (lost !== 1) problems.push(`There must be one lost stage, and there are ${lost}.`);

  const stageIs = (key: string, where: string) => {
    if (!stages.has(key)) problems.push(`${where} names the stage "${key}", which is not in the stages.`);
    return stages.has(key);
  };
  const kindIs = (key: string, where: string) => {
    if (!kinds.has(key)) problems.push(`${where} names the kind "${key}", which is not in the kinds.`);
  };
  for (const s of p.stages) for (const kind of Object.keys(s.words)) kindIs(kind, `The words of the stage "${s.key}"`);
  for (const k of p.kinds) {
    const where = `The kind "${k.key}"`;
    const known = k.climbs.filter((key) => stageIs(key, where));
    if (known.some((key) => stages.get(key)!.outcome === "lost")) problems.push(`${where} climbs the lost stage, which stands beside the climb.`);
    if (k.climbs[0] !== p.stages[0].key) problems.push(`${where} must start at the first stage, "${p.stages[0].key}".`);
    if (!known.some((key) => stages.get(key)!.outcome === "won")) problems.push(`${where} never reaches a won stage.`);
    const order = known.map((key) => p.stages.findIndex((s) => s.key === key));
    if (order.some((at, i) => i > 0 && at <= order[i - 1])) problems.push(`${where} climbs its stages in another order than the stages are in.`);
  }
  for (const r of p.lostReasons) for (const kind of r.kinds ?? []) kindIs(kind, `The lost reason "${r.name}"`);
  for (const k of p.kinds) if (!p.lostReasons.some((r) => !r.kinds || r.kinds.includes(k.key))) problems.push(`The kind "${k.key}" has no lost reason to offer.`);
  for (const r of p.requirements) {
    stageIs(r.at, "A requirement");
    if (r.need.startsWith("field:") && !fields.has(r.need.slice(6))) problems.push(`A requirement asks for the field "${r.need.slice(6)}", which is not in the fields.`);
  }
  for (const key of Object.keys(p.followUpWorkdays.reaching)) stageIs(key, "The follow-ups");
  for (const key of Object.keys(p.nextSteps.reaching)) stageIs(key, "The next steps");
  for (const s of p.stages) if (s.dueField && fields.get(s.dueField)?.type !== "date") problems.push(`The stage "${s.key}" waits on "${s.dueField}", which is not a date field.`);
  for (const key of p.countedStages) {
    if (stageIs(key, "The counted stages") && (stages.get(key)!.outcome === "lost" || key === p.stages[0].key)) problems.push(`The counted stages name "${key}", which is not a stage anyone reaches by working it.`);
  }
  for (const key of twice(p.countedStages)) problems.push(`The counted stage "${key}" is there twice.`);

  const c = p.cadence;
  if (c) {
    if (c.repeatFrom > c.steps.length) problems.push(`The cadence repeats from step ${c.repeatFrom}, and it has ${c.steps.length}.`);
    if (c.words.length !== c.steps.length) problems.push(`The cadence has ${c.steps.length} steps and words for ${c.words.length}.`);
    for (const [reason, words] of Object.entries(c.wordsByReason)) {
      if (!p.lostReasons.some((r) => r.name === reason)) problems.push(`The cadence has words for the reason "${reason}", which is not in the lost reasons.`);
      if (words.length !== c.steps.length) problems.push(`The cadence's words for "${reason}" are ${words.length}, and it has ${c.steps.length} steps.`);
    }
  }
  return problems;
}

export type ProfileResult = { ok: true; profile: SalesProfile } | { ok: false; problems: string[] };

/** The document as a profile, or everything that is wrong with it. */
export function parseProfile(value: unknown): ProfileResult {
  const parsed = Profile.safeParse(value);
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.map((i) => `${i.path.join(".") || "The profile"}: ${i.message}`) };
  const problems = crossProblems(parsed.data);
  return problems.length > 0 ? { ok: false, problems } : { ok: true, profile: parsed.data };
}

// ---- What the rules ask of it ----

/** A stage by its key. Throws on one the profile does not have: the caller read it from the profile. */
export function stageOf(profile: SalesProfile, key: StageKey): ProfileStage {
  const stage = profile.stages.find((s) => s.key === key);
  if (!stage) throw new Error(`[sales] the profile has no stage "${key}"`);
  return stage;
}

/** A kind by its key; throws as stageOf does. */
export function kindOf(profile: SalesProfile, key: KindKey): ProfileKind {
  const kind = profile.kinds.find((k) => k.key === key);
  if (!kind) throw new Error(`[sales] the profile has no kind "${key}"`);
  return kind;
}

export const firstStage = (profile: SalesProfile): StageKey => profile.stages[0].key;
export const lostStage = (profile: SalesProfile): StageKey => profile.stages.find((s) => s.outcome === "lost")!.key;
/** Neither won nor lost, so its follow-ups and stage moves still run. */
export const isOpenStage = (profile: SalesProfile, key: StageKey): boolean => stageOf(profile, key).outcome === "open";
export const isWonStage = (profile: SalesProfile, key: StageKey): boolean => stageOf(profile, key).outcome === "won";

/** How this kind reads the stage. */
export const stageLabel = (profile: SalesProfile, stage: StageKey, kind: KindKey): string => {
  const s = stageOf(profile, stage);
  return s.words[kind] ?? s.name;
};

/** A board column's name: how the one kind shown reads the stage, or, with every kind shown (null), the stage's own name. */
export const columnLabel = (profile: SalesProfile, stage: StageKey, shown: KindKey | null): string => (shown === null ? stageOf(profile, stage).name : stageLabel(profile, stage, shown));

/** The reasons a kind can be lost for. */
export const lostReasonsFor = (profile: SalesProfile, kind: KindKey): string[] => profile.lostReasons.filter((r) => !r.kinds || r.kinds.includes(kind)).map((r) => r.name);

/** The sources that need a referrer. */
export const referralSources = (profile: SalesProfile): string[] => profile.sources.filter((s) => s.needsReferrer).map((s) => s.name);
