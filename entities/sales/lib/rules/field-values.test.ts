import { describe, expect, it } from "vitest";
import { checkFieldValue, isDay, type ProfileField } from "./field-values";

const field = (type: ProfileField["type"]): ProfileField => ({ key: "quote", label: "Quote", type, missing: "Add the quote." });
const kept = (type: ProfileField["type"], typed: string | boolean) => checkFieldValue(field(type), typed);

describe("isDay", () => {
  it("is a day on the calendar, written year first", () => {
    expect(["2026-11-20", "2028-02-29"].map(isDay)).toEqual([true, true]);
    expect(["2026-02-30", "2027-02-29", "2026-13-01", "20-11-2026", "2026-11-20T00:00:00Z", ""].map(isDay)).toEqual([false, false, false, false, false, false]);
  });
});

describe("checkFieldValue", () => {
  it("keeps money in cents, however it is typed", () => {
    expect(["12500", "12,500", "€12,500.50", " 12500.5 "].map((t) => kept("money", t))).toEqual([1250000, 1250000, 1250050, 1250050].map((value) => ({ ok: true, value })));
    expect(kept("money", "0")).toEqual({ ok: true, value: 0 });
    for (const typed of ["about ten", "-5", "1.234", "1.2.3"]) expect(kept("money", typed)).toEqual({ ok: false, error: "Quote is an amount, such as 12,500." });
  });

  it("keeps a day, and a month as its first", () => {
    expect(kept("date", "2027-02-14")).toEqual({ ok: true, value: "2027-02-14" });
    expect(kept("date", "2027-02-30")).toEqual({ ok: false, error: "Pick a day." });
    expect(kept("month", "2027-02-01")).toEqual({ ok: true, value: "2027-02-01" });
    expect(kept("month", "2027-02-14")).toEqual({ ok: false, error: "Pick a month." });
  });

  it("keeps a link only when it is one to a website", () => {
    expect(kept("link", "https://files.example.com/plan.pdf")).toEqual({ ok: true, value: "https://files.example.com/plan.pdf" });
    for (const typed of ["plan.pdf", "javascript:alert(1)", "https://", "file:///etc/hosts"]) expect(kept("link", typed)).toEqual({ ok: false, error: "Quote is a link, starting with https." });
  });

  it("keeps a tick as true and an empty field as nothing, so a stage that needs it asks again", () => {
    expect(kept("yes", true)).toEqual({ ok: true, value: true });
    expect(kept("yes", false)).toEqual({ ok: true, value: null });
    for (const type of ["text", "money", "date", "month", "link"] as const) expect(kept(type, "  ")).toEqual({ ok: true, value: null });
  });

  it("keeps words as typed, up to a length", () => {
    expect(kept("text", " Oak doors ")).toEqual({ ok: true, value: "Oak doors" });
    expect(kept("text", "x".repeat(2001)).ok).toBe(false);
  });
});
