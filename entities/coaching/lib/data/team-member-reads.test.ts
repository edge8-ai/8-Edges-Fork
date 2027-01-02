import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import type { TeamActor } from "@/kernel/identity/team-auth";

// What coaching does with the team member reads (I2.335.5): who is on each
// roster, and what a failed read stops. Two of these used to save a goal profile
// with no coach when the manager could not be read, and one drew a page saying
// nobody had a goal.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("./goals", async (original) => ({
  ...(await original<typeof import("./goals")>()),
  getEdgesLadderOptions: async () => ({ objectives: [], keyResults: [] }),
}));

const { adminAddGoal, getAdminRosterGoals } = await import("./admin-goals");
const { getOrCreateMyCoachingProfileId } = await import("./my-goals");
const { getRosterCandidates } = await import("./roster");
const { getTeamGoalRoster } = await import("../goal-ladder");
const { loadCoachContacts } = await import("../cycle-shared");
const { accessContributions } = await import("../access-contributions");

const down = { error: { message: "db down" } };
const person = (name: string) => ({ display_name: null, preferred_name: null, full_name: name, email: `${name.toLowerCase()}@example.test` });
const to = (table: string) => calls.filter((c) => c.table === table);
const EMPLOYEES = [
  ["in", "status", ["active"]],
  ["neq", "employment_type", "contract"],
];

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

const GOAL = {
  title: "Ship weekly", ladder: { kind: "key_result", id: "kr1" }, descriptionMarkdown: null, status: "active", quarterLabel: null,
  metricUnit: null, startValue: null, targetValue: null, currentValue: null, dueDate: null,
} as const;

describe("starting someone's goals", () => {
  const doors = [
    ["their own", () => getOrCreateMyCoachingProfileId({ teamMemberId: "m1" } as TeamActor), "Could not start your goals. Try again."],
    ["an admin's", () => adminAddGoal("m1", GOAL), "Could not start this member's goals. Try again."],
  ] as const;

  it.each(doors)("through %s form, saves no profile when the manager cannot be read", async (_who, start, error) => {
    script("coaching_profiles", { data: null });
    script("team_members", down);
    expect(await start()).toEqual({ ok: false, error });
    expect(calls.some((c) => c.ops.includes("insert"))).toBe(false);
  });

  it.each(doors)("through %s form, saves the manager as the coach, or nobody when there is none", async (_who, start) => {
    for (const manager_id of ["boss", null]) {
      resetFake();
      script("coaching_profiles", { data: null }, { data: { id: "prof1" } });
      script("team_members", { data: [{ id: "m1", manager_id }] });
      script("goals", { data: null });
      expect(await start()).toMatchObject({ ok: true });
      expect(to("coaching_profiles")[1].payloads).toEqual([{ team_member_id: "m1", coach_id: manager_id }]);
    }
  });
});

describe("the admin goal editor", () => {
  it("lists active employees, with the goals of every profile they ever had", async () => {
    script("team_members", { data: [{ id: "m1", people: person("Two") }, { id: "m2", people: person("One") }] });
    script("coaching_profiles", { data: [{ id: "old", team_member_id: "m1" }, { id: "new", team_member_id: "m1" }] });
    script("goals", { data: [{ id: "g1", title: "Kept", status: "active", coaching_profile_id: "old" }] });
    const { members } = await getAdminRosterGoals();
    expect(members.map((m) => [m.teamMemberId, m.name, m.goals.length])).toEqual([["m2", "One", 0], ["m1", "Two", 1]]);
    expect(to("team_members")[0].filters).toEqual(EMPLOYEES);
    expect(to("coaching_profiles")[0].filters).toEqual([["in", "team_member_id", ["m1", "m2"]]]);
  });

  it("says the roster could not load when either read fails", async () => {
    script("team_members", down);
    await expect(getAdminRosterGoals()).rejects.toThrow("Could not load the roster.");
    script("team_members", { data: [{ id: "m1", people: person("One") }] });
    script("coaching_profiles", down);
    await expect(getAdminRosterGoals()).rejects.toThrow("Could not load the roster.");
  });
});

describe("the Company Goals roster", () => {
  it("holds active employees with their department, picture and profiles, and not their person id", async () => {
    script("team_members", { data: [{ id: "m1", people: person("One") }] }, { data: [{ id: "m1", department_id: "d1" }] }, { data: [{ id: "m1", person_id: "p1" }] });
    script("goals", { data: [] });
    script("coaching_profiles", { data: [{ id: "prof1", team_member_id: "m1" }] });
    script("people", { data: [{ id: "p1", avatar_url: "one.png" }] });
    script("departments", { data: [{ id: "d1", name: "EO" }] });
    expect((await getTeamGoalRoster()).roster).toEqual([
      { id: "m1", people: { ...person("One"), avatar_url: "one.png" }, coaching_profiles: [{ id: "prof1" }], departments: { id: "d1", name: "EO" } },
    ]);
    expect(to("team_members")[0].filters).toEqual(EMPLOYEES);
  });

  it("raises when the roster cannot be read, rather than showing that nobody has a goal", async () => {
    script("team_members", down);
    script("goals", { data: [] });
    await expect(getTeamGoalRoster()).rejects.toThrow("db down");
  });

  // One member with a department, a person and no profile, up to the last round.
  const scriptMember = () => {
    script("team_members", { data: [{ id: "m1", people: person("One") }] }, { data: [{ id: "m1", department_id: "d1" }] }, { data: [{ id: "m1", person_id: "p1" }] });
    script("goals", { data: [] });
    script("coaching_profiles", { data: [] });
  };

  it("loses only the department when its name cannot be read", async () => {
    scriptMember();
    script("people", { data: [{ id: "p1", avatar_url: "one.png" }] });
    script("departments", down);
    expect((await getTeamGoalRoster()).roster).toMatchObject([{ id: "m1", people: { avatar_url: "one.png" }, departments: null }]);
  });

  it("raises when the pictures cannot be read, having asked for the department names in the same round", async () => {
    scriptMember();
    script("people", down);
    script("departments", { data: [{ id: "d1", name: "EO" }] });
    await expect(getTeamGoalRoster()).rejects.toThrow("db down");
    expect(to("departments")).toHaveLength(1);
  });
});

describe("who a coach may add to a roster", () => {
  const coach = { role: "manager", teamMemberId: "me" } as TeamActor;

  it("is anyone at work or about to start, contractors too, but not themselves or somebody already coached", async () => {
    const rows = ["me", "coached", "free", "untitled"].map((id) => ({ id, people: person(id) }));
    script("team_members", { data: rows }, { data: [{ id: "free", position_id: "pos1" }, { id: "untitled", position_id: null }] });
    script("coaching_profiles", { data: [{ team_member_id: "coached" }] });
    script("positions", { data: [{ id: "pos1", title: "Engineer" }] });
    expect(await getRosterCandidates(coach)).toEqual([
      { teamMemberId: "free", name: "free", positionTitle: "Engineer" },
      { teamMemberId: "untitled", name: "untitled", positionTitle: null },
    ]);
    expect(to("team_members")[0].filters).toEqual([["in", "status", ["active", "pre_start"]]]);
    expect(to("positions")[0].filters).toEqual([["in", "id", ["pos1"]]]);
  });

  it("raises when the job titles cannot be read", async () => {
    script("team_members", { data: [{ id: "free", people: person("Free") }] }, { data: [{ id: "free", position_id: "pos1" }] });
    script("coaching_profiles", { data: [] });
    script("positions", down);
    await expect(getRosterCandidates(coach)).rejects.toThrow("db down");
  });
});

describe("whom a coach reaches", () => {
  const reach = () => accessContributions.reach?.[0].ids({ teamMemberId: "coach" } as never);

  it("is the people behind the profiles they coach, and a failed read raises", async () => {
    script("coaching_profiles", { data: [{ team_member_id: "m1" }] }, { data: [{ team_member_id: "m1" }] });
    script("team_members", { data: [{ id: "m1", person_id: "p1" }] }, down);
    expect(await reach()).toEqual(["p1"]);
    await expect(reach()).rejects.toThrow("db down");
  });
});

describe("loadCoachContacts", () => {
  it("answers each coach's name and address, and nobody when the read fails", async () => {
    script("team_members", { data: [{ id: "c1", people: person("One") }] }, down);
    expect(await loadCoachContacts(["c1"])).toEqual(new Map([["c1", { name: "One", email: "one@example.test" }]]));
    expect(await loadCoachContacts(["c1"])).toEqual(new Map());
  });
});
