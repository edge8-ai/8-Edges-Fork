import { describe, expect, it } from "vitest";
import {
  ALREADY_ON_TEAM,
  domainAllowed,
  domainHint,
  JOIN_REFUSAL,
  JOIN_REFUSAL_BODY,
  JOIN_PAGE_TITLE,
  JOIN_REFUSAL_HEAD,
  JoinInput,
  joinPlan,
  screenFor,
  type FinishFacts,
  type SubmitFacts,
} from "./join-plan";

// I2.299.4. The join page's two steps read one planner, so the form and the
// finishing step cannot disagree, and every refusal is the same sentence.
const submit = (over: Partial<SubmitFacts> = {}): SubmitFacts => ({ step: "submit", link: "live", domainAllowed: true, recentlySent: false, ...over });
const finish = (over: Partial<FinishFacts> = {}): FinishFacts => ({
  step: "finish",
  link: "live",
  believed: true,
  sameLink: true,
  domainAllowed: true,
  identity: "nobody",
  removedSinceIssued: false,
  ...over,
});
const REFUSED = { outcome: "refused", message: JOIN_REFUSAL };

describe("joinPlan, the one refusal", () => {
  it("reads the spec's sentence word for word", () => {
    expect(JOIN_REFUSAL).toBe("This link no longer works. It may have expired or been turned off, or this email cannot join with it.");
    // The refusal card splits it into a heading and a box; together they are the sentence.
    expect(`${JOIN_REFUSAL_HEAD} ${JOIN_REFUSAL_BODY}`).toBe(JOIN_REFUSAL);
  });
});

describe("joinPlan on submit", () => {
  it.each([
    ["a live link and an allowed email", submit(), { outcome: "send" }],
    ["an email sent minutes ago", submit({ recentlySent: true }), { outcome: "already-sent" }],
    ["an unknown link", submit({ link: "unknown" }), REFUSED],
    ["a revoked link", submit({ link: "revoked" }), REFUSED],
    ["an expired link", submit({ link: "expired" }), REFUSED],
    ["a used-up link", submit({ link: "full" }), REFUSED],
    ["an email at another domain", submit({ domainAllowed: false }), REFUSED],
    // The throttle never turns a refusal into "check your email".
    ["another domain, sent minutes ago", submit({ domainAllowed: false, recentlySent: true }), REFUSED],
  ])("%s", (_case, facts, plan) => {
    expect(joinPlan(facts)).toEqual(plan);
  });

  it("never asks who the email is, so a colleague's address and a stranger's get the same answer", () => {
    // SubmitFacts has no identity: the form cannot be used to learn who works here.
    expect(Object.keys(submit()).sort()).toEqual(["domainAllowed", "link", "recentlySent", "step"]);
  });
});

describe("joinPlan on finish", () => {
  it.each([
    // Who an email already is.
    ["current staff", finish({ identity: "staff" }), { outcome: "sign-in", message: ALREADY_ON_TEAM }],
    ["someone who has left", finish({ identity: "left" }), REFUSED],
    ["a login that is not staff", finish({ identity: "login" }), REFUSED],
    ["a CRM contact (People, no team row, no login)", finish({ identity: "contact" }), { outcome: "join", person: "reuse" }],
    ["nobody yet", finish({ identity: "nobody" }), { outcome: "join", person: "new" }],
    // Each link state.
    ["a revoked link", finish({ link: "revoked" }), REFUSED],
    ["an expired link", finish({ link: "expired" }), REFUSED],
    ["a used-up link", finish({ link: "full" }), REFUSED],
    ["an unknown link", finish({ link: "unknown" }), REFUSED],
    // The domain, and the sealed token from the email.
    ["an email at another domain", finish({ domainAllowed: false }), REFUSED],
    ["a tampered or expired token", finish({ believed: false }), REFUSED],
    ["a token sealed for another link", finish({ sameLink: false }), REFUSED],
    // A Remove since the email went out closes that email's door, though the address now reads as a contact.
    ["a contact removed from this link since the token was issued", finish({ identity: "contact", removedSinceIssued: true }), REFUSED],
    // A bad token is refused before who the email is can matter.
    ["a tampered token for current staff", finish({ believed: false, identity: "staff" }), REFUSED],
    ["current staff on a revoked link", finish({ link: "revoked", identity: "staff" }), REFUSED],
    // Who the email is was never read: refused, never a join as someone new.
    ["an email whose identity was not read", finish({ identity: null }), REFUSED],
  ])("%s", (_case, facts, plan) => {
    expect(joinPlan(facts)).toEqual(plan);
  });

  it("tells current staff, in so many words, to sign in", () => {
    expect(ALREADY_ON_TEAM).toBe("You are already on the team. Sign in to open your workspace.");
  });
});

describe("the page title", () => {
  it("names the organisation's team from NEXT_PUBLIC_ORG_NAME (vitest.setup.ts sets Acme Inc)", () => {
    expect(JOIN_PAGE_TITLE).toBe("Join · Acme Inc Team");
  });
});

describe("domainAllowed", () => {
  it.each([
    ["jordan@example.com", ["example.com"], true],
    ["Jordan@EXAMPLE.com", ["example.com"], true],
    ["jordan@example.org", ["example.com", "example.org"], true],
    ["jordan@mail.example.com", ["example.com"], false],
    ["jordan@example.com.evil.test", ["example.com"], false],
    ["jordan@notexample.com", ["example.com"], false],
    ["jordan", ["example.com"], false],
  ])("%s against %j is %s", (email, domains, allowed) => {
    expect(domainAllowed(email, domains)).toBe(allowed);
  });
});

describe("the form's words", () => {
  it.each([
    [["example.com"], "Only @example.com email addresses can join with this link."],
    [["example.com", "example.org"], "Only @example.com or @example.org email addresses can join with this link."],
  ])("names %j in the hint", (domains, hint) => {
    expect(domainHint(domains)).toBe(hint);
  });

  it("parses a name and a work email, lower-casing the email", () => {
    expect(JoinInput.parse({ fullName: "  Jordan Lee ", email: " Jordan.Lee@Example.com " })).toEqual({ fullName: "Jordan Lee", email: "jordan.lee@example.com" });
    expect(JoinInput.safeParse({ fullName: "J", email: "jordan@example.com" }).error?.issues[0]?.message).toBe("Give your full name.");
    expect(JoinInput.safeParse({ fullName: "Jordan Lee", email: "jordan" }).error?.issues[0]?.message).toBe("Give your work email.");
  });

  it.each([
    ["refused", "refused"],
    ["on-team", "member"],
    ["invalid", "form"],
    ["failed", "form"],
  ] as const)("shows an answer coded %j on the %s card", (code, screen) => {
    expect(screenFor(code)).toBe(screen);
  });
});
