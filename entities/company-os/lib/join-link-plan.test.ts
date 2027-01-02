import { describe, expect, it } from "vitest";
import {
  joinLinkFormInput,
  joinLinkSteps,
  joinLinkSummary,
  joinLinkWindow,
  MAX_JOIN_LINK_DAYS,
  NewJoinLinkInput,
  NO_DOMAIN_REFUSAL,
  parseDomains,
  readJoinLinkForm,
  usedLabel,
  type JoinLinkForm,
} from "./join-link-plan";

// I2.299.3. The New join link drawer's box and the create action read the same
// planner, so the words an admin is promised and the rules Create applies are
// tested once, here.

// company_os.join_links' join_links_expiry_window, as the migration writes it:
// expires_at > created_at and expires_at - created_at <= interval '30 days'.
const DAY_MS = 24 * 60 * 60 * 1000;
const passesExpiryWindow = (createdAt: string, expiresAt: string) => {
  const span = Date.parse(expiresAt) - Date.parse(createdAt);
  return span > 0 && span <= 30 * DAY_MS;
};

describe("joinLinkWindow", () => {
  const now = new Date("2026-12-03T08:15:42.123Z");

  it.each([1, 3, 7, 14, 30])("a %i-day link passes the database's expiry window", (days) => {
    const { createdAt, expiresAt } = joinLinkWindow(now, days);
    expect(passesExpiryWindow(createdAt, expiresAt)).toBe(true);
  });

  it("makes a 30-day link exactly 30 days long, from the one clock both columns are written with", () => {
    const { createdAt, expiresAt } = joinLinkWindow(now, MAX_JOIN_LINK_DAYS);
    expect(createdAt).toBe("2026-12-03T08:15:42.123Z");
    expect(expiresAt).toBe("2027-01-02T08:15:42.123Z");
  });

  it("refuses a link longer than 30 days before it reaches the database", () => {
    const input = NewJoinLinkInput.safeParse({ label: "Cohort", employmentType: "full_time", allowedDomains: "example.com", days: 31, cap: null });
    expect(input.success).toBe(false);
  });
});

describe("parseDomains", () => {
  it.each([
    ["example.com", ["example.com"]],
    ["@Example.COM", ["example.com"]],
    ["example.com, example.org", ["example.com", "example.org"]],
    ["example.com example.com,EXAMPLE.com", ["example.com"]],
    ["  mail.example.co.uk ;", ["mail.example.co.uk"]],
  ])("reads %j as %j", (text, domains) => {
    expect(parseDomains(text)).toEqual({ ok: true, domains });
  });

  it.each([
    ["", NO_DOMAIN_REFUSAL],
    [" , ", NO_DOMAIN_REFUSAL],
    ["example", "example is not an email domain. Write it as example.com."],
    ["exa mple.com", "exa is not an email domain. Write it as example.com."],
    ["ana@example.com", "ana@example.com is not an email domain. Write it as example.com."],
    ["gmail.com", "gmail.com is a personal mailbox domain, so anyone could join. Use your company's own domain."],
  ])("refuses %j", (text, error) => {
    expect(parseDomains(text)).toEqual({ ok: false, error });
  });
});

describe("what the drawer says", () => {
  const terms = { label: "January starters", employmentType: "full_time" as const, allowedDomains: ["example.com"], expiresAt: "2026-12-10T08:00:00.000Z", cap: 20 };

  it("lists the four steps, as the prototype words them", () => {
    expect(joinLinkSteps(terms)).toEqual([
      "You get a link to share. It is shown once.",
      "Anyone who opens it and gives an @example.com email is emailed a link to finish joining.",
      "When they open that, they join as Full-time holding the Team member baseline and no roles, and wait under Joined by link for you to confirm.",
      "The link stops working on Dec 10, 2026, after 20 people, or when you revoke it.",
    ]);
  });

  it("names every domain, and says when there is no cap", () => {
    const steps = joinLinkSteps({ ...terms, employmentType: "contract", allowedDomains: ["example.com", "example.org", "example.net"], cap: null });
    expect(steps[1]).toBe("Anyone who opens it and gives an @example.com, @example.org or @example.net email is emailed a link to finish joining.");
    expect(steps[3]).toBe("The link stops working on Dec 10, 2026, or when you revoke it.");
  });

  // kernel/identity/access.ts: full-time, part-time and intern are Team
  // members; contract is a Contractor. A joiner holds that and no role.
  it.each([
    ["full_time", "Full-time", "the Team member baseline"],
    ["part_time", "Part-time", "the Team member baseline"],
    ["intern", "Intern", "the Team member baseline"],
    ["contract", "Contractor", "the Contractor baseline"],
  ] as const)("says a %s joiner holds %s's baseline and no roles, in the box and the summary", (type, label, baseline) => {
    expect(joinLinkSteps({ ...terms, employmentType: type })[2]).toBe(
      `When they open that, they join as ${label} holding ${baseline} and no roles, and wait under Joined by link for you to confirm.`,
    );
    expect(joinLinkSummary({ ...terms, employmentType: type })[0]).toBe(`Joins as ${label}, holding ${baseline} and no roles`);
  });

  it("summarises the created link under its label", () => {
    expect(joinLinkSummary(terms)).toEqual([
      "Joins as Full-time, holding the Team member baseline and no roles",
      "Emails at @example.com",
      "Works until Dec 10, 2026, for up to 20 people",
    ]);
    expect(joinLinkSummary({ ...terms, cap: 1 })[2]).toBe("Works until Dec 10, 2026, for up to 1 person");
    expect(joinLinkSummary({ ...terms, cap: null })[2]).toBe("Works until Dec 10, 2026, for any number of people");
  });

  it.each([
    [2, 20, "2 of 20"],
    [0, null, "0, no limit"],
  ])("shows %i joined with a cap of %j as %j", (useCount, cap, label) => {
    expect(usedLabel(useCount, cap)).toBe(label);
  });
});

describe("readJoinLinkForm, the drawer's fields read by the action's schema", () => {
  const now = new Date("2026-12-03T08:00:00.000Z");
  const form = (over: Partial<JoinLinkForm> = {}): JoinLinkForm => ({
    label: "January starters",
    employmentType: "full_time",
    allowedDomains: "example.com",
    days: 7,
    upTo: "20",
    ...over,
  });

  it("previews a well-filled form and lets Create run", () => {
    expect(readJoinLinkForm(form(), now)).toEqual({
      preview: { label: "January starters", employmentType: "full_time", allowedDomains: ["example.com"], expiresAt: "2026-12-10T08:00:00.000Z", cap: 20 },
      ready: true,
      refusal: null,
    });
  });

  it("previews a blank label's link but holds Create back, without a word, as the drawer opens", () => {
    const read = readJoinLinkForm(form({ label: "  " }), now);
    expect(read.preview).not.toBeNull();
    expect(read.ready).toBe(false);
    expect(read.refusal).toBeNull();
  });

  it("reads an empty Up to as no limit", () => {
    expect(readJoinLinkForm(form({ upTo: " " }), now).preview?.cap).toBeNull();
  });

  // Each refusal here is the one the create action returns for the same fields.
  it.each([
    [{ upTo: "0" }, "Up to must be at least 1, or empty for no limit."],
    [{ upTo: "ten" }, "Up to must be at least 1, or empty for no limit."],
    [{ upTo: "2.5" }, "Up to must be at least 1, or empty for no limit."],
    [{ upTo: "10001" }, "Up to is 10,000 people at most."],
    [{ allowedDomains: "" }, NO_DOMAIN_REFUSAL],
    [{ allowedDomains: "gmail.com" }, "gmail.com is a personal mailbox domain, so anyone could join. Use your company's own domain."],
    [{ label: "x".repeat(121) }, "Keep the label under 120 characters."],
  ])("refuses %j with the action's words", (over, refusal) => {
    expect(readJoinLinkForm(form(over), now)).toMatchObject({ ready: false, refusal });
    const action = NewJoinLinkInput.safeParse(joinLinkFormInput(form(over)));
    expect(action.success).toBe(false);
    if (!action.success) expect(action.error.issues[0]?.message).toBe(refusal);
  });

  it("sends Create what the drawer previewed", () => {
    const sent = NewJoinLinkInput.parse(joinLinkFormInput(form({ allowedDomains: "@Example.com, example.org", upTo: "" })));
    expect(sent).toEqual({ label: "January starters", employmentType: "full_time", allowedDomains: ["example.com", "example.org"], days: 7, cap: null });
  });
});
