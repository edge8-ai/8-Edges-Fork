import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
}));

import { isScoutingRequisition, scoutingRequisitionId, scoutingRequisitionRow } from "./scouting";

beforeEach(() => {
  resetFake();
});

const inserts = () => calls.filter((c) => c.table === "job_requisitions" && c.ops.includes("insert"));

describe("scouting requisitions (T1.105)", () => {
  it("are born closed and not public, which every open-role reader and the careers site pass by", () => {
    expect(scoutingRequisitionRow("designer")).toMatchObject({
      title: "Scouted: Designer",
      status: "closed",
      is_public: false,
      metadata: { scouting: true, role_family: "designer" },
    });
    expect(scoutingRequisitionRow(null)).toMatchObject({ title: "Scouted: no role yet", status: "closed", is_public: false });
    expect(scoutingRequisitionRow(null).metadata).toEqual({ scouting: true });
    // No closed_at: the team Hiring board lists closed requisitions by closed_at.
    expect(scoutingRequisitionRow("designer")).not.toHaveProperty("closed_at");
  });

  it("are told apart from real jobs by their mark, which the Jobs page filters on", () => {
    expect(isScoutingRequisition(scoutingRequisitionRow("designer").metadata)).toBe(true);
    expect(isScoutingRequisition(scoutingRequisitionRow(null).metadata)).toBe(true);
    expect(isScoutingRequisition({ role_family: "designer" })).toBe(false);
    expect(isScoutingRequisition({ scouting: "true" })).toBe(false);
    expect(isScoutingRequisition(null)).toBe(false);
  });

  it("reuses the oldest requisition of the family asked for", async () => {
    const rows = [
      { id: "none", metadata: { scouting: true } },
      { id: "designer-1", metadata: { scouting: true, role_family: "designer" } },
      { id: "designer-2", metadata: { scouting: true, role_family: "designer" } },
    ];
    script("job_requisitions", { data: rows }, { data: rows });
    expect(await scoutingRequisitionId("designer")).toEqual({ ok: true, id: "designer-1" });
    expect(await scoutingRequisitionId(null)).toEqual({ ok: true, id: "none" });
    expect(inserts()).toHaveLength(0);
  });

  it("creates the family's requisition the first time it is needed", async () => {
    script("job_requisitions", { data: [{ id: "designer-1", metadata: { scouting: true, role_family: "designer" } }] }, { data: { id: "new" } });
    expect(await scoutingRequisitionId("marketing")).toEqual({ ok: true, id: "new" });
    expect(inserts()).toHaveLength(1);
    expect(inserts()[0].payloads[0]).toEqual(scoutingRequisitionRow("marketing"));
  });

  it("treats a failed read as an error, never as a reason to create another", async () => {
    script("job_requisitions", { error: { message: "boom" } });
    expect(await scoutingRequisitionId("designer")).toEqual({ ok: false, error: "boom" });
    expect(inserts()).toHaveLength(0);
  });
});
