import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import { byHandLine, checkNextContact, setByHandNow, stepSetLine } from "./set-by-hand";

const TODAY = "2026-11-20";

describe("byHandLine", () => {
  it("says what was set, and to what", () => {
    expect(byHandLine("Next contact", "Fri 4 Dec")).toBe("Next contact set by hand: Fri 4 Dec.");
    expect(stepSetLine(PROFILE.cadence!, 3)).toBe("Step set by hand: Second call.");
  });
});

describe("checkNextContact", () => {
  const on = (stage: string, day: string) => checkNextContact(PROFILE, { stage, kind: "fit" }, day, TODAY);

  it("takes today or a later day on an open opportunity", () => {
    expect(on("survey", TODAY)).toEqual({ ok: true, on: TODAY });
    expect(on("quoted", "2026-12-04")).toEqual({ ok: true, on: "2026-12-04" });
  });

  it("takes no day gone, and nothing that is not a day", () => {
    expect(on("survey", "2026-11-19")).toEqual({ ok: false, error: "Pick today or a later day." });
    expect(on("survey", "2026-02-30")).toEqual({ ok: false, error: "Pick a day." });
  });

  it("takes none on a lost or a won one, and says why", () => {
    expect(on("lost", "2026-12-04")).toEqual({ ok: false, error: "A lost one's next contact moves to a month in Move to." });
    expect(on("ordered", "2026-12-04")).toEqual({ ok: false, error: "It is at Ordered, so it has no next contact." });
  });
});

describe("setByHandNow", () => {
  const now = (...said: string[]) => setByHandNow(said.map((text) => ({ text })), "Next contact", PROFILE);
  const SET = "Note by Ann Example: Next contact set by hand: Fri 4 Dec.";

  it("is true while the line that set it is the newest to move it", () => {
    expect(now(SET, "Call by Bo Example: Quote discussed.")).toBe(true);
  });

  it("is false once a later call or note moves it, and when nobody set it", () => {
    expect(now("Call by Bo Example: Quote discussed. Next follow-up Mon 7 Dec", SET)).toBe(false);
    expect(now("Call by Bo Example: Quote discussed.")).toBe(false);
    expect(now()).toBe(false);
  });

  it("is not moved by a change to the record itself", () => {
    expect(now("Note by Ann Example: Source changed: Phone → Website", "Note by Ann Example: Designer set: Bo Example", "Note by Ann Example: Quote set by hand: 12,500.", SET)).toBe(true);
  });
});
