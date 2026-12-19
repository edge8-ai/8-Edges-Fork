import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// T1.104.5: an employee or client survey (I3.51) can carry the months its
// rounds are due, on the 1st. A week before each date the team member who
// started its last round is reminded in their Inbox; nothing starts by itself,
// a round started early counts, and nobody outside the team is ever told. Team
// Pulse and Client Satisfaction run in June and December.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
const h = vi.hoisted(() => ({ published: [] as { name: string; payload: unknown }[] }));
vi.mock("@/kernel/events", () => ({
  publish: async (name: string, payload: unknown) => {
    h.published.push({ name, payload });
  },
}));

import { isScheduledCategory, metadataWithSchedule, nextDueDate, roundRemindersDue, scheduleMonths, type ScheduledSurvey } from "./survey-schedule";
import { nudgeSurveyRounds } from "./survey-round-nudge";
import { CURRENT_TEAM_STATUSES } from "@/kernel/identity/team-statuses";

const STARTER = "a0000000-0000-4000-8000-000000000001";
const OTHER = "a0000000-0000-4000-8000-000000000002";
const TEAM = new Set([STARTER, OTHER]);
const pulse: ScheduledSurvey = { id: "pulse", name: "Team Pulse", months: [6, 12], lastRound: { startedOn: "2026-11-30", startedBy: STARTER } };

beforeEach(() => {
  resetFake();
  h.published.length = 0;
});

describe("isScheduledCategory", () => {
  it("lets employee and client surveys carry a schedule, and no other", () => {
    expect(isScheduledCategory("employee")).toBe(true);
    expect(isScheduledCategory("client")).toBe(true);
    expect(isScheduledCategory("workshop")).toBe(false);
    expect(isScheduledCategory(null)).toBe(false);
    expect(isScheduledCategory(undefined)).toBe(false);
  });
});

describe("scheduleMonths", () => {
  it("reads the months, sorted and once each, and nothing from a survey without a schedule", () => {
    expect(scheduleMonths({ schedule: { months: [12, 6, 6] } })).toEqual([6, 12]);
    expect(scheduleMonths({})).toEqual([]);
    expect(scheduleMonths(null)).toEqual([]);
  });

  it("reads no schedule from a malformed one rather than a wrong one", () => {
    expect(scheduleMonths({ schedule: { months: [0, 6] } })).toEqual([]);
    expect(scheduleMonths({ schedule: { months: "June" } })).toEqual([]);
  });
});

describe("metadataWithSchedule", () => {
  it("sets the months and keeps every other key, the rounds included", () => {
    expect(metadataWithSchedule({ rounds: [1] }, [12, 6])).toEqual({ rounds: [1], schedule: { months: [6, 12] } });
  });

  it("removes the schedule when no month is picked", () => {
    expect(metadataWithSchedule({ rounds: [1], schedule: { months: [6] } }, [])).toEqual({ rounds: [1] });
  });
});

describe("nextDueDate", () => {
  it("is the next 1st of a picked month after today, into next year", () => {
    expect(nextDueDate([6, 12], "2026-12-02")).toBe("2027-06-01");
    expect(nextDueDate([6, 12], "2027-06-01")).toBe("2027-12-01");
    expect(nextDueDate([], "2026-12-02")).toBeNull();
  });
});

describe("roundRemindersDue", () => {
  it("reminds the starter of the last round in the week before the date, up to the day before", () => {
    expect(roundRemindersDue([pulse], null, TEAM, "2027-05-24")).toEqual([]);
    expect(roundRemindersDue([pulse], null, TEAM, "2027-05-25")).toEqual([
      { surveyId: "pulse", surveyName: "Team Pulse", ownerPersonId: STARTER, dueOn: "2027-06-01" },
    ]);
    expect(roundRemindersDue([pulse], null, TEAM, "2027-05-31")).toHaveLength(1);
    expect(roundRemindersDue([pulse], null, TEAM, "2027-06-01")).toEqual([]);
  });

  it("sends nothing when a round started within sixty days before the date", () => {
    // Team Pulse's round of Mon 30 Nov 2026 is December's round.
    expect(roundRemindersDue([pulse], null, TEAM, "2026-11-25")).toEqual([]);
  });

  it("falls back to whoever started the latest round anywhere when the last round has no starter", () => {
    const seeded = { ...pulse, lastRound: { startedOn: "2026-11-30", startedBy: null } };
    expect(roundRemindersDue([seeded], OTHER, TEAM, "2027-05-25")[0]?.ownerPersonId).toBe(OTHER);
    expect(roundRemindersDue([seeded], null, TEAM, "2027-05-25")).toEqual([]);
  });

  it("tells nobody who is not on the team", () => {
    expect(roundRemindersDue([pulse], null, new Set([OTHER]), "2027-05-25")).toEqual([]);
  });

  it("reaches into January from late December", () => {
    const jan = { ...pulse, months: [1], lastRound: null };
    expect(roundRemindersDue([jan], STARTER, TEAM, "2026-12-28")[0]?.dueOn).toBe("2027-01-01");
  });
});

describe("nudgeSurveyRounds", () => {
  const row = {
    id: "pulse",
    name: "Team Pulse",
    metadata: { schedule: { months: [6, 12] }, rounds: [{ slug: "round-2026-11-30", started_at: "2026-11-29T17:00:00.000Z", started_by: STARTER }] },
  };
  // The kernel's "on the team now" read joins people through team_members.
  const member = (id: string, archived_at: string | null = null) => ({ person: { id, archived_at } });

  it("publishes one fact per survey due, naming its results page, once the starter is found on the team", async () => {
    script("surveys", { data: [row] });
    script("team_members", { data: [member(STARTER)] });
    expect(await nudgeSurveyRounds("2027-05-25")).toBe(1);
    expect(h.published).toEqual([
      {
        name: "survey.round.due",
        payload: { surveyId: "pulse", surveyName: "Team Pulse", ownerPersonId: STARTER, dueOn: "2027-06-01", resultsPath: "/admin/operations/surveys/pulse/results" },
      },
    ]);
  });

  // At the read: a workshop survey's schedule is never read, nor a draft,
  // closed or archived survey's. A client survey is read (I3.51); who is told
  // is still settled at the recipient, below.
  it("reads only published, unarchived employee and client surveys", async () => {
    script("surveys", { data: [] });
    await nudgeSurveyRounds("2027-05-25");
    expect(calls[0].filters).toEqual(
      expect.arrayContaining([
        ["in", "category", ["employee", "client"]],
        ["eq", "status", "published"],
        ["is", "archived_at", null],
      ]),
    );
  });

  // Internal staff only, at the recipient: the starter is asked about by the
  // kernel's one definition of the team, and anyone it leaves out is not told.
  it("asks whether the starter is on the team now, and tells nobody when they have left or are archived", async () => {
    script("surveys", { data: [row] });
    script("team_members", { data: [] });
    expect(await nudgeSurveyRounds("2027-05-25")).toBe(0);
    const teamRead = calls.find((c) => c.table === "team_members");
    expect(teamRead?.filters).toContainEqual(["in", "status", CURRENT_TEAM_STATUSES]);
    expect(teamRead?.filters).toContainEqual(["in", "person_id", [STARTER]]);

    script("surveys", { data: [row] });
    script("team_members", { data: [member(STARTER, "2027-01-01T00:00:00Z")] });
    expect(await nudgeSurveyRounds("2027-05-25")).toBe(0);
    expect(h.published).toEqual([]);
  });

  it("counts but publishes nothing on a dry run", async () => {
    script("surveys", { data: [row] });
    script("team_members", { data: [member(STARTER)] });
    expect(await nudgeSurveyRounds("2027-05-25", { dryRun: true })).toBe(1);
    expect(h.published).toEqual([]);
  });

  it("reads nobody outside the reminder week, and nothing more when no survey has a schedule", async () => {
    script("surveys", { data: [row] });
    expect(await nudgeSurveyRounds("2027-03-01")).toBe(0);
    script("surveys", { data: [{ ...row, metadata: {} }] });
    expect(await nudgeSurveyRounds("2027-05-25")).toBe(0);
    expect(calls.map((c) => c.table)).toEqual(["surveys", "surveys"]);
  });

  it("throws on a failed read rather than answering that nothing is due", async () => {
    script("surveys", { error: { message: "read failed" } });
    await expect(nudgeSurveyRounds("2027-05-25")).rejects.toThrow(/read failed/);
    script("surveys", { data: [row] });
    script("team_members", { error: { message: "team read failed" } });
    await expect(nudgeSurveyRounds("2027-05-25")).rejects.toThrow(/team read failed/);
  });
});
