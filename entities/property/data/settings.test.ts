import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (table: string) => builderFor(table) } }));

import { syncSettings } from "./settings";

beforeEach(() => resetFake());

describe("what the sync needs the agency to have said", () => {
  it("is its time zone and the first day of its records", async () => {
    script("property_settings", { data: [{ key: "timezone", value: "Pacific/Auckland" }, { key: "history_from", value: "2025-01-01" }] });
    expect(await syncSettings()).toEqual({ zone: "Pacific/Auckland", historyFrom: "2025-01-01" });
  });

  it("is no zone at all when none is set, or the one set is not a real one", async () => {
    script("property_settings", { data: [] }, { data: [{ key: "timezone", value: "Middle/Earth" }] });
    expect(await syncSettings()).toEqual({ zone: null, historyFrom: null });
    expect((await syncSettings()).zone).toBeNull();
  });

  it("raises when they cannot be read, rather than calling them unset", async () => {
    script("property_settings", { error: { message: "timeout" } });
    await expect(syncSettings()).rejects.toThrow("timeout");
  });
});
