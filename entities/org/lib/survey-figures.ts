import { isNpsConfig, ratingBounds, type AnswerValue, type SurveyFieldRow } from "./surveys-schema";

// One survey question's figures from its answers: the sums behind the results
// page's question card, kept here as plain numbers and labels so the export's
// summary sheet can write the very same figures (O1.157.2). Pure: the caller
// reads the answers (and leaves out restricted questions) first.

/** One score or option: how many answers chose it, and that as a share (0 to 1) of `answers`. */
export type FigureRow = { label: string; count: number; share: number };

export type QuestionFigures =
  /** `answers` counts the numeric answers, which the average, the NPS and the shares are over. */
  | { kind: "rating"; answers: number; average: number | null; nps: number | null; rows: FigureRow[] }
  /** A choice or yes/no question. A multiple choice answer counts once under each option it picked. */
  | { kind: "options"; answers: number; rows: FigureRow[] }
  /** Text, date and file questions: only how many answered. */
  | { kind: "count"; answers: number };

function rows(counts: Iterable<[string, number]>, answers: number): FigureRow[] {
  return [...counts].map(([label, count]) => ({ label, count, share: answers > 0 ? count / answers : 0 }));
}

export function questionFigures(field: Pick<SurveyFieldRow, "type" | "config">, values: AnswerValue[]): QuestionFigures {
  if (field.type === "rating") {
    const nums = values.filter((v): v is number => typeof v === "number");
    const { min, max } = ratingBounds(field.config);
    const average = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    // Net Promoter Score: the share of 9s and 10s less the share of 0s to 6s,
    // as a whole number from -100 to +100.
    const promoters = nums.filter((n) => n >= 9).length;
    const detractors = nums.filter((n) => n <= 6).length;
    const nps = isNpsConfig(field.config) && nums.length ? Math.round(((promoters - detractors) / nums.length) * 100) : null;
    // A score off the scale still counts toward the average but gets no row.
    const scores = Array.from({ length: max - min + 1 }, (_, i) => min + i);
    const perScore = scores.map((n): [string, number] => [String(n), nums.filter((v) => v === n).length]);
    return { kind: "rating", answers: nums.length, average, nps, rows: rows(perScore, nums.length) };
  }

  if (field.type === "single_choice" || field.type === "multi_choice") {
    // The configured options come first, in their order and even at zero;
    // an answer outside them (an option since renamed or removed) follows.
    const counts = new Map<string, number>((field.config?.choices ?? []).map((c) => [c, 0]));
    for (const v of values) {
      for (const c of Array.isArray(v) ? v : [v]) {
        if (typeof c === "string") counts.set(c, (counts.get(c) ?? 0) + 1);
      }
    }
    return { kind: "options", answers: values.length, rows: rows(counts, values.length) };
  }

  if (field.type === "yes_no") {
    const yes = values.filter((v) => v === true).length;
    const no = values.filter((v) => v === false).length;
    return { kind: "options", answers: values.length, rows: rows([["Yes", yes], ["No", no]], values.length) };
  }

  return { kind: "count", answers: values.length };
}
