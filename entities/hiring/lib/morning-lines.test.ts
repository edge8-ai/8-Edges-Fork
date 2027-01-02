import { describe, expect, it, vi } from "vitest";

// Each table read resolves to its rows here, whatever filters the query chains.
const tables: Record<string, unknown[]> = {};
vi.mock("@/kernel/data/supabase", () => {
  const query = (table: string): unknown =>
    new Proxy({}, {
      get: (_t, key) => key === "then"
        ? (resolve: (v: unknown) => void) => resolve({ data: tables[table] ?? [], error: null })
        : () => query(table),
    });
  return { companyOs: { from: (table: string) => query(table) } };
});

import { talentMorningLines } from "./morning-lines";

const app = (id: string, status: string) => ({
  id,
  applied_at: "2026-08-01T00:00:00Z",
  current_stage_id: "s1",
  job_requisition_id: `job-${status}`,
  stage: { name: "Screen" },
  job: { hiring_manager_id: null, status },
});

describe("talentMorningLines stalled candidates", () => {
  it("skips candidates whose role is filled, closed or cancelled", async () => {
    tables.applications = [app("a1", "open"), app("a2", "filled"), app("a3", "cancelled"), app("a4", "closed")];
    const lines = await talentMorningLines("2026-11-30", "2026-11-29T00:00:00Z");
    expect(lines.map((l) => l.text)).toEqual([
      "1 candidate not moved in over 4 weeks (1 in Screen). Advance or reject each.",
    ]);
  });
});
