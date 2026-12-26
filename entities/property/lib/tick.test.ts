import { describe, expect, it } from "vitest";
import { MUST_TICK, itemTick } from "./tick";

describe("itemTick", () => {
  it("asks the property system at once about a task, a job and a quote, each through its own read", () => {
    expect(itemTick("task")).toEqual({ at: "now", read: "tasks" });
    expect(itemTick("job")).toEqual({ at: "now", read: "jobs" });
    expect(itemTick("quote")).toEqual({ at: "now", read: "jobs" });
  });

  it("leaves an inspection to the next sync: inspections cannot be asked about one at a time", () => {
    expect(itemTick("inspection")).toEqual({ at: "sync" });
  });

  it("gives no tick where the system has nothing to tick", () => {
    for (const kind of ["arrears", "vacate", "move_in", "renewal", "something_new"]) expect(itemTick(kind)).toBeNull();
  });
});

describe("MUST_TICK", () => {
  it("says how each must-do rule's tick is confirmed", () => {
    expect(MUST_TICK).toEqual({
      arrears: { at: "now", read: "tasks" },
      final_report: { at: "now", read: "tasks" },
      dispute: { at: "now", read: "tasks" },
      inspection_report: { at: "sync" },
    });
  });
});
