import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { GREETING_COLUMNS, NAME_COLUMNS, NAME_ONLY_COLUMNS } from "@/kernel/config/people-name";
import { CURRENT_TEAM_STATUSES } from "@/kernel/identity/team-statuses";
import { IN_CHUNK, PAGE_ROWS, ReadFailure } from "./read";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const byKey = await import("./team-members");
const lists = await import("./team-members-lists");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

const names = (list: string) => list.split(",").map((c) => c.trim()).filter(Boolean).sort();

/** What a query asked for: the member's own columns, and the columns of the person behind them. */
function asked(call: { columns?: unknown }) {
  const [, own, person = ""] = /^(.*?)(?:, people:people!team_members_person_id_fkey\((.*)\))?$/.exec(String(call.columns))!;
  return { own: names(own), person: names(person) };
}

const PROFILE = "employee_number, employment_type, work_location, status, start_date, manager_id, employment_stage, probation_ends_on, department_id, position_id";
const RECORD =
  "employee_number, employment_type, employment_stage, work_location, career_level, status, start_date, contract_start_date, probation_ends_on, end_date, " +
  "termination_reason, termination_note, created_at, person_id, manager_id, position_id, department_id";

// Every read with the whole of what it may ask for: the member's own columns,
// then the person's. A column added to a read reaches every caller of it, so
// the lists are spelled out here and a wider read has to change them too.
const BY_ID = [
  ["teamMemberPeople", "id, person_id", ""],
  ["teamMemberStatuses", "id, status", ""],
  ["teamMemberEmploymentTypes", "id, employment_type", ""],
  ["teamMemberStandings", "id, status, employment_type", ""],
  ["teamMemberManagers", "id, manager_id", ""],
  ["teamMemberDepartments", "id, department_id", ""],
  ["teamMemberPositions", "id, position_id", ""],
  ["teamMemberLevels", "id, career_level, career_track", ""],
  ["teamMemberStartDates", "id, start_date", ""],
  ["teamMemberProbationEnds", "id, probation_ends_on", ""],
  ["teamMemberProbations", "id, employment_stage, probation_ends_on", ""],
  ["teamMemberProbationSubjectsWithEmail", "id, manager_id, start_date, employment_stage, probation_ends_on", NAME_COLUMNS],
  ["teamMemberContractDates", "id, contract_start_date", ""],
  ["teamMemberLeavePolicies", "id, leave_policy_id", ""],
  ["teamMemberNames", "id", NAME_ONLY_COLUMNS],
  ["teamMemberNamesWithEmail", "id", NAME_COLUMNS],
  ["teamMemberGreetingsWithEmail", "id", GREETING_COLUMNS],
  ["teamMemberEmails", "id", "email"],
  ["teamMemberNameParts", "id", "first_name, last_name, preferred_name"],
  ["teamMemberOwnProfiles", `id, ${PROFILE}`, `${NAME_COLUMNS}, phone, gender, emergency_contact_name, emergency_contact_phone, avatar_url, github_login, metadata`],
  ["teamMemberAdminRecords", `id, ${RECORD}`, `${NAME_COLUMNS}, first_name, last_name, phone, auth_user_id, city, country, linkedin_url`],
] as const;

const BY_PERSON = [
  ["personIdsWithMembership", "person_id"],
  ["teamMemberIdsOfPeople", "id, person_id"],
  ["teamStandingsOfPeople", "id, person_id, status, employment_type"],
  ["employmentTypesOfPeople", "person_id, employment_type"],
] as const;

const ANYONE = { statuses: "any", employment: "any" } as const;
type Which = Parameters<typeof lists.listTeamMemberIds>[0];

const LISTS: [keyof typeof lists, string, string, (which: Which) => Promise<unknown[]>][] = [
  ["listTeamMemberIds", "id", "", lists.listTeamMemberIds],
  ["listTeamMemberPeople", "id, person_id", "", lists.listTeamMemberPeople],
  ["listTeamMemberNamesWithEmail", "id", NAME_COLUMNS, lists.listTeamMemberNamesWithEmail],
  ["listReportingLines", "id, manager_id, status", "", lists.listReportingLines],
  ["listWorkLocations", "id, work_location", "", lists.listWorkLocations],
  ["listEmploymentDates", "id, status, start_date, end_date", "", lists.listEmploymentDates],
  ["listTeamMemberLeavePolicies", "id, leave_policy_id", "", lists.listTeamMemberLeavePolicies],
  ["listLeavePolicyMembersWithEmail", "id", NAME_COLUMNS, (which) => lists.listLeavePolicyMembersWithEmail("pol", which)],
  ["listTeamDirectory", "id, manager_id, work_location, department_id, position_id", "full_name, preferred_name, avatar_url", lists.listTeamDirectory],
  [
    "listOrgChartWithEmail",
    "id, person_id, manager_id, employment_type, work_location, department_id, position_id",
    `${NAME_COLUMNS}, avatar_url`,
    lists.listOrgChartWithEmail,
  ],
  [
    "listProbationsWithEmail",
    "id, person_id, manager_id, start_date, probation_ends_on, department_id, position_id",
    NAME_COLUMNS,
    lists.listProbationsWithEmail,
  ],
  ["listTeamMemberIdsInOnboarding", "id", "", (which) => lists.listTeamMemberIdsInOnboarding("2026-07-01", which)],
  [
    "listHiresWithEmailAndLeavingNotes",
    "id, status, employment_stage, start_date, end_date, probation_ends_on, termination_reason, termination_note",
    NAME_COLUMNS,
    (which) => lists.listHiresWithEmailAndLeavingNotes("2026-01-01", which),
  ],
  ["listReportsWithEmail", "id", NAME_COLUMNS, (which) => lists.listReportsWithEmail(["boss"], which)],
];

// Not in LISTS: it is told whose memberships count and nothing about employment.
const CONTRACTORS = ["listContractorsWithEmail", "id, person_id, status, start_date, department_id, position_id", NAME_COLUMNS] as const;

/** Every read of either file as [name, own columns, person columns]. */
const EVERY_READ: (readonly [string, string, string])[] = [
  ...BY_ID,
  ...BY_PERSON.map(([name, own]) => [name, own, ""] as const),
  ...LISTS.map(([name, own, person]) => [name, own, person] as const),
  CONTRACTORS,
];

it("covers every read the two files export", () => {
  expect([...Object.keys(byKey), ...Object.keys(lists)].sort()).toEqual([...EVERY_READ.map(([name]) => name), "countLeaversSince", "memberColumns"].sort());
});

// Without a fixed order two pages can overlap or skip a row, and without a
// range a full table is read for ever.
const PAGED = expect.arrayContaining(["order", "range"]);

describe.each(BY_ID)("%s", (name, own, person) => {
  const read = byKey[name];

  it("asks for its own columns and no others, a page at a time", async () => {
    script("team_members", { data: [{ id: "m1" }] });
    await read(["m1"]);
    expect(calls[0].ops).toEqual(PAGED);
    expect(asked(calls[0])).toEqual({ own: names(own), person: names(person) });
  });

  it("answers by id, reads each id once, and leaves out one that is not on file", async () => {
    script("team_members", { data: [{ id: "m1" }, { id: "m2" }] });
    const found = await read(["m1", "m2", "gone", "m1", null, undefined, ""]);
    expect([...found.keys()]).toEqual(["m1", "m2"]);
    expect(calls[0].filters).toEqual([["in", "id", ["m1", "m2", "gone"]]]);
  });

  it("reads nothing for no ids", async () => {
    expect((await read([])).size).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("raises a failed read rather than answering nobody", async () => {
    script("team_members", { error: { message: "db down" } });
    await expect(read(["m1"])).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe.each(BY_PERSON)("%s", (name, own) => {
  const read = byKey[name];

  it("asks for its own columns and no others, about these people and the statuses named", async () => {
    script("team_members", { data: [] });
    await read(["p1", "p1", "p2", null], { statuses: CURRENT_TEAM_STATUSES });
    expect(calls[0].ops).toEqual(PAGED);
    expect(asked(calls[0])).toEqual({ own: names(own), person: [] });
    expect(calls[0].filters).toEqual([
      ["in", "person_id", ["p1", "p2"]],
      ["in", "status", ["active", "on_leave", "notice"]],
    ]);
  });

  it("counts every membership, ended ones too, only when told to", async () => {
    script("team_members", { data: [] });
    await read(["p1"], { statuses: "any" });
    expect(calls[0].filters).toEqual([["in", "person_id", ["p1"]]]);
  });

  it("cannot be asked without saying which statuses count", () => {
    // @ts-expect-error the choice has no default: forgetting it would take someone who left for one of the team.
    const unsaid = () => read(["p1"]);
    expect(unsaid).toBeTypeOf("function");
  });

  it("reads nothing for no people, and raises a failed read rather than answering nobody", async () => {
    expect((await read([], { statuses: "any" })).size).toBe(0);
    expect(calls).toHaveLength(0);
    script("team_members", { error: { message: "db down" } });
    await expect(read(["p1"], { statuses: "any" })).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("someone with two engagements", () => {
  const TWO = [
    { id: "m1", person_id: "p1", status: "alumni", employment_type: "contract" },
    { id: "m2", person_id: "p1", status: "active", employment_type: "full_time" },
  ];

  it("comes back with both, so the caller says which one it means", async () => {
    script("team_members", { data: TWO }, { data: TWO }, { data: TWO }, { data: TWO });
    expect(await byKey.teamMemberIdsOfPeople(["p1", "p2"], { statuses: "any" })).toEqual(new Map([["p1", ["m1", "m2"]]]));
    expect((await byKey.teamStandingsOfPeople(["p1"], { statuses: "any" })).get("p1")).toEqual(TWO);
    expect((await byKey.employmentTypesOfPeople(["p1"], { statuses: "any" })).get("p1")).toEqual(["contract", "full_time"]);
    expect(await byKey.personIdsWithMembership(["p1"], { statuses: "any" })).toEqual(new Set(["p1"]));
  });
});

describe.each(LISTS)("%s", (_name, own, person, read) => {
  it("asks for its own columns and no others", async () => {
    script("team_members", { data: [{ id: "m1" }] });
    expect(await read(ANYONE)).toEqual([{ id: "m1" }]);
    expect(calls[0].ops).toEqual(PAGED);
    expect(asked(calls[0])).toEqual({ own: names(own), person: names(person) });
  });

  it("keeps to the statuses and the kind of employment named", async () => {
    script("team_members", { data: [] }, { data: [] }, { data: [] });
    await read({ statuses: ["active"], employment: "employees" });
    expect(calls[0].filters).toContainEqual(["in", "status", ["active"]]);
    expect(calls[0].filters).toContainEqual(["neq", "employment_type", "contract"]);
    await read({ statuses: "any", employment: "contractors" });
    expect(calls[1].filters).toContainEqual(["eq", "employment_type", "contract"]);
    await read({ statuses: "any", employment: "full_time" });
    expect(calls[2].filters).toContainEqual(["eq", "employment_type", "full_time"]);
  });

  it("raises a failed read rather than answering nobody", async () => {
    script("team_members", { error: { message: "db down" } });
    await expect(read(ANYONE)).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("a list", () => {
  it("cannot be asked for without saying whose memberships count and whether contractors do", () => {
    const unsaid = [
      // @ts-expect-error statuses has no default: forgetting it would bring back everyone who left.
      () => lists.listTeamMemberIds({ employment: "any" }),
      // @ts-expect-error employment has no default: forgetting it would put contractors in the employee cycle.
      () => lists.listTeamMemberIds({ statuses: "any" }),
    ];
    expect(unsaid).toHaveLength(2);
  });

  it("filters by nothing at all only when both choices say any", async () => {
    script("team_members", { data: [] });
    await lists.listTeamMemberIds(ANYONE);
    expect(calls[0].filters).toEqual([]);
  });

  it("narrows to the ids given, and takes no ids as nobody rather than as everybody", async () => {
    script("team_members", { data: [] });
    await lists.listTeamMemberIds({ ...ANYONE, statuses: ["active"], ids: ["m1", "m2", "m1"] });
    expect(calls[0].filters).toEqual([
      ["in", "status", ["active"]],
      ["in", "id", ["m1", "m2"]],
    ]);
    expect(await lists.listTeamMemberIds({ ...ANYONE, ids: [] })).toEqual([]);
    expect(await lists.listTeamMemberIds({ ...ANYONE, ids: new Map<string, string[]>().get("not on the team") })).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("longer than one answer from the database is read to its end", async () => {
    script("team_members", { data: Array.from({ length: PAGE_ROWS }, (_, i) => ({ id: `m${i}` })) }, { data: [{ id: "last" }] });
    const rows = await lists.listTeamMemberIds(ANYONE);
    expect(rows).toHaveLength(PAGE_ROWS + 1);
    expect(rows.at(-1)?.id).toBe("last");
  });
});

describe("a long list of ids", () => {
  it("is read a group at a time, and a failure in a later group is still raised", async () => {
    const ids = Array.from({ length: IN_CHUNK + 1 }, (_, i) => `m${i}`);
    script("team_members", { data: [{ id: "m0" }] }, { data: [{ id: `m${IN_CHUNK}` }] });
    expect([...(await byKey.teamMemberNames(ids)).keys()]).toEqual(["m0", `m${IN_CHUNK}`]);
    script("team_members", { data: [{ id: "m0" }] }, { error: { message: "db down" } });
    await expect(byKey.teamMemberNames(ids)).rejects.toThrow("db down");
  });
});

describe("the lists with a question of their own", () => {
  it("listLeavePolicyMembersWithEmail keeps to the policy named", async () => {
    script("team_members", { data: [] });
    await lists.listLeavePolicyMembersWithEmail("pol", { statuses: ["active"], employment: "any" });
    expect(calls[0].filters).toEqual([
      ["in", "status", ["active"]],
      ["eq", "leave_policy_id", "pol"],
    ]);
  });

  it("listProbationsWithEmail keeps to people on probation", async () => {
    script("team_members", { data: [] });
    await lists.listProbationsWithEmail(ANYONE);
    expect(calls[0].filters).toEqual([["eq", "employment_stage", "probation"]]);
  });

  it("listProbationsWithEmail asks the same of the ids given", async () => {
    script("team_members", { data: [] });
    await lists.listProbationsWithEmail({ ...ANYONE, ids: ["m1"] });
    expect(calls[0].filters).toContainEqual(["eq", "employment_stage", "probation"]);
    expect(calls[0].filters).toContainEqual(["in", "id", ["m1"]]);
  });

  it("listContractorsWithEmail asks for its own columns, of contractors only, in the statuses named", async () => {
    script("team_members", { data: [] }, { data: [] }, { error: { message: "db down" } });
    await lists.listContractorsWithEmail({ statuses: "any" });
    expect(calls[0].ops).toEqual(PAGED);
    expect(asked(calls[0])).toEqual({ own: names(CONTRACTORS[1]), person: names(CONTRACTORS[2]) });
    expect(calls[0].filters).toEqual([["eq", "employment_type", "contract"]]);
    await lists.listContractorsWithEmail({ statuses: ["active"], ids: ["m1"] });
    expect(calls[1].filters).toEqual([
      ["in", "status", ["active"]],
      ["eq", "employment_type", "contract"],
      ["in", "id", ["m1"]],
    ]);
    expect(await lists.listContractorsWithEmail({ statuses: "any", ids: undefined })).toEqual([]);
    await expect(lists.listContractorsWithEmail({ statuses: "any" })).rejects.toBeInstanceOf(ReadFailure);
  });

  it("listTeamMemberIdsInOnboarding takes an onboarding stage, or a start on or after the day given", async () => {
    script("team_members", { data: [] });
    await lists.listTeamMemberIdsInOnboarding("2026-07-01", ANYONE);
    expect(calls[0].filters).toEqual([["or", "employment_stage.in.(pre_boarding,probation),start_date.gte.2026-07-01"]]);
  });

  it("listHiresWithEmailAndLeavingNotes keeps to people who started on or after the day given", async () => {
    script("team_members", { data: [] });
    await lists.listHiresWithEmailAndLeavingNotes("2026-01-01", ANYONE);
    expect(calls[0].filters).toEqual([["gte", "start_date", "2026-01-01"]]);
  });

  it("listReportsWithEmail keeps to these managers' reports, and finds nobody for no manager", async () => {
    script("team_members", { data: [] });
    await lists.listReportsWithEmail(["boss", "boss"], ANYONE);
    expect(calls[0].filters).toEqual([["in", "manager_id", ["boss"]]]);
    expect(await lists.listReportsWithEmail([], ANYONE)).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("countLeaversSince counts people who left on or after the day given, and raises a failed count", async () => {
    script("team_members", { count: 3 });
    expect(await lists.countLeaversSince("2026-01-01")).toBe(3);
    expect(calls[0].filters).toEqual([
      ["in", "status", ["alumni", "terminated"]],
      ["gte", "end_date", "2026-01-01"],
    ]);
    expect(calls[0].selectOptions).toEqual({ count: "exact", head: true });
    script("team_members", { error: { message: "db down" } });
    await expect(lists.countLeaversSince("2026-01-01")).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("what is private about a member", () => {
  // The two that are made of private columns, each held to its one page by
  // people-private-reads.test.ts.
  const WHOLE = ["teamMemberOwnProfiles", "teamMemberAdminRecords"];
  const carrying = (column: string) => EVERY_READ.filter(([, own, person]) => names(`${own}, ${person}`).includes(column)).map(([name]) => name);
  const besidesWhole = (column: string) => carrying(column).filter((name) => !WHOLE.includes(name));

  it("an address comes only from a read whose name says so", () => {
    expect(besidesWhole("email").filter((name) => !/Email/.test(name))).toEqual([]);
    expect(EVERY_READ.map(([name]) => name).filter((name) => /Email/.test(name) && !carrying("email").includes(name))).toEqual([]);
  });

  it("why someone left comes only from the read named for it", () => {
    expect(besidesWhole("termination_note")).toEqual(["listHiresWithEmailAndLeavingNotes"]);
    expect(besidesWhole("termination_reason")).toEqual(["listHiresWithEmailAndLeavingNotes"]);
  });

  it("the employment stage, which can say why someone left, comes only from the probation reads and the hires list", () => {
    expect(besidesWhole("employment_stage")).toEqual(["teamMemberProbations", "teamMemberProbationSubjectsWithEmail", "listHiresWithEmailAndLeavingNotes"]);
  });

  it("contract dates come only from the read named for them", () => {
    expect(besidesWhole("contract_start_date")).toEqual(["teamMemberContractDates"]);
  });

  it("the person's phone, emergency contact, gender and metadata come only from a whole record", () => {
    for (const column of ["phone", "emergency_contact_name", "emergency_contact_phone", "gender", "metadata"]) expect(besidesWhole(column)).toEqual([]);
  });

  it("what they are allowed to do comes from no read here", () => {
    expect(carrying("permissions")).toEqual([]);
  });
});
