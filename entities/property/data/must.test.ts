import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { mustRow as row } from "../lib/__fixtures__/must";
import { readEveryMustDo, readMustDoAt, readMustDos, readNoOwnerMustDos, readPersonMustDos } from "./must";

beforeEach(() => resetFake());

const filtersOf = (table: string) => calls.filter((c) => c.table === table).map((c) => c.filters);

describe("readMustDos", () => {
  it("reads one person's must dos from property_must_do only", async () => {
    script("property_must_do", { data: [row("a"), row("b", { state: "soon" })] });

    const m = await readMustDos({ ownerIds: ["m-1"], backstop: false, includeShadow: true });

    expect(filtersOf("property_must_do")).toEqual([[["in", "owner_member_id", ["m-1"]]]]);
    expect(calls).toHaveLength(1);
    expect([m.due.length, m.soon.length]).toEqual([1, 1]);
  });

  it("never reads a rule still in shadow for someone who may not see it", async () => {
    script("property_must_do", { data: [] }, { data: [] });

    await readMustDos({ ownerIds: ["m-1"], backstop: true, includeShadow: false });

    expect(filtersOf("property_must_do")).toHaveLength(2);
    for (const filters of filtersOf("property_must_do")) expect(filters).toContainEqual(["eq", "rule_status", "live"]);
  });

  it("marks the list as shadow when a shadow row is shown", async () => {
    script("property_must_do", { data: [row("shadow", { rule_status: "shadow" })] });
    const m = await readMustDos({ ownerIds: ["m-1"], backstop: false, includeShadow: true });
    expect(filtersOf("property_must_do")[0]).not.toContainEqual(["eq", "rule_status", "live"]);
    expect([m.shadow, m.due[0].shadow]).toEqual([true, true]);
  });

  it("leaves out a tenant far behind with no arrears task: that is a record to correct", async () => {
    script("property_must_do", {
      data: [row("stale", { days_behind: 400 }), row("tasked", { days_behind: 120, task_id: "task-1" }), row("recent", { days_behind: 30 })],
    });
    const m = await readMustDos({ ownerIds: ["m-1"], backstop: false, includeShadow: true });
    expect(m.due.map((d) => d.id).sort()).toEqual(["recent", "tasked"]);
  });

  it("gives someone who covers every old one, whoever owns it, and one of their own only once", async () => {
    const old = row("x", { rule_key: "final_report", for_backstop: true, owner_member_id: "m-9" });
    const mine = row("y", { rule_key: "final_report", for_backstop: true });
    script("property_must_do", { data: [mine] }, { data: [old, mine] });

    const m = await readMustDos({ ownerIds: ["m-1"], backstop: true, includeShadow: true });

    expect(filtersOf("property_must_do")[1]).toEqual([["eq", "for_backstop", true]]);
    expect(m.due.map((d) => d.id).sort()).toEqual(["x", "y"]);
  });

  it("reads nothing for nobody", async () => {
    const m = await readMustDos({ ownerIds: [], backstop: false, includeShadow: true });
    expect(calls).toEqual([]);
    expect(m).toEqual({ due: [], soon: [], paused: [], waiting: [], shadow: false });
  });

  it("raises when the read fails, so a failure never reads as nothing to do", async () => {
    script("property_must_do", { error: { message: "permission denied" } });
    await expect(readMustDos({ ownerIds: ["m-1"], backstop: false, includeShadow: true })).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("readNoOwnerMustDos", () => {
  it("reads the ones on a property nobody manages", async () => {
    script("property_must_do", { data: [row("n", { owner_member_id: null })] });
    expect((await readNoOwnerMustDos()).due.map((d) => d.id)).toEqual(["n"]);
    expect(filtersOf("property_must_do")).toEqual([[["is", "owner_member_id", null]]]);
  });
});

describe("readEveryMustDo", () => {
  it("reads every one, tried-out rules and every state included, but not a record to correct", async () => {
    script("property_must_do", { data: [row("a", { state: "paused" }), row("b", { rule_status: "shadow" }), row("stale", { days_behind: 400 })] });
    expect((await readEveryMustDo()).map((m) => [m.id, m.state, m.shadow])).toEqual([
      ["a", "paused", false],
      ["b", "due", true],
    ]);
    expect(filtersOf("property_must_do")).toEqual([[]]);
  });

  it("reads past the first page", async () => {
    script("property_must_do", { data: Array.from({ length: 1000 }, (_, i) => row(`m-${i}`)) }, { data: [row("last")] });
    expect(await readEveryMustDo()).toHaveLength(1001);
  });
});

describe("readMustDoAt", () => {
  it("finds one must do at one stage, in any state, or nothing once it is gone", async () => {
    script("property_must_do", { data: [row("a", { stage: 2, state: "waiting" })] }, { data: [] });
    expect(await readMustDoAt("a", 2)).toMatchObject({ id: "a", stage: 2, state: "waiting" });
    expect(filtersOf("property_must_do")[0]).toEqual([["eq", "must_id", "a"], ["eq", "stage", 2]]);
    expect(await readMustDoAt("a", 1)).toBeNull();
  });

  it("raises a failed read, so it never passes for one that is cleared", async () => {
    script("property_must_do", { error: { message: "timeout" } });
    await expect(readMustDoAt("a", 1)).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("readPersonMustDos", () => {
  /** One person's page: the rules as they stand, the person's groups, the groups that cover, and the pods. */
  const page = (o: { rules?: [string, "shadow" | "live"][]; groups?: string[]; covers?: string[]; pods?: [string, string][] }) => {
    script("property_rules", { data: (o.rules ?? [["arrears", "live"]]).map(([rule_key, status]) => ({ rule_key, status })) });
    script("property_members", { data: [{ groups: o.groups ?? ["Blue Team"] }] });
    script("property_groups", { data: (o.covers ?? ["Office"]).map((name) => ({ name })) });
    script("property_pods", { data: (o.pods ?? []).map(([pod, member_id]) => ({ pod, member_id })) });
  };

  it("shows Must do when a rule is visible to the viewer, even with nothing due", async () => {
    page({ rules: [["arrears", "shadow"]] });
    script("property_must_do", { data: [] });
    const p = await readPersonMustDos("m-1", { includeShadow: true });
    expect(p.shown).toBe(true);
    expect(p.must.due).toEqual([]);
    // In no pod: only their own, and no switch.
    expect(p.podSwitch).toBeNull();
  });

  it("leaves Must do off a manager's page while every rule is in shadow, and reads no rows", async () => {
    page({ rules: [["arrears", "shadow"]] });
    const p = await readPersonMustDos("m-1", { includeShadow: false });
    expect(p).toMatchObject({ shown: false, owners: [], liveRules: [], backstop: false });
    expect(calls.some((c) => c.table === "property_must_do")).toBe(false);
  });

  it("leaves Must do off when the only current rule is the bond's, which is never a must do", async () => {
    page({ rules: [["bond_open", "live"]] });
    expect((await readPersonMustDos("m-1", { includeShadow: false })).shown).toBe(false);
    expect(calls.some((c) => c.table === "property_must_do")).toBe(false);
  });

  it("names whose property a row is for someone who covers", async () => {
    page({ groups: ["Office", "Blue Team"] });
    script("property_must_do", { data: [] }, { data: [row("x", { rule_key: "final_report", for_backstop: true, owner_member_id: "m-9" })] });
    script("property_who", { data: [{ member_id: "m-9", name: "Noor" }] });
    const p = await readPersonMustDos("m-1", { includeShadow: false });
    expect(p.must.due[0].ownerName).toBe("Noor");
    expect(p.backstop).toBe(true);
  });

  it("says the row is another manager's when that login has no name", async () => {
    page({ groups: ["Office"] });
    script("property_must_do", { data: [] }, { data: [row("x", { for_backstop: true, owner_member_id: "m-9" })] });
    script("property_who", { data: [{ member_id: "m-9", name: null }] });
    expect((await readPersonMustDos("m-1", { includeShadow: false })).must.due[0].ownerName).toBe("Another manager");
  });

  describe("pods", () => {
    const pods: [string, string][] = [["Mika and Noor", "m-1"], ["Mika and Noor", "m-3"], ["Tove", "m-7"]];

    it("shows the pod's must dos together, naming whose each one is, and counts both", async () => {
      page({ pods });
      script("property_must_do", { data: [row("a"), row("b", { owner_member_id: "m-3" }), row("c", { owner_member_id: "m-3", state: "soon" })] });
      script("property_who", { data: [{ member_id: "m-1", name: "Mika" }, { member_id: "m-3", name: "Noor" }] });

      const p = await readPersonMustDos("m-1", { includeShadow: false, scope: "pod" });

      expect(filtersOf("property_must_do")[0]).toContainEqual(["in", "owner_member_id", ["m-1", "m-3"]]);
      expect(p.podSwitch).toEqual({ scope: "pod", mineDue: 1, podDue: 2 });
      expect(p.must.due.map((m) => [m.id, m.ownerName])).toEqual([["a", "Mika"], ["b", "Noor"]]);
      expect(p.must.soon[0].ownerName).toBe("Noor");
      // The property's manager still owns it.
      expect(p.must.due[1].ownerId).toBe("m-3");
      expect(p.owners).toEqual(["m-1", "m-3"]);
    });

    it("shows only the person's own under Mine, still counting the pod's for the switch", async () => {
      page({ pods });
      script("property_must_do", { data: [row("a"), row("b", { owner_member_id: "m-3" })] });
      const p = await readPersonMustDos("m-1", { includeShadow: false });
      expect(p.podSwitch).toEqual({ scope: "mine", mineDue: 1, podDue: 2 });
      expect(p.must.due.map((m) => [m.id, m.ownerName])).toEqual([["a", null]]);
      expect(p.owners).toEqual(["m-1"]);
      expect(calls.some((c) => c.table === "property_who")).toBe(false);
    });

    it("keeps what the person covers for under Mine", async () => {
      page({ groups: ["Office"], pods });
      script("property_must_do", { data: [row("b", { owner_member_id: "m-3" })] }, { data: [row("x", { for_backstop: true, owner_member_id: "m-9" })] });
      script("property_who", { data: [{ member_id: "m-9", name: "Tove" }] });
      const p = await readPersonMustDos("m-1", { includeShadow: false });
      expect(p.must.due.map((m) => m.id)).toEqual(["x"]);
      expect(p.podSwitch).toEqual({ scope: "mine", mineDue: 1, podDue: 2 });
    });

    it("has no switch for a pod of one", async () => {
      page({ pods: [["Tove", "m-1"]] });
      script("property_must_do", { data: [row("a")] });
      const p = await readPersonMustDos("m-1", { includeShadow: false, scope: "pod" });
      expect(p.podSwitch).toBeNull();
      expect(p.must.due.map((m) => m.id)).toEqual(["a"]);
    });
  });

  it("lists only the rules live now, though a shadow one is on the page", async () => {
    page({ rules: [["arrears", "live"], ["final_report", "shadow"]] });
    script("property_must_do", { data: [] });
    expect((await readPersonMustDos("m-1", { includeShadow: true })).liveRules).toEqual(["arrears"]);
  });
});
