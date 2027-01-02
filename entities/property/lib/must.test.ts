import { describe, expect, it } from "vitest";
import { mustDo, mustRow } from "./__fixtures__/must";
import { isMustScope, keepOnly, mustDoItemId, mustDoItemIds, soonWithin, splitMustDos, toMustDo } from "./must";

const split = (...rows: ReturnType<typeof mustRow>[]) => splitMustDos(rows.map(toMustDo));

describe("splitMustDos", () => {
  it("splits by state and reads an amount as a number", () => {
    const m = split(
      mustRow("a"),
      mustRow("b", { state: "soon", days_past_trigger: -1 }),
      mustRow("c", { state: "paused" }),
      mustRow("d", { stage: 2, state: "waiting", evidence: "first_ticked" }),
    );
    expect([m.due, m.soon, m.paused, m.waiting].map((part) => part.map((x) => x.id))).toEqual([["a"], ["b"], ["c"], ["d"]]);
    expect(m.due[0].amount).toBe(610.5);
    expect(toMustDo(mustRow("n", { amount: null })).amount).toBeNull();
  });

  it("puts a step past its legal deadline first, then the most days past the agency's own trigger", () => {
    const m = split(
      mustRow("policy-late", { days_past_trigger: 19 }),
      mustRow("legal-late", { rule_key: "final_report", days_past_trigger: 12, days_past_legal: 12 }),
      mustRow("policy-today", { days_past_trigger: 0 }),
      mustRow("legal-later", { rule_key: "final_report", days_past_trigger: 2, days_past_legal: -2 }),
      mustRow("legal-late-3", { rule_key: "final_report", days_past_trigger: 7, days_past_legal: 3 }),
    );
    expect(m.due.map((d) => d.id)).toEqual(["legal-late", "legal-late-3", "policy-late", "legal-later", "policy-today"]);
  });

  it("puts what joins soonest first in Coming up", () => {
    const m = split(mustRow("later", { state: "soon", trigger_on: "2026-11-12" }), mustRow("sooner", { state: "soon", trigger_on: "2026-11-11" }));
    expect(m.soon.map((d) => d.id)).toEqual(["sooner", "later"]);
  });

  it("says the list holds a rule still in shadow when any row of it is", () => {
    expect(split(mustRow("live")).shadow).toBe(false);
    expect(split(mustRow("live"), mustRow("shadow", { rule_status: "shadow" })).shadow).toBe(true);
  });
});

describe("keepOnly", () => {
  it("forgets the shadow mark when the shadow row is not kept", () => {
    const m = split(mustRow("live"), mustRow("shadow", { rule_status: "shadow" }));
    const kept = keepOnly(m, (x) => x.id === "live");
    expect(kept.due.map((x) => x.id)).toEqual(["live"]);
    expect(kept.shadow).toBe(false);
  });
});

describe("soonWithin", () => {
  it("looks three days ahead", () => {
    const m = split(mustRow("in-3", { state: "soon", days_past_trigger: -3 }), mustRow("in-4", { state: "soon", days_past_trigger: -4 }));
    expect(soonWithin(m).map((x) => x.id)).toEqual(["in-3"]);
  });
});

describe("the item a must do stands for", () => {
  it("names it for what is due, and none for a final report", () => {
    const m = split(
      mustRow("a", { record_id: "t-1" }),
      mustRow("i", { rule_key: "inspection_report", record_kind: "inspection", record_id: "i-1" }),
      mustRow("f", { rule_key: "final_report", record_id: "t-2" }),
      mustRow("s", { state: "soon", record_id: "t-3" }),
    );
    expect([...mustDoItemIds(m)].sort()).toEqual(["arrears:t-1", "inspection:i-1"]);
  });

  it("is a dispute's own task, so the list does not repeat it", () => {
    expect(mustDoItemId(mustDo("d", { rule: "dispute", recordId: "k-1", taskId: "k-1" }))).toBe("task:k-1");
    expect(mustDoItemId(mustDo("d", { rule: "dispute", recordId: "k-1", taskId: null }))).toBeNull();
  });
});

describe("isMustScope", () => {
  it("knows its two names from anything else a link may carry", () => {
    expect(["mine", "pod", "everyone", null].map(isMustScope)).toEqual([true, true, false, false]);
  });
});
