import { describe, expect, it } from "vitest";
import { GROUPS, addTo, bucketsOf, emptyCounts, isGroup, type Bucket } from "./items";

describe("groups", () => {
  it("puts every bucket the views name in exactly one group", () => {
    const buckets: Bucket[] = ["overdue", "today", "week", "later", "nodate", "aged"];
    expect(GROUPS.flatMap((g) => bucketsOf(g)).sort()).toEqual([...buckets].sort());
  });

  it("raises on a bucket the views do not name, rather than counting it as No date", () => {
    expect(() => addTo(emptyCounts(), "someday" as Bucket, 1)).toThrow('unknown bucket "someday"');
  });

  it("knows a group's name from anything else a link may carry", () => {
    expect(isGroup("week")).toBe(true);
    expect(isGroup("overdue")).toBe(false);
    expect(isGroup(null)).toBe(false);
  });
});
