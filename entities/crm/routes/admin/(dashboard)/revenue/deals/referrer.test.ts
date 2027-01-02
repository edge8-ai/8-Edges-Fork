import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// A deal's referrer: found by typing, linked by id, or added by address. The
// shared people read also carries the shown name and the nickname, which this
// picker never showed, so these pin what leaves the server (I2.335.2).
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/shell/surface", () => ({ revalidateSurfaces: vi.fn() }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: async () => ({ user: { email: "admin@example.test" } }) }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn(async () => {}) }));
vi.mock("@/kernel/identity/writes", () => ({ insertPeople: (row: unknown) => builderFor("people").insert(row) }));
vi.mock("@/kernel/messaging/writes", () => ({ insertInteractions: vi.fn() }));
vi.mock("@/entities/crm/lib/mutations", () => ({ archiveRecord: vi.fn(), guardedDelete: vi.fn(), restoreRecord: vi.fn() }));
vi.mock("@/entities/crm/lib/deal-close", () => ({ moveDealToStage: vi.fn(), setDealAside: vi.fn() }));
vi.mock("@/entities/crm/lib/deal-stage", () => ({ clearedForecastInputs: vi.fn(), forecastEditError: vi.fn(), loadStageContext: vi.fn() }));
vi.mock("@/entities/crm/lib/deal-fx", () => ({ refreshFxRate: vi.fn() }));

const { createReferrerForDeal, searchPeople, setDealReferrer } = await import("./actions");

const NAMED = { id: "p1", display_name: "Lan Tran (Kit)", preferred_name: "Kit", full_name: "Tran Thi Lan", email: "lan@example.test" };
const NAMELESS = { id: "p2", display_name: "Shown Name", preferred_name: "Nick", full_name: null, email: "nameless@example.test" };
const inserted = () => calls.filter((c) => c.ops[0] === "insert");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

describe("searching for a referrer", () => {
  it("answers the name on record and the address, and nothing else the read carries", async () => {
    script("people", { data: [NAMED, NAMELESS] });
    expect(await searchPeople("lan tr")).toEqual([
      { id: "p1", name: "Tran Thi Lan", email: "lan@example.test" },
      { id: "p2", name: "nameless@example.test", email: "nameless@example.test" },
    ]);
    // The phrase is matched whole, and archived contacts are not offered.
    expect(calls[0].filters.filter(([op]) => op === "or")).toEqual([["or", "full_name.ilike.*lan tr*,email.ilike.*lan tr*"]]);
    expect(calls[0].filters).toContainEqual(["is", "archived_at", null]);
  });

  it("offers nobody when the search fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    script("people", { error: { message: "db down" } });
    expect(await searchPeople("lan")).toEqual([]);
  });
});

describe("linking a referrer by id", () => {
  it("answers the same three fields", async () => {
    script("people", { data: [NAMELESS] });
    script("deals", { data: null });
    expect(await setDealReferrer("d1", "p2")).toEqual({ ok: true, referrer: { id: "p2", name: "nameless@example.test", email: "nameless@example.test" } });
  });

  it("leaves the deal alone when the contact is gone or cannot be read", async () => {
    script("people", { data: [] }, { error: { message: "db down" } });
    expect(await setDealReferrer("d1", "p9")).toEqual({ ok: false, error: "That contact no longer exists." });
    expect(await setDealReferrer("d1", "p1")).toEqual({ ok: false, error: "db down" });
    expect(calls.some((c) => c.table === "deals")).toBe(false);
  });
});

describe("adding a referrer by address", () => {
  it("reuses whoever has the address, archived or not", async () => {
    script("people", { data: [{ id: "p1" }] }, { data: [NAMED] });
    script("deals", { data: null });
    expect(await createReferrerForDeal("d1", "Someone", "lan@example.test")).toEqual({
      ok: true,
      referrer: { id: "p1", name: "Tran Thi Lan", email: "lan@example.test" },
      created: false,
    });
    expect(calls[0].filters.map(([op]) => op)).toEqual(["ilike"]);
    expect(inserted()).toEqual([]);
  });

  it("adds nobody when either read of the holder fails", async () => {
    script("people", { error: { message: "db down" } });
    expect(await createReferrerForDeal("d1", "Someone", "lan@example.test")).toEqual({ ok: false, error: "db down" });
    script("people", { data: [{ id: "p1" }] }, { error: { message: "db down" } });
    expect(await createReferrerForDeal("d1", "Someone", "lan@example.test")).toEqual({ ok: false, error: "db down" });
    expect(inserted()).toEqual([]);
  });

  it("adds a contact when nobody has it", async () => {
    script("people", { data: [] }, { data: { id: "new" } });
    script("deals", { data: null });
    expect(await createReferrerForDeal("d1", " New Person ", "new@example.test ")).toEqual({
      ok: true,
      created: true,
      referrer: { id: "new", name: "New Person", email: "new@example.test" },
    });
    expect(inserted()).toHaveLength(1);
    expect(inserted()[0]).toMatchObject({ columns: "id", payloads: [{ full_name: "New Person", email: "new@example.test", source: "referral" }] });
  });
});
