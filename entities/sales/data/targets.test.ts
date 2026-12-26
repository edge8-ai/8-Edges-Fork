import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { profileWith } from "../lib/__fixtures__/profile";
import { pipelineOf } from "./__fixtures__/records";
import { saveTargets, targetsFor, type TargetEntry } from "./targets";

// A month's targets, for each kind the company sells and never for a person.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});

const PIPELINE = pipelineOf(profileWith({ countedStages: ["quoted"] }));
const save = (entries: TargetEntry[], month = "2026-11") => saveTargets(PIPELINE, month, entries, "p-ann");

beforeEach(() => resetFake());

describe("targetsFor", () => {
  it("answers every kind's, for wins and each counted stage, null where none is set", async () => {
    script("sales_targets", { data: [{ kind: "fit", measure: "won", figure: 4 }, { kind: "care", measure: "quoted", figure: 0 }, { kind: "fit", measure: "survey", figure: 9 }] });
    expect(await targetsFor(PIPELINE, "2026-11")).toEqual({ fit: { won: 4, quoted: null }, care: { won: null, quoted: 0 } });
    expect(calls[0].filters).toEqual([["eq", "profile_id", "profile-1"], ["eq", "month", "2026-11-01"]]);
  });
});

describe("saveTargets", () => {
  it("saves the figures given, clears one left blank, and keeps no person on any", async () => {
    script("sales_targets", {}, {});
    expect(await save([{ kind: "fit", measure: "won", figure: 5 }, { kind: "care", measure: "quoted", figure: null }])).toEqual({ ok: true });
    expect(calls[0].payloads[0]).toEqual([{ profile_id: "profile-1", kind: "fit", month: "2026-11-01", measure: "won", figure: 5, set_by: "p-ann" }]);
    expect(calls[0].options[0]).toEqual({ onConflict: "profile_id,kind,month,measure" });
    expect(calls[1].ops[0]).toBe("delete");
    expect(calls[1].filters).toEqual([["eq", "profile_id", "profile-1"], ["eq", "month", "2026-11-01"], ["eq", "kind", "care"], ["eq", "measure", "quoted"]]);
  });

  it.each<[string, TargetEntry, string, string]>([
    ["a month that is not one", { kind: "fit", measure: "won", figure: 1 }, "2026-13", "Pick a month."],
    ["a kind the profile does not have", { kind: "repairs", measure: "won", figure: 1 }, "2026-11", "Pick a target from the list."],
    ["a stage nobody counts", { kind: "fit", measure: "survey", figure: 1 }, "2026-11", "Pick a target from the list."],
    ["half of one", { kind: "fit", measure: "won", figure: 1.5 }, "2026-11", "A target is a whole number from 0 to 999."],
    ["more than the page can hold", { kind: "fit", measure: "won", figure: 1000 }, "2026-11", "A target is a whole number from 0 to 999."],
  ])("refuses %s, writing nothing", async (_, entry, month, error) => {
    expect(await save([entry], month)).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });
});
