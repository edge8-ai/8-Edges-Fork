import * as XLSX from "xlsx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// O1.157.3: a survey's team answers as an .xlsx. The builder is driven through
// its one public function against the fake Company OS, and the bytes it returns
// are read back with the same library Excel's files are read with here, so every
// assertion is on a cell an admin would see.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

import { surveyExport, type SurveyExportQuery } from "./survey-export";
import { questionFigures } from "./survey-figures";

const SURVEY = "11111111-1111-4111-8111-111111111111";
const DANA = "22222222-2222-4222-8222-222222222222";
const MINH = "33333333-3333-4333-8333-333333333333";
const ORIGIN = "https://os.example";
const NOW = new Date("2026-12-08T03:00:00Z");

type Field = { id: string; position: number; type: string; label: string; config?: Record<string, unknown> };

const surveyRow = (over: Record<string, unknown> = {}) => ({
  id: SURVEY,
  slug: "team-pulse",
  name: "Team Pulse",
  is_anonymous: false,
  metadata: {},
  ...over,
});
const fieldRow = (f: Field) => ({ survey_id: SURVEY, help_text: null, required: false, config: {}, ...f });
const response = (id: string, personId: string | null, submittedAt: string, over: Record<string, unknown> = {}) => ({
  id,
  respondent_kind: "team",
  respondent_name: null,
  respondent_email: null,
  person_id: personId,
  submitted_at: submittedAt,
  metadata: {},
  people: personId === DANA ? { display_name: "Dana Phạm", email: "dana@example.com" } : { display_name: "Minh Trần", email: "minh@example.com" },
  ...over,
});
const answer = (responseId: string, fieldId: string, value: string | null, valueJson: unknown = null) => ({
  response_id: responseId,
  field_id: fieldId,
  value,
  value_json: valueJson,
});

/** Scripts one export's reads, in the order the builder makes them. */
function scriptExport(opts: {
  survey?: Record<string, unknown> | null;
  fields: Field[];
  responses: Record<string, unknown>[];
  directory?: Record<string, unknown>[];
  answers?: Record<string, unknown>[];
  answersError?: string;
}) {
  script("surveys", { data: opts.survey === null ? [] : [surveyRow(opts.survey ?? {})] });
  script("survey_fields", { data: opts.fields.map(fieldRow) });
  script("survey_responses", { data: opts.responses });
  script("team_directory", { data: opts.directory ?? [] });
  script("survey_answers", opts.answersError ? { error: { message: opts.answersError } } : { data: opts.answers ?? [] });
}

async function exported(filters: Omit<SurveyExportQuery, "survey"> = {}) {
  const file = await surveyExport({ survey: SURVEY, ...filters }, { origin: ORIGIN, now: NOW });
  if (!file) throw new Error("expected a file");
  // SheetJS reads column widths (`!cols`) back only when asked for styles.
  const book = XLSX.read(file.bytes, { type: "array", cellFormula: true, cellStyles: true });
  const sheet = book.Sheets.Responses;
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  return { file, book, sheet, rows };
}

const dir = (personId: string, employmentType: string, status = "active") => ({ person_id: personId, employment_type: employmentType, status });

beforeEach(() => resetFake());

describe("surveyExport, the Responses sheet", () => {
  it("writes Name, Email, Team, Status and Submitted at, then one column per question in survey order", async () => {
    scriptExport({
      fields: [
        { id: "f2", position: 2, type: "long_text", label: "Anything else?" },
        { id: "f1", position: 1, type: "short_text", label: "What went well?" },
      ],
      responses: [response("r1", DANA, "2026-11-30T01:15:00Z")],
      directory: [dir(DANA, "full_time")],
      answers: [answer("r1", "f1", "Shipping the board"), answer("r1", "f2", "Thanks")],
    });
    const { rows, book, file } = await exported();
    expect(book.SheetNames).toEqual(["Responses"]);
    expect(rows[0]).toEqual(["Name", "Email", "Team", "Status", "Submitted at", "What went well?", "Anything else?"]);
    expect(rows[1].slice(0, 4)).toEqual(["Dana Phạm", "dana@example.com", "Full-time", "Active"]);
    expect(rows[1].slice(5)).toEqual(["Shipping the board", "Thanks"]);
    expect(file.filename).toBe("team-pulse_all-rounds_all_2026-12-08.xlsx");
  });

  it("holds team answers from the directory only, alumni and repeat answers included, oldest first", async () => {
    const OUTSIDER = "44444444-4444-4444-8444-444444444444";
    scriptExport({
      fields: [{ id: "f1", position: 1, type: "short_text", label: "What went well?" }],
      responses: [
        response("r1", DANA, "2026-11-02T02:00:00Z"),
        response("r2", MINH, "2026-11-03T02:00:00Z"),
        response("r3", DANA, "2026-11-04T02:00:00Z"),
        // A client's answer, and a team answer from someone the directory does not hold.
        response("r4", MINH, "2026-11-05T02:00:00Z", { respondent_kind: "client" }),
        response("r5", OUTSIDER, "2026-11-06T02:00:00Z", { people: { display_name: "Lan Võ" } }),
      ],
      directory: [dir(DANA, "full_time"), dir(MINH, "contract", "alumni")],
      answers: [answer("r1", "f1", "First"), answer("r2", "f1", "Minh's"), answer("r3", "f1", "Second"), answer("r4", "f1", "Client"), answer("r5", "f1", "Outside")],
    });
    const { rows } = await exported();
    expect(rows.slice(1).map((r) => [r[0], r[2], r[3], r[5]])).toEqual([
      ["Dana Phạm", "Full-time", "Active", "First"],
      ["Minh Trần", "Contractor", "Alumni", "Minh's"],
      ["Dana Phạm", "Full-time", "Active", "Second"],
    ]);
    const read = calls.find((c) => c.table === "survey_responses")!;
    expect(read.filters).toContainEqual(["eq", "respondent_kind", "team"]);
  });

  it("writes ratings as numbers, dates and the submitted time as dates on the business clock, yes/no as words and choices joined", async () => {
    scriptExport({
      fields: [
        { id: "rate", position: 1, type: "rating", label: "How was the week?", config: { min: 1, max: 5 } },
        { id: "day", position: 2, type: "date", label: "Start date" },
        { id: "yn", position: 3, type: "yes_no", label: "Would you recommend us?" },
        { id: "many", position: 4, type: "multi_choice", label: "Tools you use", config: { choices: ["Lark", "GitHub", "Figma"] } },
        { id: "one", position: 5, type: "single_choice", label: "Team", config: { choices: ["Product", "Ops"] } },
      ],
      // 01:15 UTC is 08:15 in Saigon.
      responses: [response("r1", DANA, "2026-11-30T01:15:00Z"), response("r2", MINH, "2026-11-29T18:30:00Z")],
      directory: [dir(DANA, "full_time"), dir(MINH, "part_time")],
      answers: [
        answer("r1", "rate", "4", 4),
        answer("r1", "day", "2026-11-03", "2026-11-03"),
        answer("r1", "yn", "Yes", true),
        answer("r1", "many", "Lark, GitHub", ["Lark", "GitHub"]),
        answer("r1", "one", "Ops"),
        // An older row with only the text stored.
        answer("r2", "rate", "2"),
        answer("r2", "yn", "No"),
      ],
    });
    const { sheet, rows } = await exported();
    // Name, Email, Team, Status, Submitted at, then the five questions; "Team"
    // as a question label collides with the Team column, so it is numbered.
    expect(rows[0]).toEqual(["Name", "Email", "Team", "Status", "Submitted at", "How was the week?", "Start date", "Would you recommend us?", "Tools you use", "Team (Q5)"]);
    expect(sheet.E2).toMatchObject({ t: "n", v: 46356.34375, w: "2026-11-30 08:15" });
    // 18:30 UTC on the 29th is already the 30th in Saigon.
    expect(sheet.E3).toMatchObject({ t: "n", w: "2026-11-30 01:30" });
    expect(sheet.F2).toMatchObject({ t: "n", v: 4 });
    expect(sheet.F3).toMatchObject({ t: "n", v: 2 });
    expect(sheet.G2).toMatchObject({ t: "n", v: 46329, w: "2026-11-03" });
    expect(sheet.H2).toMatchObject({ t: "s", v: "Yes" });
    expect(sheet.H3).toMatchObject({ t: "s", v: "No" });
    expect(sheet.I2).toMatchObject({ t: "s", v: "Lark; GitHub" });
    expect(sheet.J2).toMatchObject({ t: "s", v: "Ops" });
    expect(sheet.C3).toMatchObject({ v: "Part-time" });
    expect(sheet.G3).toBeUndefined();
  });

  it("writes a file answer as its file name, linked to the response in the admin", async () => {
    scriptExport({
      fields: [{ id: "doc", position: 1, type: "file", label: "Your signed contract", config: { bucket: "survey-uploads" } }],
      responses: [response("r1", DANA, "2026-11-30T01:15:00Z")],
      directory: [dir(DANA, "full_time")],
      answers: [answer("r1", "doc", "new-member/doc/5f1c2d.pdf", "new-member/doc/5f1c2d.pdf")],
    });
    const { sheet } = await exported();
    expect(sheet.F2.v).toBe("5f1c2d.pdf");
    expect(sheet.F2.l?.Target).toBe(`${ORIGIN}/admin/operations/surveys/${SURVEY}/results`);
  });

  it("writes text that looks like a formula as text, never as a formula", async () => {
    scriptExport({
      fields: [{ id: "f1", position: 1, type: "short_text", label: "Comment" }],
      responses: [response("r1", DANA, "2026-11-30T01:15:00Z"), response("r2", DANA, "2026-11-30T02:15:00Z"), response("r3", DANA, "2026-11-30T03:15:00Z"), response("r4", DANA, "2026-11-30T04:15:00Z")],
      directory: [dir(DANA, "full_time")],
      answers: [answer("r1", "f1", '=HYPERLINK("https://evil.example","Open")'), answer("r2", "f1", "+1 to that"), answer("r3", "f1", "-5 for the chairs"), answer("r4", "f1", "@team thanks")],
    });
    const { sheet } = await exported();
    const cells = ["F2", "F3", "F4", "F5"].map((a) => sheet[a]);
    expect(cells.map((c) => c.v)).toEqual(['=HYPERLINK("https://evil.example","Open")', "+1 to that", "-5 for the chairs", "@team thanks"]);
    for (const c of cells) {
      expect(c.t).toBe("s");
      expect(c.f).toBeUndefined();
    }
  });

  it("gives two questions with the same label distinct headers", async () => {
    scriptExport({
      fields: [
        { id: "a", position: 1, type: "long_text", label: "Comments" },
        { id: "b", position: 2, type: "short_text", label: "Name" },
        { id: "c", position: 3, type: "long_text", label: "Comments" },
      ],
      responses: [response("r1", DANA, "2026-11-30T01:15:00Z")],
      directory: [dir(DANA, "full_time")],
      answers: [answer("r1", "a", "One"), answer("r1", "b", "Dana"), answer("r1", "c", "Three")],
    });
    const { rows } = await exported();
    expect(rows[0].slice(5)).toEqual(["Comments", "Name (Q2)", "Comments (Q3)"]);
    expect(rows[1].slice(5)).toEqual(["One", "Dana", "Three"]);
  });

  it("adds a Round column for a survey that runs in rounds, and links a file answer to its round", async () => {
    const rounds = [
      { slug: "round-2026-06-01", started_at: "2026-06-01T02:00:00Z" },
      { slug: "round-2026-11-30", started_at: "2026-11-30T02:00:00Z" },
    ];
    scriptExport({
      survey: { metadata: { rounds } },
      fields: [{ id: "doc", position: 1, type: "file", label: "Upload" }],
      responses: [
        response("r0", DANA, "2026-05-20T02:00:00Z"),
        response("r1", DANA, "2026-06-02T02:00:00Z", { metadata: { round: "round-2026-06-01" } }),
        response("r2", MINH, "2026-12-01T02:00:00Z", { metadata: { round: "round-2026-11-30" } }),
      ],
      directory: [dir(DANA, "full_time"), dir(MINH, "intern")],
      answers: [answer("r2", "doc", "team-pulse/doc/a.png", "team-pulse/doc/a.png")],
    });
    const { rows, sheet } = await exported({ round: "all" });
    expect(rows[0]).toEqual(["Name", "Email", "Team", "Status", "Round", "Submitted at", "Upload"]);
    expect(rows.slice(1).map((r) => r[4])).toEqual(["Before rounds", "1 Jun – 30 Nov 2026", "Since 30 Nov 2026"]);
    expect(sheet.C4.v).toBe("Intern");
    expect(sheet.G4.l?.Target).toBe(`${ORIGIN}/admin/operations/surveys/${SURVEY}/results?round=round-2026-11-30`);
  });

  it("freezes the header row and sizes columns to their content within a cap", async () => {
    scriptExport({
      fields: [{ id: "f1", position: 1, type: "long_text", label: "Anything else?" }],
      responses: [response("r1", DANA, "2026-11-30T01:15:00Z")],
      directory: [dir(DANA, "full_time")],
      answers: [answer("r1", "f1", "A long answer. ".repeat(40))],
    });
    const { file, sheet } = await exported();
    const zip = XLSX.CFB.read(file.bytes, { type: "array" });
    const path = (zip.FullPaths as string[]).find((p) => p.endsWith("xl/worksheets/sheet1.xml"))!;
    const xml = new TextDecoder().decode(Uint8Array.from(XLSX.CFB.find(zip, path).content as ArrayLike<number>));
    expect(xml).toMatch(/<pane [^>]*ySplit="1"[^>]*state="frozen"/);
    const cols = sheet["!cols"]!;
    const team = cols[2].wch!;
    const answerCol = cols[5].wch!;
    expect(answerCol).toBeGreaterThan(team);
    expect(answerCol).toBeLessThanOrEqual(61);
  });
});

describe("surveyExport, the round, team and member filters", () => {
  const LAN = "44444444-4444-4444-8444-444444444444";
  const JUNE = "round-2026-06-01";
  const NOVEMBER = "round-2026-11-30";

  /** Team Pulse in two rounds: Dana (full-time) in both, Minh (contractor) and Lan (part-time) in the open one. */
  function scriptRounds() {
    scriptExport({
      survey: {
        metadata: {
          rounds: [
            { slug: JUNE, started_at: "2026-06-01T02:00:00Z" },
            { slug: NOVEMBER, started_at: "2026-11-30T02:00:00Z" },
          ],
        },
      },
      fields: [{ id: "f1", position: 1, type: "short_text", label: "What went well?" }],
      responses: [
        response("r1", DANA, "2026-06-02T02:00:00Z", { metadata: { round: JUNE } }),
        response("r2", MINH, "2026-12-01T02:00:00Z", { metadata: { round: NOVEMBER } }),
        response("r3", DANA, "2026-12-02T02:00:00Z", { metadata: { round: NOVEMBER } }),
        response("r4", LAN, "2026-12-03T02:00:00Z", { metadata: { round: NOVEMBER }, people: { display_name: "Lan Võ", email: "lan@example.com" } }),
      ],
      directory: [dir(DANA, "full_time"), dir(MINH, "contract"), dir(LAN, "part_time")],
      answers: [answer("r1", "f1", "June"), answer("r2", "f1", "Minh's"), answer("r3", "f1", "Dana's"), answer("r4", "f1", "Lan's")],
    });
  }
  const names = (rows: unknown[][]) => rows.slice(1).map((r) => r[0]);

  it("exports the open round when no round is asked for, as the Results page opens on it", async () => {
    scriptRounds();
    const { rows, file } = await exported();
    expect(names(rows)).toEqual(["Minh Trần", "Dana Phạm", "Lan Võ"]);
    expect(rows.slice(1).map((r) => r[4])).toEqual(["Since 30 Nov 2026", "Since 30 Nov 2026", "Since 30 Nov 2026"]);
    expect(file.filename).toBe("team-pulse_round-2026-11-30_all_2026-12-08.xlsx");
  });

  it("exports one past round when it is asked for", async () => {
    scriptRounds();
    const { rows, file } = await exported({ round: JUNE });
    expect(names(rows)).toEqual(["Dana Phạm"]);
    expect(rows[1][6]).toBe("June");
    expect(file.filename).toBe("team-pulse_round-2026-06-01_all_2026-12-08.xlsx");
  });

  it("exports every round for all, and team all holds every employment type, part-time included", async () => {
    scriptRounds();
    const { rows, file } = await exported({ round: "all", team: "all" });
    expect(names(rows)).toEqual(["Dana Phạm", "Minh Trần", "Dana Phạm", "Lan Võ"]);
    expect(rows.slice(1).map((r) => r[2])).toEqual(["Full-time", "Contractor", "Full-time", "Part-time"]);
    expect(file.filename).toBe("team-pulse_all-rounds_all_2026-12-08.xlsx");
  });

  it("keeps only full-time members for full_time, by their employment type today", async () => {
    scriptRounds();
    const { rows, file } = await exported({ round: "all", team: "full_time" });
    expect(names(rows)).toEqual(["Dana Phạm", "Dana Phạm"]);
    expect(file.filename).toBe("team-pulse_all-rounds_full-time_2026-12-08.xlsx");
  });

  it("keeps only contractors for contract", async () => {
    scriptRounds();
    const { rows, file } = await exported({ round: "all", team: "contract" });
    expect(names(rows)).toEqual(["Minh Trần"]);
    expect(file.filename).toBe("team-pulse_all-rounds_contract_2026-12-08.xlsx");
  });

  it("keeps one member's responses, every one of them, and names the member in the file", async () => {
    scriptRounds();
    const { rows, file } = await exported({ round: "all", member: [DANA] });
    expect(rows.slice(1).map((r) => [r[0], r[6]])).toEqual([
      ["Dana Phạm", "June"],
      ["Dana Phạm", "Dana's"],
    ]);
    expect(file.filename).toBe("team-pulse_all-rounds_all_dana-pham_2026-12-08.xlsx");
    // Only the member's directory row is needed, so only theirs is asked for.
    const directory = calls.find((c) => c.table === "team_directory")!;
    expect(directory.filters).toContainEqual(["in", "person_id", [DANA]]);
  });

  it("keeps several members' responses, and counts the members in the file name", async () => {
    scriptRounds();
    const { rows, file } = await exported({ round: NOVEMBER, member: [DANA, LAN] });
    expect(names(rows)).toEqual(["Dana Phạm", "Lan Võ"]);
    expect(file.filename).toBe("team-pulse_round-2026-11-30_all_2-members_2026-12-08.xlsx");
    // The members are picked after the read, so the query's URL never grows
    // with the number of people ticked.
    const read = calls.find((c) => c.table === "survey_responses")!;
    expect(read.filters.some((f) => f[0] === "in")).toBe(false);
  });

  it("counts a member ticked twice once", async () => {
    scriptRounds();
    const { rows, file } = await exported({ round: "all", member: [DANA, DANA] });
    expect(names(rows)).toEqual(["Dana Phạm", "Dana Phạm"]);
    expect(file.filename).toBe("team-pulse_all-rounds_all_dana-pham_2026-12-08.xlsx");
  });

  it("names the file from the people in it, not the members in the link", async () => {
    // A hand-built link ticks Dana and Minh, but only Minh is a contractor, so
    // the file holds one person and is named for him, not "2-members".
    scriptRounds();
    const { rows, file } = await exported({ round: NOVEMBER, team: "contract", member: [DANA, MINH] });
    expect(names(rows)).toEqual(["Minh Trần"]);
    expect(file.filename).toBe("team-pulse_round-2026-11-30_contract_minh-tran_2026-12-08.xlsx");
  });

  it("counts a person with an active directory row and an old one as active, in either order", async () => {
    for (const directory of [
      [dir(DANA, "contract", "alumni"), dir(DANA, "full_time")],
      [dir(DANA, "full_time"), dir(DANA, "contract", "alumni")],
    ]) {
      resetFake();
      scriptExport({
        fields: [{ id: "f1", position: 1, type: "short_text", label: "What went well?" }],
        responses: [response("r1", DANA, "2026-11-30T01:15:00Z")],
        directory,
        answers: [answer("r1", "f1", "Shipping the board")],
      });
      const { rows } = await exported({ team: "full_time" });
      expect(rows.slice(1).map((r) => r.slice(0, 4))).toEqual([["Dana Phạm", "dana@example.com", "Full-time", "Active"]]);
    }
  });

  it("answers nothing for a member outside the team asked for", async () => {
    scriptRounds();
    expect(await surveyExport({ survey: SURVEY, round: "all", team: "contract", member: [DANA] }, { origin: ORIGIN, now: NOW })).toBeNull();
  });

  it("answers nothing for a round the survey does not have, rather than another round's answers", async () => {
    scriptRounds();
    expect(await surveyExport({ survey: SURVEY, round: "round-2025-01-01" }, { origin: ORIGIN, now: NOW })).toBeNull();
  });

  it("answers nothing for a malformed filter, before reading", async () => {
    // More than a hundred members is refused: the cap keeps the download link
    // inside common URL limits, and a list that long is Everyone in all but name.
    const hundredAndOne = Array.from({ length: 101 }, (_, i) => `22222222-2222-4222-8222-${String(i).padStart(12, "0")}`);
    const bad = [{ round: "June" }, { team: "part_time" }, { member: ["dana"] }, { member: DANA }, { member: [] }, { member: hundredAndOne }, { summary: "yes" }];
    for (const filters of bad) {
      expect(await surveyExport({ survey: SURVEY, ...filters } as unknown as SurveyExportQuery, { origin: ORIGIN, now: NOW })).toBeNull();
    }
    expect(calls).toEqual([]);
  });

  it("ignores the team and member filters on an anonymous survey, so no small group can be singled out", async () => {
    scriptExport({
      survey: { is_anonymous: true },
      fields: [{ id: "f1", position: 1, type: "rating", label: "How safe do you feel speaking up?", config: { min: 1, max: 5 } }],
      responses: [response("r1", null, "2026-11-30T01:15:00Z", { people: null }), response("r2", null, "2026-11-30T02:15:00Z", { people: null })],
      answers: [answer("r1", "f1", "5", 5), answer("r2", "f1", "2", 2)],
    });
    const { rows, file } = await exported({ team: "contract", member: [DANA] });
    expect(rows.slice(1).map((r) => r[1])).toEqual([5, 2]);
    expect(file.filename).toBe("team-pulse_all-rounds_all_2026-12-08.xlsx");
    const read = calls.find((c) => c.table === "survey_responses")!;
    expect(JSON.stringify(read.filters)).not.toMatch(/person_id/);
    expect(calls.some((c) => c.table === "team_directory")).toBe(false);
  });
});

describe("surveyExport, the Summary sheet", () => {
  const LAN = "44444444-4444-4444-8444-444444444444";
  const NPS_LABEL = "How likely are you to recommend Edge8?";
  const MOOD_CHOICES = ["Good", "Okay", "Bad"];

  /** Four team answers: Dana (full-time) twice, Minh (contractor), Lan (part-time); one restricted question. */
  function scriptSummarySurvey() {
    scriptExport({
      fields: [
        { id: "nps", position: 1, type: "rating", label: NPS_LABEL, config: { min: 0, max: 10 } },
        { id: "mood", position: 2, type: "single_choice", label: "This week was", config: { choices: MOOD_CHOICES } },
        { id: "yn", position: 3, type: "yes_no", label: "Would you join again?" },
        { id: "note", position: 4, type: "long_text", label: "Anything else?" },
        { id: "bank", position: 5, type: "short_text", label: "Bank account", config: { maps_to: "people_sensitive.bank_account_number" } },
      ],
      responses: [
        response("r1", DANA, "2026-11-30T01:00:00Z"),
        response("r2", MINH, "2026-11-30T02:00:00Z"),
        response("r3", DANA, "2026-11-30T03:00:00Z"),
        response("r4", LAN, "2026-11-30T04:00:00Z", { people: { display_name: "Lan Võ", email: "lan@example.com" } }),
      ],
      directory: [dir(DANA, "full_time"), dir(MINH, "contract"), dir(LAN, "part_time")],
      answers: [
        answer("r1", "nps", "10", 10),
        answer("r1", "mood", "Good"),
        answer("r1", "yn", "Yes", true),
        answer("r1", "note", "Great"),
        answer("r1", "bank", "0123"),
        answer("r2", "nps", "3", 3),
        answer("r2", "mood", "Bad"),
        answer("r2", "yn", "No", false),
        answer("r2", "note", "Chairs"),
        answer("r3", "nps", "9", 9),
        answer("r3", "mood", "Good"),
        answer("r3", "yn", "Yes", true),
        answer("r4", "nps", "7", 7),
        answer("r4", "mood", "Okay"),
        answer("r4", "yn", "No", false),
        answer("r4", "note", "Fine"),
      ],
    });
  }
  const summaryRows = (book: XLSX.WorkBook) => XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Summary, { header: 1, raw: true, defval: null, blankrows: false });
  const zeros = (scores: number[]) => scores.map((n) => [n, 0, 0]);

  it("counts an answer that parses to nothing as no answer, as the Responses sheet shows it", async () => {
    scriptExport({
      fields: [{ id: "note", position: 1, type: "long_text", label: "Anything else?" }],
      responses: [response("r1", DANA, "2026-11-30T01:00:00Z"), response("r2", MINH, "2026-11-30T02:00:00Z")],
      directory: [dir(DANA, "full_time"), dir(MINH, "contract")],
      // r2's stored row carries neither a value nor a value_json, which parseStoredAnswer reads as undefined.
      answers: [answer("r1", "note", "Great"), { response_id: "r2", field_id: "note", value_json: null }],
    });
    const { rows, book } = await exported({ summary: "1" });
    expect(rows.slice(1).map((r) => r[5])).toEqual(["Great", null]);
    expect(summaryRows(book)).toContainEqual(["Answers", 1]);
  });

  it("is left out unless asked for", async () => {
    scriptSummarySurvey();
    expect((await exported()).book.SheetNames).toEqual(["Responses"]);
    scriptSummarySurvey();
    expect((await exported({ summary: "0" })).book.SheetNames).toEqual(["Responses"]);
  });

  it("writes one block per question in survey order, with the Results page's figures, and no restricted question", async () => {
    scriptSummarySurvey();
    const { book } = await exported({ summary: "1" });
    expect(book.SheetNames).toEqual(["Responses", "Summary"]);
    const rows = summaryRows(book);
    expect(rows).toEqual([
      ["Over the 4 responses on the Responses sheet", null, null],
      [NPS_LABEL, null, null],
      ["Answers", 4, null],
      ["Average", 7.25, null],
      // Two promoters (10, 9) less one detractor (3), over four answers.
      ["NPS", 25, null],
      ["Score", "Count", "Share"],
      ...zeros([0, 1, 2]),
      [3, 1, 0.25],
      ...zeros([4, 5, 6]),
      [7, 1, 0.25],
      [8, 0, 0],
      [9, 1, 0.25],
      [10, 1, 0.25],
      ["This week was", null, null],
      ["Answers", 4, null],
      ["Option", "Count", "Share"],
      ["Good", 2, 0.5],
      ["Okay", 1, 0.25],
      ["Bad", 1, 0.25],
      ["Would you join again?", null, null],
      ["Answers", 4, null],
      ["Option", "Count", "Share"],
      ["Yes", 2, 0.5],
      ["No", 2, 0.5],
      ["Anything else?", null, null],
      ["Answers", 3, null],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/Bank account|0123/);
    // Score 3's share, on row 11 under the title, a blank line and the block's
    // heading, Answers, Average, NPS, the column names and the scores 0 to 2,
    // is a number Excel shows as a percentage.
    expect(book.Sheets.Summary.C11).toMatchObject({ t: "n", v: 0.25, w: "25%" });
  });

  it("covers exactly the Responses sheet's rows, so it follows the filters, with the shared calculation's figures", async () => {
    scriptSummarySurvey();
    const { book, rows: responses } = await exported({ team: "full_time", summary: "1" });
    expect(responses).toHaveLength(3);
    // Dana's two responses are the full-time rows: r1 and r3.
    const nps = questionFigures({ type: "rating", config: { min: 0, max: 10 } }, [10, 9]);
    const mood = questionFigures({ type: "single_choice", config: { choices: MOOD_CHOICES } }, ["Good", "Good"]);
    const yn = questionFigures({ type: "yes_no", config: {} }, [true, true]);
    const note = questionFigures({ type: "long_text", config: {} }, ["Great"]);
    if (nps.kind !== "rating" || mood.kind !== "options" || yn.kind !== "options") throw new Error("unexpected figures");
    expect([nps.average, nps.nps]).toEqual([9.5, 100]);
    expect(summaryRows(book)).toEqual([
      ["Over the 2 responses on the Responses sheet", null, null],
      [NPS_LABEL, null, null],
      ["Answers", nps.answers, null],
      ["Average", nps.average, null],
      ["NPS", nps.nps, null],
      ["Score", "Count", "Share"],
      ...nps.rows.map((r) => [Number(r.label), r.count, r.share]),
      ["This week was", null, null],
      ["Answers", mood.answers, null],
      ["Option", "Count", "Share"],
      ...mood.rows.map((r) => [r.label, r.count, r.share]),
      ["Would you join again?", null, null],
      ["Answers", yn.answers, null],
      ["Option", "Count", "Share"],
      ...yn.rows.map((r) => [r.label, r.count, r.share]),
      ["Anything else?", null, null],
      ["Answers", note.answers, null],
    ]);
  });

  it("is still written for an anonymous survey, over its rows", async () => {
    scriptExport({
      survey: { is_anonymous: true },
      fields: [{ id: "f1", position: 1, type: "rating", label: "How safe do you feel speaking up?", config: { min: 1, max: 5 } }],
      responses: [response("r1", null, "2026-11-30T01:15:00Z", { people: null }), response("r2", null, "2026-11-30T02:15:00Z", { people: null })],
      answers: [answer("r1", "f1", "5", 5), answer("r2", "f1", "2", 2)],
    });
    const { book } = await exported({ team: "contract", summary: "1" });
    // A rating on a 1 to 5 scale is not an NPS question, so it has no NPS line.
    expect(summaryRows(book)).toEqual([
      ["Over the 2 responses on the Responses sheet", null, null],
      ["How safe do you feel speaking up?", null, null],
      ["Answers", 2, null],
      ["Average", 3.5, null],
      ["Score", "Count", "Share"],
      [1, 0, 0],
      [2, 1, 0.5],
      [3, 0, 0],
      [4, 0, 0],
      [5, 1, 0.5],
    ]);
  });
});

describe("surveyExport, what never reaches the file", () => {
  it("writes an anonymous survey without Name, Email, Team or Status, and never reads a person or the directory", async () => {
    scriptExport({
      survey: { is_anonymous: true },
      fields: [{ id: "f1", position: 1, type: "rating", label: "How safe do you feel speaking up?", config: { min: 1, max: 5 } }],
      responses: [
        response("r1", null, "2026-11-30T01:15:00Z", { people: null }),
        response("r2", null, "2026-11-30T02:15:00Z", { people: null, respondent_kind: "external" }),
      ],
      answers: [answer("r1", "f1", "5", 5), answer("r2", "f1", "1", 1)],
    });
    const { rows } = await exported();
    expect(rows[0]).toEqual(["Submitted at", "How safe do you feel speaking up?"]);
    expect(rows).toHaveLength(2);
    expect(rows[1][1]).toBe(5);
    const read = calls.find((c) => c.table === "survey_responses")!;
    expect(read.columns).not.toMatch(/people|respondent_name|respondent_email|person_id/);
    expect(calls.some((c) => c.table === "team_directory")).toBe(false);
  });

  it("leaves out a question stored in people_sensitive, never reading its answers, and keeps the selfie", async () => {
    scriptExport({
      fields: [
        { id: "name", position: 1, type: "short_text", label: "Preferred name", config: { maps_to: "people.preferred_name" } },
        { id: "idfront", position: 2, type: "file", label: "ID card (front)", config: { maps_to: "people_sensitive.id_front_path" } },
        { id: "bank", position: 3, type: "short_text", label: "Bank account", config: { maps_to: "people_sensitive.bank_account_number" } },
        { id: "selfie", position: 4, type: "file", label: "Selfie", config: { maps_to: "people_sensitive.id_selfie_path" } },
      ],
      responses: [response("r1", DANA, "2026-11-30T01:15:00Z")],
      directory: [dir(DANA, "full_time")],
      answers: [answer("r1", "name", "Dana"), answer("r1", "idfront", "x/idfront/a.jpg"), answer("r1", "bank", "0123"), answer("r1", "selfie", "x/selfie/me.jpg")],
    });
    const { rows } = await exported();
    expect(rows[0].slice(5)).toEqual(["Preferred name", "Selfie"]);
    expect(rows[1].slice(5)).toEqual(["Dana", "me.jpg"]);
    expect(JSON.stringify(rows)).not.toMatch(/0123|a\.jpg|ID card|Bank account/);
    const read = calls.find((c) => c.table === "survey_answers")!;
    expect(read.filters).toContainEqual(["in", "field_id", ["name", "selfie"]]);
  });
});

describe("surveyExport, when there is no file", () => {
  it("answers nothing for a survey that does not exist", async () => {
    scriptExport({ survey: null, fields: [], responses: [] });
    expect(await surveyExport({ survey: SURVEY }, { origin: ORIGIN, now: NOW })).toBeNull();
  });

  it("answers nothing for a survey with no team answers", async () => {
    scriptExport({
      fields: [{ id: "f1", position: 1, type: "short_text", label: "Feedback" }],
      responses: [response("r1", MINH, "2026-11-30T01:15:00Z", { respondent_kind: "client" })],
      directory: [dir(MINH, "full_time")],
    });
    expect(await surveyExport({ survey: SURVEY }, { origin: ORIGIN, now: NOW })).toBeNull();
  });

  it("answers nothing for an id that is not one, before reading", async () => {
    expect(await surveyExport({ survey: "not-an-id" }, { origin: ORIGIN, now: NOW })).toBeNull();
    expect(calls).toEqual([]);
  });

  it("throws on a failed read of the survey rather than answering nothing", async () => {
    script("surveys", { error: { message: "read failed" } });
    script("survey_fields", { data: [] });
    await expect(surveyExport({ survey: SURVEY }, { origin: ORIGIN, now: NOW })).rejects.toThrow(/read failed/);
  });

  it("throws on a failed read of the answers rather than writing a file with gaps", async () => {
    scriptExport({
      fields: [{ id: "f1", position: 1, type: "short_text", label: "Feedback" }],
      responses: [response("r1", DANA, "2026-11-30T01:15:00Z")],
      directory: [dir(DANA, "full_time")],
      answersError: "answers read failed",
    });
    await expect(surveyExport({ survey: SURVEY }, { origin: ORIGIN, now: NOW })).rejects.toThrow(/answers read failed/);
  });
});
