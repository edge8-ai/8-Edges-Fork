import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { opportunity, PIPELINE } from "./__fixtures__/records";

// The rota: who takes new opportunities, in what order, and who had the last.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const { whoIsOut, peopleHolding } = vi.hoisted(() => ({ whoIsOut: vi.fn(), peopleHolding: vi.fn() }));
vi.mock("@/entities/time-off", () => ({ whoIsOut }));
vi.mock("@/entities/crm", () => ({}));
vi.mock("@/kernel/identity/people-holding", () => ({ peopleHolding }));
const PEOPLE = vi.hoisted(() => ({
  "p-ann": { name: "Ann Example", archived: false },
  "p-bo": { name: "Bo Example", archived: false },
  "p-cy": { name: "Cy Example", archived: false },
  "p-left": { name: "Lee Example", archived: true },
}));
vi.mock("@/kernel/identity/team-people", () => ({ peopleOnRecord: async (ids: string[]) => new Map(ids.flatMap((id) => (id in PEOPLE ? [[id, PEOPLE[id as keyof typeof PEOPLE]]] : []))) }));

const { awayToday, nextInTurn, onRota, saveRota, turnOrders } = await import("./rota");

const TODAY = "2026-11-27";
const row = (person_id: string, kind = "fit", takes_all = false) => ({ kind, person_id, takes_all });
const ANN = { id: "p-ann", name: "Ann Example" };
const BO = { id: "p-bo", name: "Bo Example" };

beforeEach(() => {
  resetFake();
  whoIsOut.mockReset().mockResolvedValue([]);
  peopleHolding.mockReset().mockResolvedValue(["p-ann", "p-bo", "p-left"]);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("who is on it", () => {
  it("is each kind's people by name, and the one chosen to take every new one", async () => {
    script("sales_rota", { data: [row("p-bo"), row("p-ann", "fit", true), row("p-bo", "care")] });
    expect(await onRota(PIPELINE)).toEqual({ fit: { people: [ANN, BO], chosen: "p-ann" }, care: { people: [BO], chosen: null } });
    expect(peopleHolding).toHaveBeenCalledWith("sales.work");
    expect(calls[0].filters).toEqual([["eq", "profile_id", "profile-1"]]);
  });

  it("leaves out anyone who has left, no longer works in Sales, or is on a kind the profile dropped", async () => {
    script("sales_rota", { data: [row("p-left", "fit", true), row("p-cy"), row("p-ann", "repairs")] });
    expect(await onRota(PIPELINE)).toEqual({ fit: { people: [], chosen: null }, care: { people: [], chosen: null } });
  });
});

describe("whose turn it is", () => {
  const rota = { fit: { people: [ANN, BO], chosen: null }, care: { people: [BO], chosen: null } };

  it("comes after whoever has the newest one of the kind", () => {
    expect(turnOrders(rota, [opportunity({ ownerId: "p-bo" }), opportunity({ dealId: "deal-0", ownerId: "p-ann" })])).toEqual({
      fit: { people: ["p-ann", "p-bo"], last: "p-bo" },
      care: { people: ["p-bo"], last: null },
    });
  });

  it("is not used up by one that went to the person its customer asked for", () => {
    const asked = opportunity({ ownerId: "p-bo", details: { asked_for_person_id: "p-bo" } });
    expect(turnOrders(rota, [asked, opportunity({ dealId: "deal-0", subjectId: "sub-2", ownerId: "p-ann" })]).fit.last).toBe("p-ann");
  });

  it("is named on the form, with who is in to be asked for", async () => {
    script("sales_rota", { data: [row("p-ann"), row("p-bo"), row("p-ann", "care")] });
    whoIsOut.mockResolvedValue([{ personId: "p-ann" }]);
    expect(await nextInTurn(PIPELINE, [], TODAY)).toEqual({ fit: { next: "Bo Example", people: [BO] }, care: { next: null, people: [] } });
  });
});

describe("who is away", () => {
  it("is nobody when leave cannot be read, so a new one still goes to somebody", async () => {
    whoIsOut.mockResolvedValue(null);
    expect(await awayToday(TODAY)).toEqual([]);
    expect(console.error).toHaveBeenCalled();
  });
});

describe("saving it", () => {
  it("stands the last one chosen down first, then saves the list and takes the rest off", async () => {
    script("sales_rota", {}, {}, {});
    expect(await saveRota(PIPELINE, "fit", ["p-ann", "p-bo", "p-ann"], "p-bo")).toEqual({ ok: true });
    const [standDown, save, takeOff] = calls;
    expect(standDown.payloads).toEqual([{ takes_all: false }]);
    expect(standDown.filters).toEqual([["eq", "profile_id", "profile-1"], ["eq", "kind", "fit"], ["eq", "takes_all", true]]);
    expect(save.payloads[0]).toEqual([
      { profile_id: "profile-1", kind: "fit", person_id: "p-ann", takes_all: false },
      { profile_id: "profile-1", kind: "fit", person_id: "p-bo", takes_all: true },
    ]);
    expect(save.options[0]).toEqual({ onConflict: "profile_id,kind,person_id" });
    expect(takeOff.ops[0]).toBe("delete");
    expect(takeOff.filters).toEqual([["eq", "profile_id", "profile-1"], ["eq", "kind", "fit"], ["not", "person_id", "in", "(p-ann,p-bo)"]]);
  });

  it("may empty a kind's, of that kind alone", async () => {
    script("sales_rota", {}, {});
    expect(await saveRota(PIPELINE, "care", [], null)).toEqual({ ok: true });
    expect(calls[1].filters).toEqual([["eq", "profile_id", "profile-1"], ["eq", "kind", "care"]]);
  });

  it.each<[string, string, string[], string | null, string]>([
    ["a kind the profile does not have", "repairs", [], null, "Pick a kind."],
    ["someone chosen who is not on it", "fit", ["p-ann"], "p-bo", "Whoever takes every new one is on the rota too."],
    ["someone who cannot work in Sales", "fit", ["p-cy"], null, "Someone on the list cannot work in Sales. Give them the role first."],
  ])("refuses %s, writing nothing", async (_, kind, ids, chosen, error) => {
    expect(await saveRota(PIPELINE, kind, ids, chosen)).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });
});
