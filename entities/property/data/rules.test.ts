import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { readLatestChecks, runChecks } from "./checks";
import { readRulesPage, ruleChecks } from "./rules";

// Invented rules and counts.
const rule = (key: string, over: Record<string, unknown> = {}) => ({
  rule_key: key, version: 2, status: "live", title: `Rule ${key}`, plain: `What ${key} does`, settings: { task_summary: "Sample%" }, sources: [], ...over,
});
const count = (key: string, state: string, n: number, version = 2) => ({ rule_key: key, rule_version: version, state, n });
const DAY = { today: "2026-11-10", zone: "Pacific/Auckland" };

beforeEach(() => resetFake());

describe("readRulesPage", () => {
  it("reads the current rules in their order, each with its count today and what is wrong with it", async () => {
    script("property_rules", { data: [rule("dispute"), rule("arrears")] });
    script("property_must_team_counts", { data: [count("dispute", "due", 4), count("dispute", "due", 3), count("dispute", "due", 90, 1), count("arrears", "waiting", 8)] });
    script("property_pods", { data: [{ pod: "Mika and Noor", member_id: "m-1" }, { pod: "Mika and Noor", member_id: "m-3" }, { pod: "Tove", member_id: "m-4" }] });
    script("property_groups", { data: [{ name: "Office", kind: "none", label: null, is_backstop: true }] });
    script("property_member_links", { data: [{ kind: "alias", note: "Two logins are one person." }] });

    const page = await readRulesPage();

    expect(calls.find((c) => c.table === "property_rules")?.filters).toEqual([["in", "status", ["shadow", "live"]]]);
    expect(page.rules.map((r) => r.rule_key)).toEqual(["arrears", "dispute"]);
    // Two teams' rows are one rule's count, and an older version's are not this one's.
    expect(page.rules[1].today).toEqual({ due: 7, soon: 0, waiting: 0, paused: 0 });
    expect(page.rules[1].problem).toBeNull();
    expect(page.rules[0].problem).toContain("policy_day");
    expect(page.pods).toEqual([{ pod: "Mika and Noor", people: 2 }, { pod: "Tove", people: 1 }]);
    expect(page.groups[0].is_backstop).toBe(true);
    expect(page.logins).toEqual([{ kind: "alias", note: "Two logins are one person." }]);
  });
});

describe("ruleChecks", () => {
  it("compares each rule's due count with the last one before today, where the agency works", async () => {
    script("property_rules", { data: [rule("dispute"), rule("arrears")] });
    script("property_must_team_counts", { data: [count("dispute", "due", 29)] });
    script("property_checks", { data: [{ scope: "arrears", actual: 40 }, { scope: "arrears", actual: 39 }, { scope: "dispute", actual: 28 }] });

    const rows = await ruleChecks(DAY);

    // Midnight in Auckland, in daylight time.
    expect(calls.find((c) => c.table === "property_checks")?.filters).toEqual([["eq", "check_key", "must_rule_count"], ["lt", "checked_at", "2026-11-09T11:00:00.000Z"]]);
    const counts = rows.filter((r) => r.check_key === "must_rule_count");
    // Arrears found 40 yesterday and none today: a rule that has stopped firing.
    expect(counts.map((r) => [r.scope, r.expected, r.actual, r.ok])).toEqual([["arrears", 40, 0, false], ["dispute", 28, 29, true]]);
    const settings = rows.filter((r) => r.check_key === "must_rule_settings");
    expect(settings.map((r) => [r.scope, r.ok])).toEqual([["arrears", false], ["dispute", true]]);
  });
});

describe("runChecks", () => {
  const check = (key: string, ok: boolean) => ({ check_key: key, scope: "all", expected: 0, actual: ok ? 0 : 1, ok, detail: {} });

  it("keeps every check and what rides with them in one insert, and says which failed", async () => {
    script("property_checks_now", { data: [check("a", true), check("b", false)] });
    script("property_checks", {});
    expect(await runChecks([check("c", true)])).toEqual({ checked: 3, failed: [check("b", false)] });
    expect(calls[1].payloads[0]).toHaveLength(3);
  });

  it("raises when the checks cannot be read or kept", async () => {
    script("property_checks_now", { error: { message: "timeout" } });
    await expect(runChecks([])).rejects.toBeInstanceOf(ReadFailure);
    script("property_checks_now", { data: [check("a", true)] });
    script("property_checks", { error: { message: "disk full" } });
    await expect(runChecks([])).rejects.toThrow("keep the checks: disk full");
  });
});

describe("readLatestChecks", () => {
  it("reads the newest run only, and tells a rule's sharp change from a list that disagrees", async () => {
    script(
      "property_checks",
      { data: [{ checked_at: "2026-11-09T10:00:00Z" }] },
      { data: [{ check_key: "owners_present", scope: "all", expected: 0, actual: 2, ok: false, detail: {} }, { check_key: "must_rule_count", scope: "arrears", expected: 40, actual: 0, ok: false, detail: {} }] },
    );
    const latest = await readLatestChecks();
    expect(calls[1].filters).toEqual([["eq", "checked_at", "2026-11-09T10:00:00Z"], ["eq", "ok", false]]);
    expect(latest?.failed.map((r) => r.check_key)).toEqual(["owners_present"]);
    expect(latest?.rulesChanged).toEqual(["arrears"]);
  });

  it("is null before the first", async () => {
    script("property_checks", { data: [] });
    expect(await readLatestChecks()).toBeNull();
  });
});
