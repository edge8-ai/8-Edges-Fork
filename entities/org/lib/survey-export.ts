import * as XLSX from "xlsx";
import { z } from "zod";
import { mustPages, mustPagesIn, mustRows } from "@/kernel/data/read";
import { BUSINESS_TIME_ZONE, businessDate, zonedClock } from "@/kernel/config/dates";
import { one, type Embedded } from "@/kernel/config/embedded";
import { NAME_COLUMNS, personName, type NamedPerson } from "@/kernel/config/people-name";
import { slugify } from "@/kernel/config/slug";
import { EMPLOYMENT_TYPE_LABEL, type EmploymentType } from "@/kernel/identity/employment-types";
import { selectSurveyAnswers, selectSurveyFields, selectSurveyResponses, selectSurveys, selectTeamDirectory } from "./reads";
import { isSensitiveSurveyField, parseStoredAnswer, type SurveyFieldRow } from "./surveys-schema";
import { questionFigures } from "./survey-figures";
import { ALL_ROUNDS, ROUND_SLUG, responseRound, roundTabs, selectedRound, surveyRounds } from "./survey-rounds";
import { DATE_FORMAT, DATE_TIME_FORMAT, SHARE_FORMAT, excelSerial, num, sheetOf, text, workbookBytes, type Cell } from "@/kernel/ui/dash/xlsx";
import { EXPORT_TEAMS, MAX_EXPORT_MEMBERS, type ExportTeam } from "./survey-export-link";

// A survey's team answers as an Excel file (O1.157), built on request behind
// org.operations and never stored. The file never shows more than the Results
// page does:
//
// - Only team answers: a response counts when its respondent_kind is team and,
//   on a named survey, its person is in the team directory. Client and outside
//   answers never reach a team file.
// - An anonymous survey's file has no Name, Email, Team or Status column, and
//   the builder never reads the people or the directory for it. Its responses
//   carry no person (the submit API stamps none), so the directory rule cannot
//   apply to it, and every team response is in.
// - A question whose answer is stored in people_sensitive (the selfie
//   excepted) is left out, decided by isSensitiveSurveyField, the rule the
//   Results page redacts by. Its answers are never even read.
// - An anonymous survey ignores the team and member filters, so a small group
//   such as the contractors cannot be singled out of it.
//
// Every read is a must-read and every list is read page by page to its end, so
// a failed or truncated read is an error, never a file with gaps.

/**
 * The round, team and member fields, shared by the download's query and the
 * Export panel's options input, so the two accept the same values. A round is a
 * round's slug or `all`; absent means the open round, as on the Results page.
 */
export const exportRoundField = z.union([z.literal(ALL_ROUNDS), z.string().regex(ROUND_SLUG)]);
export const exportTeamField = z.enum(EXPORT_TEAMS);
export const exportMembersField = z.array(z.string().uuid()).max(MAX_EXPORT_MEMBERS);

/**
 * What the download asks for. Parsed at the route; malformed is a 400. The
 * schema has no defaults, so what the route parsed parses the same again here.
 */
export const surveyExportQuery = z.object({
  survey: z.string().uuid(),
  round: exportRoundField.optional(),
  team: exportTeamField.optional(),
  /** The ticked members' person ids, one `member` parameter each; absent is everyone, and a link naming no one is malformed. */
  member: exportMembersField.min(1).optional(),
  /** `1` adds the Summary sheet. */
  summary: z.enum(["0", "1"]).optional(),
});
export type SurveyExportQuery = z.infer<typeof surveyExportQuery>;

/** The filters the rows are chosen by, once the survey is known. `members` null is everyone; a list holds each person once. */
export type ExportFilters = { round: string; team: ExportTeam; members: readonly string[] | null };

export type SurveyExportFile = { filename: string; bytes: Uint8Array<ArrayBuffer> };

export type ExportSurvey = { id: string; slug: string; name: string; is_anonymous: boolean; metadata: unknown };

type ResponseRow = {
  id: string;
  respondent_kind: string | null;
  respondent_name?: string | null;
  respondent_email?: string | null;
  person_id?: string | null;
  submitted_at: string;
  metadata: unknown;
  people?: Embedded<NamedPerson>;
};

type DirectoryRow = { person_id: string | null; employment_type: string | null; status: string | null };

type AnswerRow = { response_id: string; field_id: string; value: string | null; value_json: unknown };

/** One response on the Responses sheet, with what the file says about who gave it. */
type ExportRow = {
  response: ResponseRow;
  /** Null on an anonymous survey, which never reads a directory row. */
  directory: DirectoryRow | null;
  answers: Map<string, AnswerRow>;
};

/** A question that becomes a column, with the header it gets in the file. */
type ExportQuestion = { field: SurveyFieldRow; header: string };

const IDENTITY_HEADERS = ["Name", "Email", "Team", "Status"] as const;

/** A response stamped before the survey ran in rounds, on a survey that now does. */
const BEFORE_ROUNDS = "Before rounds";

/**
 * The survey's team answers that match the filters as an .xlsx, with its file
 * name, or null when there is no such survey, no such round, or no team answer
 * to put in it. `origin` is the admin's own host, which the file-answer links
 * point at.
 */
export async function surveyExport(query: SurveyExportQuery, options: { origin: string; now?: Date }): Promise<SurveyExportFile | null> {
  const parsed = surveyExportQuery.safeParse(query);
  if (!parsed.success) return null;
  const surveyId = parsed.data.survey;

  const [surveyRes, fieldsRes] = await Promise.all([
    selectSurveys("id, slug, name, is_anonymous, metadata").eq("id", surveyId).limit(1),
    selectSurveyFields("id, survey_id, position, type, label, help_text, required, config").eq("survey_id", surveyId).order("position", { ascending: true }),
  ]);
  const survey = mustRows(surveyRes, "[org/survey-export] surveys")[0] as unknown as ExportSurvey | undefined;
  if (!survey) return null;
  const fields = (mustRows(fieldsRes, "[org/survey-export] survey_fields") as unknown as SurveyFieldRow[]).slice().sort((a, b) => a.position - b.position);
  const filters = exportFilters(survey, { round: parsed.data.round, team: parsed.data.team, members: parsed.data.member });
  if (!filters) return null;
  const leading = leadingHeaders(survey);
  const questions = exportQuestions(fields, leading);

  const rows = await readRows(survey, questions, filters);
  if (rows.length === 0) return null;

  const sheets = [{ name: "Responses", sheet: responsesSheet(survey, leading, questions, rows, options.origin) }];
  if (parsed.data.summary === "1") sheets.push({ name: "Summary", sheet: summarySheet(questions, rows) });
  return {
    filename: exportFileName(survey, filters, rows, options.now ?? new Date()),
    bytes: workbookBytes(sheets),
  };
}

/** The round, team and members asked for, by the download or by the Export panel; absent or null is the default. */
export type AskedFilters = { round?: string | null; team?: ExportTeam | null; members?: readonly string[] | null };

/**
 * The filters for this survey, or null for a round it does not have. The round
 * is chosen by the Results page's own rule (selectedRound), so the file and the
 * screen open on the same round; a round asked for by name that the survey does
 * not have is never quietly another round's answers. The download answers it
 * with a 404, and the Export panel asks again with no round. An anonymous
 * survey drops the team and members, so no small group can be singled out.
 */
export function exportFilters(survey: ExportSurvey, asked: AskedFilters): ExportFilters | null {
  const rounds = surveyRounds(survey.metadata);
  if (asked.round && asked.round !== ALL_ROUNDS && !rounds.some((r) => r.slug === asked.round)) return null;
  const round = selectedRound(rounds, asked.round);
  if (survey.is_anonymous) return { round, team: "all", members: null };
  // A link that names a person twice still names one person.
  return { round, team: asked.team ?? "all", members: asked.members ? [...new Set(asked.members)] : null };
}

/**
 * `<survey-slug>_<round or all-rounds>_<team>[_<members>]_<date>.xlsx`, so
 * several exports in one Downloads folder do not get mixed up. `<members>`
 * names the people whose rows are in the file, not the ids in the link, since
 * a ticked member outside the team has no row: one person's name for one, and
 * `<n>-members` for several.
 */
function exportFileName(survey: ExportSurvey, filters: ExportFilters, rows: readonly ExportRow[], now: Date): string {
  const parts = [slugify(survey.slug) || "survey", filters.round === ALL_ROUNDS ? "all-rounds" : filters.round, slugify(filters.team)];
  if (filters.members) {
    const people = [...new Set(rows.map((r) => r.response.person_id))];
    if (people.length === 1) parts.push(slugify(respondentName(rows[0].response)) || (people[0] ?? "").slice(0, 8));
    if (people.length > 1) parts.push(`${people.length}-members`);
  }
  return `${parts.join("_")}_${businessDate(now)}.xlsx`;
}

/** The columns before the answers: who answered (never on an anonymous survey), the round when the survey runs in rounds, and when. */
function leadingHeaders(survey: ExportSurvey): string[] {
  return [...(survey.is_anonymous ? [] : IDENTITY_HEADERS), ...(surveyRounds(survey.metadata).length > 0 ? ["Round"] : []), "Submitted at"];
}

/**
 * The questions that become columns, in survey order, each with a header no
 * other column has. A restricted question is left out. A label already taken
 * (by an earlier question, or by one of the leading columns) is suffixed with
 * its question number, counted the way the Results page numbers them.
 */
function exportQuestions(fields: readonly SurveyFieldRow[], leading: readonly string[]): ExportQuestion[] {
  const taken = new Set<string>(leading);
  const out: ExportQuestion[] = [];
  fields.forEach((field, i) => {
    if (isSensitiveSurveyField(field)) return;
    const label = field.label.trim() || `Question ${i + 1}`;
    const header = taken.has(label) ? `${label} (Q${i + 1})` : label;
    taken.add(header);
    out.push({ field, header });
  });
  return out;
}

/** A team response that matches the filters, with its person's directory row (null on an anonymous survey). */
export type TeamResponse = { response: ResponseRow; directory: DirectoryRow | null };

/**
 * The survey's team responses that match the filters, oldest first. The Export
 * panel counts and lists people from this same read, so its "N responses from
 * M people" is the file's row count, decided by the same rules.
 */
export async function teamResponses(survey: ExportSurvey, filters: ExportFilters): Promise<TeamResponse[]> {
  // An anonymous survey's read names no identity column at all, so a name or
  // an email cannot reach the file even by a later mistake in the writer.
  const columns = survey.is_anonymous
    ? "id, respondent_kind, submitted_at, metadata"
    : `id, respondent_kind, respondent_name, respondent_email, person_id, submitted_at, metadata, people!person_id(${NAME_COLUMNS})`;
  const responses = await mustPages<ResponseRow>("[org/survey-export] survey_responses", (from, to) => {
    let q = selectSurveyResponses(columns).eq("survey_id", survey.id).eq("respondent_kind", "team");
    if (!survey.is_anonymous) q = q.not("person_id", "is", null);
    if (filters.round !== ALL_ROUNDS) q = q.eq("metadata->>round", filters.round);
    return q.order("submitted_at", { ascending: true }).order("id", { ascending: true }).range(from, to);
  });
  // The query already asks for team answers in the round; the members are
  // picked here rather than with an id list in the query, whose URL grows with
  // the pick. One survey's team answers are a short read. The round and kind
  // checks are repeated so the rules that decide whose answers reach the file
  // are not the query's alone.
  const team = responses.filter(
    (r) =>
      r.respondent_kind === "team" &&
      (filters.round === ALL_ROUNDS || responseRound(r.metadata) === filters.round) &&
      (!filters.members || (!!r.person_id && filters.members.includes(r.person_id))),
  );
  if (survey.is_anonymous) return team.map((response) => ({ response, directory: null }));

  const personIds = [...new Set(team.map((r) => r.person_id).filter((id): id is string => !!id))];
  const directory = await mustPagesIn<DirectoryRow>(personIds, "[org/survey-export] team_directory", (slice, from, to) =>
    selectTeamDirectory("person_id, employment_type, status").in("person_id", slice).order("person_id", { ascending: true }).order("id", { ascending: true }).range(from, to),
  );
  const byPerson = directoryByPerson(directory);
  // The team filter reads each person's employment type as it is today; the
  // directory keeps no history of it.
  return team.flatMap((response) => {
    const row = response.person_id ? byPerson.get(response.person_id) : undefined;
    return row && (filters.team === "all" || row.employment_type === filters.team) ? [{ response, directory: row }] : [];
  });
}

/** The survey's team responses that match the filters, oldest first, with their directory row and the answers to the exported questions. */
async function readRows(survey: ExportSurvey, questions: readonly ExportQuestion[], filters: ExportFilters): Promise<ExportRow[]> {
  const kept = await teamResponses(survey, filters);
  if (kept.length === 0) return [];

  const fieldIds = questions.map((q) => q.field.id);
  const answers =
    fieldIds.length === 0
      ? []
      : await mustPagesIn<AnswerRow>(
          kept.map((k) => k.response.id),
          "[org/survey-export] survey_answers",
          (slice, from, to) =>
            selectSurveyAnswers("id, response_id, field_id, value, value_json").in("response_id", slice).in("field_id", fieldIds).order("id", { ascending: true }).range(from, to),
        );
  const byResponse = new Map<string, Map<string, AnswerRow>>();
  for (const a of answers) {
    let m = byResponse.get(a.response_id);
    if (!m) byResponse.set(a.response_id, (m = new Map()));
    m.set(a.field_id, a);
  }
  return kept.map((k) => ({ ...k, answers: byResponse.get(k.response.id) ?? new Map() }));
}

/** One directory row per person; a person with an active row and an old one counts as active. */
function directoryByPerson(rows: readonly DirectoryRow[]): Map<string, DirectoryRow> {
  const out = new Map<string, DirectoryRow>();
  for (const row of rows) {
    if (!row.person_id) continue;
    const seen = out.get(row.person_id);
    if (!seen || (seen.status !== "active" && row.status === "active")) out.set(row.person_id, row);
  }
  return out;
}

/** The Results page's name order: the linked person's name, then the typed name, then an email. */
export function respondentName(r: ResponseRow): string {
  const person = one(r.people ?? null);
  return (person && personName({ ...person, email: null }, null)) || r.respondent_name || person?.email || r.respondent_email || "";
}

/** The email the file and the panel show: the linked person's, then the typed one. */
export function respondentEmail(r: ResponseRow): string {
  return one(r.people ?? null)?.email || r.respondent_email || "";
}

/** A directory employment type in the words an admin reads it in, the raw value for one without a label, or blank. */
export const teamWord = (type: string | null) => (type ? (EMPLOYMENT_TYPE_LABEL[type as EmploymentType] ?? type) : "");
// The directory says active, alumni or terminated; the file says whether the
// person is still here, which is all the admin sorts by.
const statusWord = (status: string | null) => (status === "active" ? "Active" : status ? "Alumni" : "");

/** When the response came in, as a date-time cell on the business clock, so a Monday-morning answer does not read as Sunday. */
function submittedCell(iso: string): Cell {
  const clock = zonedClock(iso, BUSINESS_TIME_ZONE);
  return { t: "n", v: excelSerial(clock.date, clock.time), z: DATE_TIME_FORMAT };
}

const fileName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

/** The cell for one answer, or null for none. */
function answerCell(field: SurveyFieldRow, answer: AnswerRow | undefined, link: string): Cell | null {
  if (!answer) return null;
  const value = parseStoredAnswer(field, answer);
  if (value === null || value === undefined) return null;
  switch (field.type) {
    case "rating":
      return typeof value === "number" && Number.isFinite(value) ? { t: "n", v: value } : text(String(value));
    case "yes_no":
      return text(value === true ? "Yes" : value === false ? "No" : String(value));
    case "multi_choice":
      return text(Array.isArray(value) ? value.join("; ") : String(value));
    case "date": {
      const day = String(value).trim();
      return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) ? { t: "n", v: excelSerial(day), z: DATE_FORMAT } : text(day);
    }
    case "file": {
      // The file itself stays in its private bucket; the link opens the
      // response in the admin, where opening it is still guarded.
      return { ...text(fileName(String(value))), l: { Target: link, Tooltip: "Open the response in the admin" } };
    }
    default:
      return text(Array.isArray(value) ? value.join("; ") : String(value));
  }
}

/** The Responses sheet: a frozen header row, then one row per response. */
function responsesSheet(
  survey: ExportSurvey,
  leading: readonly string[],
  questions: readonly ExportQuestion[],
  rows: readonly ExportRow[],
  origin: string,
): XLSX.WorkSheet {
  const named = !survey.is_anonymous;
  const rounds = surveyRounds(survey.metadata);
  const roundLabel = new Map(roundTabs(rounds).map((t) => [t.key, t.label]));
  const hasRounds = rounds.length > 0;
  const resultsPath = `${origin}/admin/operations/surveys/${survey.id}/results`;

  const grid: (Cell | null)[][] = [[...leading, ...questions.map((q) => q.header)].map(text)];
  for (const { response, directory, answers } of rows) {
    const round = responseRound(response.metadata);
    const link = round ? `${resultsPath}?round=${encodeURIComponent(round)}` : resultsPath;
    grid.push([
      ...(named ? [text(respondentName(response)), text(respondentEmail(response)), text(teamWord(directory?.employment_type ?? null)), text(statusWord(directory?.status ?? null))] : []),
      ...(hasRounds ? [text(round ? (roundLabel.get(round) ?? round) : BEFORE_ROUNDS)] : []),
      submittedCell(response.submitted_at),
      ...questions.map((q) => answerCell(q.field, answers.get(q.field.id), link)),
    ]);
  }
  return sheetOf(grid);
}

/**
 * The Summary sheet: one block per exported question, in survey order, headed
 * by its column's header, with the figures the Results page's question card
 * shows. They come from the same calculation (questionFigures) over the
 * Responses sheet's own rows, so the two sheets cannot disagree, and a
 * restricted question, which is never a column, is never summed either.
 */
function summarySheet(questions: readonly ExportQuestion[], rows: readonly ExportRow[]): XLSX.WorkSheet {
  const n = rows.length;
  const grid: (Cell | null)[][] = [[text(`Over the ${n} response${n === 1 ? "" : "s"} on the Responses sheet`)]];
  for (const { field, header } of questions) {
    // The answers the Results page sums: each response's stored answer, read
    // the same way, with no answer left out.
    const values = rows.flatMap(({ answers }) => {
      const stored = answers.get(field.id);
      const value = stored ? parseStoredAnswer(field, stored) : null;
      // A parse that gives undefined is no answer, as it is on the Responses sheet (answerCell).
      return value === null || value === undefined ? [] : [value];
    });
    const figures = questionFigures(field, values);
    grid.push([], [text(header)], [text("Answers"), num(figures.answers)]);
    if (figures.kind === "rating") {
      grid.push([text("Average"), figures.average === null ? null : num(figures.average)]);
      if (figures.nps !== null) grid.push([text("NPS"), num(figures.nps)]);
    }
    if (figures.kind !== "count") {
      grid.push([text(figures.kind === "rating" ? "Score" : "Option"), text("Count"), text("Share")]);
      for (const row of figures.rows) {
        grid.push([figures.kind === "rating" ? num(Number(row.label)) : text(row.label), num(row.count), { t: "n", v: row.share, z: SHARE_FORMAT }]);
      }
    }
  }
  return sheetOf(grid);
}
