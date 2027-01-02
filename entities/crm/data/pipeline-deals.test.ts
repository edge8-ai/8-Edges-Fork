import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The door another entity moves its deals through, run through crm's own
// moveDealToStage and loadStageContext (not stand-ins), so a rule in crm that
// such a deal cannot meet shows here. The pipeline is an invented one for
// fitting kitchens, beside the company's own with its Proposal stage.

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) } }));
const announceDealWon = vi.fn(async () => {});
vi.mock("../lib/lifecycle", async () => ({
  getLead: vi.fn(async () => ({ ok: true, lead: null })),
  recordTransition: vi.fn(async () => {}),
  bumpCompanyLifecycle: vi.fn(async () => {}),
  bumpPersonCompanies: vi.fn(async () => {}),
  announceDealWon: (...a: unknown[]) => announceDealWon(...(a as [])),
  becomesWon: (await vi.importActual<typeof import("../lib/lifecycle")>("../lib/lifecycle")).becomesWon,
}));

import { createPipeline, dealsOnPipelineByIds, handOverDeals, moveDealOnPipeline, pipelineWithStages, removeNewDeal, setDealOwnerOnPipeline, setDealSourceOnPipeline } from "./pipeline-deals";

const mover = { email: "bo@example.com", personId: "bo" };
const DEAL = {
  id: "d1",
  title: "Ann's kitchen",
  stage_id: "s-contract",
  status: "open",
  owner_id: "ann",
  person_id: null,
  company_id: null,
  created_at: "2026-11-20T01:00:00Z",
  closed_at: null,
};
const STAGES = [
  { id: "p-proposal", pipeline_id: "pipe-own", name: "Proposal", position: 1, is_won: false, is_lost: false },
  { id: "s-contract", pipeline_id: "pipe-1", name: "Contract sent", position: 2, is_won: false, is_lost: false },
  { id: "s-late", pipeline_id: "pipe-1", name: "Waiting for a date", position: 3, is_won: false, is_lost: false },
  { id: "s-ordered", pipeline_id: "pipe-1", name: "Ordered", position: 4, is_won: true, is_lost: false },
  { id: "s-lost", pipeline_id: "pipe-1", name: "Lost", position: 5, is_won: false, is_lost: true },
];
const at = (stage_id: string) => ({ data: { pipeline_id: "pipe-1", stage_id, amount_cents: 0, expected_close_date: null } });
const written = { data: { person_id: null, company_id: null, amount_usd_cents: null, closed_at: null, owner_id: "ann", title: DEAL.title } };
const ORDERED = { data: { name: "Ordered", is_won: true, is_lost: false, default_probability: null } };
const stageWrite = () => calls.find((c) => c.table === "deals" && c.ops.includes("update"));

beforeEach(() => {
  resetFake();
  announceDealWon.mockClear();
});

describe("moveDealOnPipeline", () => {
  const toOrdered = { dealId: "d1", toStageId: "s-ordered", fromStageId: "s-contract", mover };

  it("wins a deal with no amount, as a win", async () => {
    script("deals", { data: [DEAL] }, at("s-contract"), written);
    script("pipeline_stages", ORDERED, { data: STAGES });

    expect(await moveDealOnPipeline("pipe-1", { ...toOrdered, note: "Everyone signed" })).toEqual({ ok: true });

    expect(stageWrite()?.payloads[0]).toEqual({ stage_id: "s-ordered", stage_moved_by: "bo@example.com", stage_move_note: "Everyone signed" });
    // Written only while it is still where the move was planned from.
    expect(stageWrite()?.filters).toEqual([
      ["eq", "id", "d1"],
      ["eq", "stage_id", "s-contract"],
    ]);
    expect(announceDealWon).toHaveBeenCalledTimes(1);
  });

  // Where Proposal stands on the company's own pipeline says nothing about this
  // one's stages, though both are numbered from the start.
  it("is not asked for an amount because another pipeline has a Proposal stage before it", async () => {
    script("deals", { data: [DEAL] }, at("s-contract"), written);
    script("pipeline_stages", { data: { name: "Waiting for a date", is_won: false, is_lost: false, default_probability: null } }, { data: STAGES });
    expect(await moveDealOnPipeline("pipe-1", { ...toOrdered, toStageId: "s-late" })).toEqual({ ok: true });
  });

  // Two people act at once, say Mark lost and Everyone signed. Each checked its
  // own rules at Contract sent, so the second to write must not land.
  it("refuses, and announces nothing, when the deal left the stage between the check and the write", async () => {
    script("deals", { data: [DEAL] }, at("s-contract"), { data: null }, { data: [{ ...DEAL, stage_id: "s-lost", status: "lost" }] });
    script("pipeline_stages", ORDERED, { data: STAGES });
    expect(await moveDealOnPipeline("pipe-1", toOrdered)).toEqual({ ok: false, error: "It moved to another stage meanwhile. Reload and try again.", moved: false });
    expect(announceDealWon).not.toHaveBeenCalled();
  });

  it("says it is already there, having saved nothing, when what moved it meanwhile took it to this stage", async () => {
    script("deals", { data: [DEAL] }, at("s-contract"), { data: null }, { data: [{ ...DEAL, stage_id: "s-ordered", status: "won" }] });
    script("pipeline_stages", ORDERED, { data: STAGES });
    expect(await moveDealOnPipeline("pipe-1", toOrdered)).toMatchObject({ ok: false, moved: false, alreadyThere: true });
    expect(announceDealWon).not.toHaveBeenCalled();
  });

  it("refuses without writing when the deal is somewhere else as the move starts", async () => {
    script("deals", { data: [DEAL] }, at("s-late"), { data: [{ ...DEAL, stage_id: "s-late" }] });
    script("pipeline_stages", ORDERED, { data: STAGES });
    expect(await moveDealOnPipeline("pipe-1", toOrdered)).toEqual({ ok: false, error: "It moved to another stage meanwhile. Reload and try again.", moved: false });
    expect(stageWrite()).toBeUndefined();
  });

  it("does not find a deal on another pipeline, and asks for it by the pipeline", async () => {
    script("deals", { data: [] });
    expect(await moveDealOnPipeline("pipe-1", toOrdered)).toEqual({ ok: false, error: "That deal was not found.", moved: false });
    expect(calls[0].filters).toContainEqual(["eq", "pipeline_id", "pipe-1"]);
  });
});

describe("the pipeline itself", () => {
  it("is found by its slug with its stages in order, and is null when there is none", async () => {
    script("pipelines", { data: [{ id: "pipe-1", pipeline_stages: [STAGES[3], STAGES[1]] }] }, { data: [] });
    expect((await pipelineWithStages("kitchens"))?.stages.map((s) => s.id)).toEqual(["s-contract", "s-ordered"]);
    expect(await pipelineWithStages("kitchens")).toBeNull();
  });

  it("is made with its stages in the order given", async () => {
    script("pipelines", { data: { id: "pipe-1" } });
    script("pipeline_stages", { data: null });
    expect(await createPipeline({ slug: "kitchens", name: "Kitchens", stages: [{ name: "New", outcome: "open" }, { name: "Ordered", outcome: "won" }] })).toEqual({ ok: true, id: "pipe-1" });
    expect(calls[1].payloads[0]).toEqual([
      { pipeline_id: "pipe-1", name: "New", position: 0, is_won: false, is_lost: false },
      { pipeline_id: "pipe-1", name: "Ordered", position: 1, is_won: true, is_lost: false },
    ]);
  });

  it("is taken back when its stages are refused", async () => {
    script("pipelines", { data: { id: "pipe-1" } }, { data: null });
    script("pipeline_stages", { error: { message: "refused" } });
    expect(await createPipeline({ slug: "kitchens", name: "Kitchens", stages: [] })).toEqual({ ok: false, error: "refused" });
    expect(calls[2]).toMatchObject({ table: "pipelines", filters: [["eq", "id", "pipe-1"]] });
    expect(calls[2].ops).toContain("delete");
  });
});

describe("changing one deal", () => {
  it("reads the deals it is asked for on this pipeline only, newest first", async () => {
    script("deals", { data: [DEAL, { ...DEAL, id: "d2", created_at: "2026-11-21T01:00:00Z" }] });
    expect((await dealsOnPipelineByIds("pipe-1", ["d1", "d2", "d1"])).map((d) => d.id)).toEqual(["d2", "d1"]);
    expect(calls[0].filters).toEqual([["eq", "pipeline_id", "pipe-1"], ["in", "id", ["d1", "d2"]], ["is", "archived_at", null]]);
  });

  it("gives it to someone, and sets its source, while it is live", async () => {
    script("deals", { data: [{ id: "d1" }] }, { data: [{ id: "d1" }] });
    await setDealOwnerOnPipeline("pipe-1", "d1", "bo");
    await setDealSourceOnPipeline("pipe-1", "d1", "Website");
    expect(calls.map((c) => c.payloads[0])).toEqual([{ owner_id: "bo" }, { source: "Website" }]);
    for (const c of calls) expect(c.filters).toEqual([["eq", "pipeline_id", "pipe-1"], ["eq", "id", "d1"], ["is", "archived_at", null]]);
  });

  it("throws when the deal was archived meanwhile, so no history records a change", async () => {
    script("deals", { data: [] });
    await expect(setDealOwnerOnPipeline("pipe-1", "d1", "bo")).rejects.toThrow("no longer live");
  });

  it("hands over every open deal the person holds on this pipeline, and no other", async () => {
    script("deals", { data: [{ id: "d1" }] });
    expect(await handOverDeals("pipe-1", "ann", "bo")).toEqual(["d1"]);
    expect(calls[0].filters).toEqual([
      ["eq", "pipeline_id", "pipe-1"],
      ["eq", "owner_id", "ann"],
      ["eq", "status", "open"],
      ["is", "archived_at", null],
    ]);
  });

  it("takes back a new deal on this pipeline only, and throws when it could not", async () => {
    script("deals", { data: null }, { error: { message: "db down" } });
    await removeNewDeal("pipe-1", "d1");
    expect(calls[0].filters).toEqual([["eq", "pipeline_id", "pipe-1"], ["eq", "id", "d1"]]);
    await expect(removeNewDeal("pipe-1", "d1")).rejects.toThrow("db down");
  });
});
