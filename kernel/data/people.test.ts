import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { GREETING_COLUMNS, NAME_COLUMNS, NAME_ONLY_COLUMNS } from "@/kernel/config/people-name";
import { IN_CHUNK, ReadFailure } from "./read";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const people = await import("./people");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

const columnsOf = (call: { columns?: unknown }) => String(call.columns).split(",").map((c) => c.trim()).sort();
const columns = (list: string) => list.split(",").map((c) => c.trim()).sort();

// Every read by id with the whole of what it may ask for. A column added to a
// read reaches every caller of it, so the list is spelled out here and a wider
// read has to change this table too.
const BY_ID = [
  ["peopleOnFile", "id, archived_at"],
  ["peopleNames", `id, ${NAME_ONLY_COLUMNS}`],
  ["peopleNamesWithEmail", `id, ${NAME_COLUMNS}`],
  ["peopleGreetingsWithEmail", `id, ${GREETING_COLUMNS}`],
  ["peopleEmails", "id, email"],
  ["peoplePhones", "id, phone"],
  ["peoplePlaces", "id, city, country"],
  ["peopleTimezones", "id, timezone, country"],
  ["peopleFocusHours", "id, timezone, daily_focus_hours"],
  ["peopleFaces", "id, avatar_url"],
  ["peopleSources", "id, source"],
  ["peopleTeamFlags", "id, is_team_member"],
  ["peoplePersonas", "id, persona"],
  ["peopleSignIns", "id, email, auth_user_id, archived_at"],
  ["peopleMetadata", "id, metadata"],
  ["peopleLarkEmails", "id, lark_email"],
  ["peopleLarkOptOuts", "id, lark_dm_opt_out"],
  ["peopleMarketingStanding", "id, persona, do_not_contact, is_team_member, marketing_consent, archived_at"],
  ["peopleTeamPages", "id, avatar_url, graduated_from"],
  ["peopleEmergencyContacts", "id, emergency_contact_name, emergency_contact_phone"],
  ["peopleWholeRecords", "*"],
] as const;

describe.each(BY_ID)("%s", (name, expected) => {
  const read = people[name];

  it("asks for its own columns and no others", async () => {
    script("people", { data: [{ id: "p1" }] });
    await read(["p1"]);
    expect(columnsOf(calls[0])).toEqual(columns(expected));
  });

  it("answers by id, reads each id once, and leaves out one that is not on file", async () => {
    script("people", { data: [{ id: "p1" }, { id: "p2" }] });
    const found = await read(["p1", "p2", "gone", "p1", null, undefined, ""]);
    expect([...found.keys()]).toEqual(["p1", "p2"]);
    expect(calls[0].filters).toEqual([["in", "id", ["p1", "p2", "gone"]]]);
  });

  it("counts archived people unless told to leave them out", async () => {
    script("people", { data: [] });
    await read(["p1"], { archived: "exclude" });
    expect(calls[0].filters).toContainEqual(["is", "archived_at", null]);
  });

  it("reads nothing for no ids", async () => {
    expect((await read([])).size).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("raises a failed read rather than answering nobody", async () => {
    script("people", { error: { message: "db down" } });
    await expect(read(["p1"])).rejects.toBeInstanceOf(ReadFailure);
  });
});

it("covers every read by id this file exports", () => {
  const byKey = ["personIdOfAuthUser", "personIdOfGithubLogin"];
  expect(Object.keys(people).filter((name) => !byKey.includes(name)).sort()).toEqual(BY_ID.map(([name]) => name).sort());
});

describe("an address", () => {
  // These say it another way: each is named for a record that is made of contact details.
  const CONTACT_RECORDS = ["peopleSignIns", "peopleWholeRecords"];

  it("comes only from a read whose name says so", () => {
    const withAddress = BY_ID.filter(([, list]) => list === "*" || columns(list).includes("email")).map(([name]) => name);
    expect(withAddress.filter((name) => !/Email/.test(name)).sort()).toEqual([...CONTACT_RECORDS].sort());
  });
});

it("gives metadata only to a read that is named for it, or for the whole record", () => {
  expect(BY_ID.filter(([, list]) => list === "*" || columns(list).includes("metadata")).map(([name]) => name)).toEqual(["peopleMetadata", "peopleWholeRecords"]);
});

describe("a long list of ids", () => {
  it("is read a group at a time, and a failure in a later group is still raised", async () => {
    const ids = Array.from({ length: IN_CHUNK + 1 }, (_, i) => `p${i}`);
    script("people", { data: [{ id: "p0" }] }, { data: [{ id: `p${IN_CHUNK}` }] });
    expect([...(await people.peopleNames(ids)).keys()]).toEqual(["p0", `p${IN_CHUNK}`]);
    expect(calls).toHaveLength(2);

    script("people", { data: [{ id: "p0" }] }, { error: { message: "db down" } });
    await expect(people.peopleNames(ids)).rejects.toThrow("db down");
  });
});

describe("peopleNames", () => {
  it("never carries an address, even for someone with no name", async () => {
    script("people", { data: [{ id: "p1", display_name: null, preferred_name: null, full_name: null, email: "ann@example.test" }] });
    expect((await people.peopleNames(["p1"])).get("p1")).toEqual({ id: "p1", display_name: null, preferred_name: null, full_name: null });
  });
});

describe.each([
  ["personIdOfAuthUser", "auth_user_id"],
  ["personIdOfGithubLogin", "github_login"],
] as const)("%s", (name, column) => {
  const read = people[name];

  it("names the person who holds it, by the id alone", async () => {
    script("people", { data: [{ id: "p1" }] });
    expect(await read("key-1", { archived: "include" })).toBe("p1");
    expect(calls[0].filters).toEqual([["eq", column, "key-1"]]);
    expect(calls[0].columns).toBe("id");
  });

  it("leaves an archived holder out when told to", async () => {
    script("people", { data: [] });
    expect(await read("key-1", { archived: "exclude" })).toBeNull();
    expect(calls[0].filters).toContainEqual(["is", "archived_at", null]);
  });

  it("cannot be asked without saying whether an archived holder counts", () => {
    // @ts-expect-error the choice has no default, so forgetting it does not compile.
    const unsaid = () => read("key-1");
    expect(unsaid).toBeTypeOf("function");
  });

  it("raises a failed read rather than saying nobody holds it", async () => {
    script("people", { error: { message: "db down" } });
    await expect(read("key-1", { archived: "exclude" })).rejects.toBeInstanceOf(ReadFailure);
  });
});
