import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { opportunity, PIPELINE } from "./__fixtures__/records";
import type { OnRota } from "./rota";

// Changing the record itself: the source, who holds it, the next contact and
// the company's own fields. Each is checked, saved, and written in the history.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const crm = vi.hoisted(() => ({ handOverDeals: vi.fn(), setDealOwnerOnPipeline: vi.fn(), setDealSourceOnPipeline: vi.fn() }));
vi.mock("@/entities/crm", () => crm);
const { read, all, noteChange } = vi.hoisted(() => ({ read: vi.fn(), all: vi.fn(), noteChange: vi.fn() }));
vi.mock("./opportunities", () => ({ readOpportunity: read, opportunitiesOn: all, OPPORTUNITY_NOT_FOUND: "That opportunity was not found." }));
vi.mock("./activity", () => ({ noteChange }));
const NAMES = vi.hoisted(() => ({ "p-ann": "Ann Example", "p-bo": "Bo Example" }) as Record<string, string>);
vi.mock("@/kernel/identity/team-people", () => ({ peopleOnRecord: async (ids: string[]) => new Map(ids.flatMap((id) => (NAMES[id] ? [[id, { name: NAMES[id], archived: false }]] : []))) }));
vi.mock("./rota", () => ({
  onRota: async (): Promise<OnRota> => ({
    fit: { people: [{ id: "p-ann", name: "Ann Example" }, { id: "p-bo", name: "Bo Example" }], chosen: null },
    care: { people: [], chosen: null },
  }),
}));

const { handOver, holders, setField, setNextContact, setRep, setSource } = await import("./record");

const CY = { personId: "p-cy" };
const written = () => calls.find((c) => c.table === "sales_opportunities")?.payloads[0];

beforeEach(() => {
  resetFake();
  for (const f of [...Object.values(crm), read, all, noteChange]) f.mockReset().mockResolvedValue(undefined);
  read.mockResolvedValue(opportunity());
  script("sales_opportunities", { data: [{ deal_id: "deal-1" }] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the source", () => {
  const referred = { source: "Referral", referrer_name: "Bo Example", referrer_person_id: "p-bo" };

  it("changes on the deal and the opportunity, and lets go of the teammate who referred them", async () => {
    read.mockResolvedValue(opportunity({ details: referred }));
    const note = "Source changed: Referral (referred by Bo Example) → Website";
    expect(await setSource("deal-1", { source: "Website", referrer: "" }, CY)).toEqual({ ok: true, message: note });
    expect(crm.setDealSourceOnPipeline).toHaveBeenCalledWith("pipe", "deal-1", "Website");
    expect(written()).toEqual({ source: "Website", referrer_name: null, referrer_person_id: null });
    expect(noteChange).toHaveBeenCalledWith("deal-1", "st-new", note, CY);
  });

  it("lets go of them too when only who referred them changes", async () => {
    read.mockResolvedValue(opportunity({ details: referred }));
    await setSource("deal-1", { source: "Referral", referrer: "Fay Example" }, CY);
    expect(written()).toMatchObject({ referrer_name: "Fay Example", referrer_person_id: null });
  });

  it("writes nothing when nothing changed", async () => {
    read.mockResolvedValue(opportunity({ details: referred }));
    expect(await setSource("deal-1", { source: "Referral", referrer: "Bo Example" }, CY)).toEqual({ ok: true, message: null });
    expect(crm.setDealSourceOnPipeline).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("writes nothing on the opportunity when the deal's could not be saved", async () => {
    crm.setDealSourceOnPipeline.mockRejectedValue(new Error("permission denied for table deals"));
    expect(await setSource("deal-1", { source: "Phone", referrer: "" }, CY)).toEqual({ ok: false, error: "The change was not saved. Please try again." });
    expect(written()).toBeUndefined();
    expect(noteChange).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("who has it", () => {
  it("changes to someone on the kind's rota, in the kind's own word for them", async () => {
    expect(await setRep("deal-1", "p-bo", CY)).toEqual({ ok: true, message: "Designer changed: Ann Example → Bo Example" });
    expect(crm.setDealOwnerOnPipeline).toHaveBeenCalledWith("pipe", "deal-1", "p-bo");
    expect(noteChange).toHaveBeenCalledWith("deal-1", "st-new", "Designer changed: Ann Example → Bo Example", CY);
  });

  it("is set where nobody had it, and says when who had it is off the record", async () => {
    read.mockResolvedValue(opportunity({ ownerId: null }));
    expect(await setRep("deal-1", "p-bo", CY)).toMatchObject({ message: "Designer set: Bo Example" });
    read.mockResolvedValue(opportunity({ ownerId: "p-gone" }));
    expect(await setRep("deal-1", "p-bo", CY)).toMatchObject({ message: "Designer changed: Someone no longer on record → Bo Example" });
  });

  it("writes nothing when they have it already", async () => {
    expect(await setRep("deal-1", "p-ann", CY)).toEqual({ ok: true, message: null });
    expect(crm.setDealOwnerOnPipeline).not.toHaveBeenCalled();
  });

  it.each([
    ["someone not on the rota", {}, "p-cy", "Pick someone on the designer rota."],
    ["one that is won", { stage: "ordered" }, "p-bo", "A won or lost opportunity stays with whoever has it."],
  ])("is refused for %s", async (_, at, to, error) => {
    read.mockResolvedValue(opportunity(at));
    expect(await setRep("deal-1", to, CY)).toEqual({ ok: false, error });
    expect(crm.setDealOwnerOnPipeline).not.toHaveBeenCalled();
  });

  it("says when the deal could not be saved", async () => {
    crm.setDealOwnerOnPipeline.mockRejectedValue(new Error("nothing matched"));
    expect(await setRep("deal-1", "p-bo", CY)).toEqual({ ok: false, error: "The change was not saved. Please try again." });
    expect(noteChange).not.toHaveBeenCalled();
  });
});

describe("the next contact", () => {
  it("moves to a day someone names", async () => {
    expect(await setNextContact("deal-1", "2026-12-04", CY, "2026-11-27")).toEqual({ ok: true, message: "Next contact set by hand: Fri 4 Dec." });
    expect(written()).toEqual({ next_follow_up_on: "2026-12-04" });
  });

  it("is refused for a day gone by, writing nothing", async () => {
    expect(await setNextContact("deal-1", "2026-11-26", CY, "2026-11-27")).toEqual({ ok: false, error: "Pick today or a later day." });
    expect(calls).toEqual([]);
  });
});

describe("the company's own fields", () => {
  it("are kept beside the others, over the fields as they were read", async () => {
    read.mockResolvedValue(opportunity({ details: { fields: { drawings: "https://example.test/plan" } } }));
    expect(await setField("deal-1", "quote", " €12,500 ", CY)).toEqual({ ok: true, value: 1_250_000 });
    expect(written()).toEqual({ fields: { drawings: "https://example.test/plan", quote: 1_250_000 } });
    expect(calls[0].filters).toEqual([["eq", "deal_id", "deal-1"], ["eq", "updated_at", "2026-11-25T02:00:00.000Z"]]);
    expect(noteChange).toHaveBeenCalledWith("deal-1", "st-new", "Quote set by hand: €12,500.", CY);
  });

  it("are ticked and cleared", async () => {
    expect(await setField("deal-1", "signed", true, CY)).toEqual({ ok: true, value: true });
    expect(noteChange).toHaveBeenLastCalledWith("deal-1", "st-new", "Signed set by hand: yes.", CY);
    read.mockResolvedValue(opportunity({ details: { fields: { signed: true, quote: 1 } } }));
    script("sales_opportunities", { data: [{ deal_id: "deal-1" }] });
    expect(await setField("deal-1", "signed", false, CY)).toEqual({ ok: true, value: null });
    expect(calls.at(-1)?.payloads[0]).toEqual({ fields: { quote: 1 } });
    expect(noteChange).toHaveBeenLastCalledWith("deal-1", "st-new", "Signed cleared.", CY);
  });

  it("are refused when someone changed the opportunity meanwhile, so neither change is lost", async () => {
    resetFake();
    script("sales_opportunities", { data: [] });
    expect(await setField("deal-1", "quote", "12500", CY)).toEqual({ ok: false, error: "Someone changed it meanwhile. Reload and try again." });
    expect(noteChange).not.toHaveBeenCalled();
  });

  it("write nothing for the value there is, a field there is not, or a value that is not its kind", async () => {
    read.mockResolvedValue(opportunity({ details: { fields: { quote: 1_250_000 } } }));
    expect(await setField("deal-1", "quote", "12500", CY)).toEqual({ ok: true, value: 1_250_000 });
    expect(await setField("deal-1", "paint", "blue", CY)).toEqual({ ok: false, error: "Pick a field." });
    expect(await setField("deal-1", "quote", "a lot", CY)).toMatchObject({ ok: false });
    expect(calls).toEqual([]);
  });
});

describe("handing over", () => {
  it("moves one person's open ones to someone on a rota, noting it on each that moved", async () => {
    all.mockResolvedValue([opportunity(), opportunity({ dealId: "deal-2", kind: "care" }), opportunity({ dealId: "deal-3", stage: "ordered" }), opportunity({ dealId: "deal-4", ownerId: "p-bo" })]);
    crm.handOverDeals.mockResolvedValue(["deal-2"]);
    script("sales_activity", {});
    expect(await handOver(PIPELINE, "p-ann", "p-bo", CY)).toEqual({ ok: true, moved: 1 });
    expect(crm.handOverDeals).toHaveBeenCalledWith("pipe", "p-ann", "p-bo");
    expect(calls.find((c) => c.table === "sales_activity")?.payloads[0]).toEqual([
      { deal_id: "deal-2", stage_id: "st-new", kind: "note", body: "Account manager changed: Ann Example → Bo Example", logged_by: "p-cy" },
    ]);
  });

  it("is refused to themselves, and to someone on no rota", async () => {
    expect(await handOver(PIPELINE, "p-ann", "p-ann", CY)).toEqual({ ok: false, error: "Choose two different people." });
    expect(await handOver(PIPELINE, "p-ann", "p-cy", CY)).toEqual({ ok: false, error: "Hand over to someone on a rota." });
    expect(crm.handOverDeals).not.toHaveBeenCalled();
  });

  it("is offered for everyone with an open one, by name and with no count", async () => {
    all.mockResolvedValue([opportunity({ ownerId: "p-gone" }), opportunity({ ownerId: "p-bo" }), opportunity(), opportunity(), opportunity({ ownerId: null }), opportunity({ ownerId: "p-cy", stage: "lost" })]);
    expect(await holders(PIPELINE)).toEqual([
      { id: "p-ann", name: "Ann Example" },
      { id: "p-bo", name: "Bo Example" },
      { id: "p-gone", name: "Someone no longer on record" },
    ]);
  });
});
