import { describe, expect, it } from "vitest";
import {
  isPageLoad,
  PRACTICE_NOTICES,
  practiceCookieValue,
  practiceLapsesAt,
  practiceRefusalOf,
  practiceReturnPath,
  slidePracticeCookie,
} from "./practice-cookie";

// The practice company's cookie as the proxy handles it (docs/engineering/practice-company.md,
// step 7), where Enter and Leave land, and the refusal notices.

const user = "11111111-1111-4111-8111-111111111111";
const tenAm = Date.UTC(2030, 4, 2, 3, 0); // 10:00 at the office
/** A whole page loading, and a request an open page sends: a change, a refresh or a prefetched link. */
const load = { pageLoad: true, userId: user };
const fromThePage = { pageLoad: false, userId: user };

describe("the cookie sliding with use", () => {
  it("does nothing without the cookie", () => {
    expect(slidePracticeCookie(undefined, tenAm, load)).toBeNull();
  });

  it("moves a live session's lapse time on with a page load", () => {
    const out = slidePracticeCookie(practiceCookieValue(user, tenAm + 30 * 60 * 1000), tenAm, load);
    expect(out).toEqual({ set: practiceCookieValue(user, practiceLapsesAt(tenAm)) });
  });

  it("leaves it alone within a minute of the last move, so not every load sets it", () => {
    expect(slidePracticeCookie(practiceCookieValue(user, practiceLapsesAt(tenAm) - 30_000), tenAm, load)).toBeNull();
  });

  it("never moves it past midnight at the office", () => {
    const elevenPm = Date.UTC(2030, 4, 2, 16, 0);
    const midnight = Date.UTC(2030, 4, 2, 17, 0);
    expect(slidePracticeCookie(practiceCookieValue(user, elevenPm + 30 * 60 * 1000), elevenPm, load)).toEqual({ set: practiceCookieValue(user, midnight) });
    expect(slidePracticeCookie(practiceCookieValue(user, midnight), elevenPm + 50 * 60 * 1000, load)).toBeNull();
  });

  it("clears a lapsed or unreadable cookie on a page load, so the page is real", () => {
    expect(slidePracticeCookie(practiceCookieValue(user, tenAm - 1), tenAm, load)).toEqual({ clear: true });
    expect(slidePracticeCookie("garbage", tenAm, load)).toEqual({ clear: true });
  });

  it("keeps a lapsed cookie on anything an open page sends, so its next change is refused and not run as real", () => {
    expect(slidePracticeCookie(practiceCookieValue(user, tenAm - 1), tenAm, fromThePage)).toBeNull();
    expect(slidePracticeCookie("garbage", tenAm, fromThePage)).toBeNull();
  });

  it("is not kept going by anyone but the person it names, and is cleared for them once it lapses", () => {
    const live = practiceCookieValue(user, tenAm + 30 * 60 * 1000);
    const lapsed = practiceCookieValue(user, tenAm - 1);
    for (const userId of ["22222222-2222-4222-8222-222222222222", null]) {
      expect(slidePracticeCookie(live, tenAm, { pageLoad: true, userId })).toBeNull();
      expect(slidePracticeCookie(lapsed, tenAm, { pageLoad: true, userId })).toEqual({ clear: true });
    }
  });
});

describe("what counts as loading a page", () => {
  it("is the browser loading a document, and not a request from a page already open", () => {
    expect(isPageLoad("GET", "document")).toBe(true);
    expect(isPageLoad("GET", "empty")).toBe(false);
    expect(isPageLoad("GET", null)).toBe(false);
    expect(isPageLoad("POST", "document")).toBe(false);
  });
});

describe("where Enter and Leave land", () => {
  it("is the page they were sent from, on Team or Admin", () => {
    expect(practiceReturnPath("/team/my-work")).toBe("/team/my-work");
    expect(practiceReturnPath("/admin/edges/priorities")).toBe("/admin/edges/priorities");
    expect(practiceReturnPath("/team")).toBe("/team");
  });

  it("is My Work for anything else, so it never leaves the site", () => {
    for (const bad of ["https://evil.example/team", "//evil.example", "/team//x", "/portal", "/teamx", "", null, undefined, "/team/a?x=1"]) {
      expect(practiceReturnPath(bad)).toBe("/team/my-work");
    }
  });
});

describe("the refusal notices", () => {
  it("name the refusal a digest carries, and nothing else", () => {
    expect(practiceRefusalOf("practice-refusal:file")).toBe("file");
    expect(practiceRefusalOf("practice-refusal:lapsed")).toBe("lapsed");
    expect(practiceRefusalOf("practice-refusal:nope")).toBeNull();
    expect(practiceRefusalOf("other-refusal:file")).toBeNull();
    expect(practiceRefusalOf(undefined)).toBeNull();
  });

  it("say what happened in plain words, red only for a session that ended", () => {
    for (const [kind, n] of Object.entries(PRACTICE_NOTICES)) {
      expect(n.title.length).toBeGreaterThan(10);
      expect(n.tone).toBe(kind === "lapsed" ? "err" : "warn");
    }
  });
});
