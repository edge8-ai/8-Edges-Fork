import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { contactRow, opportunity } from "./__fixtures__/records";
import type { StageMoveResult } from "./stage-moves";

// The one place sales moves an opportunity. It asks the profile's rules what
// blocks the move, moves the deal through crm, then writes what the stage sets.
// crm is faked; the rules, the contacts and the write are the real ones.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const { moveDeal, read, ON_RECORD } = vi.hoisted(() => ({
  moveDeal: vi.fn(),
  read: vi.fn(),
  /** Dee has an email on record; someone known only by a mobile has none. */
  ON_RECORD: { "p-customer": "dee@example.test", "p-mobile": null } as Record<string, string | null>,
}));
vi.mock("@/entities/crm", () => ({ moveDealOnPipeline: moveDeal }));
vi.mock("./opportunities", () => ({ readOpportunity: read, OPPORTUNITY_NOT_FOUND: "That opportunity was not found." }));
vi.mock("@/kernel/identity/team-people", () => ({ peopleEmailsOnRecord: async (ids: string[]) => new Map(ids.map((id) => [id, ON_RECORD[id] ?? null])) }));

const { makeMove, moveOpportunity, whatBlocksMove, whyNotMoved } = await import("./stage-moves");

const MOVER = { email: "ann@example.test", personId: "p-ann" };
const FRIDAY = "2026-11-27";
const NO_HOLIDAYS = new Set<string>();
const byHand = (to: string, lostReason: string | null = null) => moveOpportunity({ dealId: "deal-1", to, lostReason, mover: MOVER }, FRIDAY, NO_HOLIDAYS);

/** What was written on the opportunity after the move, or undefined when nothing was. */
const written = () => calls.find((c) => c.table === "sales_opportunities" && c.ops.includes("update"));
const row = () => written()?.payloads[0] as Record<string, unknown>;

beforeEach(() => {
  resetFake();
  moveDeal.mockReset().mockResolvedValue({ ok: true });
  read.mockReset();
  script("sales_subject_contacts", { data: [contactRow()] });
  script("sales_opportunities", { data: [{ deal_id: "deal-1" }] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("making a move", () => {
  it("moves the deal through crm, says what was only a reminder, restarts the stage's clock and writes what the step sets", async () => {
    const result = await makeMove({ opportunity: opportunity({ details: { next_follow_up_on: null } }), to: "survey", mover: MOVER, after: { next_step: "Measure up" } });
    expect(result).toEqual({ kind: "moved", reminders: ["Set the next follow-up date."] });
    // From the stage the rules were asked about, so crm refuses it if someone moved it meanwhile.
    expect(moveDeal).toHaveBeenCalledWith("pipe", { dealId: "deal-1", toStageId: "st-survey", fromStageId: "st-new", mover: MOVER, note: null });
    expect(written()?.filters).toEqual([["eq", "deal_id", "deal-1"]]);
    expect(row()).toMatchObject({ next_step: "Measure up", lost_reason: null });
    expect(Date.parse(row().stage_entered_at as string)).not.toBeNaN();
  });

  it("passes the step's note to crm's stage log", async () => {
    await makeMove({ opportunity: opportunity(), to: "survey", mover: MOVER, note: "Booked on the call" });
    expect(moveDeal).toHaveBeenCalledWith("pipe", expect.objectContaining({ note: "Booked on the call" }));
  });

  it("is refused by the profile's rules, and nothing moves or is written", async () => {
    const result = await makeMove({ opportunity: opportunity({ details: { source: null } }), to: "survey", mover: MOVER });
    expect(result).toEqual({ kind: "blocked", blocks: ["Add the source."] });
    expect(moveDeal).not.toHaveBeenCalled();
    expect(written()).toBeUndefined();
  });

  it("says it is already at the stage, and moves nothing", async () => {
    expect(await makeMove({ opportunity: opportunity({ stage: "survey" }), to: "survey", mover: MOVER })).toEqual({ kind: "already_there" });
    expect(moveDeal).not.toHaveBeenCalled();
  });

  it("says it is already there when someone made the same move meanwhile, and writes nothing", async () => {
    moveDeal.mockResolvedValue({ ok: false, error: "It moved to another stage meanwhile. Reload and try again.", moved: false, alreadyThere: true });
    expect(await makeMove({ opportunity: opportunity(), to: "survey", mover: MOVER })).toEqual({ kind: "already_there" });
    expect(written()).toBeUndefined();
  });

  it("gives crm's error when crm did not move it, and writes nothing", async () => {
    moveDeal.mockResolvedValue({ ok: false, error: "The stage could not be saved.", moved: false });
    expect(await makeMove({ opportunity: opportunity(), to: "survey", mover: MOVER })).toEqual({ kind: "not_moved", error: "The stage could not be saved." });
    expect(written()).toBeUndefined();
  });

  it("says what failed after crm saved the move beside the move, never as a refusal of it", async () => {
    moveDeal.mockResolvedValue({ ok: false, error: "The lead could not be updated.", moved: true });
    expect(await makeMove({ opportunity: opportunity(), to: "survey", mover: MOVER })).toEqual({ kind: "moved", reminders: ["The lead could not be updated."] });
    expect(row().stage_entered_at).toEqual(expect.any(String));
  });

  it.each([
    ["fails", { error: { message: "statement timeout" } }],
    ["reaches no row", { data: [] }],
  ])("is still moved when the write after it %s, since crm has moved the deal", async (_, answer) => {
    resetFake();
    script("sales_subject_contacts", { data: [contactRow()] });
    script("sales_opportunities", answer);
    expect(await makeMove({ opportunity: opportunity(), to: "survey", mover: MOVER })).toEqual({
      kind: "moved",
      reminders: ["Moved to Survey, but its stage date and next step could not be saved."],
    });
    expect(moveDeal).toHaveBeenCalledTimes(1);
  });

  it("marks it lost with the profile's reason, filed in crm under crm's own", async () => {
    expect(await makeMove({ opportunity: opportunity(), to: "lost", lostReason: "No reply", mover: MOVER })).toEqual({ kind: "moved", reminders: [] });
    expect(moveDeal).toHaveBeenCalledWith("pipe", expect.objectContaining({ toStageId: "st-lost", lostReason: "ghosted", note: "Marked lost: No reply" }));
    expect(row()).toMatchObject({ lost_reason: "No reply" });
  });
});

describe("what blocks a move", () => {
  it("counts a field typed in the same step", async () => {
    const at = opportunity({ stage: "survey" });
    expect((await whatBlocksMove({ opportunity: at, to: "quoted" })).blocks).toEqual(["Add the quote."]);
    script("sales_subject_contacts", { data: [contactRow()] });
    expect((await whatBlocksMove({ opportunity: at, to: "quoted", adds: { fields: { quote: 1_250_000 } } })).blocks).toEqual([]);
  });

  it("asks for the email of a contact on file by a mobile only, and of one not on file", async () => {
    resetFake();
    script("sales_subject_contacts", {
      data: [contactRow(), contactRow({ id: "link-2", person_id: "p-mobile", name: "Eli Example" }), contactRow({ id: "link-3", person_id: null, name: "Fay Example", contact: "0491 570 158" })],
    });
    const { blocks } = await whatBlocksMove({ opportunity: opportunity({ stage: "quoted", details: { fields: { quote: 1 } } }), to: "contract" });
    expect(blocks).toEqual(["Add an email for Eli Example & Fay Example."]);
  });

  it("agrees with making the move", async () => {
    const at = opportunity({ stage: "survey" });
    const { blocks } = await whatBlocksMove({ opportunity: at, to: "quoted" });
    script("sales_subject_contacts", { data: [contactRow()] });
    expect(await makeMove({ opportunity: at, to: "quoted", mover: MOVER })).toEqual({ kind: "blocked", blocks });
  });
});

describe("a move by hand", () => {
  it("writes the next step and the follow-up the profile sets for the stage", async () => {
    read.mockResolvedValue(opportunity({ stage: "survey", details: { fields: { quote: 1_250_000 } } }));
    expect(await byHand("quoted")).toEqual({ ok: true, reminders: [] });
    // Three working days on from a Friday.
    expect(row()).toMatchObject({ next_step: "Ask what they thought of the quote", next_follow_up_on: "2026-12-02" });
  });

  it("keeps the follow-up there is at a stage that sets none", async () => {
    read.mockResolvedValue(opportunity());
    await byHand("survey");
    expect(row()).toMatchObject({ next_step: "Book the survey" });
    expect(row()).not.toHaveProperty("next_follow_up_on");
  });

  it("clears the follow-up of one marked lost, whose next contact is the cadence's", async () => {
    read.mockResolvedValue(opportunity());
    expect(await byHand("lost", "No reply")).toEqual({ ok: true, reminders: [] });
    expect(row()).toMatchObject({ next_step: null, next_follow_up_on: null, lost_reason: "No reply" });
  });

  it("moves one back to an earlier stage", async () => {
    read.mockResolvedValue(opportunity({ stage: "ordered", status: "won" }));
    expect(await byHand("survey")).toEqual({ ok: true, reminders: [] });
    expect(moveDeal).toHaveBeenCalledWith("pipe", expect.objectContaining({ toStageId: "st-survey", fromStageId: "st-ordered" }));
  });

  it.each([
    ["to a stage the pipeline does not have", {}, "visit", null, "Pick a stage."],
    ["to the stage it is at, in its kind's words", { stage: "contract", kind: "care" }, "contract", null, "It is already at Plan sent."],
    ["to a stage that comes with a step of its own", { stage: "ordered" }, "fitted", null, "Moving to Fitted comes with its own step."],
    ["to a stage its kind never reaches", { kind: "care" }, "waiting", null, "Care plan does not go to Waiting for a date."],
    ["a won one to lost", { stage: "ordered" }, "lost", "No reply", "An opportunity at Ordered is not marked lost."],
    ["to lost for a reason its kind does not have", {}, "lost", "Kept their old plan", "Pick a reason from the list."],
    ["forward without what the stages on the way need, all said at once", { details: { source: null } }, "quoted", null, "Add the source. Add the quote."],
  ])("is refused %s", async (_, at, to, reason, error) => {
    read.mockResolvedValue(opportunity(at));
    expect(await byHand(to, reason)).toEqual({ ok: false, error });
    expect(moveDeal).not.toHaveBeenCalled();
  });

  it("says when there is no such opportunity", async () => {
    read.mockResolvedValue(null);
    expect(await byHand("survey")).toEqual({ ok: false, error: "That opportunity was not found." });
  });
});

describe("why a move did not happen", () => {
  it.each<[string, Exclude<StageMoveResult, { kind: "moved" }>, string]>([
    ["blocked by the rules: their blocks, in one message", { kind: "blocked", blocks: ["Add the source.", "Add the quote."] }, "Add the source. Add the quote."],
    ["not moved by crm: crm's error", { kind: "not_moved", error: "The stage could not be saved." }, "The stage could not be saved."],
    ["there already: the stage it is at", { kind: "already_there" }, "It is already at Survey."],
  ])("%s", (_, result, why) => {
    expect(whyNotMoved(result, opportunity(), "survey")).toBe(why);
  });
});
