import { describe, expect, it } from "vitest";
import { becameMustOf, tookOverNote, wasPinnedOf, wasPinnedText } from "./pin-handover";

// Invented people. The pin was made on Tuesday evening UTC, which is Wednesday where the agency is.
const w = { card_id: "card-pin", by: "p-noor", by_name: "Noor", on: "2026-11-17T18:02:00+00:00" };
const ZONE = "Pacific/Auckland";

describe("a pin that became a must do", () => {
  it("reads what each card records, and nothing from one without it or with a part missing", () => {
    expect(wasPinnedOf({ source: "property", was_pinned: w })).toEqual(w);
    expect(becameMustOf({ became_must: { card_id: "card-b", title: "First arrears notice", on: "2026-11-19T01:15:00Z" } })).toEqual({
      card_id: "card-b",
      title: "First arrears notice",
      on: "2026-11-19T01:15:00Z",
    });
    expect(wasPinnedOf({ source: "property" })).toBeNull();
    expect(wasPinnedOf(null)).toBeNull();
    expect(wasPinnedOf({ was_pinned: { by: "p-noor" } })).toBeNull();
    expect(becameMustOf({ became_must: { card_id: "card-b" } })).toBeNull();
  });

  it("says You to the person who pinned it, their name to anyone else, and the day where the agency is", () => {
    expect(wasPinnedText(w, "p-noor", ZONE)).toBe("You pinned this on Wed 18 Nov. Now it's a must do, so the pin closed into this card.");
    expect(wasPinnedText(w, "p-mika", ZONE)).toBe("Noor pinned this on Wed 18 Nov. Now it's a must do, so the pin closed into this card.");
    expect(wasPinnedText({ ...w, by: null, by_name: null }, null, ZONE)).toBe("This was pinned on Wed 18 Nov. Now it's a must do, so the pin closed into this card.");
  });

  it("writes in the must do's card whose pin it takes over", () => {
    expect(tookOverNote(w, ZONE)).toBe("Opened for a must do. It takes over Noor's pin from Wed 18 Nov, now closed.");
    expect(tookOverNote({ ...w, by_name: null }, ZONE)).toBe("Opened for a must do. It takes over a pin from Wed 18 Nov, now closed.");
  });
});
