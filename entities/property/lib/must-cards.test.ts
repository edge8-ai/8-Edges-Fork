import { describe, expect, it } from "vitest";
import { BARE, CLOSED_AT, DUE, DUE_RULE, arrears, closedCard, inspectionReport, metaFor, mika, noor, openCard } from "./__fixtures__/cards";
import { finalReportDo } from "./__fixtures__/must";
import { mustCardFacts } from "./must-card-words";
import { mustCardKey, mustCardPriority, mustCardSubjectId, mustOfCard, planMustCards } from "./must-cards";
import { phrasebook } from "./must-words";

const book = phrasebook("Sample PMS", []);
/** One run on a board with a Waiting column, where every owner is Mika unless the test says otherwise. */
const planOf = (over: Partial<Parameters<typeof planMustCards>[0]>) =>
  planMustCards({ book, musts: [], cards: [], closed: [], assigneeOf: () => mika, hasWaitingColumn: true, ...over });
const PAUSED = "an open task says to wait";

describe("a must do's card", () => {
  it("is known by a uuid made from the must do and its stage, the same every run and new for each stage", () => {
    const m = arrears(1);
    expect(mustCardKey(m)).toBe("arrears:t-1:2026-11-01@1");
    // Worked out apart from this code (version 5 bits over SHA-1 of "property:must\0<key>"). If the way
    // it is made ever changes, every open card stops matching and the next sync opens a second.
    expect(mustCardSubjectId(m)).toBe("b6668657-4695-5f9f-8f97-e046a5d51633");
    expect(mustCardSubjectId({ id: m.id, stage: 2 })).not.toBe(mustCardSubjectId(m));
  });

  it("names its must do and stage in its metadata, and one that does not is nobody's", () => {
    expect(mustOfCard(metaFor(arrears(1)))).toEqual({ id: "arrears:t-1:2026-11-01", stage: 1 });
    expect(mustOfCard({ must_id: "arrears:t-1:2026-11-01" })).toBeNull();
    expect(mustOfCard(null)).toBeNull();
  });

  it("is born first in line for arrears, second for the rest", () => {
    expect([1, 2, 3].map((stage) => mustCardPriority(arrears(1, { stage })))).toEqual(["p1", "p1", "p1"]);
    expect([mustCardPriority(finalReportDo()), mustCardPriority(inspectionReport(1))]).toEqual(["p2", "p2"]);
  });
});

describe("planMustCards", () => {
  it("opens a card for a live must do that has none: in To do, for its owner, due on the rule's day", () => {
    const plan = planOf({ musts: [arrears(1)] });
    expect(plan.open).toEqual([expect.objectContaining({ key: "arrears:t-1:2026-11-01@1", subjectId: mustCardSubjectId(arrears(1)), column: "todo", dueDate: DUE, assignee: mika })]);
    expect([plan.close, plan.redate, plan.leave]).toEqual([[], [], []]);
  });

  it("opens a paused must do in Waiting, and one not yet due in To do on the day it becomes possible", () => {
    const plan = planOf({ musts: [arrears(3, { state: "paused" }), arrears(4, { stage: 2, state: "waiting", triggerOn: "2026-11-20" })] });
    expect(plan.open.map((o) => [o.key, o.column, o.dueDate])).toEqual([
      ["arrears:t-3:2026-11-01@1", "waiting", DUE],
      ["arrears:t-4:2026-11-01@2", "todo", "2026-11-20"],
    ]);
  });

  it("opens a paused must do in To do when the board has no Waiting column", () => {
    expect(planOf({ musts: [arrears(3, { state: "paused" })], hasWaitingColumn: false }).open[0].column).toBe("todo");
  });

  it("opens one card for a must do read twice", () => {
    expect(planOf({ musts: [arrears(1), arrears(1)] }).open).toHaveLength(1);
  });

  it("leaves a card on its rule's day alone, and moves one whose day moved", () => {
    const plan = planOf({ musts: [arrears(1), inspectionReport(4)], cards: [openCard("card-same", arrears(1)), openCard("card-moved", inspectionReport(4), { due_date: "2026-11-02" })] });
    expect([plan.open, plan.close]).toEqual([[], []]);
    expect(plan.leave.map((l) => l.cardId)).toEqual(["card-same"]);
    expect(plan.redate).toEqual([expect.objectContaining({ cardId: "card-moved", key: "inspection_report:i-4@1", from: "2026-11-02", to: "2026-11-04" })]);
  });

  it("closes a card whose must do the property system cleared, and one that names no must do", () => {
    const gone = openCard("card-gone", arrears(9));
    expect(planOf({ cards: [gone, { ...gone, id: "card-odd", subject_id: null, metadata: {} }] }).close).toEqual([
      { cardId: "card-gone", key: "arrears:t-9:2026-11-01@1", reason: "cleared", metadata: gone.metadata },
      { cardId: "card-odd", key: null, reason: "cleared", metadata: {} },
    ]);
  });

  it("on a stage change, closes the step's card and opens the next step's", () => {
    const first = openCard("card-first", arrears(1));
    const plan = planOf({ musts: [arrears(1, { stage: 2, state: "waiting" })], cards: [first] });
    expect(plan.close).toEqual([{ cardId: "card-first", key: "arrears:t-1:2026-11-01@1", reason: "next_stage", metadata: first.metadata }]);
    expect(plan.open.map((o) => o.key)).toEqual(["arrears:t-1:2026-11-01@2"]);
  });

  it("makes no card for a rule being tried out, and closes the card of a rule that went back to it", () => {
    const plan = planOf({ musts: [inspectionReport(5, { shadow: true })], cards: [openCard("card-tried", inspectionReport(5))] });
    expect([plan.open, plan.live, plan.shadow]).toEqual([[], [], 1]);
    expect(plan.close).toEqual([expect.objectContaining({ cardId: "card-tried", reason: "shadow" })]);
  });

  it("opens the card of a must do whose owner has no login unassigned, with the reason", () => {
    const nobody = { personId: null, name: "Tove", reason: "Tove has no login here" };
    expect(planOf({ musts: [arrears(1)], assigneeOf: () => nobody }).open[0].assignee).toEqual(nobody);
  });
});

describe("a card a person closed while its must do is open", () => {
  it("goes back to To do from Not Doing, never a second card", () => {
    const plan = planOf({ musts: [arrears(1)], closed: [closedCard("card-not", arrears(1), "not_doing")] });
    expect([plan.open, plan.reopen]).toEqual([[], []]);
    expect(plan.sendBack).toEqual([expect.objectContaining({ cardId: "card-not", column: "todo" })]);
  });

  it("goes back to Waiting when its must do is paused, and to To do on a board without that column", () => {
    const paused = arrears(3, { state: "paused" });
    const input = { musts: [paused], closed: [closedCard("card-not", paused, "not_doing")] };
    expect(planOf(input).sendBack[0].column).toBe("waiting");
    expect(planOf({ ...input, hasWaitingColumn: false }).sendBack[0].column).toBe("todo");
  });

  it("stays in Not Doing once the property system has cleared its must do", () => {
    const plan = planOf({ musts: [arrears(1)], cards: [openCard("card-1", arrears(1))], closed: [closedCard("card-not", arrears(9), "not_doing")] });
    expect([plan.open, plan.close, plan.reopen, plan.sendBack]).toEqual([[], [], [], []]);
  });

  it("goes back to Waiting from Done, since someone said they sent it, never a second card", () => {
    const plan = planOf({ musts: [arrears(1)], closed: [closedCard("card-done", arrears(1), "done")] });
    expect(plan.open).toEqual([]);
    expect(plan.reopen).toEqual([expect.objectContaining({ cardId: "card-done", column: "waiting" })]);
  });

  it("still counts as a person's when the sync had closed it once before", () => {
    const again = closedCard("card-sent", arrears(1), "done", { metadata: { sync_closed_at: "2026-11-05T01:00:00.000Z" } });
    const plan = planOf({ musts: [arrears(1)], closed: [again] });
    expect([plan.open, plan.bringBack]).toEqual([[], []]);
    expect(plan.reopen).toEqual([expect.objectContaining({ cardId: "card-sent", column: "waiting" })]);
  });

  it("goes by the newest of a must do's closed cards", () => {
    const sent = [closedCard("card-new", arrears(1), "done"), closedCard("card-old", arrears(1), "not_doing")];
    expect(planOf({ musts: [arrears(1)], closed: sent, hasWaitingColumn: false })).toMatchObject({ reopen: [{ cardId: "card-new", column: "todo" }], sendBack: [], open: [] });
    const aside = [closedCard("card-new", arrears(1), "not_doing"), closedCard("card-old", arrears(1), "done", { bySync: true })];
    expect(planOf({ musts: [arrears(1)], closed: aside })).toMatchObject({ sendBack: [{ cardId: "card-new", column: "todo" }], bringBack: [], open: [] });
  });
});

describe("a card the sync closed whose must do is back", () => {
  it("comes back as the same card: in To do, or Waiting when paused, due on the rule's day", () => {
    const plan = planOf({
      musts: [arrears(1), arrears(3, { state: "paused" })],
      closed: [closedCard("card-1", arrears(1), "done", { bySync: true }), closedCard("card-3", arrears(3), "done", { bySync: true })],
    });
    expect([plan.open, plan.reopen, plan.sendBack]).toEqual([[], [], []]);
    expect(plan.bringBack.map((b) => [b.cardId, b.column, b.dueDate, b.to, b.closedAt])).toEqual([
      ["card-1", "todo", DUE, mika, CLOSED_AT],
      ["card-3", "waiting", DUE, mika, CLOSED_AT],
    ]);
  });

  it("carries today's facts and owner, without the sync's mark, so a later move into Done counts as a person's", () => {
    const m = arrears(1);
    const shut = closedCard("card-1", m, "done", { bySync: true, metadata: { unit_id: "unit-old", due_rule: "an older rule's words", paused: PAUSED, owner_member_id: "m-9" } });
    expect(planOf({ musts: [m], closed: [shut] }).bringBack[0].metadata).toEqual({ source: "property", must_id: m.id, stage: 1, ...mustCardFacts(book, m), owner_member_id: "m-1" });
  });

  it("goes to whoever held it, unless the owner changed or it had nobody", () => {
    const plan = planOf({
      musts: [arrears(1), arrears(2, { ownerId: "m-2" }), arrears(3)],
      closed: [
        // Mika handed this one to Tove before it closed, and Mika's property it still is.
        closedCard("card-kept", arrears(1), "done", { bySync: true, assignee_id: "p-tove", metadata: { owner_member_id: "m-1" } }),
        closedCard("card-new-owner", arrears(2), "done", { bySync: true, metadata: { owner_member_id: "m-1" } }),
        closedCard("card-nobody", arrears(3), "done", { bySync: true, assignee_id: null, metadata: { owner_member_id: "m-1" } }),
      ],
      assigneeOf: (m) => (m.ownerId === "m-2" ? noor : mika),
    });
    expect(plan.bringBack.map((b) => [b.cardId, b.to.personId])).toEqual([
      ["card-kept", "p-tove"],
      ["card-new-owner", "p-noor"],
      ["card-nobody", "p-mika"],
    ]);
    expect(plan.live.map((l) => l.holder.personId)).toEqual(["p-tove", "p-noor", "p-mika"]);
  });
});

describe("who holds an open card", () => {
  it("changes when the property's owner does, and not because a person handed it on", () => {
    const plan = planOf({
      musts: [arrears(1, { ownerId: "m-2" }), arrears(2)],
      cards: [openCard("card-new-owner", arrears(1), { metadata: { owner_member_id: "m-1" } }), openCard("card-handed-on", arrears(2), { assignee_id: "p-tove", metadata: { owner_member_id: "m-1" } })],
      assigneeOf: (m) => (m.ownerId === "m-2" ? noor : mika),
    });
    expect(plan.reassign).toEqual([
      { cardId: "card-new-owner", key: "arrears:t-1:2026-11-01@1", must: expect.objectContaining({ ownerId: "m-2" }), to: noor, because: "new_owner", metadata: metaFor(arrears(1), { owner_member_id: "m-2" }) },
    ]);
    expect(plan.leave.map((l) => l.cardId)).toEqual(["card-new-owner", "card-handed-on"]);
    // Nobody this run knows holds it, so its holder has no name.
    expect(plan.live[1].holder).toEqual({ personId: "p-tove", name: null, reason: null });
  });

  it("is its owner once they have a login, for a card born with nobody", () => {
    const born = openCard("card-born", arrears(1), { assignee_id: null, metadata: { owner_member_id: "m-1" } });
    expect(planOf({ musts: [arrears(1)], cards: [born] }).reassign).toEqual([expect.objectContaining({ cardId: "card-born", to: mika, because: "linked" })]);
  });

  it("stays nobody while the owner has no login", () => {
    const born = openCard("card-born", arrears(1), { assignee_id: null, metadata: { owner_member_id: "m-1" } });
    const plan = planOf({ musts: [arrears(1)], cards: [born], assigneeOf: () => ({ personId: null, name: "Mika", reason: "Mika has no login here" }) });
    expect(plan.reassign).toEqual([]);
    expect(plan.leave.map((l) => l.cardId)).toEqual(["card-born"]);
  });
});

describe("what a card says about its must do", () => {
  it("gains the facts it lacks and keeps the ones it has, in a reassign's own write when it has one", () => {
    const plan = planOf({
      musts: [arrears(1), arrears(2, { unitId: null }), arrears(3, { ownerId: "m-2" })],
      cards: [
        openCard("card-bare", arrears(1), { metadata: BARE }),
        openCard("card-half", arrears(2), { metadata: { unit_id: undefined, due_rule: "" } }),
        openCard("card-moving", arrears(3), { metadata: { ...BARE, owner_member_id: "m-1" } }),
      ],
    });
    expect(plan.stamp).toEqual([
      { cardId: "card-bare", key: "arrears:t-1:2026-11-01@1", metadata: metaFor(arrears(1), { due_rule: DUE_RULE }) },
      // A must do with no unit has none to add, and an empty reason is a missing one.
      { cardId: "card-half", key: "arrears:t-2:2026-11-01@1", metadata: metaFor(arrears(2), { unit_id: undefined, due_rule: DUE_RULE }) },
    ]);
    expect(plan.reassign.map((r) => r.metadata)).toEqual([metaFor(arrears(3), { due_rule: DUE_RULE, owner_member_id: "m-2" })]);
  });

  it("says why it waits while its must do is paused, and no longer once the pause ends", () => {
    const paused = (n: number) => arrears(n, { state: "paused" });
    const plan = planOf({
      musts: [paused(3), arrears(1), paused(4)],
      cards: [openCard("card-paused", arrears(3)), openCard("card-resumed", arrears(1), { metadata: { paused: PAUSED } }), openCard("card-still", arrears(4), { metadata: { paused: PAUSED } })],
    });
    expect(plan.stamp).toEqual([
      { cardId: "card-paused", key: "arrears:t-3:2026-11-01@1", metadata: metaFor(arrears(3), { paused: PAUSED }) },
      { cardId: "card-resumed", key: "arrears:t-1:2026-11-01@1", metadata: metaFor(arrears(1)) },
    ]);
    expect(plan.stamp[1].metadata).not.toHaveProperty("paused");
  });

  it("carries the reason, or its end, in a reassign's write", () => {
    const plan = planOf({
      musts: [arrears(3, { state: "paused", ownerId: "m-2" }), arrears(1, { ownerId: "m-2" })],
      cards: [openCard("card-paused", arrears(3), { metadata: { owner_member_id: "m-1" } }), openCard("card-resumed", arrears(1), { metadata: { owner_member_id: "m-1", paused: PAUSED } })],
      assigneeOf: () => noor,
    });
    expect(plan.reassign.map((r) => r.metadata)).toEqual([metaFor(arrears(3), { owner_member_id: "m-2", paused: PAUSED }), metaFor(arrears(1), { owner_member_id: "m-2" })]);
    expect(plan.stamp).toEqual([]);
  });
});
