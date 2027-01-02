import { describe, expect, it } from "vitest";
import { canBeReached, contactKind, looksLikeCompany, mobileOf, reachedByMobileOnly, withOnePerson } from "./party";

const typed = (name: string, contact = "", personId?: string) => ({ name, contact, ...(personId ? { personId } : {}) });

describe("looksLikeCompany", () => {
  it("knows a company by the words its name carries", () => {
    for (const name of ["Example Holdings Ltd", "The Example Family Trust", "Example & Co.", "Example Inc", "EXAMPLE LIMITED"]) expect(looksLikeCompany(name)).toBe(true);
  });

  it("does not take a person's name for one", () => {
    for (const name of ["Ann Example", "Cole Example", "Inca Example", "Corey Trusty"]) expect(looksLikeCompany(name)).toBe(false);
  });
});

describe("contactKind", () => {
  it("is an email when it has the shape of one, else a mobile, else nothing", () => {
    expect(contactKind("ann@example.com")).toBe("email");
    expect(contactKind(" 0491 570 006 ")).toBe("phone");
    expect(contactKind("ann@")).toBe("phone");
    expect([contactKind(""), contactKind("  "), contactKind(null)]).toEqual(["none", "none", "none"]);
  });
});

describe("canBeReached", () => {
  it("needs a name, and a way to reach them", () => {
    expect(canBeReached(typed("Ann Example", "0491 570 006"))).toBe(true);
    expect(canBeReached(typed("Ann Example", "ann@example.com"))).toBe(true);
    expect(canBeReached(typed("Example Ltd"))).toBe(true);
    expect(canBeReached(typed("Ann Example", "", "person-ann"))).toBe(true);
    expect(canBeReached(typed("Ann Example"))).toBe(false);
    expect(canBeReached(typed("", "0491 570 006"))).toBe(false);
  });
});

describe("reachedByMobileOnly", () => {
  it("is true only when a mobile is all there is", () => {
    expect(reachedByMobileOnly([typed("Ann Example", "0491 570 006")])).toBe(true);
    expect(reachedByMobileOnly([typed("Ann Example", "0491 570 006"), typed("Bo Example", "bo@example.com")])).toBe(false);
    expect(reachedByMobileOnly([typed("Ann Example")])).toBe(false);
  });
});

describe("withOnePerson", () => {
  it("marks the first contact with a mobile when no one else can be the deal's person", () => {
    const saved = withOnePerson([typed("Ann Example"), typed("Bo Example", "0491 570 156"), typed("Cy Example", "0491 570 157")]);
    expect(saved.map((c) => c.asPerson ?? false)).toEqual([false, true, false]);
  });

  it("marks nobody when one is a person or a company already", () => {
    const mobile = typed("Bo Example", "0491 570 156");
    for (const party of [typed("Ann Example", "ann@example.com"), typed("Example Ltd"), typed("Ann Example", "", "person-ann")]) {
      expect(withOnePerson([mobile, party]).some((c) => c.asPerson)).toBe(false);
    }
  });
});

describe("mobileOf", () => {
  it("is the contact when that is a mobile, else the one typed beside the email", () => {
    expect(mobileOf({ contact: " 0491 570 006 " })).toBe("0491 570 006");
    expect(mobileOf({ contact: "ann@example.com", mobile: " 0491 570 006 " })).toBe("0491 570 006");
    expect(mobileOf({ contact: "ann@example.com" })).toBeNull();
    expect(mobileOf({ contact: null })).toBeNull();
  });
});
