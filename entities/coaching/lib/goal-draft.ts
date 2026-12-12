// The FAST goal the summariser drafts from a 1-1's Minutes and the client's
// status reports (T2.134), stored on coaching_one_on_ones.goal_draft for the
// coach to accept, edit or dismiss. It is never written to goals by itself: a
// goals row is the person's own record, and only the coach's decision puts a
// drafted goal there.
//
// Two rules shape everything below:
// - When the Minutes and the status reports do not clearly support one goal,
//   there is no draft. The model says so with outcome "no_clear_goal", and a
//   draft that arrives without evidence, without a title, or naming a goal to
//   update that is not one of the person's current goals is treated the same:
//   null, never a placeholder or a guess. The person is asked to write their own.
// - The draft carries quotes from the client's status reports, so it is
//   coach-tier only (member-tier-selects.test.ts keeps it out of member reads).
import { z } from "zod/v4";

export const MAX_GOAL_EVIDENCE = 4;
const MAX_TITLE_CHARS = 200;
const MAX_DESCRIPTION_CHARS = 1200;
const MAX_QUOTE_CHARS = 300;
const MAX_UNIT_CHARS = 40;

const EVIDENCE_SOURCES = ["minutes", "status_report"] as const;

export const goalDraftOutput = z.object({
  outcome: z.enum(["draft", "no_clear_goal"]).describe("'draft' only when the transcript and the client status reports clearly point to ONE goal for this person, grounded in client feedback or results on the work they drive. 'no_clear_goal' whenever that is not clear: several candidates, no client signal, or nothing goal-shaped said. 'no_clear_goal' is the expected answer in many 1-1s; never force a goal."),
  kind: z.enum(["new", "update"]).nullable().describe("'update' when the draft changes one of the person's current FAST goals, 'new' otherwise. Null when outcome is 'no_clear_goal'."),
  update_of: z.string().nullable().describe("For 'update': the current goal's title exactly as it appears under FAST goals. Null otherwise."),
  title: z.string().nullable().describe("The goal, one line, in English: specific, measurable where the evidence allows. Null when outcome is 'no_clear_goal'."),
  description_markdown: z.string().nullable().describe("Two or three sentences in English: why this goal, from the client's feedback or results, and what done looks like. Null when outcome is 'no_clear_goal'."),
  metric_unit: z.string().nullable().describe("The unit the goal is measured in (e.g. 'releases', '%'), only if the evidence names one. Null otherwise."),
  start_value: z.number().nullable().describe("Where the measure stands now, only if the evidence states it. Null otherwise."),
  target_value: z.number().nullable().describe("Where the measure should reach, only if the evidence states or clearly implies it. Null otherwise."),
  due_date: z.string().nullable().describe("YYYY-MM-DD, only if a date was stated. Null otherwise."),
  evidence: z.array(z.object({
    source: z.enum(EVIDENCE_SOURCES).describe("'minutes' for the 1-1 transcript, 'status_report' for a client status report."),
    quote: z.string().describe("A short verbatim quote, under 30 words, exactly as written or spoken."),
  })).describe("What the draft rests on: at least one quote, and a status_report quote wherever the client's feedback or results are the reason. Empty when outcome is 'no_clear_goal'."),
});
export type GoalDraftOutput = z.infer<typeof goalDraftOutput>;

// What goal_draft holds. The same schema reads the column back, so a row an
// older writer left in another shape is refused rather than rendered.
export const storedGoalDraft = z.object({
  kind: z.enum(["new", "update"]),
  goal_id: z.string().uuid().nullable(),
  title: z.string().min(1),
  description_markdown: z.string().nullable(),
  metric_unit: z.string().nullable(),
  start_value: z.number().nullable(),
  target_value: z.number().nullable(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  evidence: z.array(z.object({ source: z.enum(EVIDENCE_SOURCES), quote: z.string().min(1) })).min(1),
});
export type StoredGoalDraft = z.infer<typeof storedGoalDraft>;

/** One of the person's current goals, as the draft may name it for an update. */
export type CurrentGoal = { id: string; title: string };

function clip(s: string | null | undefined, max: number): string | null {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function clipBlock(s: string | null | undefined, max: number): string | null {
  const t = (s ?? "").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const finite = (n: number | null): number | null => (n != null && Number.isFinite(n) ? n : null);

function realDate(s: string | null): string | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}

const sameTitle = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The draft to store, or null when there is no clear goal. Null is the answer
 * for "no_clear_goal", for a draft with no title or no evidence, and for an
 * update whose goal is not exactly one of the person's current goals.
 */
export function shapeGoalDraft(raw: GoalDraftOutput, currentGoals: readonly CurrentGoal[]): StoredGoalDraft | null {
  if (raw.outcome !== "draft") return null;
  const title = clip(raw.title, MAX_TITLE_CHARS);
  if (!title) return null;

  const seen = new Set<string>();
  const evidence: StoredGoalDraft["evidence"] = [];
  for (const e of raw.evidence) {
    const quote = clip(e.quote, MAX_QUOTE_CHARS);
    if (!quote || seen.has(quote.toLowerCase())) continue;
    seen.add(quote.toLowerCase());
    evidence.push({ source: e.source, quote });
    if (evidence.length === MAX_GOAL_EVIDENCE) break;
  }
  if (evidence.length === 0) return null;

  let goalId: string | null = null;
  const kind = raw.kind === "update" ? "update" : "new";
  if (kind === "update") {
    const name = raw.update_of ?? "";
    const matches = currentGoals.filter((g) => sameTitle(g.title, name));
    if (matches.length !== 1) return null;
    goalId = matches[0].id;
  }

  return {
    kind,
    goal_id: goalId,
    title,
    description_markdown: clipBlock(raw.description_markdown, MAX_DESCRIPTION_CHARS),
    metric_unit: clip(raw.metric_unit, MAX_UNIT_CHARS),
    start_value: finite(raw.start_value),
    target_value: finite(raw.target_value),
    due_date: realDate(raw.due_date),
    evidence,
  };
}

/** Where the coach is with a draft; the column's check constraint allows exactly these. */
const GOAL_DRAFT_STATES = ["proposed", "accepted", "edited", "dismissed"] as const;
export type GoalDraftState = (typeof GOAL_DRAFT_STATES)[number];

/**
 * The stored pair as the coach's page reads it. A draft that no longer parses
 * (a column written by hand, a shape from an older release) is shown as no
 * draft rather than half a card, and its state goes with it, as the pair check
 * on the table keeps them together.
 */
export function readGoalDraft(rawDraft: unknown, rawState: unknown): { draft: StoredGoalDraft | null; state: GoalDraftState | null } {
  const parsed = storedGoalDraft.safeParse(rawDraft);
  const state = GOAL_DRAFT_STATES.find((s) => s === rawState) ?? null;
  return parsed.success && state ? { draft: parsed.data, state } : { draft: null, state: null };
}

/** The goal_draft and goal_draft_state pair the summariser writes. */
export function goalDraftPatch(draft: StoredGoalDraft | null): { goal_draft: StoredGoalDraft | null; goal_draft_state: "proposed" | null } {
  return { goal_draft: draft, goal_draft_state: draft ? "proposed" : null };
}

/**
 * Only a draft the coach has not decided on is replaced: a re-summarised
 * transcript never undoes an accept, an edit or a dismissal. The filter, in
 * PostgREST's or() syntax, for the update that writes the pair.
 */
export const UNDECIDED_GOAL_DRAFT = "goal_draft_state.is.null,goal_draft_state.eq.proposed";
