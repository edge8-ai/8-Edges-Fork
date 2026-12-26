import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import { asksSource, checkSourcePick, sourceChangeNote } from "./source-change";

const pick = (source: string, referrer = "") => checkSourcePick({ source, referrer }, PROFILE.sources);

describe("checkSourcePick", () => {
  it("refuses a blank source, so a change can never clear it, and one that is not on the list", () => {
    expect(pick("  ")).toEqual({ ok: false, error: "Pick a source." });
    expect(pick("Carrier pigeon")).toEqual({ ok: false, error: "Pick a source from the list." });
  });

  it("needs who referred them for a referral source", () => {
    expect(pick("Referral", " ")).toEqual({ ok: false, error: "Add who referred them." });
    expect(pick("Referral", " Cy Example ")).toEqual({ ok: true, source: "Referral", referrer: "Cy Example" });
  });

  it("drops a referrer typed before picking a source that is not a referral", () => {
    expect(pick("Website", "Cy Example")).toEqual({ ok: true, source: "Website", referrer: null });
  });
});

describe("sourceChangeNote", () => {
  it("says set the first time, and the old and the new source on a change", () => {
    expect(sourceChangeNote({ source: null, referrer: null }, { source: "Website", referrer: null })).toBe("Source set: Website");
    expect(sourceChangeNote({ source: "Phone", referrer: null }, { source: "Referral", referrer: "Cy Example" })).toBe("Source changed: Phone → Referral (referred by Cy Example)");
  });

  it("is null when nothing changed", () => {
    expect(sourceChangeNote({ source: "Website", referrer: null }, { source: "Website", referrer: null })).toBeNull();
  });
});

describe("asksSource", () => {
  it("is true only when a refusal asks for the source or who referred them", () => {
    expect(asksSource(["Add the source."])).toBe(true);
    expect(asksSource(["Attach the drawings.", "Add who referred them."])).toBe(true);
    expect(asksSource(["Attach the drawings."])).toBe(false);
    expect(asksSource([])).toBe(false);
  });
});
