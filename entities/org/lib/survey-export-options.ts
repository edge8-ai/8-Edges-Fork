import { z } from "zod";
import { mustPages, mustPagesIn, mustRows } from "@/kernel/data/read";
import { selectSurveyFields, selectSurveyResponses, selectSurveys, selectTeamDirectory } from "./reads";
import { isSensitiveSurveyField, type SurveyFieldRow } from "./surveys-schema";
import { ALL_ROUNDS, currentRound, roundTabs, surveyRounds, type SurveyRound } from "./survey-rounds";
import {
  exportFilters,
  exportMembersField,
  exportRoundField,
  exportTeamField,
  respondentEmail,
  respondentName,
  teamResponses,
  teamWord,
  type ExportFilters,
  type ExportSurvey,
  type TeamResponse,
} from "./survey-export";
import type { ExportTeam } from "./survey-export-link";

// What the Export panel on Operations → Surveys offers (O1.157.6), for the
// filters chosen so far. It reads through the export builder's own rules
// (teamResponses), so the people listed and the "N responses from M people"
// line are exactly the rows the downloaded file will hold.

/** The panel's choices so far. Parsed at the server action; `members` absent or null is Everyone. */
export const surveyExportOptionsInput = z.object({
  survey: z.string().uuid().nullish(),
  round: exportRoundField.nullish(),
  team: exportTeamField.nullish(),
  /** An empty list is a pick of no one, which the panel counts as nothing. */
  members: exportMembersField.nullish(),
});
export type SurveyExportOptionsInput = z.infer<typeof surveyExportOptionsInput>;

export type ExportSurveyOption = { id: string; name: string; closed: boolean };
export type ExportMember = { id: string; name: string; email: string; team: string };

export type ExportChoice = {
  survey: string;
  anonymous: boolean;
  /** The survey's rounds, newest first, then All rounds; empty for a survey that does not run in rounds. */
  rounds: { key: string; label: string }[];
  round: string;
  /** Always `all` on an anonymous survey, whose file ignores the team filter. */
  team: ExportTeam;
  /** The people who answered in this round and fit the team, by name; none on an anonymous survey. */
  members: ExportMember[];
  /** The ticked people still on offer, or null for Everyone. */
  ticked: string[] | null;
  responses: number;
  /** Null on an anonymous survey, whose responses name nobody. */
  people: number | null;
  /** How many questions hold restricted personal data and are left out of the file. */
  restricted: number;
};

export type SurveyExportOptions = { surveys: ExportSurveyOption[]; chosen: ExportChoice | null };

type SurveyRow = ExportSurvey & { status: string; created_at: string };
type ListResponse = { survey_id: string; respondent_kind: string | null; person_id: string | null };

export async function surveyExportOptions(input: SurveyExportOptionsInput): Promise<SurveyExportOptions> {
  const exportable = await exportableSurveys();
  const surveys = exportable.map((s) => ({ id: s.id, name: s.name, closed: s.status === "closed" }));
  const survey = input.survey ? exportable.find((s) => s.id === input.survey) : undefined;
  return { surveys, chosen: survey ? await choiceFor(survey, input) : null };
}

/**
 * Every survey with at least one answer the file would hold, newest first. A
 * named survey's answer counts only when its person is in the team directory,
 * the builder's own rule, so the picker never offers a survey whose download
 * would come back empty.
 */
async function exportableSurveys(): Promise<SurveyRow[]> {
  const [surveys, responses] = await Promise.all([
    mustPages<SurveyRow>("[org/survey-export-options] surveys", (from, to) =>
      selectSurveys("id, slug, name, status, is_anonymous, metadata, created_at").order("created_at", { ascending: false }).order("id", { ascending: true }).range(from, to),
    ),
    mustPages<ListResponse>("[org/survey-export-options] survey_responses", (from, to) =>
      selectSurveyResponses("survey_id, respondent_kind, person_id").eq("respondent_kind", "team").order("id", { ascending: true }).range(from, to),
    ),
  ]);
  const team = responses.filter((r) => r.respondent_kind === "team");
  const personIds = [...new Set(team.map((r) => r.person_id).filter((id): id is string => !!id))];
  const directory = await mustPagesIn<{ person_id: string | null }>(personIds, "[org/survey-export-options] team_directory", (slice, from, to) =>
    selectTeamDirectory("person_id").in("person_id", slice).order("person_id", { ascending: true }).order("id", { ascending: true }).range(from, to),
  );
  const inDirectory = new Set(directory.map((d) => d.person_id));
  const anonymous = new Set(surveys.filter((s) => s.is_anonymous).map((s) => s.id));
  const answered = new Set(team.filter((r) => anonymous.has(r.survey_id) || (!!r.person_id && inDirectory.has(r.person_id))).map((r) => r.survey_id));
  // Sorted here as well as in the query, so the order is the function's promise and not the database's alone.
  return surveys.filter((s) => answered.has(s.id)).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** The rounds, people, counts and notices for the chosen survey. */
async function choiceFor(survey: SurveyRow, input: SurveyExportOptionsInput): Promise<ExportChoice> {
  const rounds = surveyRounds(survey.metadata);
  const { round, team, members: asked } = filtersFor(survey, input);
  const [fieldsRes, rows] = await Promise.all([
    selectSurveyFields("id, config").eq("survey_id", survey.id),
    teamResponses(survey, { round, team, members: null }),
  ]);
  const fields = mustRows(fieldsRes, "[org/survey-export-options] survey_fields") as unknown as Pick<SurveyFieldRow, "id" | "config">[];
  const members = survey.is_anonymous ? [] : membersOf(rows);
  const onOffer = new Set(members.map((m) => m.id));
  // A change of round or team keeps only the ticked people who still fit it.
  const ticked = asked ? asked.filter((id) => onOffer.has(id)) : null;
  const counted = ticked ? rows.filter((r) => !!r.response.person_id && ticked.includes(r.response.person_id)) : rows;
  return {
    survey: survey.id,
    anonymous: survey.is_anonymous,
    rounds: roundOptions(rounds),
    round,
    team,
    members,
    ticked,
    responses: counted.length,
    people: survey.is_anonymous ? null : new Set(counted.map((r) => r.response.person_id)).size,
    restricted: fields.filter((f) => isSensitiveSurveyField(f)).length,
  };
}

/**
 * The download's filters for the panel's choices, by the download's own rule
 * (exportFilters), so the counts are the file's. The one difference is a round
 * the survey does not have, such as a pick left over from before a round was
 * removed: the download answers it with a 404, while the panel opens on the
 * survey's default round, as if no round had been asked for. With no round
 * asked for, exportFilters always answers, which is why the second call is
 * never null.
 */
function filtersFor(survey: SurveyRow, input: SurveyExportOptionsInput): ExportFilters {
  const asked = { round: input.round, team: input.team, members: input.members };
  return exportFilters(survey, asked) ?? (exportFilters(survey, { ...asked, round: null }) as ExportFilters);
}

/** The Results page's round tabs, worded for a picker: the open round marked, and every response as All rounds. */
function roundOptions(rounds: readonly SurveyRound[]): ExportChoice["rounds"] {
  if (rounds.length === 0) return [];
  const open = currentRound(rounds)?.slug;
  return roundTabs(rounds).map((tab) => ({
    key: tab.key,
    label: tab.key === ALL_ROUNDS ? "All rounds" : tab.key === open ? `${tab.label} · open` : tab.label,
  }));
}

/** One entry per person who answered, sorted by name, with their team label today. */
function membersOf(rows: readonly TeamResponse[]): ExportMember[] {
  const byPerson = new Map<string, ExportMember>();
  for (const { response, directory } of rows) {
    if (!response.person_id || byPerson.has(response.person_id)) continue;
    byPerson.set(response.person_id, {
      id: response.person_id,
      name: respondentName(response),
      email: respondentEmail(response),
      team: teamWord(directory?.employment_type ?? null),
    });
  }
  return [...byPerson.values()].sort((a, b) => a.name.localeCompare(b.name));
}
