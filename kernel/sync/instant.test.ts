import { describe, expect, it } from "vitest";
import { instant } from "./instant";

describe("instant", () => {
  const at = Date.parse("2030-03-20T23:30:05Z");

  it("reads one instant the same however each side prints it", () => {
    for (const text of [
      "2030-03-20T23:30:05.125+00:00",
      "2030-03-20T23:30:05Z",
      "2030-03-20 23:30:05.1250000+00",
      "2030-03-21T07:30:05.5+08:00",
      "2030-03-21T05:00:05+0530",
      "2030-03-20T23:30:05",
    ]) expect(instant(text), text).toBe(at);
    expect(instant("2030-03-20T23:30:06Z")).toBeGreaterThan(at);
  });

  it("is null for nothing, and refuses what is not a timestamp", () => {
    expect([instant(null), instant(undefined), instant("")]).toEqual([null, null, null]);
    expect(() => instant("yesterday")).toThrow(/not a timestamp/);
    expect(() => instant("2030-03-20")).toThrow(/not a timestamp/);
  });
});
