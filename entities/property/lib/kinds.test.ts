import { describe, expect, it } from "vitest";
import { MUST_SUBJECT, dateKindLabel, itemIdOfPin, kindLabel, pinSubjectOf } from "./kinds";

describe("pin subjects", () => {
  it("round-trips an item through its card subject", () => {
    const sourceId = "00000000-0000-4000-8000-000000000001";
    expect(pinSubjectOf(`arrears:${sourceId}`)).toBe("property:arrears");
    expect(itemIdOfPin(pinSubjectOf(`arrears:${sourceId}`), sourceId)).toBe(`arrears:${sourceId}`);
  });

  it("keys a quote's pin by its job id, so the pin survives the quote becoming a job", () => {
    const sourceId = "00000000-0000-4000-8000-000000000002";
    expect(pinSubjectOf(`job:${sourceId}`)).toBe("property:job");
    expect(itemIdOfPin("property:job", sourceId)).toBe(`job:${sourceId}`);
  });

  it("ignores cards that are not property pins", () => {
    expect(itemIdOfPin("deal", "00000000-0000-4000-8000-000000000001")).toBeNull();
    expect(itemIdOfPin(null, null)).toBeNull();
    expect(itemIdOfPin("property:job", null)).toBeNull();
  });

  it("never reads a must-do card as a pin, though it shares the property: family", () => {
    expect(MUST_SUBJECT).toBe("property:must");
    expect(itemIdOfPin("property:must", "00000000-0000-4000-8000-000000000003")).toBeNull();
  });
});

describe("labels", () => {
  it("names kinds and dates in people's words, and shows an unknown one as it is", () => {
    expect(kindLabel("move_in")).toBe("Tenant move-in");
    expect(dateKindLabel("moves_out")).toBe("Moves out");
    expect(kindLabel("something_new")).toBe("something_new");
  });
});
