import { describe, expect, it } from "vitest";

import { isLeaverFrom } from "@/kernel/identity/leaver";

// Who has left the team (O1.159): it voids every grant they still hold, so the
// rule is exact about who it catches and who it never does.
describe("isLeaverFrom", () => {
  it("catches someone whose every engagement ended, alumni or terminated", () => {
    expect(isLeaverFrom(["alumni"])).toBe(true);
    expect(isLeaverFrom(["terminated"])).toBe(true);
    expect(isLeaverFrom(["alumni", "terminated"])).toBe(true);
  });

  it("never catches someone with a live engagement beside an ended one", () => {
    for (const live of ["active", "on_leave", "notice", "pre_start"]) {
      expect(isLeaverFrom(["alumni", live])).toBe(false);
    }
  });

  it("never catches someone who was never on the team, or a candidate who never joined", () => {
    expect(isLeaverFrom([])).toBe(false);
    expect(isLeaverFrom(["candidate"])).toBe(false);
  });
});
