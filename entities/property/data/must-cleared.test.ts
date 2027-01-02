import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { metaFor } from "../lib/__fixtures__/cards";
import { mustCardSubjectId } from "../lib/must-cards";
import { BOARD_ID, scriptBoard, scriptNoBoard } from "./__fixtures__/board";

vi.mock("@/entities/boards", async () => ({
  ...(await vi.importActual<typeof import("@/entities/boards/data/subject-cards")>("@/entities/boards/data/subject-cards")),
  ...(await vi.importActual<typeof import("@/entities/boards/lib/board-directory")>("@/entities/boards/lib/board-directory")),
}));
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) }, companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { readMustClearedToday } from "./must-cleared";

// Wednesday 11 Nov 2026 starts at 11:00 UTC the day before, where the agency is.
const DAY = { today: "2026-11-11", zone: "Pacific/Auckland" };
const must = (id: string, stage = 1) => ({ id, stage });
/** A must do's card in Done, as the sync writes it: Mika's (m-1), under the arrears rule. */
const done = (cardId: string, m: ReturnType<typeof must>, over: { rule?: string; owner?: string; due?: string } = {}) => ({
  id: cardId,
  subject_id: mustCardSubjectId(m),
  due_date: over.due ?? "2026-11-06",
  metadata: metaFor(m, { rule_key: over.rule ?? "arrears", owner_member_id: over.owner ?? "m-1" }),
});
const report = (cardId: string, m: ReturnType<typeof must>, over: { owner?: string; due?: string } = {}) => done(cardId, m, { rule: "final_report", ...over });
type View = Parameters<typeof readMustClearedToday>[0];
const cleared = (over: Partial<View> = {}) => readMustClearedToday({ owners: ["m-1"], liveRules: ["arrears", "final_report"], due: [], backstop: false, ...over }, DAY);
/** The final report's rule as it is live: due from day 8 after the tenancy ended, covered from day 12. */
const scriptRule = (settings: Record<string, unknown> = { policy_day: 8, backstop_day: 12 }, status = "live") =>
  script("property_rules", { data: [{ rule_key: "final_report", version: 1, status, title: "", plain: "", settings, sources: [] }] });
const readsOf = (table: string) => calls.filter((c) => c.table === table);

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

describe("readMustClearedToday", () => {
  it("counts this list's people's cards that reached Done since today began where the agency is, in one read", async () => {
    scriptBoard();
    script("tasks", { data: [done("card-1", must("arrears:t-1")), report("card-2", must("final_report:v-2"), { owner: "m-3" }), done("card-3", must("arrears:t-3"), { owner: "m-9" })] });
    expect(await cleared({ owners: ["m-1", "m-3"] })).toBe(2);
    expect(readsOf("tasks")).toHaveLength(1);
    expect(readsOf("tasks")[0].filters).toEqual(
      expect.arrayContaining([["eq", "board_id", BOARD_ID], ["eq", "subject_type", "property:must"], ["eq", "status", "done"], ["gte", "completed_at", "2026-11-10T11:00:00.000Z"]]),
    );
    // Nobody here covers for the managers, so the day they cover from is not read.
    expect(readsOf("property_rules")).toEqual([]);
  });

  it("leaves out a card whose rule is not live: it closed as the rule went back to being tried out", async () => {
    scriptBoard();
    script("tasks", { data: [done("card-1", must("arrears:t-1")), report("card-2", must("final_report:v-2"))] });
    expect(await cleared({ liveRules: ["arrears"] })).toBe(1);
  });

  it("counts a must do once for two cards of one stage, and never one that is due again at that stage", async () => {
    scriptBoard();
    script("tasks", {
      data: [done("card-1", must("arrears:t-1")), report("card-2", must("final_report:v-2")), report("card-3", must("final_report:v-2")), done("card-4", must("arrears:t-3", 1))],
    });
    // The first notice cleared today and the second is due today: the cleared step counts.
    expect(await cleared({ due: [must("arrears:t-1"), must("arrears:t-3", 2)] })).toBe(2);
  });

  it("reads nothing for a list with no people or no live rule, and counts none without a property board", async () => {
    expect(await cleared({ owners: [] })).toBe(0);
    expect(await cleared({ liveRules: [] })).toBe(0);
    expect(calls).toEqual([]);
    scriptNoBoard();
    expect(await cleared()).toBe(0);
    expect(readsOf("tasks")).toEqual([]);
  });

  it("raises when a read fails, so a page leaves the count out rather than show a wrong one", async () => {
    scriptBoard();
    script("tasks", { error: { message: "timeout" } });
    await expect(cleared()).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("for someone who covers for the managers", () => {
  it("counts anyone's final report once it is old enough to be theirs, by the live rule's own days", async () => {
    scriptBoard();
    scriptRule();
    // Day 12 is four days after a card is due, so on 11 Nov it is one due on 7 Nov or before.
    script("tasks", { data: [report("card-old", must("final_report:v-1"), { owner: "m-2", due: "2026-11-07" }), report("card-new", must("final_report:v-2"), { owner: "m-2", due: "2026-11-08" }), done("card-3", must("arrears:t-3"), { owner: "m-2", due: "2026-11-01" })] });
    expect(await cleared({ backstop: true })).toBe(1);
  });

  it("counts one of their own once, and never one still due at that stage", async () => {
    scriptBoard();
    scriptRule();
    script("tasks", { data: [report("card-1", must("final_report:v-1"), { due: "2026-11-05" }), report("card-3", must("final_report:v-3"), { owner: "m-2", due: "2026-11-05" })] });
    expect(await cleared({ backstop: true, due: [must("final_report:v-3")] })).toBe(1);
  });

  it("counts nobody else's while the rule is not live or gives no day to cover from", async () => {
    const others = { data: [report("card-1", must("final_report:v-1"), { owner: "m-2", due: "2026-11-01" })] };
    scriptBoard();
    script("tasks", others);
    expect(await cleared({ backstop: true, liveRules: ["arrears"] })).toBe(0);
    expect(readsOf("property_rules")).toEqual([]);
    scriptBoard();
    scriptRule({ policy_day: 8 });
    script("tasks", others);
    expect(await cleared({ backstop: true })).toBe(0);
    scriptBoard();
    scriptRule(undefined, "shadow");
    script("tasks", others);
    expect(await cleared({ backstop: true })).toBe(0);
  });
});
