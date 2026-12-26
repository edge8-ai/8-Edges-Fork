import { describe, expect, it } from "vitest";
import { finalReportDo, mustDo } from "./__fixtures__/must";
import { mustCardFacts, mustCardTitle, mustDueRule } from "./must-card-words";
import { phrasebook } from "./must-words";

const book = phrasebook("Sample PMS", []);

describe("a must do's Workboard card, in words", () => {
  it("is named by the agency's own name for it, such as a form's number, and by the street", () => {
    const own = phrasebook("Sample PMS", [{ rule_key: "arrears", settings: { words: { first_notice: { card: "Reminder letter (Form Q)" } } } }]);
    expect(mustCardTitle(own, mustDo("a"))).toBe("Reminder letter (Form Q) · 1 Example St, Sampleton");
    expect(mustCardTitle(book, mustDo("a"))).toBe("First arrears notice · 1 Example St, Sampleton");
  });

  it("says why it is due that day, counted from what its rule counts from", () => {
    expect(mustDueRule(book, mustDo("a"))).toBe("day 5 of the arrears");
    expect(mustDueRule(book, mustDo("a", { stage: 2, tickOn: "2026-11-01", triggerOn: "2026-11-13" }))).toBe("12 days after the first arrears notice was ticked");
    expect(mustDueRule(book, mustDo("a", { stage: 3, tickOn: "2026-11-12", triggerOn: "2026-11-13" }))).toBe("1 day after the second arrears notice was ticked");
    expect(mustDueRule(book, mustDo("a", { stage: 2, tickOn: null, triggerOn: "2026-11-13" }))).toBe("day 12 of the arrears");
    expect(mustDueRule(book, finalReportDo())).toBe("day 8 after move-out");
    expect(mustDueRule(book, mustDo("i", { rule: "inspection_report", anchorOn: "2026-11-06", triggerOn: "2026-11-09" }))).toBe("day 3 after the inspection");
    expect(mustDueRule(book, mustDo("d", { rule: "dispute", anchorOn: "2026-11-06", triggerOn: "2026-11-06" }))).toBe("the day its task was opened in Sample PMS");
  });

  it("carries its property and that reason, and why it waits only while it is paused", () => {
    expect(mustCardFacts(book, mustDo("a", { state: "paused" }))).toEqual({ unit_id: "unit-a", due_rule: "day 5 of the arrears", paused: "an open task says to wait" });
    expect(mustCardFacts(book, mustDo("a", { unitId: null }))).toEqual({ due_rule: "day 5 of the arrears" });
  });
});
