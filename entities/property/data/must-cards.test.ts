import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { source } from "../adapters";
import { BARE, DUE, DUE_RULE, arrears, closedCard, inspectionReport, metaFor, openCard } from "../lib/__fixtures__/cards";
import { mustRow } from "../lib/__fixtures__/must";
import type { MustDoRow } from "../lib/must";
import { mustCardSubjectId } from "../lib/must-cards";
import { BOARD_ID, scriptBoard, scriptNoBoard } from "./__fixtures__/board";
import type { CardBoard } from "./card-board";

// One run of the must-do cards after a sync. The plan has its own tests (lib/must-cards.test.ts); these
// are what is read, what is written, and what is left alone. The boards door runs its reads and edits
// for real over the scripted database, and what opens or moves a card is a spy.
const { bearCard, landCardAsSystem, ensureMember } = vi.hoisted(() => ({ bearCard: vi.fn(), landCardAsSystem: vi.fn(), ensureMember: vi.fn() }));
vi.mock("@/entities/boards", async () => ({
  ...(await vi.importActual<typeof import("@/entities/boards/data/subject-cards")>("@/entities/boards/data/subject-cards")),
  ...(await vi.importActual<typeof import("@/entities/boards/lib/board-directory")>("@/entities/boards/lib/board-directory")),
  ...(await vi.importActual<typeof import("@/entities/boards/lib/sync-edits")>("@/entities/boards/lib/sync-edits")),
  bearCard,
  landCardAsSystem,
  ensureMember,
}));
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) }, companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { countCardedMustDos, refreshMustCards } from "./must-cards";

const BOARD: CardBoard = { id: BOARD_ID, todoColumnId: "c-todo", doneColumnId: "c-done", waitingColumnId: "c-waiting", mustCards: "write" };
const REPORT_ONLY: CardBoard = { ...BOARD, mustCards: "report" };
const TITLE = "First arrears notice · 1 Example St, Sampleton";
const NOTHING = { opened: 0, closed: 0, redated: 0, reassigned: 0, reopened: 0, sent_back: 0, brought_back: 0, stamped: 0 };

/** Tenancy t-<n>'s arrears round as the database lists it. */
const round = (n: number, over: Partial<MustDoRow> = {}) => mustRow(arrears(n).id, { record_id: `t-${n}`, unit_id: "unit-1", evidence: "no_task", ...over });
const inspected = (n: number, over: Partial<MustDoRow> = {}) =>
  mustRow(inspectionReport(n).id, { rule_key: "inspection_report", record_kind: "inspection", record_id: `i-${n}`, unit_id: "unit-1", evidence: "not_published", trigger_on: "2026-11-04", days_behind: null, amount: null, ...over });
const LOGINS = [
  { id: "m-1", name: "Mika", person_id: "p-mika" },
  { id: "m-2", name: "Noor", person_id: "p-noor" },
  { id: "m-3", name: "Tove", person_id: null },
];

/**
 * One run's reads: the must dos, the cards open now, and the closed cards of live must dos with none
 * open (asked for only when there is such a must do). In write mode the open pins are read next.
 */
function scriptRun(run: { musts?: unknown[]; open?: unknown[]; closed?: unknown[]; pins?: unknown[]; then?: Parameters<typeof script>[1][] }) {
  script("property_must_do", { data: run.musts ?? [] });
  script("property_rules", { data: [] });
  script("property_limits", { data: [{ today: "2026-11-10", tz: "Pacific/Auckland", aged_days: 30, arrears_days: 5, quote_wait_days: 7, renewal_days: 60 }] });
  script("property_members", { data: LOGINS });
  script("tasks", { data: run.open ?? [] }, ...(run.closed ? [{ data: run.closed }] : []), ...(run.pins ? [{ data: run.pins }] : []), ...(run.then ?? []));
}
const taskCalls = () => calls.filter((c) => c.table === "tasks");
const writes = () => calls.filter((c) => c.ops.some((op) => ["insert", "update", "upsert", "delete"].includes(op)));
const onlyWhileAMustDo = (cardId: string) => [["eq", "id", cardId], ["eq", "subject_type", "property:must"]];

beforeEach(() => {
  resetFake();
  // PostgREST returns only what a read selects, so a read that drops a column the plan needs fails here.
  answerOnlySelectedColumns();
  bearCard.mockReset().mockResolvedValue({ ok: true, id: "card-new", completed: false });
  landCardAsSystem.mockReset().mockResolvedValue({ ok: true });
  ensureMember.mockReset().mockResolvedValue(null);
});

/** A run with one of each: a must do to open, a paused one, one whose day moved, one being tried out, and a card to close. */
const oneOfEach = {
  musts: [round(1), round(3, { state: "paused" }), inspected(4), inspected(5, { rule_status: "shadow" })],
  open: [openCard("card-moved", inspectionReport(4), { due_date: "2026-11-02" }), openCard("card-gone", arrears(9))],
  closed: [],
};

describe("refreshMustCards in report mode", () => {
  it("tells the plan and writes nothing", async () => {
    scriptRun(oneOfEach);
    const out = await refreshMustCards(REPORT_ONLY);
    expect(out).toMatchObject({ mode: "report", open: 2, close: 1, redate: 1, shadow: 1, failures: [], per_assignee: [{ name: "Mika", person_id: "p-mika", cards: 3, due: 2, to_open: 2 }] });
    expect(out).not.toHaveProperty("written");
    expect(out.lines).toContain(`close · arrears:t-9:2026-11-01@1 · ${source.name} cleared it`);
    expect(bearCard).not.toHaveBeenCalled();
    expect(landCardAsSystem).not.toHaveBeenCalled();
    expect(ensureMember).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  it("reads only must-do cards on the board: the open ones, then the closed ones of must dos with none open", async () => {
    scriptRun(oneOfEach);
    await refreshMustCards(REPORT_ONLY);
    expect(taskCalls()).toHaveLength(2);
    const mustCards = [["eq", "board_id", BOARD_ID], ["eq", "subject_type", "property:must"]];
    expect(taskCalls()[0].filters).toEqual(expect.arrayContaining([...mustCards, ["eq", "status", "open"]]));
    // The inspection's report has an open card, so it is not asked about.
    expect(taskCalls()[1].filters).toEqual(
      expect.arrayContaining([...mustCards, ["in", "status", ["done", "not_doing"]], ["in", "subject_id", [mustCardSubjectId(arrears(1)), mustCardSubjectId(arrears(3))]]]),
    );
  });

  it("says why a card would have nobody", async () => {
    scriptRun({ musts: [round(1, { owner_member_id: "m-3" }), round(2, { owner_member_id: null }), round(3, { owner_member_id: "m-gone" })], closed: [] });
    expect((await refreshMustCards(REPORT_ONLY)).unassigned).toEqual([
      { must: "arrears:t-1:2026-11-01@1", reason: "Tove has no login here" },
      { must: "arrears:t-2:2026-11-01@1", reason: `no owner in ${source.name}` },
      { must: "arrears:t-3:2026-11-01@1", reason: `its owner is not among ${source.name}'s logins` },
    ]);
  });

  it("raises when a read fails, so no card closes on half a picture", async () => {
    script("property_must_do", { error: { message: "timeout" } });
    scriptRun({ open: [openCard("card-1", arrears(1))] });
    await expect(refreshMustCards(BOARD)).rejects.toBeInstanceOf(ReadFailure);
    expect(landCardAsSystem).not.toHaveBeenCalled();
  });

  it("reads past the first page of must dos, so a card is never closed for one it was not shown", async () => {
    const page = Array.from({ length: 1000 }, (_, i) => round(i));
    scriptRun({ musts: page, open: [openCard("card-last", arrears(1000))], closed: [] });
    script("property_must_do", { data: [round(1000)] });
    // The closed cards of the thousand with none open are asked for in several reads.
    script("tasks", ...Array.from({ length: 20 }, () => ({ data: [] })));
    const out = await refreshMustCards(REPORT_ONLY);
    expect(out).toMatchObject({ close: 0, open: 1000, leave: 1 });
  });
});

describe("refreshMustCards in write mode", () => {
  it("opens, closes and redates only must-do cards, and adds each assignee to the board once", async () => {
    scriptRun({ ...oneOfEach, pins: [], then: [{ data: null }] });
    const out = await refreshMustCards(BOARD);
    expect(out).toMatchObject({ mode: "write", failures: [], pins_closed: 0, written: { ...NOTHING, opened: 2, closed: 1, redated: 1 } });

    expect(bearCard).toHaveBeenCalledTimes(2);
    expect(bearCard).toHaveBeenNthCalledWith(1, {
      card: {
        board_id: BOARD_ID,
        board_column_id: "c-todo",
        title: TITLE,
        description: `No arrears task in ${source.name} yet: start one, then send the notice`,
        priority: "p1",
        assignee_id: "p-mika",
        due_date: DUE,
        subject_type: "property:must",
        subject_id: mustCardSubjectId(arrears(1)),
        metadata: { source: "property", must_id: arrears(1).id, stage: 1, rule_key: "arrears", owner_member_id: "m-1", unit_id: "unit-1", due_rule: DUE_RULE },
      },
      actor: { label: "Property lists", personId: null, isAdmin: true },
      logNote: `Opened for a must do in ${source.name}`,
    });
    expect(bearCard.mock.calls[1][0].card).toMatchObject({ board_column_id: "c-waiting", subject_id: mustCardSubjectId(arrears(3)), metadata: { paused: "an open task says to wait" } });

    // The mark and completed_at are one moment, so a later close by a person tells the two apart.
    expect(landCardAsSystem).toHaveBeenCalledTimes(1);
    const { also, ...landing } = landCardAsSystem.mock.calls[0][0];
    expect(landing).toEqual({ taskId: "card-gone", toColumnId: "c-done", label: `Property lists: ${source.name} cleared it` });
    expect(also.metadata).toEqual(metaFor(arrears(9), { sync_closed_at: also.completed_at }));
    expect(Date.parse(also.completed_at)).not.toBeNaN();

    expect(writes().map((w) => [w.payloads, w.filters])).toEqual([[[{ due_date: "2026-11-04" }], onlyWhileAMustDo("card-moved")]]);
    expect(ensureMember.mock.calls).toEqual([[BOARD_ID, "p-mika"]]);
  });

  it("keeps each write that fails and goes on; a card another run opened a moment ago is no failure", async () => {
    scriptRun({ ...oneOfEach, pins: [], then: [{ error: { message: "timeout" } }] });
    bearCard.mockResolvedValueOnce({ ok: false, error: "duplicate key", code: "23505" }).mockResolvedValueOnce({ ok: false, error: "insert failed" });
    landCardAsSystem.mockRejectedValue(new Error("column gone"));
    expect(await refreshMustCards(BOARD)).toMatchObject({
      written: NOTHING,
      failures: ["open arrears:t-3:2026-11-01@1: insert failed", "close card-gone: column gone", "redate card-moved: timeout"],
    });
  });

  it("opens a card all the same when its assignee cannot be added to the board, and says so", async () => {
    scriptRun({ musts: [round(1)], closed: [], pins: [] });
    ensureMember.mockResolvedValue("not allowed");
    expect(await refreshMustCards(BOARD)).toMatchObject({ written: { opened: 1 }, failures: ["add p-mika to the board: not allowed"] });
  });

  it("does not say the system cleared a card whose rule went back to being tried out", async () => {
    scriptRun({ musts: [inspected(5, { rule_status: "shadow" })], open: [openCard("card-tried", inspectionReport(5))] });
    await refreshMustCards(BOARD);
    expect(landCardAsSystem).toHaveBeenCalledWith(expect.objectContaining({ taskId: "card-tried", label: "Property lists: its rule is being tried out again" }));
  });

  it("hands a card to its new owner and adds them to the board, and takes one left in Done back to Waiting", async () => {
    scriptRun({
      musts: [round(1, { owner_member_id: "m-2" }), round(2)],
      open: [openCard("card-1", arrears(1), { metadata: { owner_member_id: "m-1" } })],
      closed: [closedCard("card-2", arrears(2), "done")],
      pins: [],
      then: [{ data: null }],
    });
    expect(await refreshMustCards(BOARD)).toMatchObject({ failures: [], written: { ...NOTHING, reassigned: 1, reopened: 1 } });
    // The owner it was opened for moves with the assignee, so the next run sees no change.
    expect(writes().map((w) => [w.payloads, w.filters])).toEqual([[[{ assignee_id: "p-noor", metadata: metaFor(arrears(1), { owner_member_id: "m-2" }) }], onlyWhileAMustDo("card-1")]]);
    expect(ensureMember.mock.calls).toEqual([[BOARD_ID, "p-noor"]]);
    expect(landCardAsSystem.mock.calls).toEqual([[{ taskId: "card-2", toColumnId: "c-waiting", label: `Property lists: still open in ${source.name}` }]]);
    expect(bearCard).not.toHaveBeenCalled();
  });

  it("brings back the card the sync closed, saying when it closed and why it is open again, and opens no second", async () => {
    scriptRun({ musts: [round(1)], closed: [closedCard("card-1", arrears(1), "done", { bySync: true })], pins: [] });
    expect(await refreshMustCards(BOARD)).toMatchObject({ failures: [], written: { ...NOTHING, brought_back: 1 } });
    expect(landCardAsSystem.mock.calls).toEqual([
      [
        {
          taskId: "card-1",
          toColumnId: "c-todo",
          label: "Property lists: due again",
          note: `Back from Done: this card closed on Wed 11 Nov and is open again. It reads: No arrears task in ${source.name} yet: start one, then send the notice. It's the same card, not a new one, and it closes itself once that clears.`,
          also: { due_date: DUE, assignee_id: "p-mika", metadata: { source: "property", must_id: arrears(1).id, stage: 1, unit_id: "unit-1", due_rule: DUE_RULE, owner_member_id: "m-1" } },
        },
      ],
    ]);
    expect(landCardAsSystem.mock.calls[0][0].also.metadata).not.toHaveProperty("sync_closed_at");
    expect(ensureMember.mock.calls).toEqual([[BOARD_ID, "p-mika"]]);
    expect(bearCard).not.toHaveBeenCalled();
  });

  it("sends a card back from Not Doing with a note saying where to clear it, and goes on when one cannot be", async () => {
    scriptRun({ musts: [round(1), round(3, { state: "paused" })], closed: [closedCard("card-1", arrears(1), "not_doing"), closedCard("card-3", arrears(3), "not_doing")], pins: [] });
    landCardAsSystem.mockResolvedValueOnce({ ok: false, error: "column gone" }).mockResolvedValueOnce({ ok: true });
    expect(await refreshMustCards(BOARD)).toMatchObject({ failures: ["send back card-1: column gone"], written: { ...NOTHING, sent_back: 1 } });
    const back = { label: `Property lists: still open in ${source.name}`, note: `Back from Not Doing: ${source.name} still has this open. Clear it there and this card closes itself.` };
    expect(landCardAsSystem.mock.calls).toEqual([[{ taskId: "card-1", toColumnId: "c-todo", ...back }], [{ taskId: "card-3", toColumnId: "c-waiting", ...back }]]);
    expect(bearCard).not.toHaveBeenCalled();
  });

  it("writes the facts a card lacks, only while it is a must do's card", async () => {
    scriptRun({ musts: [round(1)], open: [openCard("card-1", arrears(1), { metadata: BARE })], pins: [], then: [{ data: null }] });
    expect(await refreshMustCards(BOARD)).toMatchObject({ failures: [], written: { ...NOTHING, stamped: 1 } });
    expect(writes().map((w) => [w.payloads, w.filters])).toEqual([[[{ metadata: metaFor(arrears(1), { due_rule: DUE_RULE }) }], onlyWhileAMustDo("card-1")]]);
  });
});

describe("a pin whose item became a must do", () => {
  const pin = { id: "card-pin", subject_type: "property:arrears", subject_id: "t-1", due_date: "2026-11-01", metadata: { item_id: "arrears:t-1", pinned_by: "p-noor" }, created_at: "2026-11-05T18:02:00+00:00" };
  const otherPin = { ...pin, id: "card-other-pin", subject_type: "property:task", subject_id: "k-2", metadata: {} };
  const wasPinned = { card_id: "card-pin", by: "p-noor", by_name: "Noor", on: pin.created_at };
  const scriptPeople = () => script("people", { data: [{ id: "p-noor", display_name: "Noor", preferred_name: null, full_name: null, archived_at: null }] });
  const mustCard = (id: string, metadata: Record<string, unknown>) => ({ id, subject_id: mustCardSubjectId(arrears(1)), status: "open", board_column_id: "c-todo", completed_at: null, metadata });

  it("closes into the must do's card, which opens saying it took the pin over; every other pin is left", async () => {
    scriptRun({ musts: [round(1)], closed: [], pins: [pin, otherPin], then: [{ data: [mustCard("card-new", { was_pinned: wasPinned })] }] });
    scriptPeople();
    expect(await refreshMustCards(BOARD)).toMatchObject({ failures: [], pins_closed: 1, written: { opened: 1 } });
    const born = bearCard.mock.calls[0][0];
    expect(born.card.metadata).toMatchObject({ must_id: arrears(1).id, was_pinned: wasPinned });
    expect(born.logNote).toBe("Opened for a must do. It takes over Noor's pin from Fri 6 Nov, now closed.");
    expect(landCardAsSystem.mock.calls).toEqual([
      [
        {
          taskId: "card-pin",
          toColumnId: "c-done",
          label: "Property lists: now a must do",
          note: `Now a must do, on a card of its own: ${TITLE}`,
          also: { metadata: { ...pin.metadata, became_must: { card_id: "card-new", title: TITLE, on: expect.any(String) } } },
        },
      ],
    ]);
    // The card was born with the pin, so nothing writes it again.
    expect(writes()).toEqual([]);
  });

  it("is recorded on a must do's card that was already open", async () => {
    const open = openCard("card-1", arrears(1));
    scriptRun({ musts: [round(1)], open: [open], pins: [pin], then: [{ data: [mustCard("card-1", open.metadata)] }, { data: null }] });
    scriptPeople();
    expect(await refreshMustCards(BOARD)).toMatchObject({ failures: [], pins_closed: 1 });
    expect(bearCard).not.toHaveBeenCalled();
    expect(writes().map((w) => [w.payloads, w.filters])).toEqual([[[{ metadata: { ...open.metadata, was_pinned: wasPinned } }], onlyWhileAMustDo("card-1")]]);
    expect(landCardAsSystem.mock.calls[0][0]).toMatchObject({ taskId: "card-pin", also: { metadata: { became_must: { card_id: "card-1" } } } });
  });

  it("stays open when a must-do card failed to write, so no item is left without a card", async () => {
    scriptRun({ musts: [round(1)], closed: [], pins: [pin] });
    scriptPeople();
    bearCard.mockResolvedValue({ ok: false, error: "insert failed" });
    expect(await refreshMustCards(BOARD)).toMatchObject({ failures: ["open arrears:t-1:2026-11-01@1: insert failed"], pins_closed: 0 });
    expect(landCardAsSystem).not.toHaveBeenCalled();
  });

  it("keeps the cards' own report when the pins cannot be closed", async () => {
    scriptRun({ musts: [round(1)], closed: [], pins: [pin], then: [{ error: { message: "timeout" } }] });
    scriptPeople();
    const out = await refreshMustCards(BOARD);
    expect(out).toMatchObject({ written: { opened: 1 }, pins_closed: 0 });
    expect(out.failures).toEqual([expect.stringContaining("pins of must dos: ")]);
    expect(landCardAsSystem).not.toHaveBeenCalled();
  });
});

describe("countCardedMustDos", () => {
  it("counts the must dos with an open card, each at its own stage", async () => {
    scriptBoard();
    script("tasks", { data: [openCard("card-1", arrears(1)), openCard("card-2", arrears(2, { stage: 2 }))] });
    expect(await countCardedMustDos([arrears(1), arrears(2), inspectionReport(5)])).toBe(1);
  });

  it("says nothing when there is no property board", async () => {
    scriptNoBoard();
    expect(await countCardedMustDos([arrears(1)])).toBeNull();
  });
});
