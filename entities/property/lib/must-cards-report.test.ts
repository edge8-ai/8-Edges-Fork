import { describe, expect, it } from "vitest";
import { arrears, closedCard, inspectionReport, mika, noor, openCard } from "./__fixtures__/cards";
import { planMustCards } from "./must-cards";
import { reportOf } from "./must-cards-report";
import { phrasebook } from "./must-words";

const words = { book: phrasebook("Sample PMS", []), zone: "Pacific/Auckland" };
const reportFor = (over: Partial<Parameters<typeof planMustCards>[0]>) =>
  reportOf("report", planMustCards({ book: words.book, musts: [], cards: [], closed: [], assigneeOf: () => mika, hasWaitingColumn: true, ...over }), words);

describe("reportOf", () => {
  it("says each kind of change in words, with the counts", () => {
    const report = reportFor({
      musts: [arrears(1), arrears(2, { ownerId: "m-2" }), arrears(3), arrears(4, { state: "paused" }), arrears(5), arrears(6), inspectionReport(7), inspectionReport(8, { shadow: true }), arrears(10, { stage: 2 })],
      cards: [
        openCard("card-2", arrears(2), { metadata: { owner_member_id: "m-1" } }),
        openCard("card-6", arrears(6), { assignee_id: null }),
        openCard("card-7", inspectionReport(7), { due_date: null }),
        openCard("card-8", inspectionReport(8)),
        openCard("card-9", arrears(9)),
        openCard("card-10", arrears(10)),
      ],
      closed: [closedCard("card-3", arrears(3), "done"), closedCard("card-4", arrears(4), "not_doing"), closedCard("card-5", arrears(5), "done", { bySync: true })],
      assigneeOf: (m) => (m.ownerId === "m-2" ? noor : mika),
    });
    expect(report).toMatchObject({ mode: "report", open: 2, close: 3, redate: 1, leave: 2, shadow: 1, reassign: 2, reopen: 1, send_back: 1, brought_back: 1 });
    expect(report).not.toHaveProperty("written");
    expect(report.lines).toEqual([
      "open · Mika · First arrears notice · 1 Example St, Sampleton · due 2026-11-06 · To do",
      "open · Mika · Second arrears notice · 1 Example St, Sampleton · due 2026-11-06 · To do",
      "close · inspection_report:i-8@1 · its rule is being tried out again",
      "close · arrears:t-9:2026-11-01@1 · Sample PMS cleared it",
      "close · arrears:t-10:2026-11-01@1 · its next step gets a card of its own",
      "redate · inspection_report:i-7@1 · no date to 2026-11-04",
      "reassign · arrears:t-2:2026-11-01@1 · to Noor, its owner in Sample PMS now",
      "reassign · arrears:t-6:2026-11-01@1 · to Mika, now that its owner has a login here",
      "reopen · arrears:t-3:2026-11-01@1 · its card is in Done while Sample PMS still has it open: back to Waiting",
      "send back · arrears:t-4:2026-11-01@1 · First arrears notice · 1 Example St, Sampleton · its card is in Not Doing while Sample PMS still has it open: back to Waiting",
      "bring back · arrears:t-5:2026-11-01@1 · First arrears notice · 1 Example St, Sampleton · its card closed on Wed 11 Nov and it is due again: the same card back to To do, due 2026-11-06",
    ]);
  });

  it("counts each card under who will hold it, and lists every one with nobody and why", () => {
    const nobody = { personId: null, name: "Tove", reason: "Tove has no login here" };
    const logins = new Map([["m-1", mika], ["m-2", noor]]);
    const report = reportFor({
      musts: [arrears(1), arrears(2, { ownerId: "m-2" }), arrears(3, { ownerId: "m-3" }), arrears(4, { ownerId: "m-3", state: "soon" })],
      // Mika's must do, which Mika handed to Noor on the board.
      cards: [openCard("card-1", arrears(1), { assignee_id: "p-noor", metadata: { owner_member_id: "m-1" } })],
      assigneeOf: (m) => logins.get(m.ownerId ?? "") ?? nobody,
    });
    expect(report.per_assignee).toEqual([
      { name: "Noor", person_id: "p-noor", cards: 2, due: 2, to_open: 1 },
      { name: "Unassigned", person_id: null, cards: 2, due: 1, to_open: 2 },
    ]);
    expect(report.unassigned).toEqual([
      { must: "arrears:t-3:2026-11-01@1", reason: "Tove has no login here" },
      { must: "arrears:t-4:2026-11-01@1", reason: "Tove has no login here" },
    ]);
    expect(report.lines).toContain("open · unassigned (Tove has no login here) · First arrears notice · 1 Example St, Sampleton · due 2026-11-06 · To do");
  });

  it("keeps the plan's first 100 lines and says how many more there are", () => {
    const report = reportFor({ musts: Array.from({ length: 140 }, (_, i) => arrears(i)) });
    expect(report.open).toBe(140);
    expect(report.lines).toHaveLength(100);
    expect(report.lines_more).toBe(40);
  });
});
