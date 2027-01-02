import { beforeEach, describe, expect, it, vi } from "vitest";

const { runChecks, takeSnapshot, refreshDone, ruleChecks, readLimits, cardBoard, refreshPins, refreshMustCards } = vi.hoisted(() => ({
  cardBoard: vi.fn(),
  refreshPins: vi.fn(),
  refreshMustCards: vi.fn(),
  runChecks: vi.fn(),
  takeSnapshot: vi.fn(),
  refreshDone: vi.fn(),
  ruleChecks: vi.fn(),
  readLimits: vi.fn(),
}));
vi.mock("./checks", () => ({ runChecks }));
vi.mock("./scorecard", () => ({ takeSnapshot }));
vi.mock("./done", () => ({ refreshDone }));
vi.mock("./rules", () => ({ ruleChecks }));
vi.mock("./limits", () => ({ readLimits }));
vi.mock("./card-board", () => ({ cardBoard }));
vi.mock("./pins", () => ({ refreshPins }));
vi.mock("./must-cards", () => ({ refreshMustCards }));

import { afterSync } from "./after-sync";

const LIMITS = { today: "2026-11-10", zone: "Pacific/Auckland" };
const BOARD = { id: "b-prop" };

beforeEach(() => {
  runChecks.mockReset().mockResolvedValue({ checked: 1, failed: [] });
  takeSnapshot.mockReset().mockResolvedValue(0);
  refreshDone.mockReset().mockResolvedValue({ closed: 0, stillOpen: 0 });
  ruleChecks.mockReset().mockResolvedValue([]);
  readLimits.mockReset().mockResolvedValue(LIMITS);
  // No property board, unless a test sets one up.
  cardBoard.mockReset().mockResolvedValue(null);
  refreshPins.mockReset().mockResolvedValue({ closed: 0, redated: 0, failures: [] });
  refreshMustCards.mockReset().mockResolvedValue({ mode: "report", failures: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("afterSync", () => {
  it("reports what each step did; a check that did not match is recorded, not an error", async () => {
    refreshDone.mockResolvedValue({ closed: 2, stillOpen: 1 });
    runChecks.mockResolvedValue({ checked: 9, failed: [{ check_key: "items_match_records", scope: "task", expected: 10, actual: 9, ok: false, detail: {} }] });
    takeSnapshot.mockResolvedValue(24);
    expect(await afterSync()).toEqual({
      done_closed: 2,
      done_still_open: 1,
      checks: 9,
      checks_failed: ["items_match_records/task: expected 10, found 9"],
      snapshot: 24,
    });
  });

  it("keeps the rules' counts in the same insert as the lists' checks, for today where the agency works", async () => {
    const row = { check_key: "must_rule_count", scope: "arrears", expected: 60, actual: 62, ok: true, detail: {} };
    ruleChecks.mockResolvedValue([row]);
    await afterSync();
    expect(ruleChecks).toHaveBeenCalledWith(LIMITS);
    expect(runChecks).toHaveBeenCalledWith([row]);
  });

  it("never throws: each step that fails is named, and the others keep their results", async () => {
    refreshDone.mockRejectedValue(new Error("deadlock"));
    ruleChecks.mockRejectedValue(new Error("timeout"));
    takeSnapshot.mockRejectedValue("gone");
    expect(await afterSync()).toEqual({ checks: 1, checks_failed: [], errors: ["done: deadlock", "rules: timeout", "snapshot: gone"] });
    // The checks still run without the rules' counts.
    expect(runChecks).toHaveBeenCalledWith([]);
  });

  it("keeps the others' results when the checks fail", async () => {
    runChecks.mockRejectedValue(new Error("timeout"));
    expect(await afterSync()).toEqual({ done_closed: 0, done_still_open: 0, snapshot: 0, errors: ["checks: timeout"] });
  });

  it("leaves the cards alone and says nothing of them when there is no property board", async () => {
    const out = await afterSync();
    expect(refreshPins).not.toHaveBeenCalled();
    expect(refreshMustCards).not.toHaveBeenCalled();
    for (const key of ["pins_closed", "pins_redated", "must_cards", "errors"]) expect(out).not.toHaveProperty(key);
  });

  it("brings the board's pins and must-do cards in step before the checks, one of which is on the pins", async () => {
    cardBoard.mockResolvedValue(BOARD);
    refreshPins.mockResolvedValue({ closed: 2, redated: 1, failures: [] });
    refreshMustCards.mockResolvedValue({ mode: "write", open: 3, failures: [] });
    expect(await afterSync()).toMatchObject({ pins_closed: 2, pins_redated: 1, must_cards: { mode: "write", open: 3 } });
    expect(refreshPins).toHaveBeenCalledWith(BOARD);
    expect(refreshMustCards).toHaveBeenCalledWith(BOARD);
    expect(refreshMustCards.mock.invocationCallOrder[0]).toBeLessThan(runChecks.mock.invocationCallOrder[0]);
  });

  it("names each card that failed, and a board it could not read, and still checks the lists", async () => {
    cardBoard.mockResolvedValue(BOARD);
    refreshPins.mockResolvedValue({ closed: 0, redated: 0, failures: ["close card-1: column gone"] });
    refreshMustCards.mockResolvedValue({ mode: "write", failures: ["open a@1: insert failed"] });
    const out = await afterSync();
    expect(out.errors).toEqual(["pins: close card-1: column gone", "must-do cards: open a@1: insert failed"]);
    expect(out.must_cards).not.toHaveProperty("failures");
    cardBoard.mockRejectedValue(new Error("timeout"));
    expect((await afterSync()).errors).toEqual(["property board: timeout"]);
    expect(runChecks).toHaveBeenCalledTimes(2);
  });
});
