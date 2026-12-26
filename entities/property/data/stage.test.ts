import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { readStageLines } from "./stage";

// Invented tasks and steps.
const read = (...items: [string, string][]) => readStageLines(items.map(([kind, sourceId]) => ({ id: `${kind}:${sourceId}`, kind, sourceId })), "Sample PMS");

beforeEach(() => resetFake());

describe("readStageLines", () => {
  it("reads the tasks on screen and each move-out's own task in one read", async () => {
    script("property_limits", { data: [{ vacate_task_summary: "Vacating%" }] });
    script("property_vacates", { data: [{ tenancy_id: "t-9", unit_id: "unit-9", contact_id: "c-9" }] });
    script("property_tasks", { data: [{ id: "k-9", unit_id: "unit-9", contact_id: "c-9" }, { id: "k-10", unit_id: "unit-9", contact_id: "c-other" }] });
    script("property_steps", {
      data: [
        { task_id: "k-1", rank: 0, name: "Send the notice", done: false },
        { task_id: "k-9", rank: 0, name: "Confirm the notice", done: true },
        { task_id: "k-9", rank: 1, name: "Call the owner", done: false },
      ],
    });

    const lines = await read(["task", "k-1"], ["vacate", "t-9"], ["job", "j-1"]);

    expect(calls.find((c) => c.table === "property_steps")?.filters).toEqual([["in", "task_id", ["k-1", "k-9"]]]);
    expect(lines.get("task:k-1")).toBe("No steps ticked in Sample PMS (0 of 1)");
    expect(lines.get("vacate:t-9")).toBe("1 of 2 ticked · Next: Call the owner");
    expect(lines.has("job:j-1")).toBe(false);
  });

  it("gives a move-out no line when its own task cannot be told, not another tenant's on the same unit", async () => {
    script("property_limits", { data: [{ vacate_task_summary: "Vacating%" }] }, { data: [{ vacate_task_summary: "Vacating%" }] });
    script("property_vacates", { data: [{ tenancy_id: "t-9", unit_id: "unit-9", contact_id: "c-9" }] }, { data: [{ tenancy_id: "t-9", unit_id: "unit-9", contact_id: "c-9" }] });
    script("property_tasks", { data: [{ id: "k-10", unit_id: "unit-9", contact_id: "c-other" }] }, { data: [{ id: "k-9", unit_id: "unit-9", contact_id: "c-9" }, { id: "k-11", unit_id: "unit-9", contact_id: "c-9" }] });
    expect((await read(["vacate", "t-9"])).size).toBe(0);
    expect((await read(["vacate", "t-9"])).size).toBe(0);
    expect(calls.some((c) => c.table === "property_steps")).toBe(false);
  });

  it("asks nothing about move-outs until the agency has said what its vacate task is called", async () => {
    script("property_limits", { data: [{ vacate_task_summary: null }] });
    expect((await read(["vacate", "t-9"])).size).toBe(0);
    expect(calls.map((c) => c.table)).toEqual(["property_limits"]);
  });

  it("reads nothing when no task or move-out is on screen", async () => {
    expect((await read(["job", "j-1"])).size).toBe(0);
    expect(calls).toEqual([]);
  });
});
