import type { MustCardsReport } from "../lib/must-cards-report";
import { cardBoard } from "./card-board";
import { runChecks } from "./checks";
import { refreshDone } from "./done";
import { readLimits } from "./limits";
import { refreshMustCards } from "./must-cards";
import { refreshPins } from "./pins";
import { ruleChecks } from "./rules";
import { takeSnapshot } from "./scorecard";

// What the lists do after each complete sync: judge what people marked done (the system closed it, or
// still has it open), bring the Workboard's pins and must-do cards in step, check themselves and keep
// what each check found, and keep the day's scorecard for its trend. It runs inside the sync's own run, so the lists need no schedule of their own.
//
// Nothing here can fail the sync: one failure in its result makes the whole run an error, which would
// tell every page the records are out of date when they are not. So a problem stays in this report and
// the log, and the steps run apart, so one that fails never loses another's result.

export type AfterSync = {
  /** What people marked done that the system has since closed, and that it still has open. */
  done_closed?: number;
  done_still_open?: number;
  /** Pins closed because their item left the lists, and pins moved to their item's date. Absent with no property board, as is `must_cards`. */
  pins_closed?: number;
  pins_redated?: number;
  must_cards?: MustCardsReport;
  checks?: number;
  checks_failed?: string[];
  /** Rows the day's snapshot wrote: 0 once today's is taken. */
  snapshot?: number;
  errors?: string[];
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function afterSync(): Promise<AfterSync> {
  const out: AfterSync = {};
  const errors: string[] = [];
  const step = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch (e) {
      errors.push(`${name}: ${message(e)}`);
      return null;
    }
  };

  await step("done", async () => {
    const done = await refreshDone();
    out.done_closed = done.closed;
    out.done_still_open = done.stillOpen;
  });
  // The cards come before the checks, one of which is that every pin has its item's date.
  const board = await step("property board", cardBoard);
  if (board) {
    await step("pins", async () => {
      const { closed, redated, failures } = await refreshPins(board);
      out.pins_closed = closed;
      out.pins_redated = redated;
      errors.push(...failures.map((f) => `pins: ${f}`));
    });
    await step("must-do cards", async () => {
      const { failures, ...report } = await refreshMustCards(board);
      out.must_cards = report;
      errors.push(...failures.map((f) => `must-do cards: ${f}`));
    });
  }
  // The rules' counts ride in the checks' own insert; without them the checks still run.
  const rules = (await step("rules", async () => ruleChecks(await readLimits()))) ?? [];
  await step("checks", async () => {
    const checks = await runChecks(rules);
    out.checks = checks.checked;
    out.checks_failed = checks.failed.map((c) => `${c.check_key}/${c.scope}: expected ${c.expected}, found ${c.actual}`);
  });
  await step("snapshot", async () => {
    out.snapshot = await takeSnapshot();
  });

  if (errors.length > 0) {
    out.errors = errors;
    console.error("[property] after the sync", errors.join(" | "));
  }
  if (out.checks_failed?.length) console.error("[property] checks that did not match", out.checks_failed.join(" | "));
  return out;
}
