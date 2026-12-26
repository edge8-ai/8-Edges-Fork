import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// O1.157.6: what the Export panel offers. The options are driven through their
// one public function against the fake Company OS, with every scripted read in
// the order the function makes it, and the assertions are on what the panel
// would show: the surveys in the picker, the rounds, the people, the counts.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

import { surveyExportOptions } from "./survey-export-options";

const PULSE = "11111111-1111-4111-8111-111111111111";
const FORUM = "11111111-1111-4111-8111-222222222222";
const CLIENTS = "11111111-1111-4111-8111-333333333333";
const OLD = "11111111-1111-4111-8111-444444444444";
const DANA = "22222222-2222-4222-8222-222222222222";
const MINH = "33333333-3333-4333-8333-333333333333";
const LAN = "44444444-4444-4444-8444-444444444444";
const GONE = "55555555-5555-4555-8555-555555555555";
const JUNE = "round-2026-06-01";
const NOVEMBER = "round-2026-11-30";

const survey = (id: string, name: string, createdAt: string, over: Record<string, unknown> = {}) => ({
  id,
  slug: name.toLowerCase().replace(/ /g, "-"),
  name,
  status: "published",
  is_anonymous: false,
  metadata: {},
  created_at: createdAt,
  ...over,
});
const SURVEYS = [
  survey(PULSE, "Team Pulse", "2026-08-13T02:00:00Z", {
    metadata: { rounds: [{ slug: JUNE, started_at: "2026-06-01T02:00:00Z" }, { slug: NOVEMBER, started_at: "2026-11-30T02:00:00Z" }] },
  }),
  survey(CLIENTS, "Client Satisfaction", "2026-11-18T02:00:00Z"),
  survey(FORUM, "Forum Feedback", "2026-11-25T02:00:00Z", { is_anonymous: true, status: "closed" }),
  survey(OLD, "Old Pulse", "2026-01-05T02:00:00Z"),
];

/** Every team answer the picker is decided by: Team Pulse's named ones, Forum's anonymous ones, a client's, and one from someone no longer in the directory. */
const LIST_RESPONSES = [
  { survey_id: PULSE, respondent_kind: "team", person_id: DANA },
  { survey_id: CLIENTS, respondent_kind: "client", person_id: null },
  { survey_id: FORUM, respondent_kind: "team", person_id: null },
  { survey_id: OLD, respondent_kind: "team", person_id: GONE },
];

const people = {
  [DANA]: { display_name: "Dana Phạm", email: "dana@example.com" },
  [MINH]: { display_name: "Minh Trần", email: "minh@example.com" },
  [LAN]: { display_name: "Lan Võ", email: "lan@example.com" },
} as Record<string, { display_name: string; email: string }>;
const response = (id: string, personId: string | null, round: string | null, submittedAt: string) => ({
  id,
  respondent_kind: "team",
  respondent_name: null,
  respondent_email: null,
  person_id: personId,
  submitted_at: submittedAt,
  metadata: round ? { round } : {},
  people: personId ? people[personId] : null,
});
const dir = (personId: string, employmentType: string) => ({ person_id: personId, employment_type: employmentType, status: "active" });

/** Team Pulse: Dana (full-time) in both rounds, twice in November; Minh (contractor) and Lan (part-time) in November. */
const PULSE_RESPONSES = [
  response("r1", DANA, JUNE, "2026-06-02T02:00:00Z"),
  response("r2", MINH, NOVEMBER, "2026-12-01T02:00:00Z"),
  response("r3", DANA, NOVEMBER, "2026-12-02T02:00:00Z"),
  response("r4", LAN, NOVEMBER, "2026-12-03T02:00:00Z"),
  response("r5", DANA, NOVEMBER, "2026-12-04T02:00:00Z"),
];
const PULSE_DIRECTORY = [dir(DANA, "full_time"), dir(MINH, "contract"), dir(LAN, "part_time")];

/** The picker's reads: the surveys, every team answer, and the directory rows of the people who gave them. */
function scriptList() {
  script("surveys", { data: SURVEYS });
  script("survey_responses", { data: LIST_RESPONSES });
  script("team_directory", { data: [dir(DANA, "full_time")] });
}

/** The chosen survey's reads, after the picker's: its questions, its team responses, their people's directory rows. */
function scriptChosen(opts: { fields?: Record<string, unknown>[]; responses: Record<string, unknown>[]; directory?: Record<string, unknown>[] }) {
  script("survey_fields", { data: opts.fields ?? [{ id: "f1", config: {} }] });
  script("survey_responses", { data: opts.responses });
  if (opts.directory) script("team_directory", { data: opts.directory });
}

beforeEach(() => resetFake());

describe("surveyExportOptions, the survey picker", () => {
  it("offers only surveys with a team answer from the directory, newest first, closed ones marked", async () => {
    scriptList();
    const options = await surveyExportOptions({});
    expect(options.surveys).toEqual([
      { id: FORUM, name: "Forum Feedback", closed: true },
      { id: PULSE, name: "Team Pulse", closed: false },
    ]);
    expect(options.chosen).toBeNull();
  });

  it("chooses nothing for a survey the picker does not offer", async () => {
    scriptList();
    expect((await surveyExportOptions({ survey: CLIENTS })).chosen).toBeNull();
    expect(calls.some((c) => c.table === "survey_fields")).toBe(false);
  });

  it("throws on a failed read rather than offering a short list", async () => {
    script("surveys", { data: SURVEYS });
    script("survey_responses", { error: { message: "timeout" } });
    await expect(surveyExportOptions({})).rejects.toThrow(/timeout/);
  });
});

describe("surveyExportOptions, a chosen survey", () => {
  it("lists the rounds newest first with the open one marked, opens on it, and counts its team answers", async () => {
    scriptList();
    scriptChosen({ responses: PULSE_RESPONSES, directory: PULSE_DIRECTORY });
    const chosen = (await surveyExportOptions({ survey: PULSE })).chosen!;
    expect(chosen.rounds).toEqual([
      { key: NOVEMBER, label: "Since 30 Nov 2026 · open" },
      { key: JUNE, label: "1 Jun – 30 Nov 2026" },
      { key: "all", label: "All rounds" },
    ]);
    expect(chosen.round).toBe(NOVEMBER);
    expect(chosen.team).toBe("all");
    expect(chosen.anonymous).toBe(false);
    // Dana answered the open round twice: two responses, one person.
    expect(chosen.members.map((m) => m.name)).toEqual(["Dana Phạm", "Lan Võ", "Minh Trần"]);
    expect([chosen.responses, chosen.people]).toEqual([4, 3]);
    expect(chosen.ticked).toBeNull();
  });

  it("gives each member their team label and email, for the list and its search", async () => {
    scriptList();
    scriptChosen({ responses: PULSE_RESPONSES, directory: PULSE_DIRECTORY });
    const { members } = (await surveyExportOptions({ survey: PULSE, round: "all" })).chosen!;
    expect(members).toEqual([
      { id: DANA, name: "Dana Phạm", email: "dana@example.com", team: "Full-time" },
      { id: LAN, name: "Lan Võ", email: "lan@example.com", team: "Part-time" },
      { id: MINH, name: "Minh Trần", email: "minh@example.com", team: "Contractor" },
    ]);
  });

  it("lists only the people who answered the round asked for", async () => {
    scriptList();
    scriptChosen({ responses: PULSE_RESPONSES, directory: PULSE_DIRECTORY });
    const chosen = (await surveyExportOptions({ survey: PULSE, round: JUNE })).chosen!;
    expect(chosen.members.map((m) => m.id)).toEqual([DANA]);
    expect([chosen.responses, chosen.people]).toEqual([1, 1]);
  });

  it("opens on the survey's default round for a round it does not have, where the download answers 404", async () => {
    scriptList();
    scriptChosen({ responses: PULSE_RESPONSES, directory: PULSE_DIRECTORY });
    const chosen = (await surveyExportOptions({ survey: PULSE, round: "round-2025-01-01", team: "full_time" })).chosen!;
    expect(chosen.round).toBe(NOVEMBER);
    // Only the round falls back; the team asked for still holds.
    expect(chosen.team).toBe("full_time");
    expect([chosen.responses, chosen.people]).toEqual([2, 1]);
  });

  it("lists only the people who fit the team, by their employment type today", async () => {
    scriptList();
    scriptChosen({ responses: PULSE_RESPONSES, directory: PULSE_DIRECTORY });
    const chosen = (await surveyExportOptions({ survey: PULSE, team: "contract" })).chosen!;
    expect(chosen.members.map((m) => m.id)).toEqual([MINH]);
    expect([chosen.responses, chosen.people]).toEqual([1, 1]);
  });

  it("counts only the ticked people, and drops ticked people who no longer fit", async () => {
    scriptList();
    scriptChosen({ responses: PULSE_RESPONSES, directory: PULSE_DIRECTORY });
    const chosen = (await surveyExportOptions({ survey: PULSE, team: "full_time", members: [DANA, MINH] })).chosen!;
    expect(chosen.ticked).toEqual([DANA]);
    expect([chosen.responses, chosen.people]).toEqual([2, 1]);
  });

  it("counts nothing while no one is ticked", async () => {
    scriptList();
    scriptChosen({ responses: PULSE_RESPONSES, directory: PULSE_DIRECTORY });
    const chosen = (await surveyExportOptions({ survey: PULSE, members: [] })).chosen!;
    expect(chosen.ticked).toEqual([]);
    expect([chosen.responses, chosen.people]).toEqual([0, 0]);
    expect(chosen.members).toHaveLength(3);
  });

  it("counts how many restricted questions are left out", async () => {
    scriptList();
    scriptChosen({
      fields: [
        { id: "f1", config: {} },
        { id: "bank", config: { maps_to: "people_sensitive.bank_account_number" } },
        { id: "idfront", config: { maps_to: "people_sensitive.id_front_path" } },
        { id: "selfie", config: { maps_to: "people_sensitive.id_selfie_path" } },
      ],
      responses: PULSE_RESPONSES,
      directory: PULSE_DIRECTORY,
    });
    expect((await surveyExportOptions({ survey: PULSE })).chosen!.restricted).toBe(2);
  });

  it("offers no member or team on an anonymous survey, and counts its responses without people", async () => {
    scriptList();
    scriptChosen({ responses: [response("a1", null, null, "2026-11-26T02:00:00Z"), response("a2", null, null, "2026-11-27T02:00:00Z")] });
    const chosen = (await surveyExportOptions({ survey: FORUM, team: "contract", members: [DANA] })).chosen!;
    expect(chosen.anonymous).toBe(true);
    expect(chosen.rounds).toEqual([]);
    expect(chosen.round).toBe("all");
    expect(chosen.team).toBe("all");
    expect(chosen.members).toEqual([]);
    expect(chosen.ticked).toBeNull();
    expect([chosen.responses, chosen.people]).toEqual([2, null]);
    // An anonymous survey's people are never read.
    expect(calls.filter((c) => c.table === "team_directory")).toHaveLength(1);
  });
});
