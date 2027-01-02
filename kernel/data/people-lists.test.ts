import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { NAME_COLUMNS } from "@/kernel/config/people-name";
import { PAGE_ROWS, ReadFailure } from "./read";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const lists = await import("./people-lists");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

const columns = (list: unknown) => String(list).split(",").map((c) => c.trim()).sort();
const NOT_ARCHIVED = ["is", "archived_at", null];

// Every list and search with the whole of what it may ask for, as in people.test.ts.
const READS: [keyof typeof lists, string, () => Promise<unknown[]>][] = [
  ["listPeopleNamesWithEmail", `id, ${NAME_COLUMNS}`, () => lists.listPeopleNamesWithEmail()],
  ["listPeopleFlaggedTeamWithEmail", `id, ${NAME_COLUMNS}`, () => lists.listPeopleFlaggedTeamWithEmail()],
  ["listSubscribedPeople", "id, is_team_member", () => lists.listSubscribedPeople()],
  ["listMarketingContactsWithEmail", `id, ${NAME_COLUMNS}, persona, do_not_contact, is_team_member, marketing_consent`, () => lists.listMarketingContactsWithEmail({ consent: "any" })],
  ["listAudienceFlags", "id, persona, do_not_contact, is_team_member, marketing_consent", () => lists.listAudienceFlags()],
  ["listContactOrigins", "id, persona, source, country", () => lists.listContactOrigins()],
  ["newestContactsWithEmail", `id, ${NAME_COLUMNS}, persona, source, created_at`, () => lists.newestContactsWithEmail({ limit: 5 })],
  ["peopleMatchingWithEmail", `id, ${NAME_COLUMNS}`, () => lists.peopleMatchingWithEmail(["ann"], 8)],
  ["peopleMatchingWithEmailAndPhone", `id, ${NAME_COLUMNS}, phone`, () => lists.peopleMatchingWithEmailAndPhone(["ann"], 8)],
  ["peopleByPhoneWithEmail", `id, ${NAME_COLUMNS}`, () => lists.peopleByPhoneWithEmail("0900000000")],
  ["peopleByFullNameWithEmail", "id, email", () => lists.peopleByFullNameWithEmail("Ann Example", { limit: 10 })],
];

describe.each(READS)("%s", (_name, expected, read) => {
  it("asks for its own columns and no others, and leaves archived people out", async () => {
    script("people", { data: [{ id: "p1" }] });
    expect(await read()).toEqual([{ id: "p1" }]);
    expect(columns(calls[0].columns)).toEqual(columns(expected));
    expect(calls[0].filters).toContainEqual(NOT_ARCHIVED);
  });

  it("raises a failed read rather than answering nobody", async () => {
    script("people", { error: { message: "db down" } });
    await expect(read()).rejects.toBeInstanceOf(ReadFailure);
  });
});

it("covers every list this file exports", () => {
  expect(Object.keys(lists).sort()).toEqual([...READS.map(([name]) => name), "peopleAtDomainWithEmailAndMetadata"].sort());
});

it("says WithEmail in the name of every list that answers with an address, and of no other", () => {
  for (const [name, list] of READS) expect([name, /WithEmail/.test(name)]).toEqual([name, columns(list).includes("email")]);
});

describe("a list longer than one answer from the database", () => {
  it("is read to its end, not cut at the first thousand", async () => {
    const page = Array.from({ length: PAGE_ROWS }, (_, i) => ({ id: `p${i}` }));
    script("people", { data: page }, { data: [{ id: "last" }] });
    const rows = await lists.listContactOrigins();
    expect(rows).toHaveLength(PAGE_ROWS + 1);
    expect(rows.at(-1)?.id).toBe("last");
  });
});

describe("listPeopleFlaggedTeamWithEmail", () => {
  it("keeps to people flagged as team, and counts archived ones only when told to", async () => {
    script("people", { data: [] });
    await lists.listPeopleFlaggedTeamWithEmail({ archived: "include" });
    expect(calls[0].filters).toEqual([["eq", "is_team_member", true]]);
  });
});

describe("listSubscribedPeople", () => {
  it("keeps to people who agreed to marketing email", async () => {
    script("people", { data: [] });
    await lists.listSubscribedPeople();
    expect(calls[0].filters).toContainEqual(["eq", "marketing_consent", "subscribed"]);
  });
});

describe("listMarketingContactsWithEmail", () => {
  it("narrows by consent, persona and the people asked about", async () => {
    script("people", { data: [] });
    await lists.listMarketingContactsWithEmail({ consent: "subscribed", personas: ["founder"], ids: ["p1", "p2", "p1"] });
    expect(calls[0].filters).toEqual([
      NOT_ARCHIVED,
      ["in", "id", ["p1", "p2"]],
      ["eq", "marketing_consent", "subscribed"],
      ["in", "persona", ["founder"]],
    ]);
  });

  it("takes an empty list of people as nobody, not as everybody", async () => {
    expect(await lists.listMarketingContactsWithEmail({ consent: "any", ids: [] })).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("cannot be asked without saying whether consent counts", () => {
    // @ts-expect-error consent has no default: leaving it out once meant people who had refused.
    const unsaid = () => lists.listMarketingContactsWithEmail({ personas: ["founder"] });
    expect(unsaid).toBeTypeOf("function");
  });

  it("takes no personas as any persona", async () => {
    script("people", { data: [] });
    await lists.listMarketingContactsWithEmail({ consent: "any", personas: [] });
    expect(calls[0].filters).toEqual([NOT_ARCHIVED]);
  });
});

describe("newestContactsWithEmail", () => {
  it("leaves the named personas out and keeps people who have none", async () => {
    script("people", { data: [] });
    await lists.newestContactsWithEmail({ limit: 5, withoutPersonas: ["job_seeker", "vendor"] });
    expect(calls[0].filters).toContainEqual(["or", "persona.is.null,persona.not.in.(job_seeker,vendor)"]);
  });
});

describe.each([
  ["peopleMatchingWithEmail", "full_name.ilike.*ann*,email.ilike.*ann*"],
  ["peopleMatchingWithEmailAndPhone", "full_name.ilike.*ann*,email.ilike.*ann*,phone.ilike.*ann*"],
] as const)("%s", (name, expected) => {
  it("needs every word to be somewhere in what it searches", async () => {
    script("people", { data: [] });
    await lists[name](["ann", "lee"], 8);
    expect(calls[0].filters).toEqual([NOT_ARCHIVED, ["or", expected], ["or", expected.replaceAll("ann", "lee")]]);
  });

  it("finds nobody for words that hold nothing to search by, rather than everybody", async () => {
    expect(await lists[name](["", " ", "%*", '""', '"*"'], 8)).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe("peopleByFullNameWithEmail", () => {
  it("matches the name as written, case aside, and leaves the asker out", async () => {
    script("people", { data: [] });
    await lists.peopleByFullNameWithEmail(" Ann_Example ", { leaveOut: "p1", limit: 10 });
    expect(calls[0].filters).toEqual([NOT_ARCHIVED, ["neq", "id", "p1"], ["ilike", "full_name", "Ann\\_Example"]]);
  });

  it("finds nobody for a blank name", async () => {
    expect(await lists.peopleByFullNameWithEmail("  ", { limit: 10 })).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe("peopleByPhoneWithEmail", () => {
  it("finds nobody for a blank phone, rather than everyone recorded without one", async () => {
    expect(await lists.peopleByPhoneWithEmail(" ")).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe("peopleAtDomainWithEmailAndMetadata", () => {
  it("finds the people at one domain, archived ones included, with their metadata", async () => {
    script("people", { data: [{ id: "p1", email: "ann@example.test", metadata: {} }] });
    expect(await lists.peopleAtDomainWithEmailAndMetadata("@example.test")).toHaveLength(1);
    expect(columns(calls[0].columns)).toEqual(columns("id, email, metadata"));
    expect(calls[0].filters).toEqual([["ilike", "email", "%@example.test"]]);
  });

  it("finds nobody for a blank ending, and raises a failed read", async () => {
    expect(await lists.peopleAtDomainWithEmailAndMetadata("")).toEqual([]);
    expect(calls).toHaveLength(0);
    script("people", { error: { message: "db down" } });
    await expect(lists.peopleAtDomainWithEmailAndMetadata("@example.test")).rejects.toBeInstanceOf(ReadFailure);
  });
});
