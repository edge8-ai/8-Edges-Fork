import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { profileWith } from "../lib/__fixtures__/profile";
import { contactRow, opportunity, PIPELINE } from "./__fixtures__/records";
import type { NurtureChoice } from "../lib/rules/nurture-list";
import type { OpportunityRow } from "./opportunities";

// The steps taken on a lost opportunity being kept in touch with: what each one
// logs, writes and says, and its Undo. The read, the log and the move are other
// files' and are stood in for; what a step does is the real rule's.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const fake = vi.hoisted(() => ({ readOpportunity: vi.fn(), consentOn: vi.fn(), logActivity: vi.fn(), makeMove: vi.fn(), undoFollowUp: vi.fn() }));
vi.mock("./opportunities", () => ({ readOpportunity: fake.readOpportunity, consentOn: fake.consentOn, OPPORTUNITY_NOT_FOUND: "That opportunity was not found." }));
vi.mock("./activity", () => ({ logActivity: fake.logActivity }));
vi.mock("./stage-moves", () => ({ makeMove: fake.makeMove, whyNotMoved: (r: { error?: string }) => r.error ?? "It was not moved." }));
vi.mock("./undo", async (actual) => ({ ...(await actual<typeof import("./undo")>()), undoFollowUp: fake.undoFollowUp }));

const { keepInTouch, keepInTouchPage, undoStep } = await import("./keep-in-touch");

const TODAY = "2026-12-15";
const ANN = { email: "ann@example.test", personId: "p-ann" };
const LOST = opportunity({
  stage: "lost",
  status: "lost",
  details: { lost_reason: "No reply", nurture_step: 1, next_follow_up_on: "2027-01-01", stage_entered_at: "2026-10-01T02:00:00Z" },
});
const take = (choice: NurtureChoice, body = "") => keepInTouch({ dealId: "deal-1", choice, body }, ANN, TODAY, new Set());
const line = () => fake.logActivity.mock.calls[0][0] as Record<string, unknown>;
const written = () => calls.find((c) => c.table === "sales_opportunities")?.payloads[0];

beforeEach(() => {
  resetFake();
  for (const f of Object.values(fake)) f.mockReset();
  fake.readOpportunity.mockResolvedValue(LOST);
  fake.logActivity.mockResolvedValue({ ok: true, followUpOn: null });
  fake.makeMove.mockResolvedValue({ kind: "moved", reminders: [] });
  fake.undoFollowUp.mockResolvedValue({ ok: true });
  script("sales_opportunities", {});
});

describe("a contact made", () => {
  it("counts as the cadence's step, uses up a month it was moved to, and keeps where it was for Undo", async () => {
    expect(await take({ kind: "contacted", how: "call", reached: true }, " Still thinking ")).toEqual({ ok: true, message: "Contact logged.", reminders: [], undo: { dealId: "deal-1", followUpOn: null } });
    expect(line()).toMatchObject({
      kind: "call",
      outcome: "reached",
      body: "Ideas by email: done. Still thinking",
      when: null,
      before: { next_follow_up_on: "2027-01-01", next_step: null, nurture: { step: 1, stopped_at: null, stop_reason: null } },
    });
    expect(written()).toEqual({ nurture_step: 2, nurture_stopped_at: null, nurture_stop_reason: null, next_follow_up_on: null });
  });

  it("with no answer says so", async () => {
    expect(await take({ kind: "contacted", how: "text", reached: false })).toMatchObject({ message: "No answer logged." });
    expect(line()).toMatchObject({ outcome: "no_answer", body: "Ideas by email: no answer." });
  });

  it("by email needs everyone's consent, which is read for an email alone", async () => {
    script("sales_subject_contacts", { data: [contactRow()] }, { data: [contactRow()] });
    fake.consentOn.mockResolvedValueOnce("unsubscribed");
    expect(await take({ kind: "contacted", how: "email", reached: true })).toEqual({ ok: false, error: "They have not agreed to marketing email, so this contact is a call or a text." });
    expect(fake.logActivity).not.toHaveBeenCalled();
    fake.consentOn.mockResolvedValueOnce("subscribed");
    expect(await take({ kind: "contacted", how: "email", reached: true })).toMatchObject({ ok: true, message: "Contact logged." });
    expect(line()).toMatchObject({ kind: "email", outcome: null, body: "Ideas by email: emailed." });
    await take({ kind: "contacted", how: "call", reached: true }).catch(() => {});
    expect(fake.consentOn).toHaveBeenCalledTimes(2);
  });
});

describe("the other steps", () => {
  it("stops contact with a reason from the list", async () => {
    expect(await take({ kind: "stopped", reason: "Moved away" })).toMatchObject({ ok: true, message: "Contact stopped: Moved away." });
    expect(written()).toMatchObject({ nurture_step: 1, nurture_stopped_at: expect.any(String), nurture_stop_reason: "Moved away", next_follow_up_on: null });
  });

  it("moves the next contact to a month, which the log writes, and leaves the cadence where it was", async () => {
    fake.logActivity.mockResolvedValue({ ok: true, followUpOn: "2027-02-01" });
    expect(await take({ kind: "moved", month: "2027-02-01" })).toEqual({ ok: true, message: "Next contact moved to Mon 1 Feb.", reminders: [], undo: { dealId: "deal-1", followUpOn: "2027-02-01" } });
    expect(line()).toMatchObject({ kind: "note", body: "Next contact moved to February 2027.", when: { on: "2027-02-01" }, nextContact: true });
    expect(written()).toBeUndefined();
  });

  it("sets the step by hand, leaving the next contact where it is, so Undo asks for that date", async () => {
    expect(await take({ kind: "step", number: 3 })).toEqual({ ok: true, message: "Step set by hand: Second call.", reminders: [], undo: { dealId: "deal-1", followUpOn: "2027-01-01" } });
    expect(written()).toEqual({ nurture_step: 2, nurture_stopped_at: null, nurture_stop_reason: null });
  });

  it("is refused by the rule, writing nothing", async () => {
    expect(await take({ kind: "stopped", reason: "Bored" })).toEqual({ ok: false, error: "Pick why contact stops from the list." });
    fake.readOpportunity.mockResolvedValue(opportunity());
    expect(await take({ kind: "contacted", how: "call", reached: true })).toEqual({ ok: false, error: "It is at New, so it is not lost." });
    fake.readOpportunity.mockResolvedValue(null);
    expect(await take({ kind: "contacted", how: "call", reached: true })).toEqual({ ok: false, error: "That opportunity was not found." });
    expect(fake.logActivity).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });
});

describe("interested again", () => {
  it("goes back to the first stage with a follow-up, then logs the line with the stage it left", async () => {
    fake.makeMove.mockResolvedValue({ kind: "moved", reminders: ["The lead could not be updated."] });
    fake.logActivity.mockResolvedValue({ ok: true, followUpOn: TODAY });
    expect(await take({ kind: "again", how: "call" })).toEqual({
      ok: true,
      message: "Back at New, the follow-up due Tue 15 Dec.",
      reminders: ["The lead could not be updated."],
      undo: { dealId: "deal-1", followUpOn: TODAY },
    });
    expect(fake.makeMove).toHaveBeenCalledWith({
      opportunity: LOST,
      to: "new",
      mover: ANN,
      note: "Interested again",
      after: { next_follow_up_on: TODAY, next_step: "Make the first call", nurture_step: 0, nurture_stopped_at: null, nurture_stop_reason: null },
    });
    expect(line()).toMatchObject({ kind: "call", outcome: "reached", body: "Interested again.", when: { on: TODAY }, before: { stage: { from: "lost", to: "new", entered_at: "2026-10-01T02:00:00Z", lost_reason: "No reply" } } });
    expect(fake.makeMove.mock.invocationCallOrder[0]).toBeLessThan(fake.logActivity.mock.invocationCallOrder[0]);
    // The move wrote the cadence's columns itself.
    expect(written()).toBeUndefined();
  });

  it("logs nothing when it could not be moved", async () => {
    fake.makeMove.mockResolvedValue({ kind: "not_moved", error: "The stage could not be saved." });
    expect(await take({ kind: "again", how: null })).toEqual({ ok: false, error: "The stage could not be saved." });
    expect(fake.logActivity).not.toHaveBeenCalled();
  });

  it("says it moved when only the line failed", async () => {
    fake.logActivity.mockResolvedValue({ ok: false, error: "That opportunity was not found." });
    expect(await take({ kind: "again", how: null })).toEqual({ ok: false, error: "It is back at the start, but the line was not logged: That opportunity was not found." });
  });
});

describe("undoing it", () => {
  const UNDO = { dealId: "deal-1", followUpOn: TODAY };
  const STAGE = { from: "lost", to: "new", entered_at: "2026-10-01T02:00:00Z", lost_reason: "No reply" };
  /** What undoFollowUp was given to move the stage back with. */
  const moveBack = async () => {
    await undoStep(UNDO, ANN);
    return fake.undoFollowUp.mock.calls[0][2](STAGE) as Promise<string | null>;
  };

  it("moves one back to lost, for the reason it was lost", async () => {
    const now = opportunity();
    fake.readOpportunity.mockResolvedValue(now);
    expect(await moveBack()).toBeNull();
    expect(fake.makeMove).toHaveBeenCalledWith({ opportunity: now, to: "lost", mover: ANN, lostReason: "No reply", note: "Undone" });
  });

  it("leaves one that has moved on since, and says why one could not be moved", async () => {
    fake.readOpportunity.mockResolvedValue(opportunity({ stage: "survey" }));
    expect(await moveBack()).toBe("It has moved since, so it was not undone. Open the opportunity to put it right.");
    expect(fake.makeMove).not.toHaveBeenCalled();
    fake.undoFollowUp.mockClear();
    fake.readOpportunity.mockResolvedValue(opportunity());
    fake.makeMove.mockResolvedValue({ kind: "not_moved", error: "The stage could not be saved." });
    expect(await moveBack()).toBe("The stage could not be saved.");
  });
});

describe("the page", () => {
  const row = (id: string, over: Partial<OpportunityRow> = {}) =>
    ({ id, stage: "lost", lostReason: "No reply", nurtureStep: 0, step: { text: "Call: Ask if they saw the quote.", due: "2026-12-20", how: "Call" }, ...over }) as OpportunityRow;
  const stopped = row("stopped", { step: { text: "Contact stopped: Moved away", due: null } });
  const rows = [row("later", { nurtureStep: 1, step: { text: "", due: "2027-03-01", how: "Email" } }), row("open", { stage: "new" }), row("soon"), stopped, row("old", { lostReason: "Moved the kitchen instead", nurtureStep: 3 })];
  const page = (reason: string | null = null) => keepInTouchPage(rows, PIPELINE.profile, reason, TODAY)!;
  const ids = (list: readonly { id: string }[]) => list.map((r) => r.id);

  it("lists the lost ones by next contact, those contact has stopped with apart", () => {
    expect(ids(page().active)).toEqual(["soon", "old", "later"]);
    expect(ids(page().stopped)).toEqual(["stopped"]);
  });

  it("places each by month and by the step its next contact is", () => {
    expect(page().byMonth.map((m) => [m.month, ids(m.rows)])).toEqual([
      ["2026-12-01", ["soon", "old"]],
      ["2027-01-01", []],
      ["2027-02-01", []],
      ["2027-03-01", ["later"]],
      ["2027-04-01", []],
    ]);
    expect(page().byStep.map((s) => [s.name, ids(s.rows)])).toEqual([
      ["First call", ["soon"]],
      ["Ideas by email", ["old", "later"]],
      ["Second call", []],
    ]);
    expect(page().active[0]).toMatchObject({ at: 1, atName: "First call" });
    expect(page().stopped[0]).toMatchObject({ at: null, atName: null });
  });

  it("filters by a reason, older ones included, and drops one nobody was lost for", () => {
    expect(page().reasons).toContain("Moved the kitchen instead");
    expect(ids(page("Moved the kitchen instead").active)).toEqual(["old"]);
    expect(page("Nonsense")).toMatchObject({ reason: null });
  });

  it("is not there for a company that keeps no cadence", () => {
    expect(keepInTouchPage(rows, profileWith({ cadence: undefined }), null, TODAY)).toBeNull();
  });
});
