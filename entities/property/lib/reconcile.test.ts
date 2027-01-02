import { describe, expect, it } from "vitest";
import { propertyMe } from "../adapters/propertyme";
import { reconcile } from "./reconcile";
import type { Measure, Query, SourceGet } from "./source";

const later = Date.now() + 60_000;
const records = (n: number) => Array.from({ length: n }, (_, i) => ({ Id: `r${i}` }));
const page = (total: number, query: Query) => records(total).slice(Number(query.Offset), Number(query.Offset) + Number(query.Limit));

/** Each list holds `totals[path]` records and answers page by page, as the system does. */
function lists(totals: Record<string, number>, calls: string[] = []): SourceGet {
  return (async (path: string, query: Query) => {
    calls.push(path);
    return { ok: true, data: page(totals[path] ?? 0, query) };
  }) as unknown as SourceGet;
}

const ours = async (m: Measure) => ({ units: 250, vacant: 3, tenancies: 7, owners: 2, tenants: 1 })[m];

describe("the reconciliation table", () => {
  it("counts the system's lists across their pages and puts each beside our count", async () => {
    const r = await reconcile(propertyMe, lists({ "/v1/lots/rentals": 250, "/v1/contacts/ownerships": 2, "/v1/contacts/tenants": 5 }), ours, later);
    expect(r.rows).toEqual([
      { measure: "Rental units", theirs: 250, ours: 250 },
      { measure: "Vacant units", theirs: null, ours: 3 },
      { measure: "Active tenancies", theirs: null, ours: 7 },
      { measure: "Owners", theirs: 2, ours: 2 },
      { measure: "Tenants", theirs: 5, ours: 1 },
    ]);
    expect(r.error).toBeUndefined();
  });

  it("counts a list that ends exactly on a page without a false extra record", async () => {
    const calls: string[] = [];
    const r = await reconcile(propertyMe, lists({ "/v1/lots/rentals": 200 }, calls), ours, later);
    expect(r.rows[0].theirs).toBe(200);
    expect(calls.filter((p) => p === "/v1/lots/rentals")).toHaveLength(3);
  });

  it("says which list failed and still shows our counts", async () => {
    const get = (async (path: string) =>
      path === "/v1/contacts/ownerships"
        ? { ok: false, error: "HTTP 503 from /v1/contacts/ownerships", status: 503, retryable: true }
        : { ok: true, data: [] }) as unknown as SourceGet;
    const r = await reconcile(propertyMe, get, ours, later);
    expect(r.error).toBe("HTTP 503 from /v1/contacts/ownerships");
    expect(r.rows.find((x) => x.measure === "Owners")).toEqual({ measure: "Owners", theirs: null, ours: 2 });
  });

  it("does not start counting a list once the time is up", async () => {
    const calls: string[] = [];
    const r = await reconcile(propertyMe, lists({}, calls), ours, Date.now() - 1);
    expect(calls).toEqual([]);
    expect(r.error).toContain("no time left");
    expect(r.rows[0]).toEqual({ measure: "Rental units", theirs: null, ours: 250 });
  });

  it("says which of our counts failed instead of showing it as missing", async () => {
    const r = await reconcile(propertyMe, lists({}), async (m) => { if (m === "owners") throw new Error("read failed: owners: timeout"); return 0; }, later);
    expect(r.rows.find((x) => x.measure === "Owners")).toEqual({ measure: "Owners", theirs: 0, ours: null, error: "read failed: owners: timeout" });
  });
});
