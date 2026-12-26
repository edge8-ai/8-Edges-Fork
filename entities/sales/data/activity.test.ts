import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { opportunity } from "./__fixtures__/records";

// Logging a call, email, text or note: the line, the follow-up it rolls
// forward, and what it keeps for Undo.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const read = vi.hoisted(() => vi.fn());
vi.mock("./opportunities", () => ({ readOpportunity: read, OPPORTUNITY_NOT_FOUND: "That opportunity was not found." }));
vi.mock("@/kernel/identity/team-people", () => ({ peopleOnRecord: async () => new Map([["p-ann", { name: "Ann Example", archived: false }]]) }));

const { activityOf, lastActivityOf, logActivity, noteChange } = await import("./activity");
type LogInput = Parameters<typeof logActivity>[0];

const TUESDAY = "2026-11-24";
const ANN = { personId: "p-ann" };
const CALL: LogInput = { dealId: "deal-1", kind: "call", body: " Spoke about the quote ", nextStep: "", timing: null, when: { pick: "tomorrow" } };
const log = (over: Partial<LogInput> = {}) => logActivity({ ...CALL, ...over }, ANN, TUESDAY, new Set());
const written = (table: string) => calls.filter((c) => c.table === table && c.payloads.length > 0).map((c) => c.payloads[0] as Record<string, unknown>);
const saves = () => {
  script("sales_activity", {});
  script("sales_opportunities", {});
};

beforeEach(() => {
  resetFake();
  read.mockReset().mockResolvedValue(opportunity());
});

describe("logging a line", () => {
  it("keeps the line at its stage and rolls the follow-up forward", async () => {
    saves();
    expect(await log({ nextStep: "Send the drawings", outcome: "reached" })).toEqual({ ok: true, followUpOn: "2026-11-25" });
    expect(written("sales_activity")[0]).toMatchObject({ deal_id: "deal-1", stage_id: "st-new", kind: "call", body: "Spoke about the quote", follow_up_on: "2026-11-25", outcome: "reached", logged_by: "p-ann" });
    expect(written("sales_opportunities")[0]).toMatchObject({ next_follow_up_on: "2026-11-25", next_step: "Send the drawings", last_activity_at: expect.any(String) });
  });

  it("keeps on the line the opportunity as it was found, so every line can be undone", async () => {
    read.mockResolvedValue(opportunity({ details: { next_step: "Call back", timing_note: "After the holidays", timing_month: "2027-02-01" } }));
    saves();
    await log();
    expect(written("sales_activity")[0].before).toEqual({ next_follow_up_on: "2026-11-30", next_step: "Call back", timing_note: "After the holidays", timing_month: "2027-02-01" });
  });

  it("keeps what the step says it found, when the step changes more", async () => {
    const before = { next_follow_up_on: null, next_step: null, timing_note: null, timing_month: null, nurture: { step: 2, stopped_at: null, stop_reason: null } };
    saves();
    await log({ before });
    expect(written("sales_activity")[0].before).toEqual(before);
  });

  it("leaves the follow-up and next step there are when it sets none", async () => {
    saves();
    expect(await log({ when: null })).toEqual({ ok: true, followUpOn: null });
    expect(Object.keys(written("sales_opportunities")[0])).toEqual(["last_activity_at"]);
  });

  it("writes the customer's own timing", async () => {
    saves();
    await log({ timing: { note: "  After the holidays ", month: "2027-02-01" } });
    expect(written("sales_opportunities")[0]).toMatchObject({ timing_note: "After the holidays", timing_month: "2027-02-01" });
  });

  it("asks a note for its words, and says when there is no such opportunity", async () => {
    expect(await log({ kind: "note", body: " " })).toEqual({ ok: false, error: "Write the note first." });
    read.mockResolvedValue(null);
    expect(await log()).toEqual({ ok: false, error: "That opportunity was not found." });
    expect(calls).toEqual([]);
  });

  it("raises a failed write as it is", async () => {
    script("sales_activity", { error: { message: "permission denied for table sales_activity" } });
    await expect(log()).rejects.toThrow("permission denied");
    expect(written("sales_opportunities")).toEqual([]);
  });
});

describe("one that is won or lost", () => {
  it("takes notes, not follow-ups", async () => {
    read.mockResolvedValue(opportunity({ stage: "ordered" }));
    expect(await log()).toEqual({ ok: false, error: "It is at Ordered, so it takes notes, not follow-ups." });
    expect(calls).toEqual([]);
    saves();
    expect(await log({ kind: "note", when: null })).toEqual({ ok: true, followUpOn: null });
  });

  it("takes a lost one's next contact, which keeping in touch sets, and no other follow-up", async () => {
    read.mockResolvedValue(opportunity({ stage: "lost" }));
    expect(await log({ when: { on: "2027-02-01" } })).toEqual({ ok: false, error: "It is at Not now, so it takes notes, not follow-ups." });
    saves();
    expect(await log({ when: { on: "2027-02-01" }, nextContact: true })).toEqual({ ok: true, followUpOn: "2027-02-01" });
    read.mockResolvedValue(opportunity({ stage: "ordered" }));
    expect(await log({ when: { on: "2027-02-01" }, nextContact: true })).toMatchObject({ ok: false });
  });
});

describe("a line logged once", () => {
  it("is answered, not written again, when it is on this stage already", async () => {
    script("sales_activity", { data: [{ follow_up_on: "2026-11-28" }] });
    expect(await log({ once: true })).toEqual({ ok: true, followUpOn: "2026-11-28" });
    expect(calls[0].filters).toEqual([
      ["eq", "deal_id", "deal-1"],
      ["eq", "stage_id", "st-new"],
      ["eq", "kind", "call"],
      ["eq", "body", "Spoke about the quote"],
    ]);
    expect(written("sales_activity")).toEqual([]);
  });

  it("is written the first time", async () => {
    script("sales_activity", { data: [] }, {});
    script("sales_opportunities", {});
    expect(await log({ once: true })).toEqual({ ok: true, followUpOn: "2026-11-25" });
    expect(written("sales_activity")).toHaveLength(1);
  });
});

describe("the history in words", () => {
  const LINE = { deal_id: "deal-1", kind: "note", follow_up_on: "2026-12-24", logged_by: null, occurred_at: "2026-12-21T02:00:00Z" };

  it("adds a full stop only to words that do not end their own sentence, and says who logged it", async () => {
    script("sales_activity", {
      data: [
        { ...LINE, body: "Quote sent." },
        { ...LINE, kind: "call", body: "Spoke to Dee", logged_by: "p-ann" },
        { ...LINE, kind: "text", body: null },
        { ...LINE, body: "Left the drawings.", follow_up_on: null },
      ],
    });
    expect((await activityOf("deal-1")).map((l) => l.text)).toEqual([
      "Note: Quote sent. Next follow-up Thu 24 Dec",
      "Call by Ann Example: Spoke to Dee. Next follow-up Thu 24 Dec",
      "Text. Next follow-up Thu 24 Dec",
      "Note: Left the drawings.",
    ]);
  });

  it("gives a list each one's last line", async () => {
    script("sales_activity", { data: [{ ...LINE, kind: "call", body: "Spoke to Dee" }, { ...LINE, body: "Older" }, { ...LINE, deal_id: "deal-2", kind: "email", body: null }] });
    expect([...(await lastActivityOf(["deal-1", "deal-2"]))]).toEqual([
      ["deal-1", "Call, Mon 21 Dec: Spoke to Dee"],
      ["deal-2", "Email, Mon 21 Dec"],
    ]);
  });
});

describe("a change to the record", () => {
  it("is a note that leaves when they were last in touch as it was", async () => {
    script("sales_activity", {});
    await noteChange("deal-1", "st-new", "Source set: Phone", ANN);
    expect(written("sales_activity")).toEqual([{ deal_id: "deal-1", stage_id: "st-new", kind: "note", body: "Source set: Phone", logged_by: "p-ann" }]);
    expect(calls).toHaveLength(1);
  });
});
