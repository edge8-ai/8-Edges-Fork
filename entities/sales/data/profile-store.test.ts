import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { PROFILE_DOCUMENT } from "../lib/__fixtures__/profile";
import { dealRow } from "./__fixtures__/records";

// The stored profiles: checked at every read as well as every write, saved only
// over the version the editor opened, and never in a way that hides an
// opportunity from every screen.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const crm = vi.hoisted(() => ({ createPipeline: vi.fn(), dealsOnPipeline: vi.fn(), pipelineWithStages: vi.fn() }));
vi.mock("@/entities/crm", () => crm);

const { listSalesProfiles, PROFILE_CHANGED, readSalesProfile, saveSalesProfile, startSalesPipeline } = await import("./profile-store");
const { loadPipeline, SalesNotReady, stageById, stageByKey } = await import("./pipeline");

const STAGES = PROFILE_DOCUMENT.stages.map((s, position) => ({ id: `st-${s.key}`, name: s.name, position, is_won: s.outcome === "won", is_lost: s.outcome === "lost" }));
const ROW = { id: "profile-1", pipeline_id: "pipe", name: "Kitchens", version: 3, saved_by: "p-ann", saved_at: "2026-11-01T02:00:00Z" };
const stored = (document: unknown = PROFILE_DOCUMENT) => script("sales_profiles", { data: [{ ...ROW, document }] });
const write = () => calls.find((c) => c.table === "sales_profiles" && c.payloads.length > 0);
const without = (list: readonly { key: string }[], key: string) => list.filter((x) => x.key !== key);

beforeEach(() => {
  resetFake();
  for (const f of Object.values(crm)) f.mockReset();
  crm.pipelineWithStages.mockResolvedValue({ id: "pipe", stages: STAGES });
  crm.dealsOnPipeline.mockResolvedValue([]);
});

describe("reading them", () => {
  it("lists each by name without its document", async () => {
    script("sales_profiles", { data: [ROW] });
    expect(await listSalesProfiles()).toEqual([{ id: "profile-1", pipelineId: "pipe", name: "Kitchens", version: 3, savedBy: "p-ann", savedAt: ROW.saved_at }]);
  });

  it("answers the profile, or what is wrong with what is stored, or null", async () => {
    stored();
    expect(await readSalesProfile("profile-1")).toMatchObject({ version: 3, problems: null, profile: { pipeline: "kitchens" } });
    stored({ pipeline: "kitchens" });
    const broken = await readSalesProfile("profile-1");
    expect(broken).toMatchObject({ profile: null });
    expect(broken?.problems?.length).toBeGreaterThan(0);
    script("sales_profiles", { data: [] });
    expect(await readSalesProfile("nope")).toBeNull();
  });
});

describe("the pipeline a profile runs on", () => {
  it("is the profile with crm's stages, each found by its key or its id", async () => {
    stored();
    const pipeline = await loadPipeline("profile-1");
    expect(pipeline).toMatchObject({ id: "pipe", profileId: "profile-1" });
    expect(stageByKey(pipeline, "quoted")).toEqual({ id: "st-quoted", key: "quoted", name: "Quoted" });
    expect(stageById(pipeline, "st-lost")?.key).toBe("lost");
    expect(stageById(pipeline, null)).toBeNull();
    expect(() => stageByKey(pipeline, "visit")).toThrow(SalesNotReady);
  });

  it("is not ready, rather than half there, when anything does not fit", async () => {
    script("sales_profiles", { data: [] });
    await expect(loadPipeline("nope")).rejects.toThrow("there is no such profile");
    stored({ pipeline: "kitchens" });
    await expect(loadPipeline("profile-1")).rejects.toThrow(SalesNotReady);
    stored();
    crm.pipelineWithStages.mockResolvedValue({ id: "another", stages: STAGES });
    await expect(loadPipeline("profile-1")).rejects.toThrow("is not the one this profile was started on");
    stored();
    crm.pipelineWithStages.mockResolvedValue({ id: "pipe", stages: STAGES.filter((s) => s.name !== "Quoted") });
    await expect(loadPipeline("profile-1")).rejects.toThrow("Quoted");
  });
});

describe("starting one", () => {
  const start = (document: unknown = PROFILE_DOCUMENT, name = " Kitchens ") => startSalesPipeline({ name, document, savedBy: "p-ann" });
  beforeEach(() => {
    crm.pipelineWithStages.mockResolvedValue(null);
    crm.createPipeline.mockResolvedValue({ ok: true, id: "pipe" });
    script("sales_profiles", { data: { id: "profile-1" } });
  });

  it("makes the pipeline in crm with the profile's stages, then keeps the profile on it", async () => {
    expect(await start()).toEqual({ ok: true, id: "profile-1" });
    expect(crm.createPipeline).toHaveBeenCalledWith(expect.objectContaining({ slug: "kitchens", name: "Kitchens" }));
    expect(crm.createPipeline.mock.calls[0][0].stages.map((s: { name: string }) => s.name)).toEqual(PROFILE_DOCUMENT.stages.map((s) => s.name));
    expect(write()?.payloads[0]).toMatchObject({ pipeline_id: "pipe", name: "Kitchens", saved_by: "p-ann" });
  });

  it("uses a pipeline left by a start that stopped half way, when it has every stage", async () => {
    crm.pipelineWithStages.mockResolvedValue({ id: "pipe", stages: STAGES });
    expect(await start()).toEqual({ ok: true, id: "profile-1" });
    expect(crm.createPipeline).not.toHaveBeenCalled();
    crm.pipelineWithStages.mockResolvedValue({ id: "pipe", stages: [] });
    expect(await start()).toMatchObject({ ok: false });
  });

  it("is refused for a document that does not pass, no name, or a pipeline crm did not make, keeping nothing", async () => {
    expect(await start({})).toMatchObject({ ok: false });
    expect(await start(PROFILE_DOCUMENT, " ")).toEqual({ ok: false, problems: ["Give it a name."] });
    crm.createPipeline.mockResolvedValue({ ok: false, error: "duplicate key" });
    expect(await start()).toEqual({ ok: false, problems: ["duplicate key"] });
    expect(write()).toBeUndefined();
  });

  it("says when the pipeline has a profile already", async () => {
    resetFake();
    script("sales_profiles", { error: { message: "duplicate key", code: "23505" } as { message: string } });
    expect(await start()).toEqual({ ok: false, problems: ['The pipeline "kitchens" has a profile already.'] });
  });
});

describe("saving an edit", () => {
  const save = (document: unknown = PROFILE_DOCUMENT, opened = 3) => saveSalesProfile("profile-1", opened, { name: "Kitchens", document, savedBy: "p-bo" });
  const inUse = (kind = "fit") => script("sales_opportunities", { data: [{ deal_id: "deal-1", kind }] });

  it("goes over the version the editor opened, and only that one", async () => {
    stored();
    inUse();
    script("sales_profiles", { data: [{ version: 4 }] });
    expect(await save()).toEqual({ ok: true, version: 4 });
    expect(write()?.payloads[0]).toMatchObject({ version: 4, saved_by: "p-bo" });
    expect(write()?.filters).toEqual([["eq", "id", "profile-1"], ["eq", "version", 3]]);
  });

  it("is refused when someone else saved it first", async () => {
    stored();
    inUse();
    script("sales_profiles", { data: [] });
    expect(await save(PROFILE_DOCUMENT, 2)).toEqual({ ok: false, problems: [PROFILE_CHANGED] });
  });

  it("is refused when it drops a kind or a stage opportunities still have", async () => {
    crm.dealsOnPipeline.mockResolvedValue([dealRow({ stage_id: "st-waiting" })]);
    stored();
    inUse("care");
    // Everything that names the kind goes with it, so the opportunity is the only thing in the way.
    const noCare = {
      ...PROFILE_DOCUMENT,
      stages: PROFILE_DOCUMENT.stages.map((s) => (s.key === "contract" ? { ...s, words: undefined } : s)),
      kinds: without(PROFILE_DOCUMENT.kinds, "care"),
      lostReasons: PROFILE_DOCUMENT.lostReasons.filter((r) => r.name !== "Kept their old plan"),
    };
    expect(await save(noCare)).toEqual({
      ok: false,
      problems: ['The kind "care" still has 1 opportunity, so it stays.'],
    });
    stored();
    inUse();
    const noWaiting = {
      ...PROFILE_DOCUMENT,
      stages: without(PROFILE_DOCUMENT.stages, "waiting"),
      kinds: PROFILE_DOCUMENT.kinds.map((k) => ({ ...k, climbs: k.climbs.filter((c) => c !== "waiting") })),
      requirements: PROFILE_DOCUMENT.requirements.filter((r) => r.at !== "waiting"),
    };
    expect(await save(noWaiting)).toEqual({ ok: false, problems: ['The stage "Waiting for a date" still has 1 opportunity. Move them first.'] });
    expect(write()).toBeUndefined();
  });

  it("is refused for another pipeline, a stage crm does not have, or a profile that is gone", async () => {
    stored();
    crm.pipelineWithStages.mockResolvedValueOnce({ id: "another", stages: STAGES });
    expect(await save()).toEqual({ ok: false, problems: ["A profile stays on the pipeline it was started on."] });
    stored();
    crm.pipelineWithStages.mockResolvedValueOnce({ id: "pipe", stages: STAGES.slice(1) });
    expect(await save()).toMatchObject({ ok: false });
    script("sales_profiles", { data: [] });
    expect(await save()).toEqual({ ok: false, problems: ["That profile was not found."] });
  });
});
