import { describe, expect, it } from "vitest";
import { finalReportDo, mustDo } from "./__fixtures__/must";
import { noMustDos } from "./must";
import { mustDoText, mustGroups, mustKindsLine, mustStep, pausedText, phrasebook, soonLines, soonText, stillOpenText, waitingNotes, waitingText } from "./must-words";

// Invented properties, people, amounts and forms.
const arrears = (settings: Record<string, unknown> = {}) => [{ rule_key: "arrears", settings: { currency: "EUR", ...settings } }];
const book = phrasebook("Sample PMS", arrears());

describe("mustStep", () => {
  it("is the rule, and for arrears the stage of its chain", () => {
    expect([1, 2, 3].map((stage) => mustStep(mustDo("a", { stage })))).toEqual(["first_notice", "second_notice", "court"]);
    expect(mustStep(finalReportDo())).toBe("final_report");
  });
});

describe("phrasebook", () => {
  const own = phrasebook(
    "Sample PMS",
    arrears({
      words: {
        first_notice: { label: "Reminder letter", card: "Reminder letter (Form Q)", action: "Send Form Q, then tick it in {system}", why: "Our rule: Form Q in the first week." },
        second_notice: { label: 7 },
        something_else: { label: "ignored" },
      },
    }),
  );

  it("takes an agency's own words from its rule, one by one, and keeps the plain ones for the rest", () => {
    const t = mustDoText(own, mustDo("a"));
    expect(t.label).toBe("Reminder letter");
    expect(t.action).toBe("Send Form Q, then tick it in Sample PMS");
    expect(own.steps.first_notice.card).toBe("Reminder letter (Form Q)");
    expect(mustGroups(own, [mustDo("a")])[0]).toMatchObject({ title: "Send the first arrears notice", sub: "Our rule: Form Q in the first week." });
  });

  it("names the agency's own step in the lines that follow from it", () => {
    expect(waitingText(own, mustDo("w", { stage: 2, tickOn: "2026-11-02", triggerOn: "2026-11-13" }))).toBe(
      "Reminder letter ticked 2 Nov · second arrears notice possible from 13 Nov",
    );
  });

  it("keeps the plain words for a step whose own are malformed, rather than taking the list down", () => {
    expect(own.steps.second_notice.label).toBe("Second arrears notice");
    expect(phrasebook("Sample PMS", arrears({ words: "none" })).steps.first_notice.label).toBe("First arrears notice");
  });

  it("calls a card by the step's name when it has no name of its own", () => {
    expect(book.steps.final_report.card).toBe("Final report");
  });

  it("writes money in the agency's currency, and as a bare number until it has set one", () => {
    expect(book.money(1200)).toBe("€1,200");
    expect(phrasebook("Sample PMS", []).money(1200)).toBe("1,200");
    expect(phrasebook("Sample PMS", [{ rule_key: "arrears", settings: { currency: "euros" } }]).money(1200)).toBe("1,200");
  });
});

describe("mustGroups", () => {
  it("groups the due steps, each group where its first row sits, with how many and how much is owed", () => {
    const groups = mustGroups(book, [finalReportDo({ daysPastLegal: 3 }), mustDo("a"), mustDo("t", { stage: 2, amount: 1100 }), mustDo("b", { amount: 90 })]);
    expect(groups.map((g) => [g.step, g.rows.map((r) => r.id)])).toEqual([
      ["final_report", ["f"]],
      ["first_notice", ["a", "b"]],
      ["second_notice", ["t"]],
    ]);
    expect(groups.map((g) => g.tally)).toEqual(["1 tenancy", "2 tenants · €701 behind", "1 tenant · €1,100 behind"]);
    expect(groups.map((g) => g.tick)).toEqual(["Sent", "Sent", "Sent"]);
  });

  it("says the rule and the law once for the group, from the rule's own days", () => {
    expect(mustGroups(book, [mustDo("a", { legalSection: "section 4" })])[0].sub).toBe("Rent is 5 or more days behind. The rule: this notice on day 5 (section 4).");
    expect(mustGroups(book, [finalReportDo()])[0].sub).toBe("The rule: day 8 after move-out. The legal deadline is day 14 (section 9).");
    expect(mustGroups(book, [finalReportDo({ legalDeadlineOn: null })])[0].sub).toBe("The rule: day 8 after move-out.");
  });

  it("asks for Done, not Sent, on the court step and on a dispute", () => {
    expect(mustGroups(book, [mustDo("c", { stage: 3 }), mustDo("d", { rule: "dispute" })]).map((g) => g.tick)).toEqual(["Done", "Done"]);
  });
});

describe("mustDoText", () => {
  it("leads with the street and names the tenant, so the row can be acted on without opening it", () => {
    const t = mustDoText(book, mustDo("a", { tenantName: "Mika" }));
    expect(t.place).toBe("1 Example St, Sampleton");
    expect(t.meta).toBe("Mika · 9 days behind · €611");
    expect(t.evidence).toBe("Arrears task open, first arrears notice not ticked");
  });

  it("says to start the arrears task when there is none", () => {
    const t = mustDoText(book, mustDo("a", { evidence: "no_task" }));
    expect(t.action).toBe("Start the arrears task, then send the first arrears notice");
    expect(t.evidence).toBe("No arrears task in Sample PMS yet: start one, then send the notice");
  });

  it("names an old tick as an earlier round, never as sent", () => {
    const t = mustDoText(book, mustDo("a", { evidence: "earlier_round_tick", tickOn: "2026-05-06", daysPastTrigger: 20 }));
    expect(t.evidence).toBe("First arrears notice last ticked 6 May, in an earlier round");
    expect(t.clock).toBe("Due since day 5");
    expect(t.clockSub).toBe("20 days ago");
  });

  it("gives the second notice both dates of its wait, and court the day the second was ticked", () => {
    const second = mustDoText(book, mustDo("a", { stage: 2, evidence: "first_ticked", tickOn: "2026-10-21", triggerOn: "2026-11-01" }));
    expect(second.label).toBe("Second arrears notice");
    expect(second.evidence).toBe("First arrears notice ticked 21 Oct · second arrears notice possible from 1 Nov");
    const court = mustDoText(book, mustDo("c", { stage: 3, evidence: "second_ticked", tickOn: "2026-10-29", daysBehind: 30, amount: 1900 }));
    expect(court.label).toBe("Court");
    expect(court.evidence).toBe("Second arrears notice ticked 29 Oct · tenant still behind");
    expect(court.meta).toBe("30 days behind · €1,900");
  });

  it("says by how much a final report is past its legal deadline", () => {
    const t = mustDoText(book, finalReportDo({ daysPastTrigger: 17, daysPastLegal: 11 }));
    expect(t).toMatchObject({ clock: "11 days past the legal deadline", clockSub: "It was 12 Nov", legalPassed: true, meta: "moved out 29 Oct · day 25" });
  });

  it("says the legal deadline that is still to come, beside the agency's own day", () => {
    const t = mustDoText(book, finalReportDo());
    expect(t.clock).toBe("Due since 6 Nov");
    expect(t.clockSub).toBe("4 days ago · legal deadline 12 Nov");
    expect(t.legalPassed).toBe(false);
    expect(mustDoText(book, finalReportDo({ daysPastLegal: 0 })).clock).toBe("Legal deadline today");
  });

  it("says Coming up with the day it joins, and that an inspection still booked may need fixing", () => {
    const report = mustDo("i", { rule: "inspection_report", recordKind: "inspection", state: "soon", evidence: "not_published", anchorOn: "2026-11-06", triggerOn: "2026-11-11", daysPastTrigger: -2, daysBehind: null, amount: null });
    const t = mustDoText(book, report);
    expect(t.clock).toBe("Due 11 Nov");
    expect(t.meta).toBe("inspected 6 Nov · day 3");
    expect(t.evidence).toBe("Report not published in Sample PMS");
    expect(mustDoText(book, { ...report, evidence: "still_booked" }).evidence).toBe("Still booked in Sample PMS after its date: send the report, or fix the inspection");
  });

  it("says how long a dispute has been open, which has no day of its own", () => {
    const d = mustDo("d", { rule: "dispute", recordKind: "task", taskId: "k-1", evidence: "dispute_open", anchorOn: "2026-08-03", triggerOn: "2026-08-03", daysPastTrigger: 90, daysBehind: null, amount: null, tenantName: "Mika" });
    expect(mustDoText(book, d)).toMatchObject({ meta: "Mika · opened 3 Aug", clock: "Open since 3 Aug", clockSub: "90 days ago", evidence: "Its task is open in Sample PMS" });
    expect(mustDoText(book, { ...d, daysPastTrigger: 0 }).clock).toBe("Opened today");
  });
});

describe("the lines around the list", () => {
  it("gives a waiting round its line by the item it stands for, and court its own day", () => {
    const waiting = [mustDo("w", { stage: 2, state: "waiting", tickOn: "2026-11-02", triggerOn: "2026-11-13", recordId: "t-9" })];
    expect(waitingNotes(book, { ...noMustDos(), waiting }).get("arrears:t-9")).toBe("First arrears notice ticked 2 Nov · second arrears notice possible from 13 Nov");
    expect(waitingText(book, mustDo("w", { stage: 3, tickOn: "2026-11-02", triggerOn: "2026-11-10" }))).toBe("Second arrears notice ticked 2 Nov · the court step is due from 10 Nov");
  });

  it("says one day behind, not one days, and names a paused round by its street", () => {
    expect(pausedText(mustDo("p", { state: "paused", daysBehind: 1 }))).toBe("1 Example St, Sampleton · 1 day behind");
  });

  it("names whose it is when the row does", () => {
    expect(soonText(book, mustDo("s", { ownerName: "Noor", triggerOn: "2026-11-05" }))).toBe("Noor: First arrears notice: Sampleton joins Must do on 5 Nov");
  });

  it("puts two in one suburb on one day on one line with a count", () => {
    const lines = soonLines(book, [
      mustDo("s1", { triggerOn: "2026-11-11", address: "1 Example St, SAMPLETON VIC 3000" }),
      mustDo("s2", { triggerOn: "2026-11-11", address: "2 Example St, Sampleton VIC 3000" }),
      mustDo("s3", { triggerOn: "2026-11-12" }),
      mustDo("s4", { rule: "inspection_report", triggerOn: "2026-11-11" }),
    ]);
    expect(lines.map((l) => l.text)).toEqual([
      "First arrears notice: 2 tenancies in Sampleton join Must do on 11 Nov",
      "First arrears notice: Sampleton joins Must do on 12 Nov",
      "Inspection report: Sampleton joins Must do on 11 Nov",
    ]);
    expect(lines.map((l) => l.one?.id ?? null)).toEqual([null, "s3", "s4"]);
  });

  it("counts what is due by step, the most first, and a tie in the steps' own order", () => {
    expect(mustKindsLine(book, [finalReportDo(), mustDo("a"), finalReportDo(), mustDo("b"), mustDo("c")])).toBe("3 first arrears notices · 2 final reports");
    expect(mustKindsLine(book, [finalReportDo(), mustDo("a", { stage: 3 }), mustDo("b", { stage: 3 }), finalReportDo()])).toBe("2 court steps · 2 final reports");
    expect(mustKindsLine(book, [])).toBe("");
  });
});

describe("stillOpenText", () => {
  it("names the step to tick in the property system", () => {
    expect(stillOpenText(book, mustDo("a"))).toBe(
      "Sample PMS still shows this open: First arrears notice, 1 Example St, Sampleton. On the arrears task, tick the first notice, then tick it here again.",
    );
  });

  it("says to start the arrears task when there is none to tick", () => {
    expect(stillOpenText(book, mustDo("a", { evidence: "no_task" }))).toContain("Start the arrears task there, send the notice and tick its step");
  });
});
