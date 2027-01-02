import { describe, expect, it } from "vitest";
import { andList } from "./lists";

describe("andList", () => {
  it("joins with commas and a last 'and', with no serial comma", () => {
    expect(andList(["May", "June", "December"])).toBe("May, June and December");
    expect(andList(["June", "December"])).toBe("June and December");
  });

  it("gives one item alone, and nothing for none", () => {
    expect(andList(["June"])).toBe("June");
    expect(andList([])).toBe("");
  });
});
